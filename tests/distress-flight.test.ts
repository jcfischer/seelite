import { describe, expect, test } from "bun:test";
import { CommsControl } from "../src/comms-control";
import type { Presence } from "../src/conversation";
import { BEACON_REPEAT_S } from "../src/distress-call";
import { lostFreighterId } from "../src/missing-shipment-wreck";
import { DISTRESS_LINES } from "../src/pilot-lines";
import { parseWorld, serializeWorld } from "../src/world-state";
import { attackedGame, DT, record } from "./lib/attack-game";
import { quietCommsHost } from "./lib/quiet-comms-host";

/** https://github.com/jcfischer/seelite/issues/1451 */
const beacon = lostFreighterId(record.index);
const logged = (text: string) => `${DISTRESS_LINES.name}: ${text}`;

async function flight(state: Record<string, unknown> = {}) {
	const played: string[] = [];
	const flown = await attackedGame({
		entries: [
			"stepDistress",
			"commsPresence",
			"hailTarget",
			"reachParty",
			"radioOpen",
			"lostWreck",
		],
		state: {
			flownHull: "courier",
			radioFitted: true,
			deckSettled: true,
			distressHeardAtS: Number.NEGATIVE_INFINITY,
			hails: [],
			raiderContact: { id: "raider" },
			tenderContact: { id: "tender" },
			trafficRoutes: [],
			radioOnScreen: () => true,
			legalStatus: () => flown.game.commerceWorld.galaxies[0].legalStatus,
			play: ({ kind }: { kind: string }) => played.push(kind),
			consoleNotify: () => played.push("message"),
			bodyFor: (id: string) => ({
				id,
				kind: "beacon",
				name: "Distress beacon",
				pos: flown.game.lostWreck()?.pose.pos ?? flown.game.world.ship.pos,
			}),
			...state,
		},
	});
	const { game } = flown;
	game.comms = new CommsControl(
		quietCommsHost({
			gameTime: () => game.world.gameTime,
			fitted: () => game.radioFitted,
			inFlight: () => game.radioOpen(),
			who: (id): Presence => game.commsPresence(id),
			targetId: () => game.targetId,
			target: () => (game.targetId ? game.hailTarget(game.targetId) : null),
			reach: (id) => game.reachParty(id),
			tone: (sound) =>
				sound === "distress" ? game.soundDistress() : game.consoleNotify(),
		}),
	);
	const log = () =>
		game.hails.map((h: { line: { text: string } }) => h.line.text);
	const steps = (seconds: number) => {
		for (let s = 0; s < seconds; s += 0.5) {
			game.world.gameTime += 0.5;
			game.comms.step(0.5);
			game.stepDistress();
		}
	};
	return { ...flown, played, log, steps };
}

describe("a freighter under attack", () => {
	test("calls the Courier once, and not again from a save", async () => {
		const { game, played, log, row, steps } = await flight();
		steps(1);
		expect(game.comms.screen()).toMatchObject({
			state: "call",
			name: DISTRESS_LINES.name,
		});
		expect(played).toEqual(["distress"]);
		expect(log()).toEqual([logged(DISTRESS_LINES.mayday)]);
		expect(row().attack!.called).toBe(true);
		steps(60);
		expect(game.comms.missedCalls).toHaveLength(1);
		game.commerceWorld = parseWorld(
			JSON.parse(JSON.stringify(serializeWorld(game.commerceWorld))),
		);
		steps(5);
		expect(log()).toHaveLength(1);
		expect(played).toEqual(["distress"]);
	});

	test("waits for the deck in another ship that has one", async () => {
		const { game, row, steps } = await flight({
			flownHull: "freighter",
			deckSettled: false,
		});
		steps(1);
		expect(row().attack!.called).toBeUndefined();
		game.deckSettled = true;
		steps(1);
		expect(row().attack!.called).toBe(true);
	});

	test("is read on the glass in a ship with no deck", async () => {
		const { game, played, steps } = await flight({
			flownHull: "miner",
			radioFitted: false,
		});
		steps(1);
		expect(game.comms.screen()).toBeNull();
		expect(game.comms.shipNote).toBe(logged(DISTRESS_LINES.mayday));
		expect(played).toEqual(["distress"]);
	});

	test.each<[string, Record<string, unknown>]>([
		["docked", { dock: { phase: "docked" } }],
		["dead", { dead: true }],
		["in the opening", { openingActive: true }],
		["in witchspace", { witchspace: { kind: "ride" } }],
		["waiting for the deck", { deckSettled: false }],
	])("waits to call a pilot who is %s", async (_, blocked) => {
		const { game, row, steps } = await flight();
		const open = Object.fromEntries(
			Object.keys(blocked).map((key) => [key, game[key]]),
		);
		Object.assign(game, blocked);
		steps(1);
		expect(row().attack!.called).toBeUndefined();
		Object.assign(game, open);
		steps(1);
		expect(row().attack!.called).toBe(true);
	});

	test("does not call the pilot who shot at it", async () => {
		const { game, row, victim, steps } = await flight();
		victim().struckOnce = true;
		steps(1);
		expect(row().attack!.called).toBeUndefined();
		expect(game.hails).toEqual([]);
	});

	test("thanks the pilot once its attacker is gone", async () => {
		const { game, hitRaider, log, steps } = await flight();
		steps(1);
		game.comms.choose("answer");
		steps(20);
		game.leg.encounter.raider.condition = {
			...game.leg.encounter.raider.condition,
			fore: 0,
			aft: 0,
			hull: 0.1,
		};
		hitRaider();
		expect(log()).toEqual([
			logged(DISTRESS_LINES.mayday),
			logged(DISTRESS_LINES.safe),
		]);
		steps(1);
		expect(game.comms.screen()).toMatchObject({
			state: "talk",
			line: { text: DISTRESS_LINES.safe },
		});
	});

	test("does not thank a pilot who also shot at it", async () => {
		const { game, hitRaider, log, victim, steps } = await flight();
		steps(1);
		victim().struckOnce = true;
		game.leg.encounter.raider.condition = {
			...game.leg.encounter.raider.condition,
			fore: 0,
			aft: 0,
			hull: 0.1,
		};
		hitRaider();
		expect(log()).toEqual([logged(DISTRESS_LINES.mayday)]);
	});
});

describe("its beacon", () => {
	const listed = async () => {
		const flown = await flight();
		const { game } = flown;
		game.leaveAttack();
		game.wreckContacts.set(beacon, { kind: "beacon" });
		flown.steps(1);
		flown.played.length = 0;
		return flown;
	};

	test("sounds again and again while it is the target", async () => {
		const { game, played, steps } = await listed();
		steps(BEACON_REPEAT_S * 2);
		expect(played).toEqual([]);
		game.targetId = beacon;
		steps(DT);
		expect(played).toEqual(["distress"]);
		steps(BEACON_REPEAT_S * 2);
		expect(played).toEqual(["distress", "distress", "distress"]);
		game.wreckContacts.set(beacon, { kind: "wreck" });
		steps(BEACON_REPEAT_S * 2);
		expect(played).toHaveLength(3);
	});

	test("can be hailed, and the crew answers", async () => {
		const { game, steps } = await listed();
		game.comms.choose("ignore");
		game.targetId = beacon;
		const { pos } = game.lostWreck().pose;
		game.world.ship.pos = { ...pos, x: pos.x + 5e5 };
		game.comms.talk();
		steps(1);
		expect(game.comms.screen()).toMatchObject({
			state: "talk",
			distance: "beyond scanner range",
			line: { text: DISTRESS_LINES.mayday },
		});
	});
});
