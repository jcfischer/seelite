import { describe, expect, test } from "bun:test";
import {
	LAUNCH_CLEAR_HULL_LENGTHS,
	beginArrival,
	beginLaunch,
} from "../src/arrival";
import { berthOf, newDockSession } from "../src/dock-session";
import {
	GRANT_WINDOW_S,
	VICINITY_KM,
	apertureFrame,
	newDockingState,
} from "../src/docking";
import { DIRECTOR_RANGE_KM } from "../src/docking-director";
import { HULL_SPECS } from "../src/hull";
import { STATION_GEOMETRY } from "../src/station";
import { stationInterior } from "../src/station-interior";
import type { LaneRefusal } from "../src/station-traffic";
import { StationVisit, TURN_PATIENCE_S } from "../src/station-visit";
import { scale, v3 } from "../src/vec3";
import { lowInterior } from "./helpers/low-interior";
import { squareCrossing } from "./helpers/square-crossing";

const HERE = "station-trade";
const THERE = "station-refinery";
const FULL_SIZE = stationInterior(
	"trade",
	STATION_GEOMETRY.trade.aperturePlaneKm,
);
const ALL = FULL_SIZE.berths.map((berth) => berth.id);
const TALL = "starboard-deep";
const LOW_BUT_ONE = lowInterior(FULL_SIZE, TALL);
const FRAME = apertureFrame("trade", v3(0, 0, 1), 0, v3(1, 0, 0));
const COURIER = HULL_SPECS.courier.env;
const EXPLORER = HULL_SPECS.explorer.env;
const ADMITTED = { refusedByLaw: false, closed: false };

function station() {
	const world = {
		t: 0,
		rangeKm: { [HERE]: 5, [THERE]: 5 } as Record<string, number>,
		traffic: new Set<string>() as ReadonlySet<string>,
		lane: null as LaneRefusal | null,
		exitBusy: null as string | null,
		interior: FULL_SIZE,
		asked: [] as string[],
	};
	const visit = new StationVisit({
		gameTime: () => world.t,
		flownEnvelope: () => COURIER,
		interiorOf: () => world.interior,
		frameOf: () => FRAME,
		rangeKm: (id) => world.rangeKm[id],
		trafficBerths: () => world.traffic,
		laneRefusal: (id, readyAt, movement) => {
			world.asked.push(`${movement} at ${id} from ${readyAt}`);
			return world.lane;
		},
		exitBusy: (id) => id === world.exitBusy,
	});
	const cross = (overrides = {}, admission = ADMITTED) =>
		visit.cross(HERE, FRAME, squareCrossing(FRAME, overrides), admission);
	const place = (session: typeof visit.dock) => {
		const from = visit.dock;
		visit.dock = session;
		return visit.endTraversal(from);
	};
	const park = () => {
		visit.requestClearance(HERE, ADMITTED);
		cross();
		return place({ ...visit.dock, phase: "docked", law: null });
	};
	return { world, visit, cross, place, park };
}

describe("clearance", () => {
	test("a grant reserves a berth no other ship holds", () => {
		const { world, visit } = station();
		world.traffic = new Set(ALL.slice(1));
		const { prev, next } = visit.requestClearance(HERE, ADMITTED);
		expect(prev).toEqual(newDockingState());
		expect(next).toEqual({
			...newDockingState(),
			clearance: { kind: "granted", expiresAtS: GRANT_WINDOW_S },
			berthId: ALL[0],
		});
		expect(visit.stateOf(HERE)).toBe(next);
		expect(visit.occupiedAt(HERE)).toEqual(new Set(ALL));
	});

	test("a station keeps the state its first contact made", () => {
		const { world, visit } = station();
		world.traffic = new Set([ALL[2]]);
		expect(visit.occupiedAt(HERE)).toEqual(new Set([ALL[2]]));
		expect(visit.dockingStates.size).toBe(0);
		const state = visit.stateOf(HERE);
		expect(state).toEqual(newDockingState());
		expect(visit.stateOf(HERE)).toBe(state);
	});

	test("a flying session is at no station, whatever id it carries", () => {
		const { visit } = station();
		visit.dock = { ...newDockSession(), stationId: HERE };
		expect(visit.requestClearance(HERE, ADMITTED).next.clearance.kind).toBe(
			"granted",
		);
	});

	test("no station answers beyond its vicinity", () => {
		const { world, visit } = station();
		world.rangeKm[HERE] = VICINITY_KM + 1;
		const { prev, next } = visit.requestClearance(HERE, ADMITTED);
		expect(next).toBe(prev);
	});

	test("the law and a closed station are asked per request, never latched (#366, #491)", () => {
		const { visit } = station();
		const reason = (admission: typeof ADMITTED) =>
			visit.requestClearance(HERE, admission).next.clearance;
		expect(reason({ refusedByLaw: true, closed: false })).toEqual({
			kind: "denied",
			reason: "hostile",
		});
		expect(reason({ refusedByLaw: true, closed: true })).toEqual({
			kind: "denied",
			reason: "closed",
		});
		expect(reason(ADMITTED).kind).toBe("granted");
	});

	test("a step names the station whose queue ended, once", () => {
		const { world, visit } = station();
		world.traffic = new Set(ALL);
		visit.requestClearance(HERE, ADMITTED);
		expect(visit.stepClearance()).toEqual([]);
		world.traffic = new Set(ALL.slice(1));
		expect(visit.stepClearance()).toEqual([HERE]);
		expect(visit.stateOf(HERE).berthId).toBe(ALL[0]);
		expect(visit.stepClearance()).toEqual([]);
	});

	test("a grant lapses in flight and takes its berth with it; a docked ship keeps the berth", () => {
		const flying = station();
		flying.visit.requestClearance(HERE, ADMITTED);
		flying.world.t = GRANT_WINDOW_S;
		flying.visit.stepClearance();
		expect(flying.visit.stateOf(HERE)).toEqual(newDockingState());

		const parked = station();
		parked.park();
		parked.world.t = GRANT_WINDOW_S;
		parked.visit.stepClearance();
		expect(parked.visit.stateOf(HERE).clearance.kind).toBe("none");
		expect(parked.visit.stateOf(HERE).berthId).toBe(ALL[0]);
	});

	test("a session at one station does not keep a lapsed grant at another", () => {
		const { world, visit, park } = station();
		park();
		visit.dockingStates.set(THERE, {
			...newDockingState(),
			clearance: { kind: "granted", expiresAtS: 10 },
			berthId: ALL[1],
		});
		world.t = 10;
		visit.stepClearance();
		expect(visit.stateOf(THERE).berthId).toBeNull();
	});

	test("a withdrawn grant frees its berth, and a refusal is not a grant", () => {
		const { visit } = station();
		visit.requestClearance(HERE, ADMITTED);
		visit.withdrawGrant(HERE);
		expect(visit.stateOf(HERE)).toEqual(newDockingState());
		const { next } = visit.requestClearance(HERE, {
			refusedByLaw: true,
			closed: false,
		});
		visit.withdrawGrant(HERE);
		expect(visit.stateOf(HERE)).toBe(next);
	});
});

describe("the arrival turn (#521)", () => {
	const turns = (visit: StationVisit) => Object.fromEntries(visit.laneRequests);

	const HELD = { movement: "arrival", priority: true } as const;

	test("a pilot holds one from the grant, at any range, and leaving the director's range keeps it (#1672)", () => {
		const { world, visit } = station();
		world.rangeKm[HERE] = VICINITY_KM;
		world.t = 3;
		visit.requestClearance(HERE, ADMITTED);
		expect(turns(visit)).toEqual({ [HERE]: { readyAt: 3, ...HELD } });
		for (const km of [DIRECTOR_RANGE_KM - 1, DIRECTOR_RANGE_KM + 1, 5]) {
			world.t += 60;
			world.rangeKm[HERE] = km;
			visit.stepArrivalTurns();
			expect(turns(visit)).toEqual({ [HERE]: { readyAt: 3, ...HELD } });
		}
		expect(visit.hasPriority(HERE, "arrival")).toBe(true);
		expect(visit.hasPriority(HERE, "launch")).toBe(false);
		expect(visit.hasPriority(THERE, "arrival")).toBe(false);
		expect(visit.arrivalReadyAt(HERE)).toBe(3);
		expect(visit.arrivalReadyAt(THERE)).toBe(world.t);
	});

	test("a pilot who stops closing lets carriers ahead, and closing again takes the same place back", () => {
		const { world, visit } = station();
		world.rangeKm[HERE] = 1_000;
		visit.requestClearance(HERE, ADMITTED);
		const at = (t: number, km: number) => {
			world.t = t;
			world.rangeKm[HERE] = km;
			visit.stepArrivalTurns();
			return visit.laneRequests.get(HERE) ?? null;
		};
		expect(at(TURN_PATIENCE_S, 801)).toEqual({ readyAt: 0, ...HELD });
		expect(at(TURN_PATIENCE_S + 1, 801)).toBeNull();
		expect(visit.arrivalReadyAt(HERE)).toBe(0);
		expect(at(TURN_PATIENCE_S + 2, 800)).toEqual({ readyAt: 0, ...HELD });
		expect(at(TURN_PATIENCE_S + 100, 900)).toEqual({ readyAt: 0, ...HELD });
		expect(at(2 * TURN_PATIENCE_S + 2, 721)).toEqual({ readyAt: 0, ...HELD });
		expect(at(2 * TURN_PATIENCE_S + 3, 721)).toBeNull();
		expect(at(2 * TURN_PATIENCE_S + 4, 720)).toEqual({ readyAt: 0, ...HELD });
	});

	test("the computer at the gate and a crossing turned back both count as closing", () => {
		const { world, visit, cross } = station();
		visit.requestClearance(HERE, ADMITTED);
		world.lane = "carrier-in-lane";
		for (const attempt of [() => visit.queueForLane(HERE), () => cross()]) {
			world.t += TURN_PATIENCE_S + 1;
			visit.stepArrivalTurns();
			expect(visit.hasPriority(HERE, "arrival")).toBe(false);
			attempt();
			visit.stepArrivalTurns();
			expect(visit.hasPriority(HERE, "arrival")).toBe(true);
			expect(visit.arrivalReadyAt(HERE)).toBe(0);
		}
	});

	test("the computer at the gate has its priority back in the same step it asks for the lane", () => {
		const { world, visit } = station();
		visit.requestClearance(HERE, ADMITTED);
		world.t = TURN_PATIENCE_S + 1;
		visit.stepArrivalTurns();
		expect(visit.hasPriority(HERE, "arrival")).toBe(false);
		visit.queueForLane(HERE);
		expect(visit.hasPriority(HERE, "arrival")).toBe(true);
	});

	test("the computer letting go keeps the turn while the grant lives", () => {
		const { visit } = station();
		visit.requestClearance(HERE, ADMITTED);
		visit.stepArrivalTurns();
		visit.dropArrivalTurns();
		expect(visit.laneRequests.has(HERE)).toBe(true);
		visit.withdrawGrant(HERE);
		visit.dropArrivalTurns();
		expect(visit.laneRequests.has(HERE)).toBe(false);
	});

	test("a cleared lane keeps no place", () => {
		const { world, visit } = station();
		visit.requestClearance(HERE, ADMITTED);
		visit.clearLane();
		world.t = 50;
		expect(visit.arrivalReadyAt(HERE)).toBe(50);
	});

	test("a lapsed grant gives the turn up", () => {
		const { world, visit } = station();
		visit.requestClearance(HERE, ADMITTED);
		visit.stepArrivalTurns();
		world.t = GRANT_WINDOW_S;
		visit.stepClearance();
		visit.stepArrivalTurns();
		expect(turns(visit)).toEqual({});
	});

	test("a ship in its dock session holds none, though its grant is live", () => {
		const { visit, park } = station();
		park();
		visit.stepArrivalTurns();
		expect(turns(visit)).toEqual({});
	});

	test("the computer waits on the turn it first asked for", () => {
		const { world, visit } = station();
		world.lane = "carrier-in-lane";
		expect(visit.queueForLane(HERE)).toBe(true);
		world.t = 5;
		expect(visit.queueForLane(HERE)).toBe(true);
		world.lane = null;
		expect(visit.queueForLane(HERE)).toBe(false);
		expect(world.asked).toEqual([
			`arrival at ${HERE} from 0`,
			`arrival at ${HERE} from 0`,
			`arrival at ${HERE} from 0`,
		]);
	});

	test("the lane is won when Traffic refuses neither the movement nor its turn", () => {
		const { world, visit } = station();
		expect(visit.winsLane(HERE, 4, "launch")).toBe(true);
		world.lane = "carrier-queued-ahead";
		expect(visit.winsLane(HERE, 4, "arrival")).toBe(false);
		expect(world.asked).toEqual([
			`launch at ${HERE} from 4`,
			`arrival at ${HERE} from 4`,
		]);
	});

	test("a launch request is never an arrival turn", () => {
		const { world, visit } = station();
		visit.laneRequests.set(HERE, { readyAt: 1, movement: "launch" });
		world.t = 4;
		expect(visit.arrivalReadyAt(HERE)).toBe(4);
		visit.dropArrivalTurns();
		expect(visit.laneRequests.has(HERE)).toBe(true);
		expect(visit.hasPriority(HERE, "launch")).toBe(false);
		visit.requestClearance(HERE, ADMITTED);
		expect(turns(visit)).toEqual({
			[HERE]: { readyAt: 1, movement: "launch" },
		});
	});
});

describe("the crossing", () => {
	test("a dock spends the turn and enters the reserved berth", () => {
		const { world, visit, cross } = station();
		visit.requestClearance(HERE, ADMITTED);
		visit.stepArrivalTurns();
		world.t = 7;
		expect(cross().docked).toBe(true);
		expect(world.asked).toEqual([`arrival at ${HERE} from 0`]);
		expect(visit.laneRequests.size).toBe(0);
		const { rel, nose, up } = squareCrossing(FRAME);
		expect(visit.dock).toEqual({
			phase: "arriving",
			stationId: HERE,
			berthId: ALL[0],
			law: beginArrival(FRAME, FULL_SIZE, berthOf(FULL_SIZE, ALL[0]), rel, 7, {
				nose,
				up,
			}),
		});
	});

	test("a dock leaves a launch request for the hold that owns it", () => {
		const { visit, cross } = station();
		visit.requestClearance(HERE, ADMITTED);
		visit.laneRequests.set(HERE, { readyAt: 1, movement: "launch" });
		expect(cross().docked).toBe(true);
		expect(visit.laneRequests.has(HERE)).toBe(true);
	});

	test("a ship turned back keeps its grant, its turn and its flight", () => {
		const { world, visit, cross } = station();
		const { next } = visit.requestClearance(HERE, ADMITTED);
		visit.stepArrivalTurns();
		world.lane = "carrier-in-lane";
		expect(cross()).toMatchObject({ docked: false, laneBlocked: true });
		world.lane = null;
		expect(cross({ vRel: scale(FRAME.axis, -0.4) }).docked).toBe(false);
		expect(visit.stateOf(HERE)).toEqual(next);
		expect(visit.arrivalReadyAt(HERE)).toBe(0);
		expect(visit.laneRequests.has(HERE)).toBe(true);
		expect(visit.dock).toEqual(newDockSession());
	});

	test("a barge turns the station hostile; a pilot refused by law after clearance did not barge", () => {
		const { world, visit, cross } = station();
		visit.requestClearance(HERE, ADMITTED);
		const refused = cross({}, { refusedByLaw: true, closed: false });
		expect(refused).toMatchObject({ docked: false, barged: false });
		expect(visit.stateOf(HERE).hostile).toBe(false);
		visit.withdrawGrant(HERE);
		visit.dropArrivalTurns();
		expect(cross()).toMatchObject({ docked: false, barged: true });
		expect(visit.stateOf(HERE).hostile).toBe(true);
		world.t = 5;
		expect(visit.arrivalReadyAt(HERE)).toBe(5);
	});

	test("a dock with no berth reserved is refused out loud", () => {
		const { visit, cross } = station();
		visit.dockingStates.set(HERE, {
			...newDockingState(),
			clearance: { kind: "granted", expiresAtS: 10 },
		});
		expect(() => cross()).toThrow("no berth reserved");
	});
});

describe("the launch", () => {
	test("only a docked ship launches", () => {
		const { world, visit, cross } = station();
		expect(visit.launch()).toBeNull();
		visit.requestClearance(HERE, ADMITTED);
		cross();
		expect(visit.launch()).toBeNull();
		expect(world.asked).toEqual([`arrival at ${HERE} from 0`]);
	});

	test("a session with no berth has nothing to launch from", () => {
		const { visit, park } = station();
		park();
		visit.dock = { ...visit.dock, berthId: null };
		expect(visit.launch()).toBeNull();
		expect(visit.dock.phase).toBe("docked");
	});

	test("a clear lane launches from the berth, clear of the plane by two hull lengths (#408)", () => {
		const { world, visit, park } = station();
		park();
		world.t = 20;
		expect(visit.launch()).toEqual({
			kind: "launched",
			stationId: HERE,
			readyAt: 20,
		});
		expect(visit.dock).toEqual({
			phase: "launching",
			stationId: HERE,
			berthId: ALL[0],
			law: beginLaunch(
				FRAME,
				FULL_SIZE,
				berthOf(FULL_SIZE, ALL[0]),
				20,
				LAUNCH_CLEAR_HULL_LENGTHS * COURIER.lengthKm,
			),
		});
		expect(visit.laneRequests.size).toBe(0);
	});

	test("a held launch retries with its first turn and launches from it (#314)", () => {
		const { world, visit, park } = station();
		park();
		world.lane = "carrier-queued-ahead";
		expect(visit.launch()).toEqual({ kind: "held" });
		expect(visit.launchHold).toEqual({
			stationId: HERE,
			refusal: "carrier-queued-ahead",
		});
		world.t = 6;
		world.lane = null;
		expect(visit.retryHeldLaunch()).toBe(true);
		expect(visit.launch()).toMatchObject({ kind: "launched", readyAt: 0 });
		expect(visit.launchHold).toBeNull();
		expect(visit.retryHeldLaunch()).toBe(false);
	});

	test("a cancelled hold takes its request with it", () => {
		const { world, visit, park } = station();
		park();
		visit.cancelLaunch();
		world.lane = "carrier-in-lane";
		visit.launch();
		visit.cancelLaunch();
		expect(visit.launchHold).toBeNull();
		expect(visit.laneRequests.size).toBe(0);
		world.t = 8;
		visit.launch();
		expect(world.asked.at(-1)).toBe(`launch at ${HERE} from 8`);
	});

	test("a hold that outlived its dock ends instead of starving Traffic (#314)", () => {
		const { world, visit, park } = station();
		park();
		world.lane = "carrier-in-lane";
		visit.launch();
		visit.dock = newDockSession();
		expect(visit.retryHeldLaunch()).toBe(false);
		expect(visit.launchHold).toBeNull();
		expect(visit.laneRequests.size).toBe(0);
	});

	test("leaving the system's traffic drops every turn and the hold", () => {
		const { world, visit, park } = station();
		park();
		world.lane = "carrier-in-lane";
		visit.launch();
		visit.laneRequests.set(THERE, { readyAt: 0, movement: "arrival" });
		visit.clearLane();
		expect(visit.laneRequests.size).toBe(0);
		expect(visit.launchHold).toBeNull();
	});
});

describe("the traversal", () => {
	test("a skip completes the law and leaves the phase to the next step", () => {
		const { world, visit, cross } = station();
		expect(visit.skip()).toBeNull();
		visit.requestClearance(HERE, ADMITTED);
		cross();
		world.t = 1;
		expect(visit.skip()).toBe(HERE);
		expect(visit.dock.phase).toBe("arriving");
		const { law } = visit.dock;
		expect((law?.startedAtS ?? 0) + (law?.durationS ?? 0)).toBeCloseTo(1);

		const launched = station();
		launched.park();
		expect(launched.visit.skip()).toBeNull();
		launched.visit.launch();
		expect(launched.visit.skip()).toBe(HERE);
		expect(launched.visit.dock.phase).toBe("launching");
	});

	test("a launch skipped behind a ship still at the release skips once it has gone (#1673)", () => {
		const { world, visit, park } = station();
		expect(visit.skipHeld).toBe(false);
		park();
		visit.launch();
		const { law } = visit.dock;
		world.exitBusy = HERE;
		expect(visit.skipHeld).toBe(false);
		expect(visit.skip()).toBeNull();
		expect(visit.dock.law).toBe(law);
		expect(visit.skipHeld).toBe(true);
		world.t = 2;
		world.exitBusy = THERE;
		expect(visit.skip()).toBe(HERE);
		expect(visit.dock.law?.startedAtS).toBeCloseTo(2 - (law?.durationS ?? 0));
		expect(visit.skipHeld).toBe(false);
	});

	test("a held skip ends with its launch, and an arrival's never waits (#1673)", () => {
		const { world, visit, cross, park } = station();
		park();
		visit.launch();
		world.exitBusy = HERE;
		visit.skip();
		visit.dock = newDockSession();
		expect(visit.skipHeld).toBe(false);
		visit.requestClearance(HERE, ADMITTED);
		cross();
		expect(visit.skipHeld).toBe(false);
		expect(visit.skip()).toBe(HERE);
	});

	test("it ends once: parked on arrival, departed on launch, with the berth released only then", () => {
		const { visit, place, park } = station();
		expect(park()).toEqual({ kind: "parked", stationId: HERE });
		expect(place(visit.dock)).toBeNull();
		visit.launch();
		expect(place(visit.dock)).toBeNull();
		expect(visit.stateOf(HERE).berthId).toBe(ALL[0]);
		expect(place(newDockSession())).toEqual({
			kind: "departed",
			stationId: HERE,
			hull: null,
		});
		expect(visit.stateOf(HERE)).toEqual(newDockingState());
		expect(place(newDockSession())).toBeNull();
	});
});

describe("a session put down without flying it", () => {
	test("is not a departure, and keeps the berth", () => {
		const { visit, place, park } = station();
		park();
		expect(place(newDockSession())).toBeNull();
		expect(visit.stateOf(HERE).berthId).toBe(ALL[0]);
	});

	test("ends nowhere when it names no station", () => {
		const { visit, place } = station();
		visit.dock = { ...newDockSession(), phase: "launching" };
		expect(place(newDockSession())).toBeNull();
	});
});

describe("a visit whose station states were cleared under it", () => {
	test("departs and takes a hull without making one", () => {
		const { world, visit, place, park } = station();
		park();
		world.interior = LOW_BUT_ONE;
		visit.dockingStates.clear();
		expect(visit.receiveHull("explorer", EXPLORER)).toBe("flown");
		expect(visit.dock.berthId).toBe(TALL);
		visit.launch();
		expect(place(newDockSession())?.kind).toBe("departed");
		expect(visit.dockingStates.size).toBe(0);
	});
});

describe("a hull bought here (#556)", () => {
	const lowStation = () => {
		const at = station();
		at.world.interior = LOW_BUT_ONE;
		return at;
	};

	test("is flown at once in flight, and where it fits the berth it was bought in", () => {
		const { visit, park } = lowStation();
		expect(visit.receiveHull("explorer", EXPLORER)).toBe("flown");
		park();
		expect(visit.receiveHull("courier", COURIER)).toBe("flown");
		expect(visit.dock.berthId).toBe(ALL[0]);
	});

	test("is flown on the rails without leaving the reserved berth", () => {
		const { visit, cross } = lowStation();
		visit.requestClearance(HERE, ADMITTED);
		cross();
		expect(visit.receiveHull("explorer", EXPLORER)).toBe("flown");
		expect(visit.dock).toMatchObject({ phase: "arriving", berthId: ALL[0] });
	});

	test("moves the ship and its reservation together to a berth that fits", () => {
		const { visit, park } = lowStation();
		park();
		expect(visit.receiveHull("explorer", EXPLORER)).toBe("flown");
		expect(visit.dock).toMatchObject({ phase: "docked", berthId: TALL });
		expect(visit.stateOf(HERE).berthId).toBe(TALL);
	});

	test("waits when no free berth fits, and takes over at the outward crossing", () => {
		const { world, visit, place, park } = lowStation();
		park();
		world.traffic = new Set([TALL]);
		expect(visit.receiveHull("explorer", EXPLORER)).toBe("waiting");
		expect(visit.hullOnLaunch).toBe("explorer");
		expect(visit.dock.berthId).toBe(ALL[0]);
		visit.launch();
		expect(place(newDockSession())).toEqual({
			kind: "departed",
			stationId: HERE,
			hull: "explorer",
		});
		expect(visit.hullOnLaunch).toBeNull();
	});

	test("replaces a hull still waiting", () => {
		const { world, visit, park } = lowStation();
		park();
		world.traffic = new Set([TALL]);
		visit.receiveHull("explorer", EXPLORER);
		expect(visit.receiveHull("courier", COURIER)).toBe("flown");
		expect(visit.hullOnLaunch).toBeNull();
	});
});
