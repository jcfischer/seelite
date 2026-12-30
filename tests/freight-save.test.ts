import { describe, expect, test } from "bun:test";
import { carrierKey } from "../src/carrier-key";
import {
	FREIGHT_LOAD_LIMIT,
	type FreightEvent,
	freightLoadId,
	findLoad,
	activeFreightLoad,
} from "../src/freight-state";
import { QUANTITY_CAP } from "../src/market";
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

	test("refuses an arrival that the save cannot write", () => {
		const world = at(newWorld(SEED), 100);
		expect(() =>
			commitFreight(
				world,
				0,
				ON,
				loadEvent(100, { arrivalAtS: Number.POSITIVE_INFINITY }),
			),
		).toThrow("freight: arrival is out of order or range");
	});

	test("refuses a load of nothing", () => {
		const world = at(newWorld(SEED), 100);
		for (const lines of [[], [{ good: "Food", units: 0, unit: "t" }]])
			expect(() =>
				commitFreight(world, 0, ON, loadEvent(100, { lines })),
			).toThrow("freight: a load holds nothing outstanding");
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

	test("is picked out from the other rows by its identity", () => {
		const two = apply(lost(), loadEvent(300, { voyage: 5 }));
		const id = freightLoadId({ ...LEG, voyage: 5 });
		expect(refusal(two, { kind: "receive", id: "nothing" })).toBe(
			"unknown-load",
		);
		const received = apply(at(two, 900), { kind: "receive", id });
		expect(freight(received).loads.map(freightLoadId)).toEqual([ID]);
	});

	test("still lets the carrier sail again", () => {
		const world = apply(lost(), loadEvent(300, { voyage: 5 }));
		expect(freight(reload(world)).loads).toHaveLength(2);
	});

	test("refuses a recovery of nothing or of a fraction", () => {
		for (const units of [0, -1, 1.5])
			expect(() =>
				commitFreight(lost(), 0, ON, recover("Food", units)),
			).toThrow("freight: a recovery is a positive whole number of units");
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

	test("keeps a row that only holds its next boundary", () => {
		const world = apply(
			at(newWorld(SEED), 50),
			station({}, { nextEventAtS: 60 }),
		);
		expect(freight(reload(world)).stations[FROM]).toEqual({
			goods: {},
			nextEventAtS: 60,
		});
	});

	test("never takes more than is there", () => {
		const world = at(newWorld(SEED), 50);
		expect(refusal(world, station({ Alloys: -10 }))).toBe("short-stock");
		const drawn = apply(
			world,
			station({ Alloys: -QUANTITY_CAP }, {}, { Alloys: QUANTITY_CAP }),
		);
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
		expect(commitFreight(world, 0, undefined, production).refused).toBe(
			"disabled",
		);
		expect(() => commitFreight(world, 8, ON, loadEvent(100))).toThrow(
			"galaxy 8",
		);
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
		[
			"Food stock is negative",
			produced,
			(s) => (s.stations[OTHER].goods.Food = -QUANTITY_CAP - 1),
		],
		[
			"Food is not a whole difference",
			produced,
			(s) => (s.stations[OTHER].goods.Food = 0),
		],
		[
			"Food is not a whole difference",
			produced,
			(s) => (s.stations[OTHER].goods.Food = 0.5),
		],
		[
			"Tea is not a commodity",
			produced,
			(s) => (s.stations[OTHER].goods.Tea = 1),
		],
		[
			"Tea is not a commodity",
			produced,
			(s) => (s.stations[OTHER].remainder.Tea = 0.5),
		],
		[
			"Food remainder is not part of a unit",
			produced,
			(s) => (s.stations[OTHER].remainder.Food = 1),
		],
		[
			"Food remainder is not part of a unit",
			produced,
			(s) => (s.stations[OTHER].remainder.Food = 0),
		],
		[
			"Food remainder is not part of a unit",
			produced,
			(s) => (s.stations[OTHER].remainder.Food = "0.5"),
		],
		[
			"remainder is not an object",
			produced,
			(s) => (s.stations[OTHER].remainder = 1),
		],
		[
			"station goods is not an object",
			produced,
			(s) => (s.stations[OTHER].goods = []),
		],
		["station is not an object", produced, (s) => (s.stations[OTHER] = null)],
		[
			"station: stock is not a declared field",
			produced,
			(s) => (s.stations[OTHER].stock = 1),
		],
		[
			"a station row says nothing",
			produced,
			(s) => (s.stations[TO] = { goods: {} }),
		],
		[
			"station names no carrier or station in this galaxy",
			produced,
			(s) => (s.stations.hub = { goods: { Food: 1 } }),
		],
		[
			"next event is out of order or range",
			produced,
			(s) => (s.stations[OTHER].nextEventAtS = 99),
		],
		["stations is not an object", produced, (s) => (s.stations = [])],
		[
			"Food is not measured in that unit",
			loaded,
			(s) => (s.loads[0].lines[0].unit = "kg"),
		],
		[
			"units is not a whole number of at least 1",
			loaded,
			(s) => (s.loads[0].lines[0].units = 0),
		],
		[
			"units is not a whole number of at least 1",
			loaded,
			(s) => (s.loads[0].lines[0].units = 1.5),
		],
		[
			"recovered is not a whole number of at least 0",
			loaded,
			(s) => (s.loads[0].lines[0].recovered = -1),
		],
		[
			"cargo line: price is not a declared field",
			loaded,
			(s) => (s.loads[0].lines[0].price = 1),
		],
		[
			"a load holds nothing outstanding",
			loaded,
			(s) => (s.loads[0].lines = []),
		],
		[
			"one good is loaded twice",
			loaded,
			(s) => s.loads[0].lines.push({ ...s.loads[0].lines[0] }),
		],
		["cargo is not a list", loaded, (s) => (s.loads[0].lines = {})],
		[
			"arrival is out of order or range",
			loaded,
			(s) => (s.loads[0].arrivalAtS = 100),
		],
		[
			"arrival is out of order or range",
			loaded,
			(s) => (s.loads[0].arrivalAtS = 99),
		],
		[
			"departure is out of order or range",
			loaded,
			(s) => (s.loads[0].departedAtS = 101),
		],
		[
			"departure is out of order or range",
			loaded,
			(s) => (s.loads[0].departedAtS = 99),
		],
		[
			"activation is out of order or range",
			loaded,
			(s) => (s.activatedAtS = 101),
		],
		[
			"activation is out of order or range",
			loaded,
			(s) => (s.activatedAtS = -1),
		],
		[
			"activation is out of order or range",
			loaded,
			(s) => (s.activatedAtS = "100"),
		],
		["a load goes somewhere else", loaded, (s) => (s.loads[0].to = FROM)],
		["a third party holds title", loaded, (s) => (s.loads[0].owner = OTHER)],
		[
			"source names no carrier or station in this galaxy",
			loaded,
			(s) => (s.loads[0].from = "hub"),
		],
		[
			"destination names no carrier or station in this galaxy",
			loaded,
			(s) => (s.loads[0].to = "256:x"),
		],
		[
			"destination names no carrier or station in this galaxy",
			loaded,
			(s) => (s.loads[0].to = ["7:x"]),
		],
		[
			"carrier names no carrier or station in this galaxy",
			loaded,
			(s) => (s.loads[0].carrier = "hauler"),
		],
		[
			"instance is not a whole number of at least 0",
			loaded,
			(s) => (s.loads[0].instance = -1),
		],
		[
			"voyage is not a whole number of at least 0",
			loaded,
			(s) => (s.loads[0].voyage = -1),
		],
		["unknown direction", loaded, (s) => (s.loads[0].direction = "up")],
		["duplicate load", loaded, (s) => s.loads.push({ ...s.loads[0] })],
		[
			"one carrier holds two loads",
			loaded,
			(s) => s.loads.push({ ...s.loads[0], voyage: 5 }),
		],
		[
			"too many loads",
			loaded,
			(s) => {
				for (let i = 0; i < FREIGHT_LOAD_LIMIT; i++)
					s.loads.push({ ...s.loads[0], carrier: `${i}:extra` });
			},
		],
		[
			"recovery without a loss",
			loaded,
			(s) => (s.loads[0].lines[0].recovered = 1),
		],
		[
			"a load contradicts its carrier's cursor",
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
		[
			"a load contradicts its carrier's cursor",
			lost,
			(s) => delete s.cursors[CARRIER],
		],
		[
			"a load contradicts its carrier's cursor",
			lost,
			(s) => (s.cursors[CARRIER].voyage = 3),
		],
		[
			"a load contradicts its carrier's own loss",
			lost,
			(s) => (s.cursors[CARRIER].outcome = "delivered"),
		],
		[
			"a load contradicts its carrier's own loss",
			lost,
			(s) => (s.cursors[CARRIER].atS = 299),
		],
		[
			"too many loads",
			loaded,
			(s) => {
				s.loads = Array(FREIGHT_LOAD_LIMIT + 1).fill(1);
			},
		],
		["loss is out of order or range", lost, (s) => (s.loads[0].loss.atS = 99)],
		["loss is out of order or range", lost, (s) => (s.loads[0].loss.atS = 301)],
		[
			"loss: by is not a declared field",
			lost,
			(s) => (s.loads[0].loss.by = "me"),
		],
		["loss is not an object", lost, (s) => (s.loads[0].loss = 1)],
		[
			"freight loss cause is not an object",
			lost,
			(s) => delete s.loads[0].loss.cause,
		],
		[
			"a load holds nothing outstanding",
			lost,
			(s) => {
				for (const line of s.loads[0].lines) line.recovered = line.units;
			},
		],
		[
			"more recovered than was loaded",
			lost,
			(s) => (s.loads[0].lines[0].recovered = 13),
		],
		["unknown outcome", lost, (s) => (s.cursors[CARRIER].outcome = "sold")],
		[
			"cursor is out of order or range",
			lost,
			(s) => (s.cursors[CARRIER].atS = 301),
		],
		[
			"cursor names no carrier or station in this galaxy",
			lost,
			(s) => (s.cursors.hauler = s.cursors[CARRIER]),
		],
		[
			"cursor: note is not a declared field",
			lost,
			(s) => (s.cursors[CARRIER].note = 1),
		],
		["cursor is not an object", lost, (s) => (s.cursors[CARRIER] = 1)],
		["cursors is not an object", lost, (s) => (s.cursors = [])],
		["state: extra is not a declared field", loaded, (s) => (s.extra = 1)],
		[
			"load: status is not a declared field",
			loaded,
			(s) => (s.loads[0].status = "lost"),
		],
		["load is not an object", loaded, (s) => (s.loads[0] = 1)],
		["loads is not a list", loaded, (s) => (s.loads = {})],
	];
	for (const [i, [message, world, edit]] of rows.entries())
		test(`row ${i} rejects: ${message}`, () => {
			const from = message.startsWith("freight loss")
				? "world-state"
				: "freight";
			expect(() => parseWorld(rehashedEdit(world(), edit))).toThrow(
				`${from}: ${message}`,
			);
		});

	test("rejects a domain that is not an object", () => {
		for (const domain of [null, [], "x", 1]) {
			const body = JSON.parse(JSON.stringify(serializeWorld(loaded())));
			delete body.integrity;
			body.galaxies[0].freight = domain;
			expect(() =>
				parseWorld({ ...body, integrity: fnv1a(JSON.stringify(body)) }),
			).toThrow("freight: state is not an object");
		}
	});

	test("writes goods, stations and loads in one order", () => {
		const two = apply(
			produced(),
			loadEvent(100, { carrier: carrierKey(3, "a-hauler") }),
		);
		const restored = parseWorld(
			rehashedEdit(two, (s) => {
				s.loads.sort((a: any, b: any) => b.carrier.localeCompare(a.carrier));
				s.loads[0].lines.reverse();
				s.stations[OTHER].goods = { Gold: 1, Food: 3 };
			}),
		);
		expect(freight(restored).loads.map((l) => l.carrier)).toEqual([
			carrierKey(3, "a-hauler"),
			CARRIER,
		]);
		for (const load of freight(restored).loads)
			expect(load.lines.map((l) => l.good)).toEqual(["Food", "Gold"]);
		expect(Object.keys(freight(restored).stations[OTHER].goods)).toEqual([
			"Food",
			"Gold",
		]);
	});

	test("accepts a lost load older than its carrier's last delivery", () => {
		const sailed = apply(lost(), loadEvent(300, { voyage: 5 }));
		const world = apply(at(sailed, 900), {
			kind: "receive",
			id: freightLoadId({ ...LEG, voyage: 5 }),
		});
		expect(freight(reload(world)).loads.map(freightLoadId)).toEqual([ID]);
	});

	test("accepts title held by the destination", () => {
		const world = apply(at(newWorld(SEED), 100), loadEvent(100, { owner: TO }));
		expect(freight(reload(world)).loads[0].owner).toBe(TO);
	});

	test("allows a shortfall as deep as the market's own cap", () => {
		const world = parseWorld(
			rehashedEdit(
				produced(),
				(s) => (s.stations[OTHER].goods.Food = -QUANTITY_CAP),
			),
		);
		expect(freightStock(world, 0, OTHER, "Food", QUANTITY_CAP)).toBe(0);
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

describe("saved physical unload boundaries", () => {
	test("a cargo lookup refuses each stale leg operand and keeps losses separate from the active return", () => {
		const world = loaded();
		const load = freight(world).loads[0];
		const identity = {
			key: CARRIER,
			instance: LEG.instance,
			voyage: LEG.voyage,
			direction: LEG.direction,
		};
		expect(findLoad([load], identity)).toBe(load);
		for (const changed of [
			{ ...identity, key: OTHER },
			{ ...identity, instance: LEG.instance + 1 },
			{ ...identity, voyage: LEG.voyage + 1 },
			{ ...identity, direction: "return" as const },
		])
			expect(findLoad([load], changed)).toBeUndefined();
		const lost = apply(at(world, 300), { kind: "lose", id: ID, cause: CAUSE });
		const next = apply(
			lost,
			loadEvent(300, { direction: "return", from: TO, to: FROM }),
		);
		const current = freight(next).loads.find((l) => l.direction === "return")!;
		expect(findLoad(freight(next).loads, identity)).toEqual(
			freight(lost).loads[0],
		);
		expect(
			findLoad(freight(next).loads, {
				key: CARRIER,
				instance: LEG.instance,
				voyage: LEG.voyage,
			}),
		).toBe(current);
	});

	test("an active hold belongs to its exact carrier instance and excludes recorded losses", () => {
		const world = loaded();
		const identity = { key: CARRIER, instance: LEG.instance };
		expect(activeFreightLoad(freight(world).loads, identity)).toBe(
			freight(world).loads[0],
		);
		expect(activeFreightLoad(undefined, identity)).toBeUndefined();
		expect(
			activeFreightLoad(freight(world).loads, { ...identity, key: OTHER }),
		).toBeUndefined();
		expect(
			activeFreightLoad(freight(world).loads, {
				...identity,
				instance: LEG.instance + 1,
			}),
		).toBeUndefined();
		const lost = apply(at(world, 300), { kind: "lose", id: ID, cause: CAUSE });
		expect(activeFreightLoad(freight(lost).loads, identity)).toBeUndefined();
		const next = apply(
			lost,
			loadEvent(300, { direction: "return", from: TO, to: FROM }),
		);
		expect(activeFreightLoad(freight(next).loads, identity)?.direction).toBe(
			"return",
		);
	});

	test("a booked recovery keeps its carrier busy until physical unloading completes", () => {
		const lost = apply(at(loaded(), 300), {
			kind: "lose",
			id: ID,
			cause: CAUSE,
		});
		const booked = apply(lost, {
			kind: "book-unload",
			id: ID,
			station: TO,
			completedAtS: 800,
		});
		expect(refusal(booked, loadEvent(300, { voyage: LEG.voyage + 1 }))).toBe(
			"carrier-busy",
		);
		const done = at(booked, 800);
		expect(freight(done).loads).toEqual([]);
		expect(
			freight(apply(done, loadEvent(800, { voyage: LEG.voyage + 1 }))).loads,
		).toHaveLength(1);
	});
	test("interruptions refuse repeats and cannot revive an unbooked loss", () => {
		const world = at(loaded(), 200);
		const booked = apply(world, {
			kind: "book-unload",
			id: ID,
			station: TO,
			completedAtS: 800,
		});
		const interrupted = apply(booked, { kind: "interrupt", id: ID });
		expect(freight(interrupted).loads[0].unload).toBeUndefined();
		expect(freight(interrupted).loads[0].interruptedAtS).toBe(200);
		expect(refusal(interrupted, { kind: "interrupt", id: ID })).toBe(
			"interrupted",
		);
		expect(
			refusal(interrupted, {
				kind: "book-unload",
				id: ID,
				station: TO,
				completedAtS: 800,
			}),
		).toBe("interrupted");
		expect(refusal(at(interrupted, 900), { kind: "receive", id: ID })).toBe(
			"interrupted",
		);
		const lost = apply(world, { kind: "lose", id: ID, cause: CAUSE });
		expect(refusal(lost, { kind: "interrupt", id: ID })).toBe("lost");
	});

	test("both implicit and dated receipts wait for the physical boundary", () => {
		const world = at(loaded(), 700);
		const booked = apply(world, {
			kind: "book-unload",
			id: ID,
			station: TO,
			completedAtS: 800,
		});
		expect(refusal(booked, { kind: "receive", id: ID })).toBe("early");
		expect(
			refusal(booked, { kind: "receive", id: ID, completedAtS: 799 }),
		).toBe("early");
		const done = at(booked, 800);
		expect(refusal(done, { kind: "receive", id: ID })).toBe("unknown-load");
		expect(stock(done)).toBe(32);
		expect(freight(done).loads).toEqual([]);
		for (const completedAtS of [99, 100, 701])
			expect(
				refusal(world, { kind: "receive", id: ID, station: TO, completedAtS }),
			).toBe("early");
		const actual = apply(world, {
			kind: "receive",
			id: ID,
			station: TO,
			completedAtS: 101,
		});
		expect(freight(actual).cursors[CARRIER].atS).toBe(101);
		expect(stock(actual)).toBe(32);
	});

	test("partial and complete recovery leave exact durable losses through the next voyage", () => {
		let world = apply(at(loaded(), 300), {
			kind: "lose",
			id: ID,
			cause: CAUSE,
		});
		world = apply(world, {
			kind: "recover",
			id: ID,
			station: OTHER,
			good: "Food",
			units: 5,
		});
		world = apply(world, {
			kind: "recover",
			id: ID,
			station: OTHER,
			good: "Gold",
			units: 2,
		});
		world = reload(apply(world, { kind: "write-off", id: ID }));
		expect(freight(world).loads).toEqual([]);
		expect(freight(world).cursors[CARRIER].losses).toEqual({ Food: 7 });
		const next = loadEvent(300, { voyage: LEG.voyage + 1 });
		world = apply(world, next);
		const id = freightLoadId({ ...LEG, voyage: LEG.voyage + 1 });
		world = reload(apply(at(world, 900), { kind: "receive", id }));
		expect(freight(world).cursors[CARRIER].losses).toEqual({ Food: 7 });
	});

	test("a recovery validates its receiver even when it stays in the pilot's hold", () => {
		const lost = apply(at(loaded(), 300), {
			kind: "lose",
			id: ID,
			cause: CAUSE,
		});
		for (const receivingGalaxy of [-1, 8, 0.5, Number.NaN])
			expect(() =>
				commitFreight(lost, 0, undefined, {
					kind: "recover",
					id: ID,
					good: "Food",
					units: 1,
					receivingGalaxy,
				}),
			).toThrow("is outside");
		const owned = apply(lost, {
			kind: "recover",
			id: ID,
			good: "Food",
			units: 1,
			receivingGalaxy: 1,
		});
		expect(
			freight(owned).loads[0].lines.find((l) => l.good === "Food")!.recovered,
		).toBe(1);
		expect(owned.galaxies[1].freight).toBeUndefined();
		expect(stock(owned)).toBe(stock(lost));
	});

	for (const [message, edit] of [
		[
			"interruption is out of order or range",
			(s: any) => {
				s.loads[0].interruptedAtS = 99;
			},
		],
		[
			"unload is not an object",
			(s: any) => {
				s.loads[0].unload = 1;
			},
		],
		[
			"receiving port names no carrier or station in this galaxy",
			(s: any) => {
				s.loads[0].unload = { station: "unknown", completedAtS: 800 };
			},
		],
		[
			"unload completion is out of order or range",
			(s: any) => {
				s.loads[0].unload = { station: TO, completedAtS: 99 };
			},
		],
		[
			"an interrupted load cannot unload",
			(s: any) => {
				s.loads[0].interruptedAtS = 200;
				s.loads[0].unload = { station: TO, completedAtS: 800 };
			},
		],
	] as const)
		test(`rejects a malformed physical booking: ${message}`, () => {
			expect(() => parseWorld(rehashedEdit(at(loaded(), 200), edit))).toThrow(
				`freight: ${message}`,
			);
		});
});
