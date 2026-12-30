import { parkedTrafficProjection } from "../src/station-traffic";
import { length, sub, scale } from "../src/vec3";
import { parseMissingShipments } from "../src/missing-shipment-state";
import { missingShipmentCargo, routeLossPoint } from "../src/missing-shipment";
import {
	projectSystemTrafficAuthority,
	projectParkedTrafficActor,
	type SystemTrafficProjection,
} from "../src/station-route";
import { freighterCapacityT } from "../src/freighter-voyages";
import { localCarrierIdOfKey } from "../src/carrier-key";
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
	loseAttacked,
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
	expect(out.world.galaxies.slice(1)).toEqual(world.galaxies.slice(1));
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
	const launchesSeen: string[] = [];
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
			launchesSeen.push(...launches.map((l) => l.actor.key));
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
	expect(launchesSeen).toEqual([]);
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
	expect(launchesSeen).toEqual([plan.actor.key]);
});

test("Traffic reports a real return launch even when its lane traversal ends between projections", () => {
	let now = 0;
	let world = newWorld(47);
	const launchesSeen: SystemTrafficProjection[] = [];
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
			for (const { actor, route } of launches) {
				launchesSeen.push(route);
				const v = departureVoyage({
					galaxy,
					record,
					actor,
					route,
					instance: 0,
				});
				if (v)
					world = dispatchFreight(
						advanceTo(world, now),
						galaxy,
						route.terminalStationId === plan.actor.homeStationId
							? undefined
							: ON,
						[v],
					).world;
			}
		},
	});
	traffic.enter(() => {});
	for (let i = 0; !traffic.ready() && i < 2000; i++) traffic.advance();
	for (now = 20; now <= 500; now += 20) traffic.advance();
	expect(traffic.routes.find((r) => r.key === plan.actor.key)?.phase).toBe(
		"docked-away",
	);
	expect(launchesSeen).toHaveLength(1);
	expect(world.galaxies[0].freight).toBeUndefined();
	world = setDeficits(
		advanceTo(world, now),
		0,
		{
			[voyage.from]: { goods: { Food: 8 }, updatedAt: now / 60 },
		},
		now,
	);
	const before = freightStockNow(world, record).ports[voyage.to].goods.Food
		.stock;
	traffic.advance();
	expect(traffic.routes.find((r) => r.key === plan.actor.key)?.phase).toBe(
		"local-departure",
	);
	expect(launchesSeen).toHaveLength(2);
	const returned = world.galaxies[0].freight!.loads[0];
	expect(returned.direction).toBe("return");
	expect(returned.to).toBe(voyage.from);
	expect(returned.from).toBe(voyage.to);
	expect(returned.departedAtS).toBeLessThan(now);
	expect(returned.lines).toEqual([
		{ good: "Food", units: 8, unit: "t", recovered: 0 },
	]);
	expect(freightStockNow(world, record).ports[voyage.to].goods.Food.stock).toBe(
		before - 8,
	);
	expect(
		committedManifest(reload(world), 0, {
			key: returned.carrier,
			instance: returned.instance,
			voyage: returned.voyage,
		}),
	).toEqual(returned.manifest!);
	const saved = structuredClone(world.galaxies[0].freight);
	now += 20;
	traffic.advance();
	expect(launchesSeen).toHaveLength(2);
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
	for (const canister of g.leg.canisters.filter((c: { commodity: string }) =>
		manifest.some((l) => l.good === c.commodity),
	))
		expect(canister.freight).toEqual({
			galaxy: 0,
			id: freightLoadId({
				carrier: actor.key,
				instance: 0,
				voyage: 7,
				direction: "outbound",
			}),
		});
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
		held.lossAtS,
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

const launchRoute = (
	patch: Partial<SystemTrafficProjection> = {},
): SystemTrafficProjection => ({
	...projectParkedTrafficActor({
		actor: plan.actor,
		gameTime: voyage.departureAtS,
		projectionSystem: makeSystem(record, voyage.departureAtS),
	}),
	phase: "departing",
	visitAwayOrdinal: voyage.voyage,
	departureStartedAtS: voyage.departureAtS,
	terminalStationId: leg.from,
	destinationStationId: leg.to,
	...patch,
});

test("launch metadata requires a real departing visit and two known stations", () => {
	const base = { galaxy, record, actor: plan.actor, instance: 0 };
	for (const patch of [
		{ phase: "launch-queued" as const },
		{ departureStartedAtS: undefined },
		{ visitAwayOrdinal: undefined },
		{ terminalStationId: null },
		{ terminalStationId: "unknown-port" },
		{ destinationStationId: "unknown-port" },
	])
		expect(
			departureVoyage({ ...base, route: launchRoute(patch) }),
		).toBeUndefined();
	const outbound = departureVoyage({ ...base, route: launchRoute() })!;
	expect(outbound).toEqual({
		...voyage,
		arrivalAtS: voyage.departureAtS + plan.actor.schedule.awayS,
	});
	const back = flyFreighter(record, plan.actor, 1).legs.find(
		(l) => l.direction === "return",
	)!;
	const returned = departureVoyage({
		...base,
		route: launchRoute({
			terminalStationId: back.from,
			destinationStationId: back.to,
			departureStartedAtS: back.departureAtS,
		}),
	})!;
	expect(returned).toEqual({
		...legVoyage(record, plan.actor.hullId, back),
		arrivalAtS: back.departureAtS + plan.actor.schedule.awayS,
	});
});

test("hauler launch identity distinguishes equal station ids in different systems and keeps a late visit", () => {
	const plans = buildHaulerPlans(galaxy, record.index, (i) =>
		generateContents(galaxy.systems[i]),
	);
	const hauler = plans.find(
		(p) =>
			p.vocation === "hauler" &&
			p.actor.hullId === "freighter" &&
			localCarrierIdOfKey(haulerFreightVoyages(galaxy, p, 0, 0)[0].to) ===
				p.actor.homeStationId,
	)!;
	expect(hauler).toBeDefined();
	const pair = haulerFreightVoyages(galaxy, hauler, 0, 0);
	for (const v of pair) {
		const fromRecord = galaxy.systems[Number(v.from.split(":")[0])];
		const route = launchRoute({
			visitAwayOrdinal: 0,
			terminalStationId: localCarrierIdOfKey(v.from),
			departureStartedAtS: v.departureAtS,
		});
		const got = departureVoyage({
			galaxy,
			record: fromRecord,
			actor: hauler.actor,
			instance: 0,
			hauler,
			route,
		})!;
		expect(got).toEqual(v);
		const departedAtS = v.arrivalAtS + 10;
		const late = departureVoyage({
			galaxy,
			record: fromRecord,
			actor: hauler.actor,
			instance: 0,
			hauler,
			route: { ...route, departureStartedAtS: departedAtS },
		})!;
		expect(late).toEqual({
			...v,
			departureAtS: departedAtS,
			arrivalAtS: departedAtS + 1,
		});
	}
});

test("reader and loss lookups never take another carrier, instance or voyage", () => {
	const loaded = dispatchFreight(atDeparture(), galaxy, ON, [voyage]).world;
	const snapshot = freightStockNow(loaded, record);
	for (const patch of [
		{ key: carrierKey(record.index, "station-trade/other") },
		{ instance: voyage.instance + 1 },
		{ voyage: voyage.voyage + 1 },
	]) {
		const other = {
			...voyage,
			...patch,
			legacy: [{ good: "Food", tonnes: 1 }],
		};
		expect(committedManifest(loaded, 0, other)).toBeUndefined();
		expect(
			loseFreight(loaded, 0, other, {
				causeKind: "test",
				actorId: "other",
				playerRole: "none",
			}),
		).toEqual({ world: loaded, manifest: undefined });
		const planned = planFreight(snapshot, [other])[0];
		expect(planned.planned).toBe(false);
		expect(planned.manifest).toEqual(other.legacy);
	}
	const empty = newWorld(47);
	expect(committedManifest(empty, 0, voyage)).toBeUndefined();
	expect(
		loseFreight(empty, 0, voyage, {
			causeKind: "test",
			actorId: "none",
			playerRole: "none",
		}),
	).toEqual({ world: empty, manifest: undefined });
});

test("legacy committed lines remain authoritative without a new manifest field", () => {
	const first = dispatchFreight(atDeparture(), galaxy, ON, [voyage]).world
		.galaxies[0].freight!.loads[0];
	const { manifest: _manifest, ...old } = first;
	const loaded = commitFreight(atDeparture(), 0, ON, {
		kind: "load",
		load: old,
		available: Object.fromEntries(old.lines.map((l) => [l.good, l.units])),
	}).world;
	const expected = old.lines.map((l) => ({ good: l.good, tonnes: l.units }));
	expect(committedManifest(reload(loaded), 0, voyage)).toEqual(expected);
	expect(
		planFreight(freightStockNow(loaded, record), [voyage])[0].manifest,
	).toEqual(expected);
});

test("recovery compacts a committed loss while its terminal cursor still prevents replay", () => {
	let world = dispatchFreight(atDeparture(), galaxy, ON, [voyage]).world;
	world = loseFreight(world, 0, voyage, {
		causeKind: "test",
		actorId: "loss",
		playerRole: "none",
	}).world;
	const load = world.galaxies[0].freight!.loads[0];
	for (const line of load.lines)
		world = commitFreight(world, 0, undefined, {
			kind: "recover",
			id: freightLoadId(load),
			good: line.good,
			units: line.units,
			station: load.from,
		}).world;
	expect(world.galaxies[0].freight!.loads).toEqual([]);
	expect(committedManifest(reload(world), 0, voyage)).toEqual([]);
	const next = { ...voyage, instance: 1, holdT: 0, legacy: [] };
	world = dispatchFreight(world, galaxy, ON, [next]).world;
	world = loseFreight(world, 0, next, {
		causeKind: "test",
		actorId: "loss",
		playerRole: "none",
	}).world;
	expect(
		committedManifest(world, 0, { ...voyage, voyage: voyage.voyage + 100 }),
	).toEqual([]);
	expect(
		committedManifest(world, 0, { ...next, voyage: next.voyage + 1 }),
	).toBeUndefined();
	expect(committedManifest(world, 0, { ...next, instance: 2 })).toBeUndefined();
});

test("dispatch honors game-time order, zero-time departures and noncommercial refusals", () => {
	const world = atDeparture();
	const a = {
		...voyage,
		key: carrierKey(record.index, "station-trade/a"),
		holdT: 1000,
		legacy: [],
	};
	const b = {
		...a,
		key: carrierKey(record.index, "station-trade/z"),
		departureAtS: a.departureAtS - 1,
	};
	expect(
		dispatchFreight(world, galaxy, ON, [a, b]).committed.map(
			(l) => l.voyage.key,
		),
	).toEqual([b.key, a.key]);
	expect(
		dispatchFreight(newWorld(47), galaxy, ON, [{ ...voyage, departureAtS: 0 }])
			.committed,
	).toHaveLength(1);
	for (const patch of [
		{ departureAtS: -1 },
		{ from: voyage.to, to: voyage.to },
		{ hullId: "courier" as const },
		{ from: carrierKey(record.index, "unknown") },
	])
		expect(
			dispatchFreight(world, galaxy, ON, [{ ...voyage, ...patch }]).world,
		).toBe(world);
});

test("manifest diagnostics name malformed saved rows", () => {
	expect(() =>
		commitFreight(atDeparture(), 0, ON, {
			kind: "load",
			load: {
				carrier: voyage.key,
				instance: 0,
				voyage: 0,
				direction: "outbound",
				from: voyage.from,
				to: voyage.to,
				owner: voyage.from,
				departedAtS: voyage.departureAtS,
				arrivalAtS: voyage.arrivalAtS,
				lines: [
					{ good: "Food", units: 0, unit: "t" },
					{ good: "Computers", units: 1, unit: "t" },
				],
			},
			available: { Food: 0, Computers: 1 },
		}),
	).toThrow("freight: units is not a whole number of at least 1");
	expect(() => parseFreightManifest({})).toThrow("manifest is not a list");
	expect(() => parseFreightManifest([null])).toThrow(
		"manifest line is not an object",
	);
	const base = dispatchFreight(atDeparture(), galaxy, ON, [voyage]).world
		.galaxies[0].freight!.loads[0];
	const available = Object.fromEntries(
		base.lines.map((l) => [l.good, l.units]),
	);
	const otherGood = CARGO_COMMODITIES.find(
		(g) =>
			g.unit === "t" &&
			!g.illegal &&
			!base.manifest!.some((l) => l.good === g.name),
	)!;
	expect(() =>
		commitFreight(atDeparture(), 0, ON, {
			kind: "load",
			load: {
				...base,
				manifest: base.manifest!.map((l) =>
					l.good === base.lines[0].good ? { ...l, good: otherGood.name } : l,
				),
			},
			available,
		}),
	).toThrow("manifest differs from committed cargo");
	for (const manifest of [
		base.manifest!.map((l) => ({ ...l, tonnes: l.tonnes + 1 })),
		base.manifest!.map((l) => ({ ...l, good: "Food" })),
	])
		expect(() =>
			commitFreight(atDeparture(), 0, ON, {
				kind: "load",
				load: { ...base, manifest },
				available,
			}),
		).toThrow();
	expect(() =>
		commitFreight(atDeparture(), 0, ON, {
			kind: "load",
			load: {
				...base,
				lines: [{ good: "Gold", unit: "kg", units: 1 }],
				manifest: [{ good: "Gold", tonnes: 1 }],
			},
			available: { Gold: 1 },
		}),
	).toThrow("manifest differs from committed cargo");
});

const cargoCase = () => {
	const actors = buildHaulerPlans(galaxy, record.index, (i) =>
		generateContents(galaxy.systems[i]),
	).map((p) => p.actor);
	const search = shipmentSearch(newWorld(47), record, actors, ON)!;
	const armed = reserveMissingShipment(newWorld(47), record, actors, ON);
	const row = armed.galaxies[0].missingShipments[0];
	const b = row.binding;
	const actor = actors.find((a) => a.key === b.key)!;
	const leg = flyFreighter(record, actor, 8).legs.find(
		(l) => l.voyage === b.voyage && l.direction === b.direction,
	)!;
	const v = { ...legVoyage(record, actor.hullId, leg), holdT: 1, legacy: [] };
	const candidate = {
		...b,
		lossPos: replayMissingShipment(record, actor, b, b.lossAtS).pos,
	};
	return { search, armed, row, b, actor, leg, v, candidate };
};

test("arming an incident reads the actual committed line and its durable departure witness", () => {
	const c = cargoCase();
	const loaded = dispatchFreight(
		advanceTo(newWorld(47), c.v.departureAtS),
		galaxy,
		ON,
		[c.v],
	).world;
	const actual = loaded.galaxies[0].freight!.loads[0];
	const expected = missingShipmentCargo(actual.manifest!)!;
	const armed = armMissingShipment(loaded, c.search, c.candidate);
	expect(armed.galaxies[0].missingShipments).toHaveLength(1);
	expect(armed.galaxies[0].missingShipments[0].binding).toMatchObject({
		...expected,
		planned: true,
		loadedAtS: actual.departedAtS,
	});
	expect(reload(armed).galaxies[0].missingShipments[0].binding).toEqual(
		armed.galaxies[0].missingShipments[0].binding,
	);
	const { manifest: _manifest, ...oldLoad } = actual;
	const legacy = commitFreight(
		advanceTo(newWorld(47), c.v.departureAtS),
		0,
		ON,
		{
			kind: "load",
			load: oldLoad,
			available: Object.fromEntries(
				oldLoad.lines.map((l) => [l.good, l.units]),
			),
		},
	).world;
	expect(
		armMissingShipment(legacy, c.search, c.candidate).galaxies[0]
			.missingShipments[0].binding,
	).toMatchObject({ ...expected, loadedAtS: actual.departedAtS });
	for (const patch of [
		{ key: carrierKey(record.index, "station-trade/other") },
		{ instance: c.v.instance + 1 },
		{ voyage: c.v.voyage + 1 },
	]) {
		const other = dispatchFreight(
			advanceTo(newWorld(47), c.v.departureAtS),
			galaxy,
			ON,
			[{ ...c.v, ...patch }],
		).world;
		const result = armMissingShipment(other, c.search, c.candidate);
		expect(
			result.galaxies[0].missingShipments[0].binding.loadedAtS,
		).toBeUndefined();
		expect(result.galaxies[0].missingShipments[0].binding.tonnes).toBe(
			c.b.tonnes,
		);
	}
	const spent = loseFreight(loaded, 0, c.v, {
		causeKind: "test",
		actorId: "loss",
		playerRole: "none",
	}).world;
	expect(armMissingShipment(spent, c.search, c.candidate)).toBe(spent);
	expect(
		armMissingShipment(loaded, c.search, {
			...c.candidate,
			scheduledDepartureAtS: actual.departedAtS + 1,
		}),
	).toBe(loaded);
	const empty = dispatchFreight(
		advanceTo(newWorld(47), c.v.departureAtS),
		galaxy,
		ON,
		[{ ...c.v, holdT: 0 }],
	).world;
	expect(armMissingShipment(empty, c.search, c.candidate)).toBe(empty);
	for (const now of [c.b.departureAtS, c.b.arrivalAtS + 1]) {
		const without = advanceTo(newWorld(47), now);
		expect(
			armMissingShipment(
				without,
				{ ...c.search, bindingAtS: now },
				c.candidate,
			),
		).toBe(without);
	}
});

test("incident reconciliation changes only the loaded identity and drops an empty forecast", () => {
	const c = cargoCase();
	for (const patch of [
		{ key: carrierKey(record.index, "station-trade/other") },
		{ instance: c.v.instance + 1 },
		{ voyage: c.v.voyage + 1 },
	]) {
		const out = dispatchFreight(
			advanceTo(c.armed, c.v.departureAtS),
			galaxy,
			ON,
			[
				{
					...c.v,
					...patch,
					holdT: freighterCapacityT(
						record.seed,
						patch.key ?? c.v.key,
						patch.instance ?? c.v.instance,
						c.v.hullId,
					),
				},
			],
		).world;
		expect(out.galaxies[0].missingShipments[0].binding).toEqual(c.b);
	}
	const empty = dispatchFreight(
		advanceTo(c.armed, c.v.departureAtS),
		galaxy,
		ON,
		[{ ...c.v, holdT: 0 }],
	).world;
	expect(empty.galaxies[0].missingShipments).toEqual([]);
	expect(empty.galaxies[0].freight!.stations).toEqual({});
	expect(() => reload(empty)).not.toThrow();
	const closed = structuredClone(c.armed);
	closed.galaxies[0].missingShipments[0].phase = "lost";
	const kept = dispatchFreight(
		{ ...closed, gameTime: c.v.departureAtS },
		galaxy,
		ON,
		[c.v],
	).world;
	expect(kept.galaxies[0].missingShipments[0]).toEqual(
		closed.galaxies[0].missingShipments[0],
	);
	for (const lossAtS of [c.v.departureAtS - 1, c.v.departureAtS]) {
		const stale = structuredClone(c.armed);
		stale.galaxies[0].missingShipments[0].binding.lossAtS = lossAtS;
		expect(
			dispatchFreight({ ...stale, gameTime: c.v.departureAtS }, galaxy, ON, [
				c.v,
			]).world.galaxies[0].missingShipments,
		).toEqual([]);
	}
});

test("a refused later load drops its forecast and preserves earlier cargo across reload", () => {
	const c = cargoCase();
	const scheduled = advanceTo(c.armed, c.v.departureAtS);
	expect(dispatchFreight(scheduled, galaxy, undefined, [c.v]).world).toBe(
		scheduled,
	);
	const accepted = reload(dispatchFreight(scheduled, galaxy, ON, [c.v]).world);
	expect(dispatchFreight(accepted, galaxy, ON, [c.v]).world).toBe(accepted);
	const earlier = { ...c.v, voyage: c.v.voyage - 1, departureAtS: 0 };
	expect(earlier.voyage).toBeGreaterThanOrEqual(0);
	const loaded = dispatchFreight(newWorld(47), galaxy, ON, [earlier]).world;
	const armed = armMissingShipment(loaded, c.search, c.candidate);
	expect(armed.galaxies[0].missingShipments).toHaveLength(1);
	const otherRecord = galaxy.systems[8];
	const crowded = reserveMissingShipment(
		armed,
		otherRecord,
		buildHaulerPlans(galaxy, otherRecord.index, (i) =>
			generateContents(galaxy.systems[i]),
		).map((p) => p.actor),
		ON,
	);
	expect(crowded.galaxies[0].missingShipments).toHaveLength(2);
	const control = crowded.galaxies[0].missingShipments[1];
	const before = advanceTo(reload(crowded), c.v.departureAtS);
	const out = dispatchFreight(before, galaxy, ON, [c.v]);
	expect(out.committed).toEqual([]);
	expect(out.world.galaxies[0].missingShipments).toEqual([control]);
	expect(out.world.galaxies[0].freight).toEqual(before.galaxies[0].freight);
	const restored = reload(out.world);
	expect(dispatchFreight(restored, galaxy, ON, [c.v]).world).toBe(restored);
	const afterLoss = advanceTo(restored, c.b.lossAtS + 1);
	expect(afterLoss.galaxies[0].missingShipments).toEqual([control]);
	expect(committedManifest(afterLoss, 0, earlier)).toEqual(
		loaded.galaxies[0].freight!.loads[0].manifest!,
	);
	expect(afterLoss.galaxies[0].freight!.loads[0].loss).toBeUndefined();
});

test("losing a real attacked freighter spends its committed hold with saved provenance", () => {
	const attackRecord = galaxy.systems[8];
	const fresh = newWorld(47);
	const later = {
		...fresh,
		galaxies: fresh.galaxies.map((env, i) =>
			i ? env : { ...env, shipmentCadence: { heard: 1, jumpsLeft: 0 } },
		),
	};
	const actors = buildHaulerPlans(galaxy, attackRecord.index, (i) =>
		generateContents(galaxy.systems[i]),
	).map((p) => p.actor);
	const armed = reserveMissingShipment(later, attackRecord, actors, ON);
	const b = armed.galaxies[0].missingShipments[0].binding;
	const actor = actors.find((a) => a.key === b.key)!;
	const leg = flyFreighter(attackRecord, actor, b.voyage + 2).legs.find(
		(l) => l.voyage === b.voyage && l.direction === b.direction,
	)!;
	const v = legVoyage(attackRecord, actor.hullId, leg);
	const loaded = dispatchFreight(advanceTo(armed, v.departureAtS), galaxy, ON, [
		v,
	]).world;
	expect(loaded.galaxies[0].freight!.loads[0].lines.length).toBeGreaterThan(0);
	const attacked = advanceTo(loaded, b.lossAtS + 1);
	const row = attacked.galaxies[0].missingShipments[0];
	expect(row.phase).toBe("attacked");
	const lost = loseAttacked(attacked, 0, row, attacked.gameTime);
	expect(lost.galaxies[0].missingShipments[0].phase).toBe("lost");
	expect(lost.galaxies[0].freight!.loads[0].loss).toEqual({
		atS: attacked.gameTime,
		cause: { causeKind: "shipment-loss", actorId: b.key, playerRole: "none" },
	});
	const restored = reload(lost);
	expect(restored.galaxies[0].freight).toEqual(lost.galaxies[0].freight);
	const replay = loseFreight(restored, 0, v, {
		causeKind: "replay",
		actorId: b.key,
		playerRole: "none",
	});
	expect(replay.world).toBe(restored);
	expect(replay.manifest).toEqual([]);
});

test("an autonomous incident loss spends its matching cargo and preserves every other load", () => {
	for (const contrast of ["carrier", "instance", "voyage"] as const) {
		const c = cargoCase();
		const instance = contrast === "instance" ? 1 : c.v.instance;
		const ordinal = contrast === "voyage" ? c.v.voyage + 1 : c.v.voyage;
		const leg = flyFreighter(record, c.actor, ordinal + 2, {
			instance,
		}).legs.find((l) => l.voyage === ordinal && l.direction === c.v.direction)!;
		const point = routeLossPoint(record, c.actor, leg)!;
		const { manifest: _manifest, ...identity } = leg;
		const binding = {
			...c.b,
			...identity,
			good: c.b.good,
			tonnes: 1,
			planned: true as const,
			searchStartAtS: 0,
			enRoute: true as const,
			lossAtS: point.lossAtS,
		};
		let world = structuredClone(c.armed);
		world.galaxies[0].missingShipments[0] = { ...c.row, binding };
		if (instance)
			world.galaxies[0].objective[c.b.key] = {
				instanceOrdinal: instance,
				condition: "operational",
			};
		const otherCarrier =
			contrast === "carrier"
				? carrierKey(record.index, "station-trade/aaa")
				: c.b.key;
		const other = {
			carrier: otherCarrier,
			instance: 0,
			voyage: c.v.voyage,
			direction: c.v.direction,
			from: c.v.from,
			to: c.v.to,
			owner: c.v.from,
			departedAtS: 0,
			arrivalAtS: point.lossAtS + 1000,
			lines:
				contrast === "carrier"
					? []
					: [{ good: "Food", unit: "t" as const, units: 1 }],
			manifest: contrast === "carrier" ? [] : [{ good: "Food", tonnes: 1 }],
		};
		world = commitFreight(world, 0, ON, {
			kind: "load",
			load: other,
			available: { Food: 1 },
		}).world;
		if (contrast !== "carrier")
			world = loseFreight(
				world,
				0,
				{ key: otherCarrier, instance: 0, voyage: c.v.voyage },
				{ causeKind: "old-loss", actorId: "old", playerRole: "none" },
			).world;
		const prior = structuredClone(world.galaxies[0].freight!.loads[0]);
		const v = {
			...legVoyage(record, c.actor.hullId, leg),
			holdT: 1,
			legacy: [],
		};
		world = advanceTo(world, v.departureAtS);
		world = commitFreight(
			world,
			0,
			{ freight: true, manufacture: true },
			{
				kind: "produce",
				station: v.from,
				goods: { Machinery: 1 },
				available: {},
			},
		).world;
		const available = freightStockNow(world, record).ports[v.from].goods
			.Machinery.stock;
		world = commitFreight(world, 0, ON, {
			kind: "load",
			load: {
				carrier: v.key,
				instance,
				voyage: ordinal,
				direction: v.direction,
				from: v.from,
				to: v.to,
				owner: v.from,
				departedAtS: v.departureAtS,
				arrivalAtS: v.arrivalAtS,
				lines: [{ good: "Machinery", unit: "t", units: 1 }],
				manifest: [{ good: "Machinery", tonnes: 1 }],
			},
			available: { Machinery: available },
		}).world;
		world = advanceTo(world, point.lossAtS + 1);
		const actual = world.galaxies[0].freight!.loads.find(
			(l) =>
				l.carrier === v.key && l.instance === instance && l.voyage === ordinal,
		)!;
		expect(actual.loss).toEqual({
			atS: point.lossAtS,
			cause: { causeKind: "shipment-loss", actorId: v.key, playerRole: "none" },
		});
		expect(
			world.galaxies[0].freight!.loads.find(
				(l) => freightLoadId(l) === freightLoadId(other),
			),
		).toEqual(prior);
		expect(() => reload(world)).not.toThrow();
	}
});

test("both saved incident forms validate cargo witnesses and keep the legacy future-only rule", () => {
	const c = cargoCase();
	const loaded = dispatchFreight(
		advanceTo(c.armed, c.v.departureAtS),
		galaxy,
		ON,
		[c.v],
	).world;
	const row = loaded.galaxies[0].missingShipments[0];
	for (const patch of [
		{ loadedAtS: -1 },
		{ loadedAtS: c.v.departureAtS + 1 },
		{ planned: false },
	])
		expect(() =>
			parseMissingShipments(
				{
					list: [{ ...row, binding: { ...row.binding, ...patch } }],
					single: undefined,
				},
				47,
				0,
				loaded.gameTime,
			),
		).toThrow("invalid committed cargo departure");
	expect(() =>
		parseMissingShipments(
			{
				list: [{ ...c.row, binding: { ...c.b, planned: false } }],
				single: undefined,
			},
			47,
			0,
			c.v.departureAtS,
		),
	).toThrow("invalid planned load");
	const equalLeg = flyFreighter(record, c.actor, 8, {
		searchStartAtS: c.b.departureAtS,
	}).legs.find(
		(l) => l.voyage === c.b.voyage && l.direction === c.b.direction,
	)!;
	const { manifest: _manifest, ...equalIdentity } = equalLeg;
	const equal = {
		...c.row,
		boundAtS: equalLeg.departureAtS,
		binding: {
			...c.b,
			...equalIdentity,
			searchStartAtS: undefined,
			lossAtS: routeLossPoint(record, c.actor, equalLeg)!.lossAtS,
		},
	};
	expect(() =>
		parseMissingShipments(
			{ list: [equal], single: undefined },
			47,
			0,
			c.v.departureAtS,
		),
	).toThrow("invalid planned load");
});

test("incoming freight reserves only the outstanding demand at the same destination", () => {
	const to = carrierKey(3, "station-trade");
	const other = carrierKey(4, "station-trade");
	const world = setDeficits(
		atDeparture(),
		0,
		{
			[to]: { goods: { Food: 8 }, updatedAt: voyage.departureAtS / 60 },
			[other]: { goods: { Food: 8 }, updatedAt: voyage.departureAtS / 60 },
		},
		voyage.departureAtS,
	);
	const a = {
		...voyage,
		to,
		key: carrierKey(record.index, "station-trade/a"),
		holdT: 3,
		legacy: [],
	};
	const b = {
		...a,
		key: carrierKey(record.index, "station-trade/b"),
		holdT: 100,
	};
	const first = dispatchFreight(world, galaxy, ON, [a]);
	expect(first.committed[0].manifest).toEqual([{ good: "Food", tonnes: 3 }]);
	expect(
		dispatchFreight(first.world, galaxy, ON, [b]).committed[0].manifest,
	).toEqual([{ good: "Food", tonnes: 5 }]);
	expect(
		dispatchFreight(first.world, galaxy, ON, [{ ...b, to: other }]).committed[0]
			.manifest,
	).toEqual([{ good: "Food", tonnes: 8 }]);
	const lost = loseFreight(first.world, 0, a, {
		causeKind: "test",
		actorId: "loss",
		playerRole: "none",
	}).world;
	expect(dispatchFreight(lost, galaxy, ON, [b]).committed[0].manifest).toEqual([
		{ good: "Food", tonnes: 8 },
	]);
	const unknown = carrierKey(3, "unknown-port");
	const legacy = commitFreight(world, 0, ON, {
		kind: "load",
		load: {
			carrier: a.key,
			instance: 0,
			voyage: 0,
			direction: "outbound",
			from: a.from,
			to: unknown,
			owner: a.from,
			departedAtS: world.gameTime,
			arrivalAtS: world.gameTime + 1000,
			lines: [{ good: "Gold", unit: "kg", units: 1 }],
		},
		available: { Gold: 1 },
	}).world;
	expect(
		dispatchFreight(legacy, galaxy, ON, [{ ...b, to: unknown }]).world,
	).toBe(legacy);
	expect(
		dispatchFreight(legacy, galaxy, ON, [b]).committed[0].manifest,
	).toEqual([{ good: "Food", tonnes: 8 }]);
});

test("launch poses start in the real berth, follow their velocities and release only their origin berth", () => {
	const activeVisit = {
		departureAtS: leg.scheduledDepartureAtS,
		launchReadyAtS: leg.scheduledDepartureAtS,
		awayOrdinal: leg.voyage,
		homeBerthId: leg.homeBerthId,
	};
	const cruiseCache = new Map();
	const project = (gameTime: number) =>
		projectSystemTrafficAuthority({
			record,
			actor: plan.actor,
			gameTime,
			activeVisit,
			cruiseCache,
		});
	const first = project(leg.departureAtS + 1e-7);
	expect(first.phase).toBe("departing");
	const parked = parkedTrafficProjection(
		makeSystem(record, leg.departureAtS),
		plan.actor.homeStationId,
		first.berthId!,
		plan.actor,
		leg.departureAtS,
	);
	expect(length(sub(first.pos, parked.pos))).toBeLessThan(1e-4);
	const t = leg.departureAtS + 0.5;
	const current = project(t);
	const finiteVelocity = scale(
		sub(project(t + 0.01).pos, project(t - 0.01).pos),
		50,
	);
	expect(length(sub(current.vel, finiteVelocity))).toBeLessThan(1e-4);
	expect(current.laneRequest).toEqual({
		participant: { kind: "carrier", key: plan.actor.key },
		readyAt: current.departureStartedAtS!,
		kind: "launch",
	});
	expect(current.originBerthOccupied).toBe(true);
	const back = flyFreighter(record, plan.actor, 1).legs.find(
		(l) => l.direction === "return",
	)!;
	const returning = project(back.departureAtS + 0.01);
	expect(returning.phase).toBe("departing");
	expect(returning.originBerthOccupied).toBe(false);
	expect(returning.laneRequest?.kind).toBe("launch");
	const aloneRecord = galaxy.systems[3];
	const aloneActor = buildHaulerPlans(galaxy, 3, (i) =>
		generateContents(galaxy.systems[i]),
	).find(
		(p) => p.vocation === "local" && p.actor.hullId === "freighter",
	)!.actor;
	const alone = projectSystemTrafficAuthority({
		record: aloneRecord,
		actor: aloneActor,
		gameTime: aloneActor.schedule.departureAtS + 0.01,
	});
	expect(alone.phase).toBe("departing");
	expect(alone.destinationStationId).toBeNull();
});

test("Traffic's launch notification excludes stale, future and incomplete projections", () => {
	let now = 0;
	let projection: Partial<SystemTrafficProjection> = {};
	const seen: string[] = [];
	const traffic = new TrafficAuthority(
		{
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
			departures: (rows) => seen.push(...rows.map((r) => r.actor.key)),
		},
		(input) => ({
			...projectParkedTrafficActor({
				actor: input.actor,
				gameTime: input.gameTime,
				projectionSystem: input.projectionSystem!,
			}),
			...projection,
		}),
	);
	traffic.enter(() => {});
	for (let i = 0; !traffic.ready() && i < 2000; i++) traffic.advance();
	for (const patch of [
		{ phase: "departing" as const, departureStartedAtS: undefined },
		{ phase: "local-departure" as const, departureStartedAtS: 0.2 },
		{ phase: "departing" as const, departureStartedAtS: 10 },
	]) {
		now += 0.1;
		projection = patch;
		traffic.advance();
		expect(seen).toEqual([]);
	}
	now += 0.1;
	projection = { phase: "departing", departureStartedAtS: now };
	traffic.advance();
	expect(seen).toEqual([plan.actor.key]);
	now += 0.1;
	traffic.advance();
	expect(seen).toEqual([plan.actor.key]);
});

test("a real loading at the nominal loss instant cannot be rebound to that earlier clock event", () => {
	const c = cargoCase();
	const now = c.b.arrivalAtS + 1;
	const v = { ...c.v, departureAtS: c.b.lossAtS, arrivalAtS: now + 1000 };
	const loaded = dispatchFreight(advanceTo(newWorld(47), now), galaxy, ON, [
		v,
	]).world;
	expect(loaded.galaxies[0].freight!.loads).toHaveLength(1);
	expect(
		armMissingShipment(loaded, { ...c.search, bindingAtS: now }, c.candidate),
	).toBe(loaded);
});
