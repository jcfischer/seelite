import { replayMissingShipment } from "../src/missing-shipment";
import { parseFreedShortages } from "../src/missing-shipment-state";
import { parseFreightManifest } from "../src/freight-state";
import { CARGO_COMMODITIES } from "../src/market";
import { MANIFEST_LINES } from "../src/carrier-manifest";
import { carrierHitGame, carrierWith } from "./lib/carrier-hit-game";
import { TOP_RUNGS } from "../src/ladder";
import { hullReachFrom } from "../src/hull-reach";
import { newCommander, transactAtStation } from "../src/station-commerce";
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
	reserveMissingShipment,
	shipmentSearch,
	armMissingShipment,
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
	expect(load).toMatchObject({
		carrier: voyage.key,
		instance: voyage.instance,
		voyage: voyage.voyage,
		direction: voyage.direction,
		from: voyage.from,
		to: voyage.to,
		owner: voyage.from,
		departedAtS: voyage.departureAtS,
		arrivalAtS: voyage.arrivalAtS,
	});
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
	const till = {
		commander: { ...newCommander("freighter"), credits: 1_000_000 },
		deficits: world.galaxies[0].deficits,
		station: marketStationOf(station, record.seed),
		stationKey: voyage.from,
		economy: record.economy,
		gameTimeMin: world.gameTime / 60,
		displayTL: record.displayTL,
		entrustedT: 0,
		rungs: TOP_RUNGS,
		hullReach: (hull: Parameters<typeof hullReachFrom>[2]) =>
			hullReachFrom(galaxy.systems, record, hull),
	};
	for (const line of world.galaxies[0].freight!.loads[0].lines) {
		const row = rows.find((r) => r.commodity.name === line.good)!;
		const action = {
			type: "buy-commodity" as const,
			commodity: line.good,
			quantity: (row.quantity ?? 0) + 1,
		};
		const refused = transactAtStation({
			...till,
			stockMovements: world.galaxies[0].freight!.stations[voyage.from].goods,
			action,
		});
		expect(refused.reason).toBe("insufficient-shelf");
		expect(refused.commander).toBe(till.commander);
		expect(transactAtStation({ ...till, action }).accepted).toBe(true);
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

test("a real carrier destruction drops the committed cargo once, including after a loss reload", async () => {
	const actor = carrierWith("freighter", "clean");
	const run = await carrierHitGame(actor);
	const g = run.game;
	const now = g.world.gameTime;
	const manifest = [
		{ good: "Food", tonnes: 3 },
		{ good: "Computers", tonnes: 2 },
	];
	g.commerceWorld = commitFreight(advanceTo(g.commerceWorld, now), 0, ON, {
		kind: "load",
		load: {
			carrier: actor.key,
			instance: 0,
			voyage: 7,
			direction: "outbound",
			from: carrierKey(g.world.system.record.index, "station-trade"),
			to: carrierKey(g.world.system.record.index, "station-refinery"),
			owner: carrierKey(g.world.system.record.index, "station-trade"),
			departedAtS: now,
			arrivalAtS: now + 1000,
			lines: manifest.map((l) => ({
				good: l.good,
				units: l.tonnes,
				unit: "t",
			})),
			manifest,
		},
		available: { Food: 3, Computers: 2 },
	}).world;
	run.gun(1);
	run.condition({ fore: 0, aft: 0, hull: 1 });
	const fight = run.fight();
	run.gun(10);
	const cargo = () =>
		g.leg.canisters
			.filter(
				(c: { commodity?: string }) =>
					c.commodity === "Food" || c.commodity === "Computers",
			)
			.map((c: { commodity: string; tonnes: number }) => ({
				good: c.commodity,
				tonnes: c.tonnes,
			}));
	expect(cargo()).toEqual(manifest);
	expect(g.commerceWorld.galaxies[0].freight.loads[0].loss.atS).toBe(
		g.world.gameTime,
	);
	g.commerceWorld = reload(g.commerceWorld);
	g.scrapTrafficCarrier(actor, fight, 0, manifest);
	expect(cargo()).toEqual(manifest);
});

test("a real incident keeps its flight binding and adopts only the cargo loaded after a delayed launch", () => {
	const actors = buildHaulerPlans(galaxy, record.index, (i) =>
		generateContents(galaxy.systems[i]),
	).map((p) => p.actor);
	const armed = reserveMissingShipment(newWorld(47), record, actors, ON);
	const b = armed.galaxies[0].missingShipments[0].binding;
	const actor = actors.find((a) => a.key === b.key)!;
	const leg = flyFreighter(record, actor, 8).legs.find(
		(l) => l.voyage === b.voyage && l.direction === b.direction,
	)!;
	const v = {
		...legVoyage(record, actor.hullId, leg),
		departureAtS: leg.departureAtS + 1,
	};
	const loaded = dispatchFreight(advanceTo(armed, v.departureAtS), galaxy, ON, [
		v,
	]).world;
	expect(loaded.galaxies[0].freight!.loads[0].departedAtS).toBe(v.departureAtS);
	expect(loaded.galaxies[0].missingShipments[0].binding.departureAtS).toBe(
		b.departureAtS,
	);
	expect(() => reload(loaded)).not.toThrow();
	const held = loaded.galaxies[0].missingShipments[0].binding;
	expect(held.loadedAtS).toBe(v.departureAtS);
	const now = held.arrivalAtS + 1;
	const past = { boundAtS: now, binding: { ...held, searchStartAtS: 0 } };
	expect(parseFreedShortages([past], 47, 0, now, [])[0].binding).toEqual(
		past.binding,
	);
	for (const loadedAtS of [
		NaN,
		-1,
		held.scheduledDepartureAtS - 1,
		held.lossAtS + 1,
		now + 1,
	])
		expect(() =>
			parseFreedShortages(
				[{ ...past, binding: { ...past.binding, loadedAtS } }],
				47,
				0,
				now,
				[],
			),
		).toThrow("invalid committed cargo departure");
	expect(() =>
		parseFreedShortages(
			[{ ...past, binding: { ...past.binding, loadedAtS: undefined } }],
			47,
			0,
			now,
			[],
		),
	).toThrow("invalid planned load");
	expect(committedManifest(loaded, 0, v)).toContainEqual({
		good: held.good,
		tonnes: held.tonnes,
	});
});

test("saved committed manifests are bounded and cannot disagree with the debited cargo", () => {
	expect(() =>
		parseFreightManifest(
			CARGO_COMMODITIES.slice(0, MANIFEST_LINES.max + 1).map((g) => ({
				good: g.name,
				tonnes: 1,
			})),
		),
	).toThrow("too many manifest lines");
	expect(() =>
		parseFreightManifest([
			{ good: "Food", tonnes: 1 },
			{ good: "Food", tonnes: 2 },
		]),
	).toThrow("duplicate manifest good");
	for (const tonnes of [0, -1, 1.5, Infinity])
		expect(() => parseFreightManifest([{ good: "Food", tonnes }])).toThrow(
			"tonnes",
		);
	const world = atDeparture();
	const loaded = dispatchFreight(world, galaxy, ON, [voyage]).world.galaxies[0]
		.freight!.loads[0];
	expect(() =>
		commitFreight(world, 0, ON, {
			kind: "load",
			load: { ...loaded, manifest: [] },
			available: Object.fromEntries(loaded.lines.map((l) => [l.good, l.units])),
		}),
	).toThrow("manifest differs from committed cargo");
});

test("a stale incident cannot bind cargo that did not depart until after its loss", () => {
	const actors = buildHaulerPlans(galaxy, record.index, (i) =>
		generateContents(galaxy.systems[i]),
	).map((p) => p.actor);
	const search = shipmentSearch(newWorld(47), record, actors, ON)!;
	const armed = reserveMissingShipment(newWorld(47), record, actors, ON);
	const b = armed.galaxies[0].missingShipments[0].binding;
	const actor = actors.find((a) => a.key === b.key)!;
	const leg = flyFreighter(record, actor, 8).legs.find(
		(l) => l.voyage === b.voyage && l.direction === b.direction,
	)!;
	const departureAtS = b.arrivalAtS + 1;
	const late = {
		...legVoyage(record, actor.hullId, leg),
		departureAtS,
		arrivalAtS: departureAtS + 1000,
	};
	const loaded = dispatchFreight(
		advanceTo(newWorld(47), departureAtS),
		galaxy,
		ON,
		[late],
	).world;
	search.bindingAtS = departureAtS;
	const candidate = {
		...b,
		lossPos: replayMissingShipment(record, actor, b, b.lossAtS).pos,
	};
	expect(armMissingShipment(loaded, search, candidate)).toBe(loaded);
	expect(loaded.galaxies[0].missingShipments).toEqual([]);
	expect(() => reload(loaded)).not.toThrow();
});
