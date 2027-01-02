import { expect, test } from "bun:test";
import { type CarrierKey, carrierKey } from "../src/carrier-key";
import { MANIFEST_LINES } from "../src/carrier-manifest";
import { readDeficit } from "../src/deficits";
import {
	type FreightPort,
	type FreightSnapshot,
	freightSnapshot,
	type FreightVoyage,
	haulerFreightVoyages,
	planFreight,
} from "../src/freight-plan";
import { flyFreighter, freighterCapacityT } from "../src/freighter-voyages";
import { generateGalaxy } from "../src/galaxy";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import {
	commodity,
	hasMarket,
	marketRow,
	marketStationOf,
} from "../src/market";
import { generateContents } from "../src/system";
import {
	advanceTo,
	freightStockNow,
	newWorld,
	parseWorld,
	reserveMissingShipment,
	serializeWorld,
	shortageDueAtS,
	shipmentSearch,
} from "../src/world-state";

const HOME = "3:station-trade" as CarrierKey;
const AWAY = "3:station-refinery" as CarrierKey;
const SHIP = "3:station-trade/traffic-00" as CarrierKey;

const port = (
	type: FreightPort["type"],
	goods: Record<string, [stock: number, baseline: number]> = {},
): FreightPort => ({
	type,
	goods: Object.fromEntries(
		Object.entries(goods).map(([name, [stock, baseline]]) => [
			name,
			{ stock, baseline },
		]),
	),
});

const origin = port("trade", {
	Machinery: [30, 30],
	"Metallic ore STD": [30, 30],
	Alloys: [30, 30],
	Computers: [30, 30],
	Food: [30, 30],
	Textiles: [30, 30],
});

const snapshot = (
	to: FreightPort,
	from: FreightPort = origin,
	frozen: FreightSnapshot["frozen"] = [],
): FreightSnapshot => ({
	atS: 100,
	ports: { [HOME]: from, [AWAY]: to },
	frozen,
});

const voyage = (patch: Partial<FreightVoyage> = {}): FreightVoyage => ({
	key: SHIP,
	instance: 0,
	voyage: 4,
	direction: "outbound",
	hullId: "freighter",
	systemSeed: 77,
	from: HOME,
	to: AWAY,
	departureAtS: 200,
	arrivalAtS: 500,
	holdT: 40,
	legacy: [{ good: "Furs", tonnes: 5 }],
	...patch,
});

const goods = (to: FreightPort, v = voyage(), from = origin) =>
	planFreight(snapshot(to, from), [v])[0].manifest.map((l) => l.good);

const wanting = (type: FreightPort["type"]) =>
	port(type, {
		Machinery: [20, 20],
		"Metallic ore STD": [20, 20],
		Alloys: [20, 20],
		Computers: [20, 20],
		Food: [0, 12],
		Textiles: [8, 8],
	});

test("a refinery draws Machinery and metallic ore, a shipyard Alloys and Computers", () => {
	const hold = voyage({ holdT: 100 });
	expect(goods(wanting("refinery"), hold).slice(0, 2).sort()).toEqual([
		"Machinery",
		"Metallic ore STD",
	]);
	expect(goods(wanting("shipyard"), hold).slice(0, 2).sort()).toEqual([
		"Alloys",
		"Computers",
	]);
	expect(goods(wanting("trade"), hold)).toEqual(["Food"]);
});

test("a plan never exceeds the hold, the stock or the line count, and keeps contraband", () => {
	const [load] = planFreight(snapshot(wanting("refinery")), [
		voyage({ holdT: 45, legacy: [{ good: "Firearms", tonnes: 10 }] }),
	]);
	expect(load.manifest[0]).toEqual({ good: "Firearms", tonnes: 10 });
	expect(load.manifest.reduce((n, l) => n + l.tonnes, 0)).toBe(45);
	for (const line of load.manifest.slice(1))
		expect(line.tonnes).toBeLessThanOrEqual(30);
	const [wide] = planFreight(snapshot(wanting("refinery")), [
		voyage({ holdT: 999 }),
	]);
	expect(wide.manifest.length).toBeLessThanOrEqual(MANIFEST_LINES.max);
	const [full] = planFreight(snapshot(wanting("refinery")), [
		voyage({ legacy: [{ good: "Firearms", tonnes: 40 }] }),
	]);
	expect(full.skipped).toBe("no-room");
});

test("voyages of one wave share stock and shortfall, the next departure does not", () => {
	const snap = snapshot(port("trade", { Food: [0, 30], Textiles: [0, 0] }));
	const other = "3:station-trade/traffic-01" as CarrierKey;
	const voyages = [
		voyage({ holdT: 20 }),
		voyage({ key: other, holdT: 20, departureAtS: 210 }),
		voyage({ voyage: 5, holdT: 20, departureAtS: 900, arrivalAtS: 1200 }),
	];
	const before = structuredClone(snap);
	const loads = planFreight(snap, voyages);
	expect(loads.map((l) => l.manifest[0]?.tonnes)).toEqual([20, 10, 20]);
	expect(planFreight(snap, [...voyages].reverse()).reverse()).toEqual(loads);
	expect(snap).toEqual(before);
});

test("no demand and no stock both fly empty", () => {
	const [idle] = planFreight(snapshot(port("trade", { Food: [10, 10] })), [
		voyage(),
	]);
	expect(idle).toMatchObject({ manifest: [], skipped: "no-demand" });
	const [bare] = planFreight(
		snapshot(wanting("refinery"), port("trade", { Food: [0, 9] })),
		[voyage()],
	);
	expect(bare).toMatchObject({ manifest: [], skipped: "no-stock" });
});

test("a return line loads only from the far port's stock, under its flown ordinal", () => {
	const back = voyage({ direction: "return", from: AWAY, to: HOME });
	const needy = port("trade", { Food: [0, 15] });
	const loaded = snapshot(port("refinery", { Food: [9, 9] }), needy);
	expect(planFreight(loaded, [back])[0].manifest).toEqual([
		{ good: "Food", tonnes: 9 },
	]);
	const bare = snapshot(port("refinery"), needy);
	expect(planFreight(bare, [back])[0].manifest).toEqual([]);
	const late = { ...back, departureAtS: 4000, arrivalAtS: 4300 };
	expect(planFreight(loaded, [late])[0].manifest).toEqual(
		planFreight(loaded, [back])[0].manifest,
	);
});

test("refusals: other traffic and departures under way stay as they were", () => {
	const snap = snapshot(wanting("refinery"));
	for (const [patch, skipped] of [
		[{ hullId: "patrol" }, "noncommercial"],
		[{ departureAtS: 100 }, "in-progress"],
	] as const) {
		const v = voyage(patch);
		const [load] = planFreight(snap, [v]);
		expect(load).toMatchObject({ planned: false, skipped });
		expect(load.manifest).toBe(v.legacy);
	}
	for (const [patch, skipped] of [
		[{ to: HOME }, "self-route"],
		[{ arrivalAtS: 200 }, "not-flown"],
		[{ arrivalAtS: Number.NaN }, "not-flown"],
		[{ to: "3:station-shipyard" as CarrierKey }, "wrong-port"],
		[{ from: AWAY, to: HOME }, "wrong-port"],
	] as const) {
		const [load] = planFreight(snap, [voyage(patch)]);
		expect(load).toMatchObject({ manifest: [], skipped });
	}
});

test("a bound voyage keeps its line and reserves it from the others", () => {
	const bound = {
		key: SHIP,
		instance: 0,
		voyage: 4,
		direction: "outbound",
		good: "Machinery",
		tonnes: 25,
		planned: true,
	} as const;
	const other = voyage({
		key: "3:station-trade/traffic-01" as CarrierKey,
		departureAtS: 150,
		holdT: 100,
	});
	const [mine, theirs] = planFreight(
		snapshot(wanting("refinery"), origin, [bound]),
		[voyage(), other],
	);
	expect(mine.manifest).toEqual([{ good: "Machinery", tonnes: 25 }]);
	expect(theirs.manifest.find((l) => l.good === "Machinery")?.tonnes).toBe(5);
	const smuggled = [{ good: "Firearms", tonnes: 10 }];
	const [smuggler] = planFreight(
		snapshot(wanting("refinery"), origin, [bound]),
		[voyage({ legacy: [...smuggled, { good: "Furs", tonnes: 5 }] })],
	);
	expect(smuggler.manifest).toEqual([
		...smuggled,
		{ good: "Machinery", tonnes: 25 },
	]);
	const { planned: _planned, ...seeded } = bound;
	const [legacy] = planFreight(
		snapshot(wanting("refinery"), origin, [seeded]),
		[voyage()],
	);
	expect(legacy.manifest).toEqual(voyage().legacy);
});

const lines = (s: FreightSnapshot, v: FreightVoyage[]) =>
	planFreight(s, v).map((l) =>
		l.manifest.map((m) => `${m.good} ${m.tonnes}`).join(", "),
	);
const second = "3:station-trade/traffic-01" as CarrierKey;

test("priority goods come first, then the larger shortfall, then the voyage seed", () => {
	const far = port("refinery", {
		Food: [0, 3],
		Textiles: [0, 9],
		Machinery: [6, 6],
	});
	const wide = port("trade", {
		Machinery: [2, 2],
		Food: [30, 30],
		Textiles: [30, 30],
	});
	const [load] = planFreight(snapshot(far, wide), [voyage()]);
	expect(load.manifest.map((l) => l.good)).toEqual([
		"Machinery",
		"Textiles",
		"Food",
	]);
	expect(load.planned).toBe(true);
	expect(load.skipped).toBeUndefined();
	const firsts = new Set(
		Array.from(
			{ length: 24 },
			(_, n) => goods(wanting("shipyard"), voyage({ voyage: n }))[0],
		),
	);
	expect([...firsts].sort()).toEqual(["Alloys", "Computers"]);
});

test("a single tonne loads, and contraband counts toward the line limit", () => {
	const one = port("trade", { Food: [0, 1] });
	expect(lines(snapshot(one), [voyage()])).toEqual(["Food 1"]);
	const many = port("trade", {
		Machinery: [0, 1],
		Alloys: [0, 1],
		Computers: [0, 1],
		Food: [0, 1],
		Textiles: [0, 1],
		"Metallic ore STD": [0, 1],
	});
	const [load] = planFreight(snapshot(many), [
		voyage({
			legacy: [
				{ good: "Firearms", tonnes: 1 },
				{ good: "Narcotics", tonnes: 1 },
			],
		}),
	]);
	expect(load.manifest).toHaveLength(MANIFEST_LINES.max);
});

test("the earlier departure loads first, whatever its carrier's key", () => {
	const short = snapshot(port("trade", { Food: [0, 25] }));
	expect(
		lines(short, [
			voyage({ holdT: 20, departureAtS: 300 }),
			voyage({ key: second, holdT: 20 }),
		]),
	).toEqual(["Food 5", "Food 20"]);
});

test("a wave counts departures still to come, once for both legs", () => {
	const snap = snapshot(
		port("trade", { Food: [0, 25] }),
		port("trade", { Food: [30, 30] }),
	);
	const waves = lines(snap, [
		voyage({ voyage: 3, holdT: 20, departureAtS: 100 }),
		voyage({ voyage: 4, holdT: 20 }),
		voyage({ key: second, voyage: 9, holdT: 20, departureAtS: 210 }),
		voyage({ voyage: 5, holdT: 20, departureAtS: 900, arrivalAtS: 990 }),
	]);
	expect(waves).toEqual(["Furs 5", "Food 20", "Food 5", "Food 20"]);
	const back = voyage({
		direction: "return",
		from: AWAY,
		to: HOME,
		departureAtS: 600,
		arrivalAtS: 700,
	});
	const both = snapshot(
		port("trade", { Food: [30, 30] }),
		port("trade", { Food: [30, 30] }),
	);
	expect(planFreight(both, [voyage(), back]).map((l) => l.skipped)).toEqual([
		"no-demand",
		"no-demand",
	]);
});

test("a departed bound voyage reserves nothing", () => {
	const gone = {
		key: SHIP,
		instance: 0,
		voyage: 4,
		direction: "outbound",
		good: "Food",
		tonnes: 25,
		planned: true,
	} as const;
	const snap = snapshot(port("trade", { Food: [0, 25] }), origin, [gone]);
	const loads = planFreight(snap, [
		voyage({ departureAtS: 100 }),
		voyage({ key: second }),
	]);
	expect(loads[0].planned).toBe(true);
	expect(loads[1].manifest).toEqual([{ good: "Food", tonnes: 25 }]);
});

test("a voyage is bound only by its own key, instance, ordinal and direction", () => {
	const bound = {
		key: SHIP,
		instance: 0,
		voyage: 4,
		direction: "outbound",
		good: "Food",
		tonnes: 3,
		planned: true,
	} as const;
	for (const patch of [
		{ key: second },
		{ instance: 1 },
		{ voyage: 5 },
		{ direction: "return" },
	] as const) {
		const other = { ...bound, ...patch };
		const [load] = planFreight(snapshot(wanting("trade"), origin, [other]), [
			voyage(),
		]);
		expect(load.manifest).toEqual([{ good: "Food", tonnes: 12 }]);
	}
});

test("a refused voyage and an unknown origin carry nothing", () => {
	const [load] = planFreight(snapshot(wanting("refinery")), [
		voyage({
			key: "3:station-gone/traffic-00" as CarrierKey,
			from: "3:station-gone" as CarrierKey,
		}),
	]);
	expect(load).toMatchObject({
		manifest: [],
		planned: false,
		skipped: "wrong-port",
	});
});

const galaxy = generateGalaxy(47, 0);
const record = galaxy.systems[2];
const stations = generateContents(record).stations.filter(hasMarket);
const actors = buildHaulerPlans(galaxy, record.index, (i) =>
	generateContents(galaxy.systems[i]),
).map((p) => p.actor);
const policy = { freight: true, manufacture: false };

test("a real snapshot reads each system's own stations and lawful tonne goods", () => {
	const neighbour = galaxy.systems.find(
		(r) =>
			r.index !== record.index &&
			generateContents(r).stations.some((s) => s.id === stations[0].id),
	)!;
	const snap = freightSnapshot({
		seed: 47,
		records: [record, neighbour],
		deficits: {},
		atS: 0,
	});
	const mine = carrierKey(record.index, stations[0].localCarrierId);
	const theirs = carrierKey(neighbour.index, stations[0].localCarrierId);
	expect(snap.ports[mine]).toBeDefined();
	expect(snap.ports[theirs]).toBeDefined();
	for (const name of Object.keys(snap.ports[mine].goods))
		expect(commodity(name)).toMatchObject({ unit: "t", illegal: false });
	const shut = freightSnapshot({
		seed: 47,
		records: [record],
		deficits: {},
		atS: 0,
		open: (key) => key !== mine,
	});
	expect(shut.ports[mine]).toEqual({ ...snap.ports[mine], shut: true });
	const closed = { ...origin, shut: true as const };
	expect(
		planFreight(snapshot(wanting("refinery"), closed), [voyage()])[0].skipped,
	).toBe("no-stock");
});

test("a snapshot decays the market's memory to its own moment", () => {
	const key = carrierKey(record.index, stations[0].localCarrierId);
	const at = (deficits: Parameters<typeof freightSnapshot>[0]["deficits"]) =>
		freightSnapshot({ seed: 47, records: [record], deficits, atS: 1200 });
	const rested = at({});
	expect(rested.frozen).toEqual([]);
	const station = stations[0];
	for (const [good, { baseline }] of Object.entries(rested.ports[key].goods))
		expect(baseline).toBe(
			marketRow(
				commodity(good),
				record.economy,
				marketStationOf(station, 47),
				20,
			).quantity,
		);
	expect(rested.ports[key].shut).toBeUndefined();
	const [name, { baseline }] = Object.entries(rested.ports[key].goods).find(
		([, good]) => good.baseline >= 5,
	)!;
	const marked = at({ [key]: { goods: { [name]: 10 }, updatedAt: 0 } });
	expect(marked.ports[key].goods[name]).toEqual({
		baseline,
		stock: baseline - 5,
	});
});

test("the production snapshot holds unresolved lines and shut markets", () => {
	const armed = reserveMissingShipment(newWorld(47), record, actors, policy);
	const { binding } = armed.galaxies[0].missingShipments[0];
	const snap = freightStockNow(armed, record);
	expect(snap.frozen).toEqual([binding]);
	expect(Object.values(snap.ports).map((p) => Boolean(p.shut))).toEqual([
		false,
		true,
	]);
	armed.galaxies[0].missingShipments[0].resolvedAtS = 0;
	expect(freightStockNow(armed, record).frozen).toEqual([]);
});

test("a saved planned line is held to the voyage that could carry it", () => {
	const armed = reserveMissingShipment(newWorld(47), record, actors, policy);
	const wire = JSON.stringify(serializeWorld(armed));
	const reload = (patch: object) => {
		const saved = JSON.parse(wire);
		Object.assign(saved.galaxies[0].missingShipments[0].binding, patch);
		return () => parseWorld(saved);
	};
	const b = armed.galaxies[0].missingShipments[0].binding;
	const holdT = freighterCapacityT(record.seed, b.key, b.instance, "freighter");
	expect(reload({ planned: false })).toThrow("invalid planned load");
	const arrived = JSON.stringify(
		serializeWorld(advanceTo(armed, b.arrivalAtS + 1)),
	);
	expect(() => parseWorld(JSON.parse(arrived))).not.toThrow();
	const departed = JSON.parse(arrived);
	const row = departed.galaxies[0].missingShipments[0];
	row.boundAtS = b.arrivalAtS;
	row.binding.searchStartAtS = 0;
	expect(() => parseWorld(departed)).toThrow("invalid planned load");
	expect(reload({ tonnes: holdT })).toThrow("integrity check failed");
	expect(reload({ tonnes: holdT + 1 })).toThrow("planned load over the hold");
});

test("an inter-system haul keeps both systems' ports apart", () => {
	const plan = buildHaulerPlans(galaxy, record.index, (i) =>
		generateContents(galaxy.systems[i]),
	).find((p) => p.vocation === "hauler" && p.actor.hullId === "freighter")!;
	const [out, back] = haulerFreightVoyages(galaxy, plan, 0, 0);
	expect(out.from.startsWith(`${record.index}:`)).toBe(true);
	expect(out.to.startsWith(`${record.index}:`)).toBe(false);
	expect([back.from, back.to]).toEqual([out.to, out.from]);
	expect([out.direction, back.direction]).toEqual(["outbound", "return"]);
	const snap = freightSnapshot({
		seed: 47,
		records: [record, galaxy.systems[Number(out.to.split(":")[0])]],
		deficits: {},
		atS: out.departureAtS - 1,
	});
	for (const load of planFreight(snap, [out, back])) {
		expect(load.planned).toBe(true);
		expect(load.skipped).not.toBe("wrong-port");
	}
	const home = freightSnapshot({
		seed: 47,
		records: [record],
		deficits: {},
		atS: 0,
	});
	expect(planFreight(home, [out])[0].skipped).toBe("wrong-port");
});

test("a new reservation takes the planned departure line and survives a save", () => {
	const world = newWorld(47);
	expect(shipmentSearch(world, record, actors)?.freight).toBeUndefined();
	const armed = reserveMissingShipment(world, record, actors, policy);
	const [row] = armed.galaxies[0].missingShipments;
	const b = row.binding;
	expect(b.planned).toBe(true);

	const actor = actors.find((a) => a.key === b.key)!;
	const leg = flyFreighter(record, actor, 8).legs.find(
		(l) => l.voyage === b.voyage && l.direction === b.direction,
	)!;
	expect(leg.departureAtS).toBeGreaterThan(0);
	expect(b.tonnes).toBeLessThanOrEqual(
		freighterCapacityT(record.seed, b.key, b.instance, "freighter"),
	);
	const station = stations.find((s) => s.id === b.from)!;
	const source = freightSnapshot({
		seed: 47,
		records: [record],
		deficits: {},
		atS: 0,
	});
	expect(b.tonnes).toBeLessThanOrEqual(
		source.ports[carrierKey(record.index, station.localCarrierId)].goods[b.good]
			.stock,
	);

	const wire = JSON.stringify(serializeWorld(armed));
	const loaded = parseWorld(JSON.parse(wire));
	expect(loaded.galaxies[0].missingShipments[0].binding).toEqual(b);
	expect(reserveMissingShipment(loaded, record, actors, policy)).toEqual(
		loaded,
	);

	const due = shortageDueAtS(b);
	const after = advanceTo(loaded, due);
	const to = stations.find((s) => s.id === b.to)!;
	expect(
		readDeficit(
			after.galaxies[0].deficits,
			carrierKey(record.index, to.localCarrierId),
			b.good,
			due / 60,
		),
	).toBeCloseTo(b.tonnes);
});

test("an unshipped candidate reserves nothing and leaves no shortage", () => {
	const world = newWorld(47);
	for (const station of stations)
		world.galaxies[0].deficits[
			carrierKey(record.index, station.localCarrierId)
		] = {
			goods: Object.fromEntries(
				Object.keys(
					freightSnapshot({ seed: 47, records: [record], deficits: {}, atS: 0 })
						.ports[carrierKey(record.index, station.localCarrierId)].goods,
				).map((good) => [good, 63]),
			),
			updatedAt: 0,
		};
	const armed = reserveMissingShipment(world, record, actors, policy);
	expect(armed.galaxies[0].missingShipments).toEqual([]);
	const control = reserveMissingShipment(world, record, actors);
	expect(control.galaxies[0].missingShipments).toHaveLength(1);
	expect(
		control.galaxies[0].missingShipments[0].binding.planned,
	).toBeUndefined();
});
