import { FreighterIncident } from "../src/freighter-incident";
import { missingShipmentWreck } from "../src/missing-shipment-wreck";
import { STOCK_SCOOP } from "../src/raider-wreck";
import { offerAid } from "./helpers/offer-aid";
import { INCIDENT_WRECK_S } from "../src/incident-time";
import { haulerFreightVoyages } from "../src/freight-plan";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import { newWorld } from "../src/world-state";

import { findLoad } from "../src/freight-state";
import { laterCase } from "./helpers/later-case";
import { deliveryDueS } from "../src/incident-time";
import { settleFreightAway } from "../src/settle-freight";
import { committedManifest } from "../src/load-freight";

import { generateGalaxy } from "../src/galaxy";
import { incident } from "./helpers/shipment-incident";

import { CANISTER_LIFETIME_S } from "../src/raider-wreck";

import {
	SaveStore,
	memorySaveBackend,
	memorySlotLocks,
} from "../src/save-store";
import { parseSave, type SaveEnvelope } from "../src/save-envelope";
import { projectParkedTrafficActor } from "../src/station-route";
import { makeSystem } from "../src/sim";
import { freightLoadId } from "../src/freight-state";

import { handOverEnvelope } from "../src/holdings";
import { quoteShipmentClaim } from "../src/missing-shipment-handoff";
import { memoryIncidentId } from "../src/missing-shipment-rows";
import { applyHoldEvent } from "../src/holdings";
import { emptyPending, TOP_RUNGS } from "../src/ladder";
import { marketStationOf, QUANTITY_CAP } from "../src/market";
import { generateContents } from "../src/system";
import { changeCash } from "../src/commodity-pools";
import { readDeficit } from "../src/deficits";
import { newCommanderRecord } from "../src/save-envelope";
import {
	transactAtStation,
	type StationAction,
	type ConsoleInput,
} from "../src/station-commerce";
import { stationMarketScreen } from "../src/station-console";
import { trafficDiversion } from "../src/traffic-engagement";
import {
	applyTransition,
	identifyMissingShipment,
	setDeficits,
} from "../src/world-state";
import { commitFreight } from "../src/world-state";
import { expect, test } from "bun:test";
import { carrierKey } from "../src/carrier-key";
import { unloadFreight } from "../src/unload-freight";
import { dispatchFreight, loseFreight } from "../src/load-freight";
import {
	advanceTo,
	freightStockNow,
	parseWorld,
	serializeWorld,
} from "../src/world-state";
import { industrialIncident, freightVoyage } from "./helpers/freight-voyage";

const reload = (world: ReturnType<typeof freightVoyage>["world"]) =>
	parseWorld(serializeWorld(world));

test("completed unloading credits the real receiving port once across a checkpoint", () => {
	const f = freightVoyage();
	expect(f.route.phase).toBe("docked-away");
	const due = advanceTo(f.world, f.leg.completedAtS);
	const load = due.galaxies[0].freight!.loads[0];
	expect(load.lines.length).toBeGreaterThan(0);
	const receipt = { route: f.route, instance: 0 };
	const before = freightStockNow(due, f.record);
	for (let replay = 0; replay < 2; replay++) {
		const received = unloadFreight(reload(due), f.record, [receipt]);
		const after = freightStockNow(received, f.record);
		for (const line of load.lines)
			expect(after.ports[load.to].goods[line.good].stock).toBe(
				before.ports[load.to].goods[line.good].stock + line.units,
			);
		expect(received.galaxies[0].freight!.loads).toEqual([]);
		for (const line of load.lines)
			expect(
				screen(marketInput(received)).find(
					(r) => r.commodity.name === line.good,
				)!.quantity,
			).toBe(
				Math.min(QUANTITY_CAP, after.ports[load.to].goods[line.good].stock),
			);
		expect(received.galaxies[0].freight!.cursors[load.carrier].outcome).toBe(
			"delivered",
		);
		const restored = reload(received);
		expect(unloadFreight(restored, f.record, [receipt])).toBe(restored);
	}
});

test("time alone, incomplete docking, a replaced carrier and a stale voyage cannot unload", () => {
	const f = freightVoyage();
	const due = advanceTo(f.world, f.leg.completedAtS + 600);
	for (const receipt of [
		{ route: { ...f.route, phase: "arriving" as const }, instance: 0 },
		{ route: { ...f.route, completedAtS: due.gameTime + 1 }, instance: 0 },
		{ route: { ...f.route, completedAtS: undefined }, instance: 0 },
		{ route: { ...f.route, visitAwayOrdinal: f.leg.voyage + 1 }, instance: 0 },
		{
			route: { ...f.route, departureStartedAtS: f.leg.departureAtS + 1 },
			instance: 0,
		},
		{ route: f.route, instance: 1 },
	])
		expect(unloadFreight(due, f.record, [receipt])).toBe(due);
	expect(due.galaxies[0].freight!.loads).toHaveLength(1);
});

test("a diverted docking credits the station that actually receives the cargo", () => {
	const f = freightVoyage();
	const due = advanceTo(f.world, f.leg.completedAtS);
	const home = carrierKey(f.record.index, f.actor.homeStationId);
	const load = due.galaxies[0].freight!.loads[0];
	const received = unloadFreight(due, f.record, [
		{
			instance: 0,
			route: { ...f.route, terminalStationId: f.actor.homeStationId },
		},
	]);
	for (const line of load.lines)
		expect(
			received.galaxies[0].freight!.stations[home]?.goods[line.good] ?? 0,
		).toBe(0);
	expect(received.galaxies[0].freight!.stations[load.to]).toBeUndefined();
	expect(received.galaxies[0].freight!.loads).toEqual([]);
});

test("pirate and player losses stay short relative to the intact control without a second credit", () => {
	const f = freightVoyage();
	const due = advanceTo(f.world, f.leg.completedAtS);
	const receipt = { route: f.route, instance: 0 };
	const intact = unloadFreight(due, f.record, [receipt]);
	for (const cause of [
		{ causeKind: "pirate", actorId: "raider", playerRole: "none" as const },
		{ causeKind: "weapons", actorId: "player", playerRole: "direct" as const },
	]) {
		const lost = reload(loseFreight(due, 0, f.voyage, cause).world);
		expect(unloadFreight(lost, f.record, [receipt])).toBe(lost);
		for (const line of lost.galaxies[0].freight!.loads[0].lines)
			expect(
				freightStockNow(intact, f.record).ports[f.voyage.to].goods[line.good]
					.stock -
					freightStockNow(lost, f.record).ports[f.voyage.to].goods[line.good]
						.stock,
			).toBe(line.units);
		expect(lost.galaxies[0].deficits).toEqual(due.galaxies[0].deficits);
	}
});

function marketInput(
	world: ReturnType<typeof freightVoyage>["world"],
	stationKey = freightVoyage().voyage.to,
): ConsoleInput {
	const f = freightVoyage();
	const station = generateContents(f.record).stations.find(
		(s) => carrierKey(f.record.index, s.localCarrierId) === stationKey,
	)!;
	return {
		commander: changeCash(newCommanderRecord("courier").state, 100000),
		stationKey,
		station: marketStationOf(station, f.record.seed),
		economy: f.record.economy,
		displayTL: f.record.displayTL,
		gameTimeMin: world.gameTime / 60,
		deficits: world.galaxies[0].deficits,
		stockDeficits: world.galaxies[0].freight?.stockDeficits,
		stockMovements: world.galaxies[0].freight?.stations[stationKey]?.goods,
		entrustedT: 0,
		rungs: TOP_RUNGS,
		hullReach: () => ({ ok: true, systems: 1 }),
	};
}
function screen(input: ConsoleInput) {
	return stationMarketScreen({
		...input,
		cargo: input.commander.cargo,
		holdT: 20,
		deficitOf: (g) =>
			readDeficit(input.deficits, input.stationKey, g, input.gameTimeMin),
		stockDeficitOf:
			input.stockDeficits &&
			((g) =>
				readDeficit(
					input.stockDeficits!,
					input.stationKey,
					g,
					input.gameTimeMin,
				)),
	});
}

test("overflow stays outside the visible cap, is consumed once by purchases, and survives price decay", () => {
	const f = freightVoyage();
	const good = f.world.galaxies[0].freight!.loads[0].lines[0].good;
	let world = commitFreight(
		advanceTo(f.world, f.leg.completedAtS),
		0,
		{ freight: true, manufacture: true },
		{
			kind: "produce",
			station: f.voyage.to,
			goods: { [good]: 100 },
			available: {},
		},
	).world;
	world = unloadFreight(world, f.record, [{ route: f.route, instance: 0 }]);
	const input = marketInput(world);
	expect(screen(input).find((r) => r.commodity.name === good)!.quantity).toBe(
		QUANTITY_CAP,
	);
	const commander = newCommanderRecord("courier");
	const action: StationAction = {
		type: "buy-commodity",
		commodity: good,
		quantity: 1,
	};
	const result = transactAtStation({ ...input, action });
	expect(result.accepted).toBe(true);
	if (!result.accepted) throw Error(result.reason);
	const moved = applyHoldEvent(
		{ ...commander, commander: input.commander, ladderPending: emptyPending() },
		world,
		{ kind: "market", action, result, galaxyIndex: 0, at: world.gameTime },
	);
	const prior = world.galaxies[0].freight!.stations[f.voyage.to].goods[good];
	expect(
		moved.world.galaxies[0].freight!.stations[f.voyage.to].goods[good],
	).toBe(prior - 1);
	expect(moved.holdings.commander.cargo[good]).toBe(1);
	const later = reload(advanceTo(moved.world, world.gameTime + 3600));
	expect(later.galaxies[0].freight!.stations[f.voyage.to].goods[good]).toBe(
		prior - 1,
	);
	expect(
		screen(marketInput(later)).find((r) => r.commodity.name === good)!.quantity,
	).toBe(QUANTITY_CAP);
	const soldInput = {
		...marketInput(moved.world),
		commander: moved.holdings.commander,
	};
	const sale: StationAction = {
		type: "sell-commodity",
		commodity: good,
		quantity: 1,
	};
	const quote = transactAtStation({ ...soldInput, action: sale });
	expect(quote.accepted).toBe(true);
	if (!quote.accepted) throw Error(quote.reason);
	const sold = applyHoldEvent(moved.holdings, moved.world, {
		kind: "market",
		action: sale,
		result: quote,
		galaxyIndex: 0,
		at: world.gameTime,
	});
	expect(
		sold.world.galaxies[0].freight!.stations[f.voyage.to].goods[good],
	).toBe(prior);
	expect(sold.holdings.commander.cargo[good] ?? 0).toBe(0);
	expect(
		transactAtStation({
			...soldInput,
			action: { ...action, quantity: QUANTITY_CAP + 1 },
		}).accepted,
	).toBe(false);
});

test("an industrial incident omits the Stage 1 charge, while old deficits continue to decay", () => {
	const f = industrialIncident();
	expect(f.binding.loadedAtS).toBe(f.voyage.departureAtS);
	const lost = reload(advanceTo(f.world, f.binding.arrivalAtS + 1));
	const row = lost.galaxies[0].missingShipments[0];
	expect(row.phase).toBe("lost");
	expect(row.marketAppliedAtS).toBeDefined();
	expect(lost.galaxies[0].deficits).toEqual(f.world.galaxies[0].deficits);
	expect(lost.galaxies[0].freight!.loads[0].loss).toBeDefined();
	expect(advanceTo(lost, lost.gameTime).galaxies[0].deficits).toEqual(
		lost.galaxies[0].deficits,
	);
});

test("a claimed tonne credits physical stock once and pays the existing claim across a save boundary", () => {
	const f = industrialIncident();
	let world = advanceTo(f.world, f.binding.arrivalAtS + 1);
	world = identifyMissingShipment(
		world,
		0,
		memoryIncidentId(world.galaxies[0].missingShipments[0]),
		world.gameTime,
		"visual identification",
	);
	world = structuredClone(world);
	const row = world.galaxies[0].missingShipments[0];
	row.items.cargo.state = "held";
	const port = {
		galaxy: 0,
		system: f.record.index,
		stationId: f.binding.to,
		hostile: false,
	};
	world = quoteShipmentClaim(world, 0, port, world.gameTime, () => 20);
	const before = { world, commander: newCommanderRecord("courier") };
	const transfer = {
		galaxy: 0,
		incidentId: memoryIncidentId(row),
		item: "cargo" as const,
		port,
	};
	const moved = handOverEnvelope(before, transfer);
	expect(moved.commander.state.credits).toBeCloseTo(
		before.commander.state.credits +
			moved.world.galaxies[0].missingShipments[0].claim!.rewardCr,
	);
	const destination = f.voyage.to;
	expect(
		moved.world.galaxies[0].freight!.stations[destination].goods[
			f.binding.good
		],
	).toBe(1);
	expect(
		moved.world.galaxies[0].freight!.loads[0].lines.find(
			(l) => l.good === f.binding.good,
		)!.recovered,
	).toBe(1);
	expect(moved.world.galaxies[0].deficits).toEqual(
		before.world.galaxies[0].deficits,
	);
	expect(
		handOverEnvelope({ ...moved, world: reload(moved.world) }, transfer)
			.commander.state,
	).toEqual(moved.commander.state);
});

for (const receivingGalaxy of [0, 1])
	test(`a stolen resale credits the actual fence in galaxy ${receivingGalaxy} once`, () => {
		const f = industrialIncident();
		let world = structuredClone(advanceTo(f.world, f.binding.arrivalAtS + 1));
		const row = world.galaxies[0].missingShipments[0];
		row.items.cargo.state = "held";
		const fence = generateGalaxy(47, receivingGalaxy)
			.systems.flatMap((r) =>
				generateContents(r).stations.map((station) => ({ record: r, station })),
			)
			.find(
				({ record, station }) =>
					record.index !== f.record.index &&
					station.type === "refinery" &&
					station.blackMarket,
			)!;
		const station = fence.station;
		const port = {
			galaxy: receivingGalaxy,
			system: fence.record.index,
			stationId: station.id,
			hostile: false,
		};
		const before = { world, commander: newCommanderRecord("courier") };
		const transfer = {
			galaxy: 0,
			incidentId: memoryIncidentId(row),
			item: "cargo-fence" as const,
			port,
		};
		const moved = handOverEnvelope(before, transfer);
		expect(moved.commander.state.credits).toBeGreaterThan(
			before.commander.state.credits,
		);
		const key = carrierKey(fence.record.index, station.localCarrierId);
		expect(
			moved.world.galaxies[receivingGalaxy].freight!.stations[key].goods[
				f.binding.good
			],
		).toBe(1);
		expect(
			moved.world.galaxies[0].freight!.loads[0].lines.find(
				(l) => l.good === f.binding.good,
			)!.recovered,
		).toBe(1);
		expect(handOverEnvelope(moved, transfer)).toBe(moved);
	});

test("a disabled then restored voyage cannot deliver its former hold", () => {
	const f = freightVoyage();
	const cause = {
		causeKind: "damage",
		actorId: "player",
		playerRole: "direct" as const,
	};
	let world = applyTransition(f.world, 0, f.actor.key, {
		kind: "disable",
		occurredAt: f.world.gameTime + 1,
		cause,
	});
	world = applyTransition(world, 0, f.actor.key, {
		kind: "restore",
		occurredAt: world.gameTime + 1,
		cause,
	});
	world = reload(advanceTo(world, f.leg.completedAtS));
	const interrupted = unloadFreight(world, f.record, [
		{ route: f.route, instance: 0 },
	]);
	expect(interrupted.galaxies[0].freight!.cursors[f.actor.key].outcome).toBe(
		"lost",
	);
	expect(
		interrupted.galaxies[0].freight!.stations[f.voyage.to],
	).toBeUndefined();
});

test("a real diversion booking returns cargo home instead of delivering the interrupted destination", () => {
	const f = freightVoyage();
	let world = f.world;
	for (const event of trafficDiversion(
		f.record.index,
		f.actor,
		world.gameTime + 1,
	))
		world = applyTransition(world, 0, f.actor.key, event);
	expect(world.galaxies[0].freight!.loads).toHaveLength(1);
	const route = projectParkedTrafficActor({
		actor: f.actor,
		gameTime: world.gameTime,
		projectionSystem: makeSystem(f.record, world.gameTime),
	});
	world = unloadFreight(world, f.record, [{ route, instance: 0 }]);
	expect(world.galaxies[0].freight!.loads).toEqual([]);
	expect(world.galaxies[0].freight!.stations[f.voyage.from]).toBeUndefined();
	expect(world.galaxies[0].freight!.stations[f.voyage.to]).toBeUndefined();
	expect(reload(world).galaxies[0].freight!.cursors[f.actor.key].outcome).toBe(
		"delivered",
	);
});

test("a pre-activation shortage keeps its ordinary decay after the industrial switch is enabled", () => {
	const f = freightVoyage();
	const map = {
		[f.voyage.to]: { goods: { Food: 8 }, updatedAt: f.before.gameTime / 60 },
	};
	const booked = setDeficits(f.before, 0, map, f.before.gameTime);
	const active = dispatchFreight(
		booked,
		f.galaxy,
		{ freight: true, manufacture: false },
		[f.voyage],
	).world;
	const later = reload(advanceTo(active, active.gameTime + 1200));
	expect(
		readDeficit(
			later.galaxies[0].deficits,
			f.voyage.to,
			"Food",
			later.gameTime / 60,
		),
	).toBeCloseTo(4);
	expect(
		readDeficit(
			later.galaxies[0].freight!.stockDeficits!,
			f.voyage.to,
			"Food",
			later.gameTime / 60,
		),
	).toBeCloseTo(4);
});

test("a partial recovery moves only the units actually admitted to the pilot's hold", () => {
	const f = freightVoyage();
	const lost = loseFreight(
		advanceTo(f.world, f.world.gameTime + 1),
		0,
		f.voyage,
		{ causeKind: "weapons", actorId: "player", playerRole: "direct" },
	).world;
	const load = lost.galaxies[0].freight!.loads[0];
	const line = load.lines[0];
	const commander = newCommanderRecord("courier");
	const holdings = {
		...commander,
		commander: commander.state,
		ladderPending: emptyPending(),
	};
	const moved = applyHoldEvent(holdings, lost, {
		kind: "scoop",
		commodity: line.good,
		tonnes: line.units,
		freight: { galaxy: 0, id: freightLoadId(load) },
	});
	const held = moved.holdings.commander.cargo[line.good];
	expect(held).toBe(20);
	expect(
		reload(moved.world).galaxies[0].freight!.loads[0].lines[0].recovered,
	).toBe(20);
	expect(
		moved.world.galaxies[0].freight!.loads[0].lines[0].units -
			moved.world.galaxies[0].freight!.loads[0].lines[0].recovered,
	).toBe(line.units - 20);
	const refused = applyHoldEvent(moved.holdings, moved.world, {
		kind: "scoop",
		commodity: line.good,
		tonnes: line.units - 20,
		freight: { galaxy: 0, id: freightLoadId(load) },
	});
	expect(refused.world).toBe(moved.world);
	expect(refused.holdings).toBe(moved.holdings);
});

test("a failed durable unload keeps the checkpoint; retry and read-back deliver once", async () => {
	const f = freightVoyage();
	const backend = memorySaveBackend();
	let state: SaveEnvelope = {
		world: advanceTo(f.world, f.leg.completedAtS),
		commander: newCommanderRecord("courier"),
	};
	const store = new SaveStore({
		backend,
		locks: memorySlotLocks(),
		schedule: () => () => {},
		slot: "unload",
		current: () => state,
	});
	store.markDirty();
	await store.flush("dock");
	const commit = () =>
		store.commit({
			txSeq: state.commander.txSeq,
			apply: (env) => ({
				...env,
				world: unloadFreight(env.world, f.record, [
					{ route: f.route, instance: 0 },
				]),
			}),
			adopt: (env) => {
				state = { ...state, world: env.world };
			},
		});
	backend.failNextWrite();
	expect(await commit()).toBe("failed");
	expect(
		parseSave(await backend.read("unload", "live")).world.galaxies[0].freight!
			.loads,
	).toHaveLength(1);
	expect(await commit()).toBe("committed");
	const restored = parseSave(await backend.read("unload", "live"));
	expect(restored.world.galaxies[0].freight!.loads).toEqual([]);
	const load = f.world.galaxies[0].freight!.loads[0];
	for (const line of load.lines)
		expect(
			restored.world.galaxies[0].freight!.stations[load.to].goods[line.good],
		).toBe(line.units);
	expect(
		unloadFreight(restored.world, f.record, [{ route: f.route, instance: 0 }]),
	).toBe(restored.world);
});

test("physical unloading can precede its original estimate and a delayed docking waits for completion", () => {
	const f = freightVoyage();
	const laterEstimate = dispatchFreight(
		f.before,
		f.galaxy,
		{ freight: true, manufacture: false },
		[{ ...f.voyage, arrivalAtS: f.leg.completedAtS + 600 }],
	).world;
	expect(
		unloadFreight(advanceTo(laterEstimate, f.leg.completedAtS), f.record, [
			{ route: f.route, instance: 0 },
		]).galaxies[0].freight!.loads,
	).toEqual([]);
	const lateRoute = { ...f.route, completedAtS: f.leg.completedAtS + 600 };
	const waiting = advanceTo(f.world, f.leg.completedAtS);
	expect(
		unloadFreight(waiting, f.record, [{ route: lateRoute, instance: 0 }]),
	).toBe(waiting);
	const docked = unloadFreight(
		advanceTo(waiting, lateRoute.completedAtS),
		f.record,
		[{ route: lateRoute, instance: 0 }],
	);
	expect(docked.galaxies[0].freight!.loads).toEqual([]);
	expect(reload(docked).galaxies[0].freight!.cursors[f.actor.key].atS).toBe(
		lateRoute.completedAtS,
	);
});

test("an unrecoverable industrial loss retires into the completion cursor and cannot be replayed", () => {
	const f = freightVoyage();
	const lost = loseFreight(
		advanceTo(f.world, f.world.gameTime + 1),
		0,
		f.voyage,
		{ causeKind: "pirate", actorId: "raider", playerRole: "none" },
	).world;
	const retired = reload(
		advanceTo(lost, lost.gameTime + CANISTER_LIFETIME_S + 1),
	);
	expect(retired.galaxies[0].freight!.loads).toEqual([]);
	const line = f.world.galaxies[0].freight!.loads[0].lines[0];
	expect(
		retired.galaxies[0].freight!.cursors[f.actor.key].losses![line.good],
	).toBe(line.units);
	expect(
		dispatchFreight(retired, f.galaxy, { freight: true, manufacture: false }, [
			f.voyage,
		]).world,
	).toBe(retired);
});

test("an older pending loss still reaches stock if it falls due after freight activation", () => {
	const f = freightVoyage();
	const old = incident(47, 2);
	const loaded = dispatchFreight(
		advanceTo(old.reserved, f.voyage.departureAtS),
		f.galaxy,
		{ freight: true, manufacture: false },
		[
			{
				...f.voyage,
				key: carrierKey(f.record.index, "station-trade/new-freighter"),
			},
		],
	).world;
	const world = advanceTo(loaded, old.due + 1);
	const key = carrierKey(f.record.index, old.binding.to);
	const deficit = readDeficit(
		world.galaxies[0].deficits,
		key,
		old.binding.good,
		world.gameTime / 60,
	);
	expect(deficit).toBeGreaterThan(0);
	expect(
		readDeficit(
			world.galaxies[0].freight!.stockDeficits!,
			key,
			old.binding.good,
			world.gameTime / 60,
		),
	).toBe(deficit);
	const identified = identifyMissingShipment(
		world,
		0,
		memoryIncidentId(world.galaxies[0].missingShipments[0]),
		world.gameTime,
		"visual identification",
	);
	const held = structuredClone(identified);
	held.galaxies[0].missingShipments[0].items.cargo.state = "held";
	const port = {
		galaxy: 0,
		system: f.record.index,
		stationId: old.binding.to,
		hostile: false,
	};
	const quoted = quoteShipmentClaim(held, 0, port, world.gameTime, () => 20);
	const returned = handOverEnvelope(
		{ world: quoted, commander: newCommanderRecord("courier") },
		{
			galaxy: 0,
			incidentId: memoryIncidentId(held.galaxies[0].missingShipments[0]),
			item: "cargo",
			port,
		},
	);
	expect(
		readDeficit(
			returned.world.galaxies[0].freight!.stockDeficits!,
			key,
			old.binding.good,
			world.gameTime / 60,
		),
	).toBeCloseTo(deficit - 1);
});

test("a return load and the outstanding loss on its outbound voyage keep separate custody", () => {
	const f = freightVoyage();
	const lost = loseFreight(
		advanceTo(f.world, f.world.gameTime + 1),
		0,
		f.voyage,
		{ causeKind: "pirate", actorId: "raider", playerRole: "none" },
	).world;
	const old = lost.galaxies[0].freight!.loads[0];
	const cargo = { ...old };
	delete cargo.loss;
	const back = commitFreight(
		lost,
		0,
		{ freight: true, manufacture: false },
		{
			kind: "load",
			load: {
				...cargo,
				direction: "return",
				from: old.to,
				to: old.from,
				departedAtS: lost.gameTime,
				arrivalAtS: lost.gameTime + 10,
				lines: [{ good: "Food", unit: "t", units: 1 }],
				manifest: [{ good: "Food", tonnes: 1 }],
			},
			available: { Food: 1 },
		},
	).world;
	expect(findLoad(back.galaxies[0].freight!.loads, f.voyage)!.loss).toEqual(
		old.loss,
	);
	expect(
		committedManifest(back, 0, {
			key: f.actor.key,
			instance: 0,
			voyage: f.voyage.voyage,
		}),
	).toEqual([{ good: "Food", tonnes: 1 }]);
	const route = {
		...f.route,
		phase: "parked-home" as const,
		terminalStationId: f.actor.homeStationId,
		departureStartedAtS: lost.gameTime,
		arrivalStartedAtS: lost.gameTime + 5,
		completedAtS: lost.gameTime + 10,
	};
	const received = unloadFreight(
		advanceTo(back, route.completedAtS),
		f.record,
		[{ route, instance: 0 }],
	);
	expect(received.galaxies[0].freight!.loads.map(freightLoadId)).toEqual([
		freightLoadId(old),
	]);
	expect(received.galaxies[0].freight!.cursors[f.actor.key].direction).toBe(
		"return",
	);
});

test("leaving or skipping the docking window settles only existing cargo through Traffic", () => {
	const f = freightVoyage();
	const later = advanceTo(f.world, f.leg.completedAtS + 86400);
	expect(settleFreightAway(later, f.record)).toBe(later);
	const received = settleFreightAway(later, f.galaxy.systems[3]);
	expect(received.galaxies[0].freight!.loads).toEqual([]);
	for (const line of f.world.galaxies[0].freight!.loads[0].lines)
		expect(
			received.galaxies[0].freight!.stations[f.voyage.to].goods[line.good],
		).toBe(line.units);
	expect(
		settleFreightAway(reload(received), f.galaxy.systems[3]).galaxies[0]
			.freight,
	).toEqual(received.galaxies[0].freight);
	const skipped = unloadFreight(later, f.record, [
		{
			route: {
				...f.route,
				visitAwayOrdinal: f.voyage.voyage + 2,
				departureStartedAtS: f.leg.departureAtS + 2 * f.actor.schedule.cycleS,
			},
			instance: 0,
		},
	]);
	expect(skipped.galaxies[0].freight!.loads).toEqual([]);
});

test("a legacy delayed delivery preserves a price surplus while relieving its separate stock shortage", () => {
	const c = laterCase(18);
	const aided = c.aided();
	const due = deliveryDueS(c.rowOf(aided))!;
	const before = advanceTo(aided, due - 1);
	const key = carrierKey(c.record.index, c.binding.to);
	const seeded = commitFreight(before, 0, undefined, {
		kind: "trade",
		station: key,
		good: "Food",
		units: 1,
	}).world;
	expect(
		readDeficit(
			seeded.galaxies[0].freight!.stockDeficits!,
			key,
			c.binding.good,
			seeded.gameTime / 60,
		),
	).toBeGreaterThan(0);
	const map = {
		[key]: {
			goods: { [c.binding.good]: -10 },
			updatedAt: seeded.gameTime / 60,
		},
	};
	const surplus = setDeficits(seeded, 0, map, seeded.gameTime);
	const after = advanceTo(surplus, due);
	expect(
		readDeficit(after.galaxies[0].deficits, key, c.binding.good, due / 60),
	).toBeCloseTo(readDeficit(map, key, c.binding.good, due / 60));
});

test("production-first freight state adopts stock accounting at its first physical departure", () => {
	const f = freightVoyage();
	const produced = commitFreight(
		f.before,
		0,
		{ freight: false, manufacture: true },
		{
			kind: "produce",
			station: f.voyage.from,
			goods: { Food: 1 },
			available: {},
		},
	).world;
	const loaded = dispatchFreight(
		produced,
		f.galaxy,
		{ freight: true, manufacture: false },
		[f.voyage],
	).world;
	expect(loaded.galaxies[0].freight!.stockDeficits).toEqual(
		produced.galaxies[0].deficits,
	);
	expect(loaded.galaxies[0].freight!.loads).toHaveLength(1);
});

test("changing to a smaller hull puts every automatic cargo sale into physical station stock", () => {
	const f = freightVoyage();
	const yard = f.galaxy.systems
		.flatMap((record) =>
			generateContents(record).stations.map((station) => ({ record, station })),
		)
		.find(({ station }) => station.type === "shipyard")!;
	const key = carrierKey(yard.record.index, yard.station.localCarrierId);
	const pilot = newCommanderRecord("freighter");
	let h = {
		...pilot,
		commander: changeCash(pilot.state, 100000),
		ladderPending: emptyPending(),
	};
	h = applyHoldEvent(h, f.world, {
		kind: "scoop",
		commodity: "Food",
		tonnes: 60,
	}).holdings as typeof h;
	expect(h.commander.cargo.Food).toBe(60);
	const input = {
		...marketInput(f.world),
		stationKey: key,
		station: marketStationOf(yard.station, yard.record.seed),
		economy: yard.record.economy,
		displayTL: yard.record.displayTL,
		commander: h.commander,
	};
	const action: StationAction = { type: "buy-hull", hull: "courier" };
	const quote = transactAtStation({ ...input, action });
	expect(quote.accepted).toBe(true);
	if (!quote.accepted) throw Error(quote.reason);
	expect(quote.sold!.reduce((n, l) => n + l.units, 0)).toBe(42);
	const moved = applyHoldEvent(h, f.world, {
		kind: "market",
		action,
		result: quote,
		galaxyIndex: 0,
		at: f.world.gameTime,
	});
	expect(moved.world.galaxies[0].freight!.stations[key].goods.Food).toBe(42);
	expect(moved.holdings.commander.cargo.Food).toBe(18);
});

test("a committed hauler reaches the real foreign port while the pilot is elsewhere", () => {
	const f = freightVoyage();
	const plan = buildHaulerPlans(f.galaxy, 18, (i) =>
		generateContents(f.galaxy.systems[i]),
	).find((p) => p.actor.key === carrierKey(18, "station-refinery/traffic-02"))!;
	const voyage = haulerFreightVoyages(f.galaxy, plan, 0, 0)[0];
	const loaded = dispatchFreight(
		advanceTo(newWorld(47), voyage.departureAtS),
		f.galaxy,
		{ freight: true, manufacture: false },
		[voyage],
	).world;
	expect(loaded.galaxies[0].freight!.loads).toHaveLength(1);
	const load = loaded.galaxies[0].freight!.loads[0];
	expect(load.lines.length).toBeGreaterThan(0);
	const received = settleFreightAway(
		advanceTo(loaded, voyage.arrivalAtS + 86400),
		f.galaxy.systems[255],
	);
	expect(received.galaxies[0].freight!.loads).toEqual([]);
	for (const line of load.lines)
		expect(
			received.galaxies[0].freight!.stations[voyage.to].goods[line.good],
		).toBe(line.units);
});

test("late mechanical aid keeps the real hold through expiry and unloads it once at repair completion", () => {
	const f = industrialIncident(55, true);
	const at = f.binding.lossAtS + INCIDENT_WRECK_S - 30;
	let world = advanceTo(f.world, at);
	const row = world.galaxies[0].missingShipments[0];
	expect(row.cause).toBe("failure");
	world = identifyMissingShipment(
		world,
		0,
		memoryIncidentId(row),
		at,
		"visual identification",
	);
	const system = makeSystem(f.record, at);
	const pose = missingShipmentWreck(world, system, at)!.pose;
	const ship = { pos: { ...pose.pos, x: pose.pos.x + 0.06 }, vel: pose.vel };
	const helped = offerAid(world, system, ship, STOCK_SCOOP, at).world;
	const due = deliveryDueS(helped.galaxies[0].missingShipments[0])!;
	expect(due).toBeGreaterThan(at);
	const load = helped.galaxies[0].freight!.loads[0];
	const expired = advanceTo(helped, f.binding.lossAtS + INCIDENT_WRECK_S + 1);
	expect(expired.galaxies[0].freight!.loads).toHaveLength(1);
	const approaching = reload(advanceTo(expired, due));
	expect(approaching.galaxies[0].freight!.loads).toHaveLength(1);
	expect(approaching.galaxies[0].freight!.stations[load.to]).toBeUndefined();
	const completion =
		approaching.galaxies[0].freight!.loads[0].unload!.completedAtS;
	expect(completion).toBeGreaterThan(due);
	const cancelled = applyTransition(approaching, 0, f.actor.key, {
		kind: "interrupt",
		occurredAt: due + 1,
		resulting: "disabled",
		cause: { causeKind: "weapons", actorId: "player", playerRole: "direct" },
	});
	expect(cancelled.galaxies[0].freight!.loads[0].unload).toBeUndefined();
	expect(
		advanceTo(cancelled, completion).galaxies[0].freight!.stations[load.to],
	).toBeUndefined();
	const clock = new FreighterIncident(
		{ run: () => null, isSaving: () => false },
		{ adopt: () => {}, say: () => {}, repaint: () => {} },
	);
	expect(
		clock.advance({
			world: approaching,
			now: completion - 1,
			record: f.record,
			shipPos: { x: 1e12, y: 0, z: 0 },
			engaged: new Set(),
			actors: [f.actor],
		}),
	).toBeNull();

	const advanced = clock.advance({
		world: approaching,
		now: completion,
		record: f.record,
		shipPos: { x: 1e12, y: 0, z: 0 },
		engaged: new Set(),
		actors: [f.actor],
	});
	expect(advanced).not.toBeNull();
	expect(advanced!.galaxies[0].freight!.loads).toEqual([]);

	const arrived = reload(advanceTo(approaching, completion));
	expect(arrived.galaxies[0].freight!.loads).toEqual([]);
	for (const line of load.lines)
		expect(
			arrived.galaxies[0].freight!.stations[load.to].goods[line.good],
		).toBe(line.units);
	expect(advanceTo(arrived, arrived.gameTime + 60).galaxies[0].freight).toEqual(
		arrived.galaxies[0].freight,
	);
});

test("an unhelped mechanical tow returns the intact cargo to the home berth", () => {
	const f = industrialIncident(55, true);
	const load = f.world.galaxies[0].freight!.loads[0];
	const towed = reload(
		advanceTo(f.world, f.binding.lossAtS + INCIDENT_WRECK_S + 1),
	);
	expect(towed.galaxies[0].freight!.loads).toEqual([]);
	expect(towed.galaxies[0].freight!.stations[load.from]).toBeUndefined();
	expect(towed.galaxies[0].freight!.stations[load.to]).toBeUndefined();
});

test("a saved delayed unload owns its completion even when the unobserved carrier is operational", () => {
	const f = freightVoyage();
	const load = f.world.galaxies[0].freight!.loads[0];
	const completion = f.leg.completedAtS + 600;
	const booked = commitFreight(f.world, 0, undefined, {
		kind: "book-unload",
		id: freightLoadId(load),
		station: load.to,
		completedAtS: completion,
	}).world;
	const before = reload(advanceTo(booked, f.leg.completedAtS + 1));
	expect(settleFreightAway(before, f.galaxy.systems[3])).toBe(before);
	expect(
		unloadFreight(before, f.record, [{ route: f.route, instance: 0 }]),
	).toBe(before);
	const arrived = reload(advanceTo(before, completion));
	expect(arrived.galaxies[0].freight!.loads).toEqual([]);
	for (const line of load.lines)
		expect(
			arrived.galaxies[0].freight!.stations[load.to].goods[line.good],
		).toBe(line.units);
});

test("an unobserved diversion unloads at its booked home before or after the repair finishes", () => {
	const f = freightVoyage();
	let diverted = f.world;
	const events = trafficDiversion(
		f.record.index,
		f.actor,
		diverted.gameTime + 1,
	);
	for (const event of events)
		diverted = applyTransition(diverted, 0, f.actor.key, event);
	expect(settleFreightAway(diverted, f.record)).toBe(diverted);
	const repair = events.find((event) => event.kind === "repair-start");
	if (!repair || repair.kind !== "repair-start")
		throw Error("missing repair booking");
	for (const world of [
		diverted,
		reload(advanceTo(diverted, repair.completesAt + 1)),
	]) {
		const received = settleFreightAway(world, f.galaxy.systems[3]);
		expect(received.galaxies[0].freight!.loads).toEqual([]);
		expect(
			received.galaxies[0].freight!.stations[f.voyage.from],
		).toBeUndefined();
		expect(received.galaxies[0].freight!.stations[f.voyage.to]).toBeUndefined();
		expect(received.galaxies[0].freight!.cursors[f.actor.key].outcome).toBe(
			"delivered",
		);
	}
});
