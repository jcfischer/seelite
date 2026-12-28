import { expect, test } from "bun:test";
import { type CarrierKey, carrierKey } from "../src/carrier-key";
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
import { commodity, hasMarket } from "../src/market";
import { generateContents } from "../src/system";
import {
	advanceTo,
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
	expect(wide.manifest.length).toBeLessThanOrEqual(4);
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
	const { planned: _planned, ...seeded } = bound;
	const [legacy] = planFreight(
		snapshot(wanting("refinery"), origin, [seeded]),
		[voyage()],
	);
	expect(legacy.manifest).toEqual(voyage().legacy);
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

test("an inter-system haul keeps both systems' ports apart", () => {
	const plan = buildHaulerPlans(galaxy, record.index, (i) =>
		generateContents(galaxy.systems[i]),
	).find((p) => p.vocation === "hauler" && p.actor.hullId === "freighter")!;
	const [out, back] = haulerFreightVoyages(galaxy, plan, 0, 0);
	expect(out.from.startsWith(`${record.index}:`)).toBe(true);
	expect(out.to.startsWith(`${record.index}:`)).toBe(false);
	expect([back.from, back.to]).toEqual([out.to, out.from]);
	const snap = freightSnapshot({
		records: [record, galaxy.systems[Number(out.to.split(":")[0])]],
		deficits: {},
		atS: out.departureAtS - 1,
	});
	for (const load of planFreight(snap, [out, back])) {
		expect(load.planned).toBe(true);
		expect(load.skipped).not.toBe("wrong-port");
	}
	const home = freightSnapshot({ records: [record], deficits: {}, atS: 0 });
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
	const source = freightSnapshot({ records: [record], deficits: {}, atS: 0 });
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

	const tampered = JSON.parse(wire);
	const saved = tampered.galaxies[0].missingShipments[0].binding;
	saved.tonnes = 10_000;
	expect(() => parseWorld(tampered)).toThrow();
});

test("an unshipped candidate reserves nothing and leaves no shortage", () => {
	const world = newWorld(47);
	for (const station of stations)
		world.galaxies[0].deficits[
			carrierKey(record.index, station.localCarrierId)
		] = {
			goods: Object.fromEntries(
				Object.keys(
					freightSnapshot({ records: [record], deficits: {}, atS: 0 }).ports[
						carrierKey(record.index, station.localCarrierId)
					].goods,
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
