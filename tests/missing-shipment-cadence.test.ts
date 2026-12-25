import { describe, expect, test } from "bun:test";
import { generateGalaxy } from "../src/galaxy";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import { selectMissingShipment } from "../src/missing-shipment";
import {
	drawShipmentCadence,
	SHIPMENT_JUMPS_MAX,
	SHIPMENT_JUMPS_MIN,
	SHIPMENT_PENDING_LIMIT,
} from "../src/missing-shipment-cadence";
import { memoryIncidentId } from "../src/missing-shipment-rows";
import {
	parseFreedShortages,
	parseShipmentCadence,
} from "../src/missing-shipment-state";
import { missingShipmentThread } from "../src/missing-shipment-thread";
import { generateContents } from "../src/system";
import {
	advanceTo,
	armMissingShipment,
	countShipmentJump,
	departShipmentSystem,
	recordShipmentDeparture,
	identifyMissingShipment,
	newWorld,
	parseWorld,
	recordShipmentClue,
	reserveMissingShipment,
	serializeWorld,
	shipmentSearch,
	shortageDueAtS,
	type WorldState,
} from "../src/world-state";
import { gameMethods } from "./lib/game-methods";
import { newCommander } from "../src/station-commerce";
import { PLAYER_BASELINE_HULL } from "../src/hull";
import { emptyRequests } from "../src/requests";
import { emptyLadderRecord, emptyPending } from "../src/ladder";
import { applyHoldEvent } from "../src/holdings";

const SEED = 47;
const galaxy = generateGalaxy(SEED, 0);
const systemOf = (index: number) => {
	const record = galaxy.systems[index];
	const actors = buildHaulerPlans(galaxy, index, (i) =>
		generateContents(galaxy.systems[i]),
	).map((p) => p.actor);
	return { record, actors };
};
const here = systemOf(2);
const there = systemOf(8);

const arrive = (world: WorldState, system = here) =>
	reserveMissingShipment(world, system.record, system.actors);
const rows = (world: WorldState) => world.galaxies[0].missingShipments;
const cadence = (world: WorldState) => world.galaxies[0].shipmentCadence;
const reload = (world: WorldState) =>
	parseWorld(JSON.parse(JSON.stringify(serializeWorld(world))));

const armed = arrive(newWorld(SEED));
const { binding } = rows(armed)[0]!;
const id = memoryIncidentId(rows(armed)[0]!);
const lost = advanceTo(armed, binding.lossAtS + 5);
const hear = (world: WorldState, channel: "report" | "relay" | "sweep") =>
	recordShipmentClue(
		world,
		0,
		id,
		{ channel, source: channel, atS: world.gameTime, heardAtS: world.gameTime },
		world.gameTime,
	);
const depart = (world: WorldState, system = there) =>
	departShipmentSystem(world, 0, system.record.index);
const jumps = (world: WorldState, n: number) => {
	let current = world;
	for (let i = 0; i < n; i++) current = countShipmentJump(current, 0);
	return current;
};

describe("the count", () => {
	test("a galaxy that never had an incident starts one on arrival", () => {
		expect(cadence(armed)).toBeUndefined();
		expect(rows(armed)).toHaveLength(1);
		expect(binding.system).toBe(here.record.index);
	});

	test("first hearing draws 5 to 9 from seed, galaxy and incidents heard", () => {
		const heard = hear(lost, "report");
		expect(cadence(heard)).toEqual(drawShipmentCadence(SEED, 0, 1));
		const drawn = Array.from({ length: 60 }, (_, i) =>
			drawShipmentCadence(SEED, 0, i + 1),
		).map((c) => c.jumpsLeft);
		expect(new Set(drawn)).toEqual(new Set([5, 6, 7, 8, 9]));
		expect([SHIPMENT_JUMPS_MIN, SHIPMENT_JUMPS_MAX]).toEqual([5, 9]);
		const sequence = (seed: number, galaxy: number) =>
			Array.from(
				{ length: 60 },
				(_, i) => drawShipmentCadence(seed, galaxy, i + 1).jumpsLeft,
			);
		expect(sequence(SEED + 1, 0)).not.toEqual(sequence(SEED, 0));
		expect(sequence(SEED, 1)).not.toEqual(sequence(SEED, 0));
	});

	test("an identification with no clue before it is a first hearing", () => {
		const found = identifyMissingShipment(lost, 0, id, lost.gameTime, "visual");
		expect(cadence(found)?.heard).toBe(1);
	});

	test("a second clue about the same incident draws nothing", () => {
		const counted = jumps(hear(lost, "report"), 2);
		expect(cadence(hear(counted, "relay"))).toEqual(cadence(counted)!);
	});

	test("each arrival counts down once, to zero, and a reload keeps it", () => {
		const heard = hear(lost, "report");
		const { jumpsLeft } = cadence(heard)!;
		const once = jumps(heard, 1);
		expect(cadence(once)?.jumpsLeft).toBe(jumpsLeft - 1);
		expect(cadence(reload(once))).toEqual(cadence(once)!);
		expect(cadence(jumps(heard, 20))?.jumpsLeft).toBe(0);
		expect(once.galaxies[1].shipmentCadence).toBeUndefined();
		expect(jumps(newWorld(SEED), 1)).toEqual(newWorld(SEED));
	});

	test("nothing starts until the count is zero, then one does", () => {
		const heard = depart(hear(lost, "report"));
		const { jumpsLeft } = cadence(heard)!;
		const early = jumps(heard, jumpsLeft - 1);
		expect(rows(arrive(early, there))).toHaveLength(1);
		const due = jumps(early, 1);
		expect(rows(arrive(due, there))).toHaveLength(2);
	});

	test("with no suitable voyage it stays due for the next arrival", () => {
		const due = jumps(depart(hear(lost, "report")), 9);
		const none = reserveMissingShipment(due, there.record, []);
		expect(none).toBe(due);
		expect(rows(arrive(none, there))).toHaveLength(2);
	});

	test("three open incidents leave no slot", () => {
		let world = jumps(hear(lost, "report"), 9);
		const open = rows(world)[0]!;
		world.galaxies[0].missingShipments = [30, 31, 32].map((system) => ({
			...open,
			binding: { ...open.binding, system },
		}));
		expect(shipmentSearch(world, there.record, there.actors)).toBeNull();
		world.galaxies[0].missingShipments.pop();
		expect(shipmentSearch(world, there.record, there.actors)).not.toBeNull();
	});
});

describe("leaving the system", () => {
	test("an unheard loss that has not happened never happens", () => {
		const left = depart(armed);
		expect(rows(left)).toEqual([]);
		expect(left.galaxies[0].freedShortages).toBeUndefined();
		const later = advanceTo(left, binding.completedAtS + 3600);
		expect(later.galaxies[0].episodes[binding.key]).toBeUndefined();
		expect(later.galaxies[0].deficits).toEqual({});
	});

	test("an unheard loss keeps the ship destroyed and applies its shortage once", () => {
		const left = depart(lost);
		expect(rows(left)).toEqual([]);
		expect(left.galaxies[0].episodes[binding.key]).toBeDefined();
		expect(left.galaxies[0].freedShortages).toHaveLength(1);
		const due = shortageDueAtS(binding);
		const saved = reload(left);
		expect(saved.galaxies[0].freedShortages).toEqual(
			left.galaxies[0].freedShortages!,
		);
		const applied = advanceTo(saved, due + 1);
		expect(applied.galaxies[0].freedShortages).toEqual([]);
		expect(applied.galaxies[0].deficits).toEqual(
			advanceTo(lost, due + 1).galaxies[0].deficits,
		);
		expect(Object.keys(applied.galaxies[0].deficits)).toHaveLength(1);
		expect(advanceTo(applied, due + 1).galaxies[0].deficits).toEqual(
			applied.galaxies[0].deficits,
		);
		expect(reload(applied).galaxies[0].freedShortages).toBeUndefined();
	});

	test("the next incident is then due at once", () => {
		const world = depart(lost);
		expect(rows(arrive(world, there))).toHaveLength(1);
		const counting = structuredClone(lost);
		counting.galaxies[0].shipmentCadence = { heard: 1, jumpsLeft: 4 };
		expect(cadence(depart(counting))).toEqual({ heard: 1, jumpsLeft: 0 });
	});

	test("an incident in the system the pilot is in is kept", () => {
		expect(depart(lost, here)).toBe(lost);
	});

	test("a heard incident keeps its slot", () => {
		const heard = hear(lost, "relay");
		expect(depart(heard)).toBe(heard);
	});

	test("three pending shortages start nothing new", () => {
		const left = depart(lost);
		const owed = left.galaxies[0].freedShortages![0]!;
		left.galaxies[0].freedShortages = Array(SHIPMENT_PENDING_LIMIT).fill(owed);
		expect(shipmentSearch(left, there.record, there.actors)).toBeNull();
		left.galaxies[0].freedShortages.pop();
		expect(shipmentSearch(left, there.record, there.actors)).not.toBeNull();
	});

	test("a saved freed voyage is checked like a saved incident", () => {
		const left = structuredClone(depart(lost));
		left.galaxies[0].freedShortages![0]!.binding.tonnes += 1;
		expect(() => reload(left)).toThrow("missing shipment");
	});
});

describe("a choice that comes back late", () => {
	const search = shipmentSearch(newWorld(SEED), here.record, here.actors)!;
	const choice = selectMissingShipment(search)!;

	test("arms from the arrival time", () => {
		const world = advanceTo(newWorld(SEED), 3);
		const at = armMissingShipment(world, search, choice);
		expect(rows(at)[0]!.boundAtS).toBe(0);
		expect(() => reload(at)).not.toThrow();
	});

	test("is dropped once its loss time has passed", () => {
		const world = advanceTo(newWorld(SEED), choice.lossAtS);
		expect(armMissingShipment(world, search, choice)).toBe(world);
	});

	test("is dropped when there is none or the system already has one", () => {
		const world = newWorld(SEED);
		expect(armMissingShipment(world, search, null)).toBe(world);
		expect(armMissingShipment(armed, search, choice)).toBe(armed);
	});

	test("comes from a Worker as the same choice", async () => {
		expect(await missingShipmentThread(search).found).toEqual(choice);
	});

	test("is null when the Worker cannot start", async () => {
		const real = globalThis.Worker;
		globalThis.Worker = class {
			constructor() {
				throw new Error("no workers here");
			}
		} as unknown as typeof Worker;
		try {
			expect(await missingShipmentThread(search).found).toBeNull();
		} finally {
			globalThis.Worker = real;
		}
	});
});

describe("a save from before the count", () => {
	test("holding a heard incident draws one", () => {
		const heard = hear(lost, "report");
		delete heard.galaxies[0].shipmentCadence;
		expect(cadence(reload(heard))).toEqual(drawShipmentCadence(SEED, 0, 1));
	});

	test("holding an unheard incident has one due", () => {
		expect(cadence(reload(lost))).toBeUndefined();
	});

	test("refuses a count outside the draw", () => {
		const world = hear(lost, "report");
		world.galaxies[0].shipmentCadence = { heard: 1, jumpsLeft: 10 };
		expect(() => reload(world)).toThrow("incident count");
	});
});

type Choice = ReturnType<typeof selectMissingShipment>;

type Held = {
	closed: boolean;
	answer: (choice?: Choice) => Promise<void>;
};

function game(commerceWorld: WorldState): { subject: any; threads: Held[] } {
	const threads: Held[] = [];
	const subject = Object.assign(
		Object.create(
			gameMethods(["performJump", "arriveShipmentSystem"], {
				recordShipmentDeparture,
				departShipmentSystem,
				shipmentSearch,
				armMissingShipment,
				jumpWorldTo: (world: any, to: unknown) => {
					world.system = { record: to };
				},
				applyHoldEvent,
				abortWitchspace: () => ({}),
				jumpedWitchspace: () => ({}),
				missingShipmentThread: (
					search: Parameters<typeof missingShipmentThread>[0],
				) => {
					let resolve!: (choice: Choice) => void;
					const found = new Promise<Choice>((r) => (resolve = r));
					const thread = {
						closed: false,
						answer: async (choice = selectMissingShipment(search)) => {
							resolve(choice);
							await found;
						},
					};
					threads.push(thread);
					return { found, close: () => (thread.closed = true) };
				},
			}),
		),
		{
			world: { system: { record: there.record }, galaxy },
			commerceWorld,
			trafficActors: [] as unknown[],
			shipmentSelection: null,
			decision: { ok: true, plan: { fuelLeftLy: 1 } },
			jumpDecision() {
				return this.decision;
			},
			worldAtClock() {
				return this.commerceWorld;
			},
			adoptWorld(world: WorldState) {
				this.commerceWorld = world;
			},
			adoptHoldings(outcome: { world: WorldState }) {
				this.commerceWorld = outcome.world;
			},
			holdings: () => ({
				commander: newCommander(PLAYER_BASELINE_HULL),
				requests: emptyRequests(),
				ladders: emptyLadderRecord(),
				ladderPending: emptyPending(),
			}),
			ensureTrafficActors(this: any) {
				this.trafficActors = here.actors;
				this.arriveShipmentSystem();
			},
		},
	);
	for (const name of [
		"rebuildSystem",
		"observeCurrentSystemRelay",
		"clearFlightSession",
		"clearSystemScopedState",
		"updateLocalFrameBody",
		"selectBootTarget",
		"faceTheStar",
		"refreshScannerContacts",
		"beginArrival",
		"setWitchspace",
		"saveDirty",
		"saveFlush",
	])
		subject[name] = () => {};
	return { subject, threads };
}

describe("the arrival path", () => {
	const counting = () => {
		const world = structuredClone(depart(hear(lost, "report")));
		world.galaxies[0].shipmentCadence = { heard: 1, jumpsLeft: 2 };
		return world;
	};

	test("a completed jump counts once and an aborted one does not", () => {
		const { subject } = game(counting());
		subject.decision = { ok: false, refusal: "dry" };
		subject.performJump(here.record);
		expect(cadence(subject.commerceWorld)?.jumpsLeft).toBe(2);
		subject.decision = { ok: true, plan: { fuelLeftLy: 1 } };
		subject.performJump(here.record);
		expect(cadence(subject.commerceWorld)?.jumpsLeft).toBe(1);
	});

	test("arrival does not wait for the choice", async () => {
		const { subject, threads } = game(newWorld(SEED));
		subject.performJump(here.record);
		expect(rows(subject.commerceWorld)).toEqual([]);
		await threads[0]!.answer();
		expect(rows(subject.commerceWorld)).toHaveLength(1);
		expect(subject.shipmentSelection).toBeNull();
	});

	test("a choice still running when the pilot leaves is dropped", async () => {
		const { subject, threads } = game(newWorld(SEED));
		subject.performJump(here.record);
		const choice = selectMissingShipment(
			shipmentSearch(newWorld(SEED), here.record, here.actors)!,
		);
		subject.performJump(there.record);
		expect(threads[0]!.closed).toBe(true);
		await threads[0]!.answer(choice);
		expect(rows(subject.commerceWorld)).toEqual([]);
	});

	test("a Worker that finds nothing starts nothing", async () => {
		const { subject, threads } = game(newWorld(SEED));
		subject.performJump(here.record);
		await threads[0]!.answer(null);
		expect(rows(subject.commerceWorld)).toEqual([]);
	});
});

describe("the edges of the count and the slots", () => {
	test("the draw for a seed is pinned", () => {
		expect(
			[1, 2, 3, 4, 5, 6].map((n) => drawShipmentCadence(47, 0, n).jumpsLeft),
		).toEqual([5, 9, 7, 8, 8, 8]);
	});

	test("counting leaves the world it was given alone", () => {
		const heard = hear(lost, "report");
		const before = cadence(heard)!.jumpsLeft;
		countShipmentJump(heard, 0);
		expect(cadence(heard)!.jumpsLeft).toBe(before);
	});

	test("a finished incident takes no slot and is never freed", () => {
		const world = jumps(hear(lost, "report"), 9);
		const open = rows(world)[0]!;
		const at = (system: number, extra = {}) => ({
			...open,
			observations: [],
			binding: { ...open.binding, system },
			...extra,
		});
		const done = at(30, { resolvedAtS: world.gameTime });
		world.galaxies[0].missingShipments = [at(31), at(32), done];
		expect(shipmentSearch(world, there.record, there.actors)).not.toBeNull();
		world.galaxies[0].missingShipments = [done, open];
		expect(rows(depart(world))).toEqual([done, open]);
		world.galaxies[0].missingShipments = [open, at(31)];
		expect(rows(depart(world))).toEqual([open]);
	});

	test("a destroyed carrier is not searched", () => {
		const world = depart(lost);
		const keys = shipmentSearch(world, here.record, here.actors)!.roster.map(
			(r) => r.actor.key,
		);
		expect(keys).not.toContain(binding.key);
		expect(keys.length).toBeGreaterThan(0);
	});

	test("a choice from the future or for a replaced carrier is dropped", () => {
		const search = shipmentSearch(newWorld(SEED), here.record, here.actors)!;
		const choice = selectMissingShipment(search)!;
		const world = newWorld(SEED);
		expect(
			armMissingShipment(world, { ...search, searchStartAtS: 1 }, choice),
		).toBe(world);
		expect(
			armMissingShipment(world, search, {
				...choice,
				instance: choice.instance + 1,
			}),
		).toBe(world);
	});

	test("each freed shortage waits for its own due time", () => {
		const other = rows(arrive(newWorld(SEED), there))[0]!.binding;
		const [first, second] = [binding, other].sort(
			(x, y) => shortageDueAtS(x) - shortageDueAtS(y),
		);
		const due = shortageDueAtS(first!);
		expect(shortageDueAtS(second!)).toBeGreaterThan(due);
		const world = newWorld(SEED);
		world.galaxies[0].freedShortages = [first!, second!].map((b) => ({
			binding: b,
			boundAtS: 0,
		}));
		const early = advanceTo(world, due - 1);
		expect(early.galaxies[0].freedShortages).toHaveLength(2);
		expect(early.galaxies[0].deficits).toEqual({});
		const onTime = advanceTo(world, due).galaxies[0];
		expect(onTime.freedShortages!.map((o) => o.binding.key)).toEqual([
			second!.key,
		]);
		expect(Object.keys(onTime.deficits)).toHaveLength(1);
	});
});

describe("saved counts and freed voyages are checked", () => {
	const REFUSED = /^missing shipment: inconsistent incident$/;
	const { lossAtS } = binding;
	const freed = (b: Record<string, unknown> = {}, boundAtS = 0) => ({
		binding: { ...binding, ...b },
		boundAtS,
	});
	const parse = (
		raw: unknown,
		now = binding.completedAtS,
		retained: Parameters<typeof parseFreedShortages>[4] = [],
	) => parseFreedShortages(raw, SEED, 0, now, retained);
	const voyages = (count: number) => {
		const search = shipmentSearch(newWorld(SEED), here.record, here.actors)!;
		const found = new Map<string, ReturnType<typeof freed>>();
		for (let atS = 0; found.size < count; atS += 600) {
			const chosen = selectMissingShipment({
				...search,
				searchStartAtS: atS,
			})!;
			const { lossPos: _lossPos, ...other } = chosen;
			found.set(memoryIncidentId({ binding: other }), {
				binding: other,
				boundAtS: atS,
			});
		}
		return [...found.values()];
	};

	test("a valid freed voyage loads, up to the limit", () => {
		expect(parse(undefined)).toEqual([]);
		const distinct = voyages(SHIPMENT_PENDING_LIMIT);
		const now = Math.max(...distinct.map((o) => o.binding.completedAtS));
		expect(parse(distinct, now)).toEqual(distinct);
		for (const raw of [{}, [...distinct, freed()]])
			expect(() => parse(raw, now)).toThrow("not a short list");
	});

	test("a voyage is owed once", () => {
		const refused = /two incidents bound to voyage/;
		expect(() => parse([freed(), freed()])).toThrow(refused);
		expect(() => parse([freed()], binding.completedAtS, rows(armed))).toThrow(
			refused,
		);
		const twice = structuredClone(depart(lost));
		const owed = twice.galaxies[0].freedShortages![0]!;
		twice.galaxies[0].freedShortages = [owed, owed];
		expect(() => reload(twice)).toThrow(refused);
	});

	test("a freed voyage that contradicts itself is refused", () => {
		for (const raw of [
			freed({ galaxy: 1 }),
			freed({ instance: -1 }),
			freed({}, -1),
		])
			expect(() => parse([raw])).toThrow(REFUSED);
		expect(() => parse([freed()], lossAtS - 1)).toThrow(REFUSED);
	});

	test("a count needs a whole number of incidents heard, at least one", () => {
		for (const heard of [0, 1.5])
			expect(() =>
				parseShipmentCadence({ heard, jumpsLeft: 0 }, [], SEED, 0),
			).toThrow("incident count");
		expect(
			parseShipmentCadence({ heard: 1, jumpsLeft: 0 }, [], SEED, 0),
		).toEqual({ heard: 1, jumpsLeft: 0 });
	});
});
