import { freightLoadId } from "../src/freight-state";
import { carrierReading } from "../src/carrier-scan";
import { TrafficAuthority } from "../src/traffic-authority";
import { makeSystem } from "../src/sim";
import { marketStationOf } from "../src/market";
import { stationMarketScreen } from "../src/station-console";
import {
	newCommanderRecord,
	parseSave,
	serializeSave,
} from "../src/save-envelope";
import {
	SaveStore,
	memorySaveBackend,
	memorySlotLocks,
} from "../src/save-store";
import { expect, test } from "bun:test";
import { carrierKey } from "../src/carrier-key";
import {
	dispatchFreight,
	departureVoyage,
	committedManifest,
	loseFreight,
} from "../src/load-freight";
import type { FreightVoyage } from "../src/freight-plan";
import {
	advanceTo,
	commitFreight,
	setDeficits,
	freightStockNow,
	newWorld,
	observeScan,
	parseWorld,
	serializeWorld,
} from "../src/world-state";
import { generateContents } from "../src/system";
import { generateGalaxy } from "../src/galaxy";
import { flyFreighter } from "../src/freighter-voyages";
import {
	haulerFreightVoyages,
	planFreight,
	legVoyage,
} from "../src/freight-plan";
import { buildHaulerPlans } from "../src/inter-system-traffic";

const ON = { freight: true, manufacture: false };
const galaxy = generateGalaxy(47, 0);
const record = galaxy.systems[2];
const plan = buildHaulerPlans(galaxy, record.index, (i) =>
	generateContents(galaxy.systems[i]),
).find((p) => p.vocation === "local" && p.actor.hullId === "freighter")!;
const leg = flyFreighter(record, plan.actor, 1).legs[0];
const voyage = legVoyage(record, plan.actor.hullId, leg);
const atDeparture = () => advanceTo(newWorld(47), voyage.departureAtS);
const reload = (world: ReturnType<typeof newWorld>) =>
	parseWorld(serializeWorld(world));

test("a real local launch debits its origin and freezes the actual scan and drop cargo across reload", () => {
	const world = atDeparture();
	const before = freightStockNow(world, record);
	const out = dispatchFreight(world, galaxy, ON, [voyage]);
	expect(out.committed).toHaveLength(1);
	const load = out.world.galaxies[0].freight!.loads[0];
	expect(load.from).toBe(voyage.from);
	const after = freightStockNow(out.world, record);
	for (const line of load.lines) {
		expect(after.ports[load.from].goods[line.good].stock + line.units).toBe(
			before.ports[load.from].goods[line.good].stock,
		);
	}
	expect(load.lines.length).toBeGreaterThan(0);
	expect(out.world.galaxies[0].deficits).toEqual(world.galaxies[0].deficits);
	const restored = reload(out.world);
	expect(committedManifest(restored, 0, voyage)).toEqual(
		out.committed[0].manifest,
	);
	expect(dispatchFreight(restored, galaxy, ON, [voyage]).world).toBe(restored);
	const later = advanceTo(
		restored,
		voyage.departureAtS + plan.actor.schedule.cycleS * 2,
	);
	expect(committedManifest(later, 0, voyage)).toEqual(
		out.committed[0].manifest,
	);
	const lost = loseFreight(later, 0, voyage, {
		causeKind: "pirate",
		actorId: "raider",
		playerRole: "none",
	});
	expect(lost.manifest).toEqual(out.committed[0].manifest);
	expect(
		loseFreight(reload(lost.world), 0, voyage, {
			causeKind: "pirate",
			actorId: "raider",
			playerRole: "none",
		}).manifest,
	).toEqual([]);
	expect(dispatchFreight(lost.world, galaxy, ON, [voyage]).world).toBe(
		lost.world,
	);
});

test("future and disabled departures leave both the origin and cargo state untouched", () => {
	const world = atDeparture();
	expect(dispatchFreight(world, galaxy, undefined, [voyage]).world).toBe(world);
	expect(
		dispatchFreight(world, galaxy, ON, [
			{ ...voyage, departureAtS: world.gameTime + 1 },
		]).world,
	).toBe(world);
	expect(world.galaxies[0].freight).toBeUndefined();
});

test("competing launches recheck stock in time then canonical actor order", () => {
	const world = atDeparture();
	const base: FreightVoyage = { ...voyage, holdT: 1000, legacy: [] };
	const a = { ...base, key: carrierKey(record.index, "station-trade/aaa") };
	const b = { ...base, key: carrierKey(record.index, "station-trade/bbb") };
	const out = dispatchFreight(world, galaxy, ON, [b, a]);
	const reverse = dispatchFreight(world, galaxy, ON, [a, b]);
	expect(serializeWorld(out.world)).toEqual(serializeWorld(reverse.world));
	expect(out.committed.map((l) => l.voyage.key)).toEqual([a.key, b.key]);
	const before = freightStockNow(world, record).ports[voyage.from].goods;
	const after = freightStockNow(out.world, record).ports[voyage.from].goods;
	for (const good of Object.keys(before)) {
		const aboard = out.world.galaxies[0]
			.freight!.loads.flatMap((l) => l.lines)
			.filter((l) => l.good === good)
			.reduce((sum, l) => sum + l.units, 0);
		expect(after[good].stock + aboard).toBe(before[good].stock);
	}
});

test("a queued launch never loads; a real Traffic launch loads once through the production hook", () => {
	let now = 0;
	let world = newWorld(47);
	const traffic = new TrafficAuthority({
		gameTime: () => now,
		galaxy: () => galaxy,
		system: () => makeSystem(record, now),
		condition: (key) => ({
			instanceOrdinal: 0,
			condition: key === plan.actor.key ? "operational" : "destroyed",
			recovery: undefined,
		}),
		rejoinsAtS: () => 0,
		dockingStates: () => new Map(),
		laneRequests: () => new Map(),
		dock: () => ({ phase: "flying", stationId: null }),
		departures: (launches) => {
			const voyages = launches.flatMap(({ actor, route }) => {
				const v = departureVoyage({
					galaxy,
					record,
					actor,
					route,
					instance: 0,
				});
				return v ? [v] : [];
			});
			world = dispatchFreight(advanceTo(world, now), galaxy, ON, voyages).world;
		},
	});
	traffic.enter(() => {});
	for (let i = 0; !traffic.ready() && i < 2000; i++) traffic.advance();
	expect(traffic.ready()).toBe(true);
	traffic.openPlayerEvent(plan.actor.homeStationId, "lane", 0, "arrival");
	now = Math.ceil(plan.actor.schedule.departureAtS * 10) / 10;
	traffic.advance();
	expect(traffic.routes.find((r) => r.key === plan.actor.key)?.phase).toBe(
		"launch-queued",
	);
	expect(world.galaxies[0].freight).toBeUndefined();
	now += 1;
	traffic.closePlayerEvent(plan.actor.homeStationId, "lane");
	traffic.advance();
	const route = traffic.routes.find((r) => r.key === plan.actor.key)!;
	expect(route.phase).toBe("departing");
	expect(world.galaxies[0].freight!.loads).toHaveLength(1);
	expect(world.galaxies[0].freight!.loads[0].departedAtS).toBe(
		route.departureStartedAtS!,
	);
	const saved = structuredClone(world.galaxies[0].freight);
	now += 0.1;
	traffic.advance();
	expect(world.galaxies[0].freight).toEqual(saved);
});

test("the visible market and dated scanner read committed cargo without moving stock", async () => {
	const loaded = dispatchFreight(atDeparture(), galaxy, ON, [voyage]);
	const manifest = loaded.committed[0].manifest;
	const world = observeScan(
		loaded.world,
		0,
		voyage.key,
		loaded.world.gameTime,
		{
			instanceOrdinal: voyage.instance,
			voyageOrdinal: voyage.voyage,
			manifest,
		},
	);
	const read = (state: typeof world) =>
		carrierReading({
			systemSeed: record.seed,
			key: voyage.key,
			row: state.galaxies[0].knowledge[voyage.key],
			holdT: voyage.holdT,
			government: record.government,
			gameTime: state.gameTime,
		});
	expect(read(world)!.manifest).toEqual(manifest);
	expect(world.galaxies[0].freight).toEqual(loaded.world.galaxies[0].freight);
	const station = generateContents(record).stations.find(
		(s) => carrierKey(record.index, s.localCarrierId) === voyage.from,
	)!;
	const rows = stationMarketScreen({
		station: marketStationOf(station, record.seed),
		economy: record.economy,
		gameTimeMin: world.gameTime / 60,
		deficitOf: () => 0,
		cargo: {},
		holdT: 20,
		displayTL: record.displayTL,
		stockMovements: world.galaxies[0].freight!.stations[voyage.from].goods,
	});
	for (const line of world.galaxies[0].freight!.loads[0].lines) {
		const row = rows.find((r) => r.commodity.name === line.good)!;
		expect(row.listed && row.quantity).toBe(
			freightStockNow(world, record).ports[voyage.from].goods[line.good].stock,
		);
	}
	const state = { world, commander: newCommanderRecord("courier") };
	const commanderBefore = serializeSave(state).commander;
	const backend = memorySaveBackend();
	const store = new SaveStore({
		backend,
		locks: memorySlotLocks(),
		schedule: () => () => {},
		slot: "freight-launch",
		current: () => state,
	});
	store.markDirty();
	await store.flush("quit");
	const restored = parseSave(await backend.read("freight-launch", "live"));
	expect(read(restored.world)!.manifest).toEqual(manifest);
	expect(restored.world.galaxies[0].freight).toEqual(world.galaxies[0].freight);
	expect(serializeSave(restored).commander).toEqual(commanderBefore);
	expect(parseSave(serializeSave(state)).world.galaxies[0].freight).toEqual(
		world.galaxies[0].freight,
	);
});

test("empty holds and exhausted shelves commit an empty authoritative hold instead of seeded cargo", () => {
	const out = dispatchFreight(atDeparture(), galaxy, ON, [
		{ ...voyage, holdT: 0, legacy: [] },
	]);
	expect(out.committed[0].manifest).toEqual([]);
	expect(out.world.galaxies[0].freight!.loads[0].lines).toEqual([]);
	expect(out.world.galaxies[0].freight!.stations).toEqual({});
	const restored = reload(out.world);
	expect(committedManifest(restored, 0, voyage)).toEqual([]);
	const lost = loseFreight(restored, 0, voyage, {
		causeKind: "pirate",
		actorId: "raider",
		playerRole: "none",
	});
	expect(
		loseFreight(reload(lost.world), 0, voyage, {
			causeKind: "pirate",
			actorId: "raider",
			playerRole: "none",
		}).manifest,
	).toEqual([]);
});

test("a committed hold is what an incident binder sees after stock and schedule change", () => {
	const out = dispatchFreight(atDeparture(), galaxy, ON, [voyage]);
	const snapshot = freightStockNow(out.world, record);
	const planned = planFreight(snapshot, [
		{ ...voyage, departureAtS: snapshot.atS - 100, holdT: 0, legacy: [] },
	])[0];
	expect(planned.manifest).toEqual(out.committed[0].manifest);
	expect(planned.planned).toBe(true);
});

test("both systems read the home-owned inter-system hold across reload without a second debit", () => {
	const hauler = buildHaulerPlans(galaxy, record.index, (i) =>
		generateContents(galaxy.systems[i]),
	).find((p) => p.vocation === "hauler" && p.actor.hullId === "freighter")!;
	const [outbound, inbound] = haulerFreightVoyages(galaxy, hauler, 0, 0);
	const out = dispatchFreight(
		advanceTo(newWorld(47), outbound.departureAtS),
		galaxy,
		ON,
		[outbound],
	);
	expect(out.committed).toHaveLength(1);
	const restored = reload(out.world);
	expect(committedManifest(restored, 0, inbound)).toEqual(
		out.committed[0].manifest,
	);
	const returned = advanceTo(restored, inbound.departureAtS);
	const repeat = dispatchFreight(returned, galaxy, ON, [inbound]);
	expect(repeat.world).toBe(returned);
	expect(
		repeat.world.galaxies[0].freight!.stations[inbound.from],
	).toBeUndefined();
	expect(repeat.world.galaxies[0].freight!.loads[0].from).toBe(outbound.from);
});

test("an older loss stays spent after a later voyage advances the terminal cursor", () => {
	const first = dispatchFreight(atDeparture(), galaxy, ON, [voyage]).world;
	const lost = loseFreight(first, 0, voyage, {
		causeKind: "pirate",
		actorId: "raider",
		playerRole: "none",
	});
	const next = {
		...voyage,
		voyage: voyage.voyage + 1,
		departureAtS: voyage.departureAtS + 1,
		arrivalAtS: voyage.arrivalAtS + 1,
		holdT: 0,
		legacy: [],
	};
	const second = dispatchFreight(
		advanceTo(lost.world, next.departureAtS),
		galaxy,
		ON,
		[next],
	).world;
	const ended = loseFreight(second, 0, next, {
		causeKind: "pirate",
		actorId: "raider",
		playerRole: "none",
	}).world;
	const writtenOff = commitFreight(ended, 0, undefined, {
		kind: "write-off",
		id: freightLoadId(ended.galaxies[0].freight!.loads[0]),
	}).world;
	expect(committedManifest(reload(writtenOff), 0, voyage)).toEqual([]);
	expect(
		loseFreight(reload(writtenOff), 0, voyage, {
			causeKind: "pirate",
			actorId: "raider",
			playerRole: "none",
		}).manifest,
	).toEqual([]);
});

test("incoming committed cargo reserves demand without becoming stock at the destination", () => {
	const from = carrierKey(record.index, "station-trade");
	const to = carrierKey(3, "station-trade");
	const world = setDeficits(
		atDeparture(),
		0,
		{ [to]: { goods: { Food: 8 }, updatedAt: voyage.departureAtS / 60 } },
		voyage.departureAtS,
	);
	const a = {
		...voyage,
		from,
		to,
		key: carrierKey(record.index, "station-trade/aaa"),
		holdT: 100,
		legacy: [],
	};
	const b = { ...a, key: carrierKey(record.index, "station-trade/bbb") };
	const out = dispatchFreight(world, galaxy, ON, [b, a]);
	expect(out.committed[0].manifest).toEqual([{ good: "Food", tonnes: 8 }]);
	expect(out.committed[1].manifest).toEqual([]);
	expect(out.world.galaxies[0].freight!.stations[to]).toBeUndefined();
});
