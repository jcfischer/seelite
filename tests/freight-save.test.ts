import { describe, expect, test } from "bun:test";
import { carrierKey } from "../src/carrier-key";
import {
	FREIGHT_LOAD_LIMIT,
	type FreightEvent,
	freightLoadId,
} from "../src/freight-state";
import { fnv1a } from "../src/rng";
import {
	newCommanderRecord,
	parseSave,
	type SaveEnvelope,
	serializeSave,
} from "../src/save-envelope";
import {
	memorySaveBackend,
	memorySlotLocks,
	SaveStore,
} from "../src/save-store";
import {
	advanceTo,
	commitFreight,
	freightStock,
	type IndustryPolicy,
	newWorld,
	parseWorld,
	serializeWorld,
	visit,
	type WorldState,
} from "../src/world-state";

const SEED = 0x5ee11e;
const ON: IndustryPolicy = { freight: true, manufacture: true };
const FROM = carrierKey(3, "station-trade");
const TO = carrierKey(7, "station-refinery");
const OTHER = carrierKey(9, "station-trade");
const CARRIER = carrierKey(3, "hauler-0");
const CAUSE = {
	causeKind: "pirate",
	actorId: "raider",
	playerRole: "none",
} as const;

const LEG = {
	carrier: CARRIER,
	instance: 0,
	voyage: 4,
	direction: "outbound",
} as const;
const ID = freightLoadId(LEG);

const at = (world: WorldState, gameTime: number) => advanceTo(world, gameTime);

const loadEvent = (
	now: number,
	patch: Record<string, unknown> = {},
	available: Record<string, number> = { Food: 40, Gold: 9 },
): FreightEvent => ({
	kind: "load",
	load: {
		...LEG,
		from: FROM,
		to: TO,
		owner: FROM,
		departedAtS: now,
		arrivalAtS: now + 600,
		lines: [
			{ good: "Gold", units: 2, unit: "kg" },
			{ good: "Food", units: 12, unit: "t" },
		],
		...patch,
	},
	available,
});

const apply = (world: WorldState, event: FreightEvent, policy = ON) => {
	const out = commitFreight(world, 0, policy, event);
	expect(out.refused).toBeUndefined();
	return out.world;
};
const refusal = (world: WorldState, event: FreightEvent, policy = ON) => {
	const out = commitFreight(world, 0, policy, event);
	expect(out.world).toBe(world);
	return out.refused;
};

const loaded = (now = 100) => apply(at(newWorld(SEED), now), loadEvent(now));

const stock = (world: WorldState, station = TO, good = "Food") =>
	freightStock(world, 0, station, good, 20);

const freight = (world: WorldState) => world.galaxies[0].freight!;

const envelope = (world: WorldState): SaveEnvelope => ({
	world,
	commander: newCommanderRecord("courier"),
});
const wire = (world: WorldState) =>
	JSON.stringify(serializeSave(envelope(world)));
const reload = (world: WorldState) => parseSave(JSON.parse(wire(world))).world;

const rehashedEdit = (world: WorldState, edit: (state: any) => void) => {
	const body = JSON.parse(JSON.stringify(serializeWorld(world)));
	delete body.integrity;
	edit(body.galaxies[0].freight);
	return { ...body, integrity: fnv1a(JSON.stringify(body)) };
};

describe("a committed load", () => {
	test("debits the source once and credits one destination once across saves", () => {
		const departed = loaded();
		expect(stock(departed, FROM)).toBe(8);
		expect(stock(departed)).toBe(20);

		const afterLoading = reload(departed);
		expect(freight(afterLoading)).toEqual(freight(departed));
		expect(freight(afterLoading).loads[0]).toEqual({
			...LEG,
			from: FROM,
			to: TO,
			owner: FROM,
			departedAtS: 100,
			arrivalAtS: 700,
			lines: [
				{ good: "Food", units: 12, unit: "t", recovered: 0 },
				{ good: "Gold", units: 2, unit: "kg", recovered: 0 },
			],
		});

		const beforeReceipt = wire(at(afterLoading, 700));
		for (let replay = 0; replay < 2; replay++) {
			const restored = parseSave(JSON.parse(beforeReceipt)).world;
			const received = apply(restored, { kind: "receive", id: ID });
			expect(stock(received)).toBe(32);
			expect(freightStock(received, 0, TO, "Gold", 1)).toBe(3);
			expect(freight(received).loads).toEqual([]);
			expect(freight(received).cursors[CARRIER]).toEqual({
				instance: 0,
				voyage: 4,
				direction: "outbound",
				outcome: "delivered",
				atS: 700,
			});
			const again = reload(received);
			expect(refusal(again, { kind: "receive", id: ID })).toBe("unknown-load");
			expect(stock(again)).toBe(32);
		}
	});

	test("cannot arrive before its committed arrival", () => {
		const world = at(loaded(), 699);
		expect(refusal(world, { kind: "receive", id: ID })).toBe("early");
	});

	test("keeps its identity when the route changes", () => {
		const world = loaded();
		const rerouted = loadEvent(100, { to: OTHER });
		expect(refusal(world, rerouted)).toBe("duplicate");
		expect(refusal(world, loadEvent(100, { voyage: 5 }))).toBe("carrier-busy");
		const received = apply(at(reload(world), 800), { kind: "receive", id: ID });
		expect(stock(received)).toBe(32);
		expect(stock(received, OTHER)).toBe(20);
	});

	test("moves the cursor only forward", () => {
		let world = apply(at(loaded(), 700), { kind: "receive", id: ID });
		for (const patch of [
			{},
			{ voyage: 3, direction: "return" },
			{ instance: 0, voyage: 4 },
		])
			expect(refusal(world, loadEvent(700, patch))).toBe("duplicate");
		for (const patch of [
			{ direction: "return" },
			{ voyage: 5 },
			{ instance: 1, voyage: 0 },
		]) {
			const next = apply(world, loadEvent(700, patch));
			const id = freightLoadId({ ...LEG, ...patch } as typeof LEG);
			world = apply(at(next, next.gameTime), {
				kind: "lose",
				id,
				cause: CAUSE,
			});
			world = apply(world, { kind: "write-off", id });
		}
		expect(freight(world).cursors[CARRIER]).toMatchObject({
			instance: 1,
			voyage: 0,
			outcome: "lost",
		});
	});

	test("refuses more than the source holds, and says so for each line", () => {
		const world = at(newWorld(SEED), 100);
		expect(refusal(world, loadEvent(100, {}, { Food: 11, Gold: 9 }))).toBe(
			"short-stock",
		);
		expect(refusal(world, loadEvent(100, {}, { Food: 40 }))).toBe(
			"short-stock",
		);
		const exact = apply(world, loadEvent(100, {}, { Food: 12, Gold: 2 }));
		expect(freightStock(exact, 0, FROM, "Food", 12)).toBe(0);
		expect(freightStock(exact, 0, FROM, "Food", 5)).toBe(0);
	});

	test("is bounded per galaxy", () => {
		let world = at(newWorld(SEED), 100);
		for (let i = 0; i < FREIGHT_LOAD_LIMIT; i++)
			world = apply(
				world,
				loadEvent(100, {
					carrier: carrierKey(3, `hauler-${i}`),
					from: carrierKey(i, "station-trade"),
					to: carrierKey(i, "station-refinery"),
					owner: carrierKey(i, "station-trade"),
					lines: [{ good: "Food", units: 1, unit: "t" }],
				}),
			);
		expect(
			refusal(world, loadEvent(100, { carrier: carrierKey(3, "last") })),
		).toBe("full");
		expect(freight(reload(world)).loads).toHaveLength(FREIGHT_LOAD_LIMIT);
	});
});

describe("a lost load", () => {
	const lost = () =>
		apply(at(loaded(), 300), { kind: "lose", id: ID, cause: CAUSE });
	const recover = (good: string, units: number): FreightEvent => ({
		kind: "recover",
		id: ID,
		good,
		units,
		station: OTHER,
	});

	test("keeps its obligation and loss provenance until it is recovered", () => {
		const world = reload(lost());
		expect(freight(world).loads[0].loss).toEqual({ atS: 300, cause: CAUSE });
		expect(refusal(at(world, 900), { kind: "receive", id: ID })).toBe("lost");
		expect(refusal(world, { kind: "lose", id: ID, cause: CAUSE })).toBe("lost");

		const part = reload(apply(world, recover("Food", 5)));
		expect(stock(part, OTHER)).toBe(25);
		expect(freight(part).loads[0].lines[0].recovered).toBe(5);
		expect(refusal(part, recover("Food", 8))).toBe("excess");
		expect(refusal(part, recover("Furs", 1))).toBe("excess");

		const food = apply(part, recover("Food", 7));
		expect(freight(food).loads).toHaveLength(1);
		const whole = reload(apply(food, recover("Gold", 2)));
		expect(freight(whole).loads).toEqual([]);
		expect(stock(whole, OTHER)).toBe(32);
		expect(stock(whole)).toBe(20);
		expect(refusal(whole, recover("Gold", 1))).toBe("unknown-load");
		expect(refusal(whole, loadEvent(300))).toBe("duplicate");
	});

	test("is only recovered or written off once lost", () => {
		const world = loaded();
		expect(refusal(world, recover("Food", 1))).toBe("not-lost");
		expect(refusal(world, { kind: "write-off", id: ID })).toBe("not-lost");
		const gone = apply(lost(), { kind: "write-off", id: ID });
		expect(freight(gone).loads).toEqual([]);
		expect(stock(gone)).toBe(20);
		expect(refusal(gone, { kind: "write-off", id: ID })).toBe("unknown-load");
	});

	test("still lets the carrier sail again", () => {
		const world = apply(lost(), loadEvent(300, { voyage: 5 }));
		expect(freight(reload(world)).loads).toHaveLength(2);
	});

	test("refuses a recovery of nothing or of a fraction", () => {
		for (const units of [0, -1, 1.5])
			expect(() =>
				commitFreight(lost(), 0, ON, recover("Food", units)),
			).toThrow("freight");
	});
});

describe("station stock differences and production", () => {
	const station = (
		goods: Record<string, number>,
		extra: Record<string, unknown> = {},
		available: Record<string, number> = { Alloys: 9 },
	): FreightEvent => ({
		kind: "produce",
		station: FROM,
		goods,
		available,
		...extra,
	});

	test("stores only what differs, with a remainder and next boundary", () => {
		const world = apply(
			at(newWorld(SEED), 50),
			station(
				{ Alloys: -4, Machinery: 2 },
				{ remainder: { Machinery: 0.25, Alloys: 0 }, nextEventAtS: 3650 },
			),
		);
		expect(freight(reload(world)).stations[FROM]).toEqual({
			goods: { Alloys: -4, Machinery: 2 },
			remainder: { Machinery: 0.25 },
			nextEventAtS: 3650,
		});
		const settled = apply(
			world,
			station(
				{ Alloys: 4, Machinery: -2 },
				{ remainder: {}, nextEventAtS: null },
				{ Machinery: 2 },
			),
		);
		expect(freight(settled).stations).toEqual({});
		expect(freight(settled).activatedAtS).toBe(50);
	});

	test("keeps the remainder and boundary it is not told to change", () => {
		const world = apply(
			at(newWorld(SEED), 50),
			station({}, { remainder: { Machinery: 0.5 }, nextEventAtS: 60 }),
		);
		const next = apply(world, station({ Machinery: 1 }));
		expect(freight(next).stations[FROM]).toEqual({
			goods: { Machinery: 1 },
			remainder: { Machinery: 0.5 },
			nextEventAtS: 60,
		});
	});

	test("never takes more than is there", () => {
		const world = at(newWorld(SEED), 50);
		expect(refusal(world, station({ Alloys: -10 }))).toBe("short-stock");
		const drawn = apply(world, station({ Alloys: -63 }, {}, { Alloys: 63 }));
		expect(refusal(drawn, station({ Alloys: -1 }))).toBe("short-stock");
	});
});

describe("the off-by-default switch", () => {
	const world = at(newWorld(SEED), 100);
	const production: FreightEvent = {
		kind: "produce",
		station: FROM,
		goods: { Food: 1 },
		available: {},
	};

	test("adds nothing to the save unless its half is on", () => {
		for (const policy of [undefined, { freight: false, manufacture: true }])
			expect(commitFreight(world, 0, policy, loadEvent(100))).toEqual({
				world,
				refused: "disabled",
			});
		expect(
			refusal(world, production, { freight: true, manufacture: false }),
		).toBe("disabled");
		expect(wire(world)).not.toContain("freight");
		apply(world, loadEvent(100), { freight: true, manufacture: false });
		apply(world, production, { freight: false, manufacture: true });
	});

	test("still settles a committed load after it is turned off", () => {
		const off = { freight: false, manufacture: false };
		const received = apply(at(loaded(), 700), { kind: "receive", id: ID }, off);
		expect(stock(received)).toBe(32);
	});
});

describe("old saves and other galaxies", () => {
	test("an old save reads as no shipments and writes the same bytes", () => {
		const old = visit(at(newWorld(SEED), 5000), 0, 3);
		const bytes = wire(old);
		const restored = reload(old);
		expect(restored.galaxies[0].freight).toBeUndefined();
		expect(wire(restored)).toBe(bytes);
		expect(stock(restored)).toBe(20);
	});

	test("no load departs before activation", () => {
		const world = at(newWorld(SEED), 500);
		expect(() =>
			commitFreight(world, 0, ON, loadEvent(500, { departedAtS: 499 })),
		).toThrow("freight");
	});

	test("an existing booked deficit is left as it was", () => {
		const world = at(newWorld(SEED), 100);
		const deficits = { [TO]: { goods: { Food: 6 }, updatedAt: 1 } };
		const booked = {
			...world,
			galaxies: world.galaxies.map((g, i) => (i ? g : { ...g, deficits })),
		};
		const after = reload(apply(booked, loadEvent(100)));
		expect(after.galaxies[0].deficits).toEqual(deficits);
	});

	test("a visit to another galaxy leaves the load where it was", () => {
		const departed = loaded();
		const away = reload(advanceTo(visit(departed, 1, 12), 5000));
		expect(away.galaxies[1].freight).toBeUndefined();
		expect(freight(away)).toEqual(freight(departed));
		expect(commitFreight(away, 1, ON, { kind: "receive", id: ID })).toEqual({
			world: away,
			refused: "unknown-load",
		});
		expect(stock(apply(away, { kind: "receive", id: ID }))).toBe(32);
	});
});

describe("the parser", () => {
	const lost = () =>
		apply(at(loaded(), 300), { kind: "lose", id: ID, cause: CAUSE });
	const produced = () =>
		apply(loaded(), {
			kind: "produce",
			station: OTHER,
			goods: { Food: 3 },
			remainder: { Food: 0.5 },
			nextEventAtS: 200,
			available: {},
		});

	test("accepts the untouched controls", () => {
		for (const world of [loaded(), lost(), produced()])
			expect(parseWorld(rehashedEdit(world, () => {}))).toEqual(world);
	});

	const rows: [string, () => WorldState, (s: any) => void][] = [
		["negative stock", produced, (s) => (s.stations[OTHER].goods.Food = -64)],
		["a zero difference", produced, (s) => (s.stations[OTHER].goods.Food = 0)],
		[
			"a fractional difference",
			produced,
			(s) => (s.stations[OTHER].goods.Food = 0.5),
		],
		["an unknown good", produced, (s) => (s.stations[OTHER].goods.Tea = 1)],
		[
			"a whole remainder",
			produced,
			(s) => (s.stations[OTHER].remainder.Food = 1),
		],
		[
			"a negative remainder",
			produced,
			(s) => (s.stations[OTHER].remainder.Food = -0.1),
		],
		["an empty station row", produced, (s) => (s.stations[TO] = { goods: {} })],
		[
			"a bare station id",
			produced,
			(s) => (s.stations.hub = { goods: { Food: 1 } }),
		],
		[
			"a boundary before activation",
			produced,
			(s) => (s.stations[OTHER].nextEventAtS = 99),
		],
		["a wrong unit", loaded, (s) => (s.loads[0].lines[0].unit = "kg")],
		["no units", loaded, (s) => (s.loads[0].lines[0].units = 0)],
		["fractional units", loaded, (s) => (s.loads[0].lines[0].units = 1.5)],
		["no lines", loaded, (s) => (s.loads[0].lines = [])],
		[
			"a good twice",
			loaded,
			(s) => s.loads[0].lines.push({ ...s.loads[0].lines[0] }),
		],
		["an arrival at departure", loaded, (s) => (s.loads[0].arrivalAtS = 100)],
		["a future departure", loaded, (s) => (s.loads[0].departedAtS = 101)],
		["a future activation", loaded, (s) => (s.activatedAtS = 101)],
		["a negative activation", loaded, (s) => (s.activatedAtS = -1)],
		["one place at both ends", loaded, (s) => (s.loads[0].to = FROM)],
		["a third-party owner", loaded, (s) => (s.loads[0].owner = OTHER)],
		["a system outside the galaxy", loaded, (s) => (s.loads[0].to = "999:x")],
		["a negative voyage", loaded, (s) => (s.loads[0].voyage = -1)],
		["an unknown direction", loaded, (s) => (s.loads[0].direction = "up")],
		["a duplicate load", loaded, (s) => s.loads.push({ ...s.loads[0] })],
		[
			"two loads in transit for one carrier",
			loaded,
			(s) => s.loads.push({ ...s.loads[0], voyage: 5 }),
		],
		[
			"recovery without loss",
			loaded,
			(s) => (s.loads[0].lines[0].recovered = 1),
		],
		[
			"a load in transit behind the cursor",
			loaded,
			(s) =>
				(s.cursors[CARRIER] = {
					instance: 0,
					voyage: 4,
					direction: "outbound",
					outcome: "delivered",
					atS: 100,
				}),
		],
		["a loss with no cursor", lost, (s) => delete s.cursors[CARRIER]],
		[
			"a loss ahead of the cursor",
			lost,
			(s) => (s.cursors[CARRIER].voyage = 3),
		],
		["a loss before departure", lost, (s) => (s.loads[0].loss.atS = 99)],
		["a loss in the future", lost, (s) => (s.loads[0].loss.atS = 301)],
		["a loss with no cause", lost, (s) => delete s.loads[0].loss.cause],
		[
			"a settled row left behind",
			lost,
			(s) => {
				for (const line of s.loads[0].lines) line.recovered = line.units;
			},
		],
		[
			"more recovered than lost",
			lost,
			(s) => (s.loads[0].lines[0].recovered = 13),
		],
		["an unknown outcome", lost, (s) => (s.cursors[CARRIER].outcome = "sold")],
		["a future cursor", lost, (s) => (s.cursors[CARRIER].atS = 301)],
		["an undeclared field", loaded, (s) => (s.extra = 1)],
		["an undeclared load field", loaded, (s) => (s.loads[0].status = "lost")],
		["loads that are not a list", loaded, (s) => (s.loads = {})],
	];
	for (const [what, world, edit] of rows)
		test(`rejects ${what}`, () => {
			expect(() => parseWorld(rehashedEdit(world(), edit))).toThrow(/freight/);
		});

	test("allows a shortfall as deep as the market's own cap", () => {
		const world = parseWorld(
			rehashedEdit(produced(), (s) => (s.stations[OTHER].goods.Food = -63)),
		);
		expect(freightStock(world, 0, OTHER, "Food", 63)).toBe(0);
	});
});

describe("the store", () => {
	test("a failed write keeps the previous load record, and the retry credits once", async () => {
		const backend = memorySaveBackend();
		let state = envelope(at(loaded(), 700));
		const store = new SaveStore({
			backend,
			locks: memorySlotLocks(),
			schedule: () => () => {},
			slot: "freight",
			current: () => state,
		});
		const receive = () =>
			store.commit({
				txSeq: state.commander.txSeq,
				apply: (env) => ({
					...env,
					world: commitFreight(env.world, 0, ON, { kind: "receive", id: ID })
						.world,
				}),
				adopt: (committed) => {
					state = { ...state, world: committed.world };
				},
			});
		store.markDirty();
		await store.flush("dock");
		backend.failNextWrite();
		expect(await receive()).toBe("failed");
		const stored = async () =>
			parseSave(await backend.read("freight", "live")).world;
		expect(freight(await stored()).loads).toHaveLength(1);
		expect(stock(state.world)).toBe(20);

		expect(await receive()).toBe("committed");
		const restored = await stored();
		expect(stock(restored)).toBe(32);
		expect(freight(restored).loads).toEqual([]);
	});

	test("a death restore keeps the loads as the dying world held them", async () => {
		const state = envelope(loaded());
		const store = new SaveStore({
			backend: memorySaveBackend(),
			locks: memorySlotLocks(),
			schedule: () => () => {},
			slot: "freight",
			current: () => state,
		});
		store.markDirty();
		await store.flush("dock");
		state.world = apply(at(state.world, 300), {
			kind: "lose",
			id: ID,
			cause: CAUSE,
		});
		const restored = await store.revertToLastDocked(
			{ permadeath: false },
			"destroyed",
		);
		expect(freight(restored!.world)).toEqual(freight(state.world));
		expect(stock(restored!.world, FROM)).toBe(8);
	});

	test("repeated settled transfers do not grow the save", () => {
		let world = at(newWorld(SEED), 100);
		const sizes: number[] = [];
		for (let voyage = 10; voyage < 60; voyage++) {
			const now = world.gameTime;
			world = apply(world, loadEvent(now, { voyage }));
			world = apply(at(world, now + 600), {
				kind: "receive",
				id: freightLoadId({ ...LEG, voyage }),
			});
			world = apply(world, {
				kind: "produce",
				station: FROM,
				goods: { Food: 12, Gold: 2 },
				available: {},
			});
			world = apply(world, {
				kind: "produce",
				station: TO,
				goods: { Food: -12, Gold: -2 },
				available: { Food: 12, Gold: 2 },
			});
			sizes.push(JSON.stringify(serializeWorld(world)).length);
		}
		expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThan(20);
	});
});
