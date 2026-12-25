import { describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { GRANT_WINDOW_S } from "../src/docking";
import { add, scale, sub } from "../src/vec3";
import { repoPath } from "./lib/source-scan";
import { lowInterior } from "./helpers/low-interior";
import { squareCrossing } from "./helpers/square-crossing";
import { shown, visitGame } from "./lib/visit-game";

const PIN = repoPath("tests/fixtures/station-visit-pin.json");
const TRADE = "station-trade";
const REFINERY = "station-refinery";

type Visit = ReturnType<typeof visitGame>;

const placeOff = ({ game }: Visit, id: string, km: number) => {
	const body = game.world.system.byId.get(id);
	const { axis } = game.poseOfStation(id);
	game.world.ship.pos = add(body.pos, scale(axis, km));
	game.world.ship.vel = game.stationVelocity(id);
};

const placed = ({ game }: Visit, id: string) => {
	const { pos, vel } = game.world.ship;
	const at = (v: { x: number; y: number; z: number }, digits: number) =>
		[v.x, v.y, v.z].map((n) => (n + 0).toFixed(digits)).join(" ");
	return `ship ${at(sub(pos, game.world.system.byId.get(id).pos), 4)} at ${at(sub(vel, game.stationVelocity(id)), 5)} throttle ${game.leg.throttle}`;
};

const row = (visit: Visit, name: string, value?: unknown) =>
	visit.say(
		`== ${name}${value === undefined ? "" : ` = ${shown(value)}`} | ${visit.session()}`,
	);

const near = (km = 5): Visit => {
	const visit = visitGame(47, 2);
	placeOff(visit, TRADE, km);
	visit.game.targetId = TRADE;
	return visit;
};

const request = (visit: Visit) =>
	row(visit, "request", visit.game.requestDockingClearance());

const cross = (visit: Visit, id = TRADE, overrides = {}) => {
	const frame = visit.game.apertureFrameOf(id);
	visit.game.stepDocking({
		stationId: id,
		frame,
		crossing: squareCrossing(frame, overrides),
	});
	const entry = visit.game.lastEntry;
	row(visit, "cross", {
		docked: entry.docked,
		barged: entry.barged,
		laneBlocked: entry.laneBlocked,
		notice: visit.game.leg.dockingNotice,
	});
};

const step = (visit: Visit, seconds: number, dt = 1) => {
	for (let s = 0; s < seconds; s += dt) {
		visit.game.stepHeldLaunch();
		if (visit.game.dock.phase === "flying") {
			visit.game.world.gameTime += dt;
			visit.game.stepDocking(null);
		} else visit.game.stepDockPhase(dt);
	}
	row(visit, `step ${seconds} s`, placed(visit, TRADE));
};

const docked = (visit: Visit) => {
	request(visit);
	cross(visit);
	step(visit, 12);
	return visit;
};

const SCENARIOS: Record<string, () => string[]> = {
	"a whole visit, watched": () => {
		const visit = docked(near());
		step(visit, GRANT_WINDOW_S, 100);
		request(visit);
		row(visit, "launch", visit.game.launch());
		step(visit, 14);
		return visit.log;
	},
	"a whole visit, skipped both ways": () => {
		const visit = near();
		row(visit, "skip in flight", visit.game.skipDockTraversal());
		request(visit);
		cross(visit);
		row(visit, "skip", visit.game.skipDockTraversal());
		step(visit, 1);
		row(visit, "skip while docked", visit.game.skipDockTraversal());
		row(visit, "launch", visit.game.launch());
		step(visit, 1);
		row(visit, "skip", visit.game.skipDockTraversal());
		step(visit, 2);
		return visit.log;
	},
	"a launch the lane holds, retried, cancelled and flown": () => {
		const visit = docked(near());
		visit.script.lane = "carrier-in-lane";
		row(visit, "launch", visit.game.launch());
		row(visit, "wait", visit.game.launchHoldWaitS(TRADE));
		step(visit, 2);
		visit.game.cancelLaunch();
		row(visit, "cancel");
		visit.game.cancelLaunch();
		row(visit, "wait", visit.game.launchHoldWaitS(TRADE));
		row(visit, "launch", visit.game.launch());
		step(visit, 1);
		visit.game.stationCommits.pending = true;
		row(visit, "launch over a pending commit", visit.game.launch());
		visit.game.stationCommits.pending = false;
		visit.script.lane = null;
		step(visit, 1);
		row(visit, "launch while launching", visit.game.launch());
		step(visit, 14);
		return visit.log;
	},
	"a hold that outlives its dock": () => {
		const visit = docked(near());
		visit.script.lane = "carrier-in-lane";
		row(visit, "launch", visit.game.launch());
		visit.game.resetDock();
		row(visit, "reset");
		step(visit, 1);
		return visit.log;
	},
	"a hull that fits, one that moves berth and one that waits": () => {
		const visit = near();
		visit.game.interiors.set(
			TRADE,
			lowInterior(visit.game.interiorOf(TRADE), "starboard-deep"),
		);
		visit.game.receiveHull("miner");
		row(visit, "hull in flight");
		visit.game.flownHull = "courier";
		docked(visit);
		visit.game.receiveHull("patrol");
		row(visit, "hull that moves berth");
		visit.game.receiveHull("courier");
		row(visit, "hull that fits");
		visit.script.taken.set(TRADE, new Set(["starboard-deep"]));
		visit.game.dock = { ...visit.game.dock, berthId: "deck-near" };
		visit.game.dockingStates.set(TRADE, {
			...visit.game.dockingStateOf(TRADE),
			berthId: "deck-near",
		});
		visit.game.receiveHull("explorer");
		row(visit, "hull with no berth");
		step(visit, 1);
		row(visit, "launch", visit.game.launch());
		step(visit, 14);
		return visit.log;
	},
	"a queue, a promotion and a lapse": () => {
		const visit = near();
		const all = visit.game
			.interiorOf(TRADE)
			.berths.map((b: { id: string }) => b.id);
		visit.script.taken.set(TRADE, new Set(all));
		request(visit);
		request(visit);
		step(visit, 1);
		visit.script.taken.set(TRADE, new Set(all.slice(1)));
		step(visit, 1);
		request(visit);
		step(visit, GRANT_WINDOW_S, 100);
		return visit.log;
	},
	"crossings turned back": () => {
		const visit = near();
		cross(visit);
		request(visit);
		step(visit, GRANT_WINDOW_S, 100);
		request(visit);
		visit.script.lane = "traffic-starting";
		cross(visit);
		visit.script.lane = null;
		const { axis } = visit.game.apertureFrameOf(TRADE);
		cross(visit, TRADE, { vRel: scale(axis, -0.4) });
		visit.script.refusedByLaw = true;
		cross(visit);
		request(visit);
		visit.script.closed = true;
		request(visit);
		cross(visit);
		visit.script.refusedByLaw = false;
		visit.script.closed = false;
		request(visit);
		cross(visit);
		return visit.log;
	},
	"an arrival turn, hand-flown and under the computer": () => {
		const visit = near(60);
		request(visit);
		step(visit, 1);
		placeOff(visit, TRADE, 40);
		step(visit, 2);
		visit.game.cancelComputerApproach({ idle: true });
		row(visit, "computer let go inside the director's range");
		placeOff(visit, TRADE, 60);
		visit.game.cancelComputerApproach();
		row(visit, "computer let go outside it");
		visit.game.engageDockingComputer();
		visit.script.lane = "carrier-in-lane";
		const fly = () => {
			const frame = visit.game.apertureFrameOf(TRADE);
			visit.game.stepDockingComputer(
				0.1,
				new Map([[TRADE, { frame, pose: squareCrossing(frame) }]]),
			);
			row(visit, "computer", visit.game.leg.throttle);
		};
		fly();
		visit.game.world.gameTime += 1;
		fly();
		visit.script.lane = null;
		fly();
		placeOff(visit, TRADE, 40);
		step(visit, 1);
		visit.game.targetId = REFINERY;
		placeOff(visit, REFINERY, 40);
		visit.game.requestDockingClearance();
		step(visit, 1);
		visit.game.clearTrafficPresentation();
		row(visit, "the system's traffic is cleared");
		return visit.log;
	},
	"a grant withdrawn by a restore and by the opening": () => {
		const visit = near();
		row(
			visit,
			"restore",
			visit.game.dockByProtocol(TRADE, () => false),
		);
		visit.script.refusedByLaw = true;
		row(
			visit,
			"refused restore",
			visit.game.dockByProtocol(TRADE, () => false),
		);
		visit.script.refusedByLaw = false;
		request(visit);
		visit.game.openingStationId = TRADE;
		visit.game.openingFallback();
		row(visit, "fallback");
		visit.game.openingFallback();
		row(visit, "fallback with no grant");
		return visit.log;
	},
};

if (process.env.SEELITE_WRITE_VISIT_PIN)
	writeFileSync(
		PIN,
		`${JSON.stringify(
			Object.fromEntries(
				Object.entries(SCENARIOS).map(([name, run]) => [name, run()]),
			),
			null,
			"\t",
		)}\n`,
	);

const pinned: Record<string, string[]> = JSON.parse(readFileSync(PIN, "utf8"));

describe("Game applies a station visit's effects in the order it did before the move", () => {
	test("the pin holds exactly these scenarios", () => {
		expect(Object.keys(pinned)).toEqual(Object.keys(SCENARIOS));
	});
	for (const [name, run] of Object.entries(SCENARIOS))
		test(name, () => {
			expect(run()).toEqual(pinned[name]);
		});
});
