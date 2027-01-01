import { FreighterIncident } from "../src/freighter-incident";
import { handOverIncident, withLiveScene } from "../src/incident-handover";
import { resumedFlight } from "../src/incident-resume";
import { freedVoyage, cruisesAtS } from "../src/incident-attack-place";
import { flyFreighter } from "../src/freighter-voyages";
import { missingShipmentWreck } from "../src/missing-shipment-wreck";
import { STOCK_SCOOP } from "../src/raider-wreck";
import { offerAid } from "./helpers/offer-aid";
import { INCIDENT_WRECK_S } from "../src/incident-time";
import { INCIDENT_ATTACK_S } from "../src/incident-attack";
import { haulerFreightVoyages, legVoyage } from "../src/freight-plan";
import { buildHaulerPlans, routeVoyages } from "../src/inter-system-traffic";
import { newWorld } from "../src/world-state";
import { departShipmentSystem } from "../src/world-state";
import { freeAttacked } from "../src/world-state";
import { recordMarketStock, shortageDueAtS } from "../src/world-state";
import { reserveMissingShipment, effectiveCarrier } from "../src/world-state";

import { findLoad } from "../src/freight-state";
import { laterCase } from "./helpers/later-case";
import { deliveryDueS } from "../src/incident-time";
import { settleFreightAway, settleFreightLoad } from "../src/settle-freight";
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
import {
	projectParkedTrafficActor,
	projectLanePointArrival,
} from "../src/station-route";
import { makeSystem } from "../src/sim";
import { freightLoadId } from "../src/freight-state";

import { handOverEnvelope } from "../src/holdings";
import { remarkOf } from "../src/meeting";
import { quoteShipmentClaim } from "../src/missing-shipment-handoff";
import { memoryIncidentId } from "../src/missing-shipment-rows";
import { applyHoldEvent } from "../src/holdings";
import { emptyPending, TOP_RUNGS } from "../src/ladder";
import { marketStationOf, QUANTITY_CAP, decayDeficit } from "../src/market";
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
import { carrierKey, systemIndexOfKey } from "../src/carrier-key";
import { unloadFreight } from "../src/unload-freight";
import { dispatchFreight, loseFreight } from "../src/load-freight";
import {
	advanceTo,
	freightStockNow,
	parseWorld,
	serializeWorld,
} from "../src/world-state";
import {
	fenceOutside,
	industrialIncident,
	freightVoyage,
} from "./helpers/freight-voyage";
import { unloadingRows } from "../scripts/measure-industry";

const reload = (world: ReturnType<typeof freightVoyage>["world"]) =>
	parseWorld(serializeWorld(world));

test("empty freight and malformed arrival metadata leave the world unchanged", () => {
	const f = freightVoyage();
	expect(
		unloadFreight(f.before, f.record, [{ route: f.route, instance: 0 }]),
	).toBe(f.before);
	expect(settleFreightAway(f.before, f.galaxy.systems[255])).toBe(f.before);
	const due = advanceTo(f.world, f.leg.completedAtS + 600);
	for (const route of [
		{ ...f.route, terminalStationId: "absent-station" },
		{ ...f.route, visitAwayOrdinal: undefined },
		{ ...f.route, arrivalStartedAtS: undefined },
		{ ...f.route, departureStartedAtS: undefined },
		{ ...f.route, visitAwayOrdinal: 1, departureStartedAtS: undefined },
		{
			...f.route,
			visitAwayOrdinal: undefined,
			departureStartedAtS: f.leg.departureAtS + 1,
		},
	])
		expect(unloadFreight(due, f.record, [{ route, instance: 0 }])).toBe(due);
});

test("an unrelated incident neither blocks an intact hold nor retains another carrier's expired loss", () => {
	const f = freightVoyage();
	const other = f.galaxy.systems[18];
	const actors = buildHaulerPlans(f.galaxy, other.index, (i) =>
		generateContents(f.galaxy.systems[i]),
	).map((p) => p.actor);
	const reserved = reserveMissingShipment(f.world, other, actors);
	const row = reserved.galaxies[0].missingShipments[0];
	expect(row.binding.key).not.toBe(f.actor.key);
	const at = row.binding.lossAtS + 10;
	const intact = settleFreightAway(
		advanceTo(reserved, at),
		f.galaxy.systems[255],
	);
	expect(intact.galaxies[0].freight!.loads).toEqual([]);
	for (const line of f.world.galaxies[0].freight!.loads[0].lines)
		expect(
			intact.galaxies[0].freight!.stations[f.voyage.to].goods[line.good],
		).toBe(line.units);
	const cause = {
		causeKind: "pirate-weapons",
		actorId: "raider",
		playerRole: "none" as const,
	};
	const destroyed = applyTransition(reserved, 0, f.actor.key, {
		kind: "destroy",
		occurredAt: reserved.gameTime + 1,
		cause,
	});
	const lost = loseFreight(destroyed, 0, f.voyage, cause).world;
	const expired = reload(advanceTo(lost, at));
	expect(expired.galaxies[0].missingShipments[0].items.cargo.state).toBe(
		"wreck",
	);
	expect(expired.galaxies[0].freight!.loads).toEqual([]);
	for (const line of f.world.galaxies[0].freight!.loads[0].lines)
		expect(
			expired.galaxies[0].freight!.cursors[f.actor.key].losses![line.good],
		).toBe(line.units);
});

test("home docking proves the older outbound receipt while a returning hold refuses another departure", () => {
	const outbound = freightVoyage();
	const returning = freightVoyage(0, 0, "return");
	const missed = advanceTo(outbound.world, returning.leg.completedAtS + 60);
	const caught = unloadFreight(missed, outbound.record, [
		{ route: returning.route, instance: 0 },
	]);
	expect(caught.galaxies[0].freight!.loads).toEqual([]);
	for (const line of outbound.world.galaxies[0].freight!.loads[0].lines)
		expect(
			caught.galaxies[0].freight!.stations[outbound.voyage.to].goods[line.good],
		).toBe(line.units);
	const due = advanceTo(returning.world, returning.leg.completedAtS + 60);
	const stale = {
		...returning.route,
		departureStartedAtS: returning.leg.departureAtS + 1,
	};
	expect(
		unloadFreight(due, returning.record, [{ route: stale, instance: 0 }]),
	).toBe(due);
	expect(
		unloadFreight(due, returning.record, [
			{ route: returning.route, instance: 0 },
		]).galaxies[0].freight!.loads,
	).toEqual([]);
});

test("a new carrier instance cannot rewrite the previous instance's legacy hold", () => {
	const f = freightVoyage();
	const at = f.world.gameTime + 1;
	const cause = {
		causeKind: "pirate-weapons",
		actorId: "raider",
		playerRole: "none" as const,
	};
	const destroyed = applyTransition(f.world, 0, f.actor.key, {
		kind: "destroy",
		occurredAt: at,
		cause,
		schedule: {
			startsAt: at + 1,
			completesAt: at + 2,
			consequenceArea: `station:${f.actor.homeStationId}`,
			cause,
		},
	});
	const old = structuredClone(destroyed);
	delete old.galaxies[0].freight!.loads[0].interruptedAtS;
	const replacement = advanceTo(reload(old), at + 3);
	expect(
		effectiveCarrier(
			replacement.galaxies[0],
			f.actor.key,
			replacement.gameTime,
			replacement,
		).instanceOrdinal,
	).toBe(1);
	const changed = applyTransition(replacement, 0, f.actor.key, {
		kind: "disable",
		occurredAt: replacement.gameTime + 1,
		cause,
	});
	expect(changed.galaxies[0].freight).toEqual(replacement.galaxies[0].freight);
	expect(changed.galaxies[0].freight!.loads[0].interruptedAtS).toBeUndefined();
	const lost = settleFreightAway(changed, f.galaxy.systems[255]);
	expect(lost.galaxies[0].freight!.loads[0].loss).toBeDefined();
	expect(lost.galaxies[0].freight!.stations[f.voyage.to]).toBeUndefined();
});

test("a legacy price-only till movement does not activate freight accounting", () => {
	const f = freightVoyage();
	const map = {
		[f.voyage.from]: { goods: { Food: 1 }, updatedAt: f.before.gameTime / 60 },
	};
	const result = recordMarketStock(f.before, 0, {
		at: f.before.gameTime,
		deficits: map,
	});
	expect(result.galaxies[0].deficits).toEqual(map);
	expect(result.galaxies[0].freight).toBeUndefined();
});

test("a later voyage unloads once and does not infer missing arrival identity", () => {
	const f = freightVoyage(1);
	expect(f.route.visitAwayOrdinal).toBe(1);
	const due = advanceTo(f.world, f.leg.completedAtS);
	const missing = { ...f.route, visitAwayOrdinal: undefined };
	expect(unloadFreight(due, f.record, [{ route: missing, instance: 0 }])).toBe(
		due,
	);
	const received = unloadFreight(due, f.record, [
		{ route: f.route, instance: 0 },
	]);
	expect(received.galaxies[0].freight!.loads).toEqual([]);
	for (const line of due.galaxies[0].freight!.loads[0].lines)
		expect(
			received.galaxies[0].freight!.stations[f.voyage.to].goods[line.good],
		).toBe(line.units);
});

test("an early saved arrival estimate cannot replace the physical flight", () => {
	const f = freightVoyage();
	const loaded = dispatchFreight(
		f.before,
		f.galaxy,
		{ freight: true, manufacture: false },
		[{ ...f.voyage, arrivalAtS: f.voyage.departureAtS + 1 }],
	).world;
	expect(loaded.galaxies[0].freight!.loads).toHaveLength(1);
	const early = advanceTo(loaded, f.voyage.departureAtS + 2);
	expect(settleFreightAway(early, f.galaxy.systems[255])).toBe(early);
	const done = settleFreightAway(
		advanceTo(loaded, f.leg.completedAtS + 60),
		f.galaxy.systems[255],
	);
	expect(done.galaxies[0].freight!.loads).toEqual([]);
});

test("a nonzero carrier berth settles through the same physical route", () => {
	const f = freightVoyage(0, 6);
	const early = advanceTo(f.world, f.voyage.arrivalAtS);
	expect(settleFreightAway(early, f.galaxy.systems[255])).toBe(early);
	const done = settleFreightAway(
		advanceTo(f.world, f.leg.completedAtS + 60),
		f.galaxy.systems[255],
	);
	expect(done.galaxies[0].freight!.loads).toEqual([]);
	for (const line of f.world.galaxies[0].freight!.loads[0].lines)
		expect(
			done.galaxies[0].freight!.stations[f.voyage.to].goods[line.good],
		).toBe(line.units);
});

test("a saved unload remains its port authority even after its deadline", () => {
	const f = freightVoyage();
	const load = f.world.galaxies[0].freight!.loads[0];
	const booked = commitFreight(f.world, 0, undefined, {
		kind: "book-unload",
		id: freightLoadId(load),
		station: load.from,
		completedAtS: f.leg.completedAtS,
	}).world;
	const stale = reload({ ...booked, gameTime: f.leg.completedAtS + 1 });
	expect(settleFreightLoad(stale, 0, stale.galaxies[0].freight!.loads[0])).toBe(
		stale,
	);
	const done = advanceTo(stale, stale.gameTime + 1);
	expect(done.galaxies[0].freight!.loads).toEqual([]);
	expect(done.galaxies[0].freight!.stations[load.from]).toBeUndefined();
	expect(done.galaxies[0].freight!.stations[load.to]).toBeUndefined();
});

test("an interruption or diversion settles only its carrier while another hold remains active", () => {
	const f = freightVoyage();
	const plan = buildHaulerPlans(f.galaxy, 103, (i) =>
		generateContents(f.galaxy.systems[i]),
	).find(
		(p) => p.actor.key === carrierKey(103, "station-refinery/traffic-01"),
	)!;
	const voyage = haulerFreightVoyages(f.galaxy, plan, 0, 0)[0];
	const first = dispatchFreight(
		advanceTo(newWorld(47), voyage.departureAtS),
		f.galaxy,
		{ freight: true, manufacture: false },
		[voyage],
	).world;
	const both = dispatchFreight(
		advanceTo(first, f.voyage.departureAtS),
		f.galaxy,
		{ freight: true, manufacture: false },
		[f.voyage],
	).world;
	expect(both.galaxies[0].freight!.loads).toHaveLength(2);
	expect(both.galaxies[0].freight!.loads[0].carrier).toBe(voyage.key);
	const foreign = both.galaxies[0].freight!.loads[0];
	const cause = {
		causeKind: "weapons",
		actorId: "player",
		playerRole: "direct" as const,
	};
	const disabled = applyTransition(both, 0, f.actor.key, {
		kind: "disable",
		occurredAt: both.gameTime + 1,
		cause,
	});
	expect(
		disabled.galaxies[0].freight!.loads.find((l) => l.carrier === voyage.key),
	).toEqual(foreign);
	expect(
		disabled.galaxies[0].freight!.loads.find((l) => l.carrier === f.actor.key)!
			.interruptedAtS,
	).toBe(disabled.gameTime);
	const restored = applyTransition(disabled, 0, f.actor.key, {
		kind: "restore",
		occurredAt: disabled.gameTime + 1,
		cause,
	});
	const refused = unloadFreight(
		advanceTo(restored, f.leg.completedAtS),
		f.record,
		[{ route: f.route, instance: 0 }],
	);
	expect(
		refused.galaxies[0].freight!.loads.find((l) => l.carrier === f.actor.key)!
			.loss?.cause.causeKind,
	).toBe("interrupted-voyage");
	expect(
		refused.galaxies[0].freight!.loads.find((l) => l.carrier === voyage.key),
	).toEqual(foreign);
	let diverted = both;
	for (const event of trafficDiversion(
		f.record.index,
		f.actor,
		both.gameTime + 1,
	))
		diverted = applyTransition(diverted, 0, f.actor.key, event);
	diverted = structuredClone(diverted);
	delete diverted.galaxies[0].freight!.loads.find(
		(l) => l.carrier === f.actor.key,
	)!.interruptedAtS;
	const route = projectParkedTrafficActor({
		actor: f.actor,
		gameTime: diverted.gameTime,
		projectionSystem: makeSystem(f.record, diverted.gameTime),
	});
	const home = unloadFreight(diverted, f.record, [{ route, instance: 0 }]);
	expect(home.galaxies[0].freight!.loads).toEqual([foreign]);
	expect(home.galaxies[0].freight!.stations[f.voyage.from]).toBeUndefined();
});

test("an older disabled hold and a repair without freight cannot use a docking receipt", () => {
	const f = freightVoyage();
	const disabled = applyTransition(f.world, 0, f.actor.key, {
		kind: "disable",
		occurredAt: f.world.gameTime + 1,
		cause: { causeKind: "weapons", actorId: "player", playerRole: "direct" },
	});
	const legacy = structuredClone(advanceTo(disabled, f.leg.completedAtS));
	delete legacy.galaxies[0].freight!.loads[0].interruptedAtS;
	const restored = reload(legacy);
	expect(
		unloadFreight(restored, f.record, [{ route: f.route, instance: 0 }]),
	).toBe(restored);
	let empty = f.before;
	for (const event of trafficDiversion(
		f.record.index,
		f.actor,
		empty.gameTime + 1,
	))
		empty = applyTransition(empty, 0, f.actor.key, event);
	const route = projectParkedTrafficActor({
		actor: f.actor,
		gameTime: empty.gameTime,
		projectionSystem: makeSystem(f.record, empty.gameTime),
	});
	expect(unloadFreight(empty, f.record, [{ route, instance: 0 }])).toBe(empty);
});

test("a real return departure preserves the original stock snapshot and unloads home", () => {
	const f = freightVoyage();
	const received = unloadFreight(
		advanceTo(f.world, f.leg.completedAtS),
		f.record,
		[{ route: f.route, instance: 0 }],
	);
	const returning = flyFreighter(f.record, f.actor, 1).legs.find(
		(l) => l.direction === "return",
	)!;
	expect(returning).toBeDefined();
	const voyage = legVoyage(f.record, f.actor.hullId, returning);
	const atDeparture = advanceTo(received, voyage.departureAtS);
	const priceChanged = setDeficits(
		atDeparture,
		0,
		{
			[f.voyage.from]: {
				goods: { Food: 2 },
				updatedAt: atDeparture.gameTime / 60,
			},
		},
		atDeparture.gameTime,
	);
	const loaded = dispatchFreight(
		priceChanged,
		f.galaxy,
		{ freight: true, manufacture: false },
		[voyage],
	).world;
	expect(loaded.galaxies[0].freight!.loads).toHaveLength(1);
	expect(loaded.galaxies[0].freight!.stockDeficits).toEqual(
		received.galaxies[0].freight!.stockDeficits,
	);
	const load = loaded.galaxies[0].freight!.loads[0];
	const before = freightStockNow(loaded, f.record);
	const done = settleFreightAway(
		advanceTo(loaded, returning.completedAtS + 60),
		f.galaxy.systems[255],
	);
	expect(done.galaxies[0].freight!.loads).toEqual([]);
	const after = freightStockNow(done, f.record);
	for (const line of load.lines)
		expect(after.ports[load.to].goods[line.good].stock).toBe(
			before.ports[load.to].goods[line.good].stock + line.units,
		);
});

test("unobserved replay keeps older unmatched carrier or port metadata aboard", () => {
	const f = freightVoyage();
	const original = f.world.galaxies[0].freight!.loads[0];
	for (const patch of [
		{ carrier: carrierKey(2, "old-traffic-99") },
		{ to: carrierKey(2, "station-absent") },
		{ from: carrierKey(2, "station-absent") },
	]) {
		const loaded = commitFreight(
			f.before,
			0,
			{ freight: true, manufacture: false },
			{
				kind: "load",
				load: { ...original, ...patch, owner: patch.from ?? original.owner },
				available: Object.fromEntries(
					original.lines.map((l) => [l.good, l.units]),
				),
			},
		).world;
		const due = advanceTo(loaded, f.leg.completedAtS + 1);
		expect(settleFreightAway(due, f.galaxy.systems[255])).toBe(due);
		expect(due.galaxies[0].freight!.loads).toHaveLength(1);
	}
});

test("a hold from a different carrier instance cannot use the current carrier's docking", () => {
	const f = freightVoyage();
	const original = f.world.galaxies[0].freight!.loads[0];
	const loaded = commitFreight(
		f.before,
		0,
		{ freight: true, manufacture: false },
		{
			kind: "load",
			load: { ...original, instance: 1 },
			available: Object.fromEntries(
				original.lines.map((l) => [l.good, l.units]),
			),
		},
	).world;
	const due = advanceTo(loaded, f.leg.completedAtS + 1);
	expect(unloadFreight(due, f.record, [{ route: f.route, instance: 1 }])).toBe(
		due,
	);
	const lost = settleFreightAway(due, f.galaxy.systems[255]);
	expect(lost.galaxies[0].freight!.loads[0].loss?.cause.causeKind).toBe(
		"interrupted-voyage",
	);
	expect(lost.galaxies[0].freight!.stations[original.to]).toBeUndefined();
});

test("late foreign departures in both directions keep the scheduled jump instant", () => {
	const f = freightVoyage();
	const contents = (i: number) => generateContents(f.galaxy.systems[i]);
	const plan = buildHaulerPlans(f.galaxy, 18, contents).find(
		(p) => p.actor.key === carrierKey(18, "station-refinery/traffic-02"),
	)!;
	for (const original of haulerFreightVoyages(f.galaxy, plan, 0, 0)) {
		const voyage = {
			...original,
			departureAtS: original.departureAtS + 60,
			arrivalAtS: original.arrivalAtS + 60,
		};
		const loaded = dispatchFreight(
			advanceTo(newWorld(47), voyage.departureAtS),
			f.galaxy,
			{ freight: true, manufacture: false },
			[voyage],
		).world;
		expect(loaded.galaxies[0].freight!.loads).toHaveLength(1);
		const destination = f.galaxy.systems[systemIndexOfKey(voyage.to)];
		const trip = routeVoyages(
			f.galaxy,
			plan,
			destination.index,
			voyage.arrivalAtS + 86400,
			contents,
			0,
		).find((v) => v.awayOrdinal === 0)!;
		const route = projectLanePointArrival(
			{
				record: destination,
				actor: plan.actor,
				gameTime: voyage.arrivalAtS + 86400,
				cruiseCache: new Map(),
			},
			trip,
		);
		expect(route.completedAtS).toBeGreaterThan(original.arrivalAtS);
		const before = advanceTo(loaded, route.completedAtS! - 1);
		expect(settleFreightAway(before, f.galaxy.systems[255])).toBe(before);
		const done = settleFreightAway(
			advanceTo(loaded, route.completedAtS!),
			f.galaxy.systems[255],
		);
		expect(done.galaxies[0].freight!.loads).toEqual([]);
		for (const line of loaded.galaxies[0].freight!.loads[0].lines)
			expect(
				done.galaxies[0].freight!.stations[voyage.to].goods[line.good],
			).toBe(line.units);
	}
});

test("the freight clock waits for due active holds, including the exact one-second boundary", () => {
	const f = freightVoyage();
	const clock = new FreighterIncident(
		{ run: () => null, isSaving: () => false },
		{ adopt: () => {}, say: () => {}, repaint: () => {} },
	);
	const run = (world: typeof f.world, now: number) =>
		clock.advance({
			world,
			now,
			record: f.galaxy.systems[255],
			shipPos: { x: 1e12, y: 0, z: 0 },
			engaged: new Set(),
			actors: [],
		});
	expect(run(f.world, f.world.gameTime + 0.5)).toBeNull();
	expect(run(f.world, f.voyage.arrivalAtS - 1)).toBeNull();
	const almost = advanceTo(f.world, f.voyage.arrivalAtS - 1);
	const approaching = run(almost, f.voyage.arrivalAtS);
	expect(approaching?.gameTime).toBe(f.voyage.arrivalAtS);
	expect(approaching!.galaxies[0].freight!.loads).toHaveLength(1);
	expect(run(approaching!, approaching!.gameTime + 0.5)).toBeNull();
	const received = unloadFreight(
		advanceTo(f.world, f.leg.completedAtS),
		f.record,
		[{ route: f.route, instance: 0 }],
	);
	expect(run(received, received.gameTime + 10)).toBeNull();
	const lost = loseFreight(f.world, 0, f.voyage, {
		causeKind: "weapons",
		actorId: "player",
		playerRole: "direct",
	}).world;
	expect(run(lost, f.voyage.arrivalAtS + 1)).toBeNull();
	const disabled = applyTransition(f.world, 0, f.actor.key, {
		kind: "disable",
		occurredAt: f.world.gameTime + 1,
		cause: { causeKind: "weapons", actorId: "player", playerRole: "direct" },
	});
	expect(run(disabled, disabled.gameTime + 1)?.gameTime).toBe(
		disabled.gameTime + 1,
	);
});

test("a settlement of unknown kind is not taken for a recovery", () => {
	const f = freightVoyage();
	const lost = loseFreight(f.world, 0, f.voyage, {
		causeKind: "weapons",
		actorId: "player",
		playerRole: "direct",
	}).world;
	const load = lost.galaxies[0].freight!.loads[0];
	const line = load.lines[0];
	const malformed = {
		kind: "",
		id: freightLoadId(load),
		good: line.good,
		units: line.units,
	} as unknown as Parameters<typeof commitFreight>[3];
	expect(() => commitFreight(lost, 0, undefined, malformed)).toThrow(
		"unknown settlement",
	);
	expect(lost.galaxies[0].freight!.loads[0].lines[0].recovered).toBe(0);
});

test("an already recovered commercial canister refuses another admission into an empty hold", () => {
	const f = freightVoyage();
	const lost = loseFreight(f.world, 0, f.voyage, {
		causeKind: "weapons",
		actorId: "player",
		playerRole: "direct",
	}).world;
	const load = lost.galaxies[0].freight!.loads[0];
	const line = load.lines[0];
	const recovered = commitFreight(lost, 0, undefined, {
		kind: "recover",
		id: freightLoadId(load),
		good: line.good,
		units: line.units,
	}).world;
	const record = newCommanderRecord("courier");
	const holdings = {
		...record,
		commander: record.state,
		ladderPending: emptyPending(),
	};
	const refused = applyHoldEvent(holdings, recovered, {
		kind: "scoop",
		commodity: line.good,
		tonnes: 1,
		freight: { galaxy: 0, id: freightLoadId(load) },
	});
	expect(refused.world).toBe(recovered);
	expect(refused.holdings).toBe(holdings);
	expect(holdings.commander.cargo[line.good] ?? 0).toBe(0);
});

test("a loss and an interrupted hold are refused directly by unobserved settlement", () => {
	const f = freightVoyage();
	const lost = loseFreight(f.world, 0, f.voyage, {
		causeKind: "weapons",
		actorId: "player",
		playerRole: "direct",
	}).world;
	expect(settleFreightLoad(lost, 0, lost.galaxies[0].freight!.loads[0])).toBe(
		lost,
	);
	const disabled = applyTransition(f.world, 0, f.actor.key, {
		kind: "disable",
		occurredAt: f.world.gameTime + 1,
		cause: { causeKind: "weapons", actorId: "player", playerRole: "direct" },
	});
	const due = advanceTo(disabled, f.leg.completedAtS);
	expect(settleFreightLoad(due, 0, due.galaxies[0].freight!.loads[0])).toBe(
		due,
	);
});

test("an older saved repair without an interruption field still unloads through its booked berth", () => {
	const f = freightVoyage();
	let world = f.world;
	for (const event of trafficDiversion(
		f.record.index,
		f.actor,
		world.gameTime + 1,
	))
		world = applyTransition(world, 0, f.actor.key, event);
	world = structuredClone(world);
	delete world.galaxies[0].freight!.loads[0].interruptedAtS;
	world = reload(world);
	const away = settleFreightAway(world, f.galaxy.systems[255]);
	expect(away.galaxies[0].freight!.loads).toEqual([]);
	expect(away.galaxies[0].freight!.stations[f.voyage.from]).toBeUndefined();
	const route = projectParkedTrafficActor({
		actor: f.actor,
		gameTime: world.gameTime,
		projectionSystem: makeSystem(f.record, world.gameTime),
	});
	const received = unloadFreight(world, f.record, [{ route, instance: 0 }]);
	expect(received.galaxies[0].freight!.loads).toEqual([]);
	expect(received.galaxies[0].freight!.stations[f.voyage.from]).toBeUndefined();
	expect(received.galaxies[0].freight!.stations[f.voyage.to]).toBeUndefined();
});

test("an earlier completed repair cannot redirect a later departure home", () => {
	const f = freightVoyage();
	let diverted = f.world;
	for (const event of trafficDiversion(
		f.record.index,
		f.actor,
		diverted.gameTime + 1,
	))
		diverted = applyTransition(diverted, 0, f.actor.key, event);
	const parked = projectParkedTrafficActor({
		actor: f.actor,
		gameTime: diverted.gameTime,
		projectionSystem: makeSystem(f.record, diverted.gameTime),
	});
	const returned = unloadFreight(diverted, f.record, [
		{ route: parked, instance: 0 },
	]);
	const next = freightVoyage(2);
	const departed = dispatchFreight(
		advanceTo(returned, next.voyage.departureAtS),
		f.galaxy,
		{ freight: true, manufacture: false },
		[next.voyage],
	).world;
	expect(departed.galaxies[0].freight!.loads).toHaveLength(1);
	const early = advanceTo(departed, departed.gameTime + 1);
	expect(settleFreightAway(early, f.galaxy.systems[255])).toBe(early);
	const done = settleFreightAway(
		advanceTo(departed, next.leg.completedAtS + 60),
		f.galaxy.systems[255],
	);
	expect(done.galaxies[0].freight!.loads).toEqual([]);
	for (const line of departed.galaxies[0].freight!.loads[0].lines)
		expect(
			done.galaxies[0].freight!.stations[next.voyage.to].goods[line.good],
		).toBe(line.units);
});

test("unobserved repair requires a traffic booking at a real port", () => {
	const f = freightVoyage();
	for (const patch of [
		{ causeKind: "unrelated-repair" },
		{ actorId: carrierKey(f.record.index, "station-absent") },
	]) {
		let world = f.world;
		for (const event of trafficDiversion(
			f.record.index,
			f.actor,
			world.gameTime + 1,
		)) {
			const changed =
				event.kind === "repair-start"
					? { ...event, cause: { ...event.cause, ...patch } }
					: event;
			world = applyTransition(world, 0, f.actor.key, changed);
		}
		expect(settleFreightAway(world, f.galaxy.systems[255])).toBe(world);
		expect(world.galaxies[0].freight!.loads).toHaveLength(1);
	}
});

test("an industrial rescue and captain release keep the recovered tonne out of station stock", () => {
	const f = industrialIncident();
	const world = structuredClone(advanceTo(f.world, f.binding.arrivalAtS + 1));
	const row = world.galaxies[0].missingShipments[0];
	row.items.pod.state = "held";
	row.items.cargo.state = "held";
	const port = {
		galaxy: 0,
		system: f.record.index,
		stationId: f.binding.to,
		hostile: false,
	};
	const envelope = { world, commander: newCommanderRecord("courier") };
	const transfer = { galaxy: 0, incidentId: memoryIncidentId(row), port };
	const rescued = handOverEnvelope(envelope, { ...transfer, item: "pod" });
	expect(rescued.world.galaxies[0].freight).toEqual(world.galaxies[0].freight);
	expect(rescued.world.galaxies[0].missingShipments[0].rescue).toBeDefined();
	const own = handOverEnvelope(rescued, { ...transfer, item: "cargo-release" });
	expect(own.commander.state.cargo[f.binding.good]).toBe(1);
	expect(own.world.galaxies[0].freight!.stations).toEqual(
		world.galaxies[0].freight!.stations,
	);
	expect(
		own.world.galaxies[0].freight!.loads[0].lines.find(
			(l) => l.good === f.binding.good,
		)!.recovered,
	).toBe(1);
	expect(handOverEnvelope(own, { ...transfer, item: "cargo-release" })).toBe(
		own,
	);
});

test("a claim hand-in refuses an absent load or an already recovered tonne without paying", () => {
	const f = industrialIncident();
	const lost = advanceTo(f.world, f.binding.arrivalAtS + 1);
	let world = structuredClone(
		identifyMissingShipment(
			lost,
			0,
			memoryIncidentId(lost.galaxies[0].missingShipments[0]),
			lost.gameTime,
			"visual identification",
		),
	);
	const row = world.galaxies[0].missingShipments[0];
	row.items.cargo.state = "held";
	const port = {
		galaxy: 0,
		system: f.record.index,
		stationId: f.binding.to,
		hostile: false,
	};
	world = quoteShipmentClaim(world, 0, port, world.gameTime, () => 20);
	const load = world.galaxies[0].freight!.loads[0];
	const line = load.lines.find((l) => l.good === f.binding.good)!;
	const recovered = commitFreight(world, 0, undefined, {
		kind: "recover",
		id: freightLoadId(load),
		good: line.good,
		units: line.units,
	}).world;
	const retired = commitFreight(recovered, 0, undefined, {
		kind: "write-off",
		id: freightLoadId(load),
	}).world;
	const absent = structuredClone(world);
	delete absent.galaxies[0].freight;
	for (const stale of [recovered, retired, reload(absent)]) {
		const before = { world: stale, commander: newCommanderRecord("courier") };
		expect(
			handOverEnvelope(before, {
				galaxy: 0,
				incidentId: memoryIncidentId(row),
				item: "cargo",
				port,
			}),
		).toBe(before);
		expect(before.commander.state.credits).toBe(
			newCommanderRecord("courier").state.credits,
		);
	}
});

test("legacy stolen cargo supplies a fence once before and after freight activation", () => {
	const f = freightVoyage();
	const legacy = incident(47, 2);
	const plan = buildHaulerPlans(f.galaxy, 18, (i) =>
		generateContents(f.galaxy.systems[i]),
	).find((p) => p.actor.key === carrierKey(18, "station-refinery/traffic-02"))!;
	const voyage = haulerFreightVoyages(f.galaxy, plan, 0, 0)[0];
	const active = dispatchFreight(
		advanceTo(legacy.lost, voyage.departureAtS),
		f.galaxy,
		{ freight: true, manufacture: false },
		[voyage],
	).world;
	for (const initial of [legacy.lost, active]) {
		const world = structuredClone(initial);
		const row = world.galaxies[0].missingShipments[0];
		expect(row.binding.loadedAtS).toBeUndefined();
		row.items.cargo.state = "held";
		const fence = fenceOutside(0, f.record.index);
		const port = {
			galaxy: 0,
			system: fence.record.index,
			stationId: fence.station.id,
			hostile: false,
		};
		const key = carrierKey(fence.record.index, fence.station.localCarrierId);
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
		if (world.galaxies[0].freight)
			expect(
				moved.world.galaxies[0].freight!.stations[key].goods[row.binding.good],
			).toBe(1);
		else expect(moved.world.galaxies[0].freight).toBeUndefined();
		expect(
			readDeficit(
				moved.world.galaxies[0].deficits,
				key,
				row.binding.good,
				moved.world.gameTime / 60,
			),
		).toBeLessThan(0);
		expect(handOverEnvelope(moved, transfer)).toBe(moved);
	}
});

test("a legacy shortage keeps its pending charge after its unheard incident retires", () => {
	const f = freightVoyage();
	const legacy = incident(47, 2);
	const left = departShipmentSystem(
		advanceTo(legacy.reserved, legacy.binding.lossAtS + 1),
		0,
		255,
	);
	expect(left.galaxies[0].missingShipments).toEqual([]);
	expect(left.galaxies[0].freedShortages).toHaveLength(1);
	const plan = buildHaulerPlans(f.galaxy, 2, (i) =>
		generateContents(f.galaxy.systems[i]),
	).find((p) => p.actor.key === carrierKey(2, "station-refinery/traffic-01"))!;
	const voyage = haulerFreightVoyages(f.galaxy, plan, 0, 0)[0];
	expect(voyage.departureAtS).toBeGreaterThan(left.gameTime);
	expect(voyage.departureAtS).toBeLessThan(legacy.due);
	const active = dispatchFreight(
		advanceTo(left, voyage.departureAtS),
		f.galaxy,
		{ freight: true, manufacture: false },
		[voyage],
	).world;
	const done = reload(advanceTo(active, legacy.due));
	const key = carrierKey(legacy.record.index, legacy.binding.to);
	const deficit = readDeficit(
		done.galaxies[0].deficits,
		key,
		legacy.binding.good,
		done.gameTime / 60,
	);
	expect(deficit).toBe(legacy.binding.tonnes);
	expect(
		readDeficit(
			done.galaxies[0].freight!.stockDeficits!,
			key,
			legacy.binding.good,
			done.gameTime / 60,
		),
	).toBe(deficit);
	expect(done.galaxies[0].freedShortages ?? []).toEqual([]);
	expect(
		advanceTo(done, done.gameTime + 1).galaxies[0].freight!.stockDeficits,
	).toEqual(done.galaxies[0].freight!.stockDeficits);
});

test("a legacy tonne returned before the missed arrival reduces both later charges once", () => {
	const f = freightVoyage();
	const legacy = incident(47, 2);
	const lost = advanceTo(legacy.reserved, legacy.binding.lossAtS + 1);
	let held = structuredClone(
		identifyMissingShipment(
			lost,
			0,
			memoryIncidentId(lost.galaxies[0].missingShipments[0]),
			lost.gameTime,
			"visual identification",
		),
	);
	held.galaxies[0].missingShipments[0].items.cargo.state = "held";
	const port = {
		galaxy: 0,
		system: legacy.record.index,
		stationId: legacy.binding.to,
		hostile: false,
	};
	held = quoteShipmentClaim(held, 0, port, held.gameTime, () => 20);
	const returned = handOverEnvelope(
		{ world: held, commander: newCommanderRecord("courier") },
		{
			galaxy: 0,
			incidentId: memoryIncidentId(held.galaxies[0].missingShipments[0]),
			item: "cargo",
			port,
		},
	).world;
	expect(returned.galaxies[0].missingShipments[0].items.cargo.state).toBe(
		"handed-over",
	);
	const plan = buildHaulerPlans(f.galaxy, 2, (i) =>
		generateContents(f.galaxy.systems[i]),
	).find((p) => p.actor.key === carrierKey(2, "station-refinery/traffic-01"))!;
	const voyage = haulerFreightVoyages(f.galaxy, plan, 0, 0)[0];
	const active = dispatchFreight(
		advanceTo(returned, voyage.departureAtS),
		f.galaxy,
		{ freight: true, manufacture: false },
		[voyage],
	).world;
	const done = reload(advanceTo(active, legacy.due));
	const key = carrierKey(legacy.record.index, legacy.binding.to);
	for (const map of [
		done.galaxies[0].deficits,
		done.galaxies[0].freight!.stockDeficits!,
	])
		expect(readDeficit(map, key, legacy.binding.good, done.gameTime / 60)).toBe(
			legacy.binding.tonnes - 1,
		);
});

test("old incident saves can omit a pending receipt or the whole freight domain", () => {
	const f = industrialIncident(55, true);
	const at = f.binding.lossAtS + 20;
	let found = advanceTo(f.world, at);
	found = identifyMissingShipment(
		found,
		0,
		memoryIncidentId(found.galaxies[0].missingShipments[0]),
		at,
		"visual identification",
	);
	const system = makeSystem(f.record, at);
	const pose = missingShipmentWreck(found, system, at)!.pose;
	const helped = offerAid(
		found,
		system,
		{ pos: { ...pose.pos, x: pose.pos.x + 0.06 }, vel: pose.vel },
		STOCK_SCOOP,
		at,
	).world;
	const due = deliveryDueS(helped.galaxies[0].missingShipments[0])!;
	const approaching = advanceTo(helped, due);
	const completion =
		approaching.galaxies[0].freight!.loads[0].unload!.completedAtS;
	const pending = approaching.galaxies[0].freight!.loads[0];
	const delayedAt = completion + 600;
	const delayed = commitFreight(approaching, 0, undefined, {
		kind: "book-unload",
		id: freightLoadId(pending),
		station: pending.unload!.station,
		completedAtS: delayedAt,
	}).world;
	const preserved = advanceTo(reload(delayed), due + 1);
	expect(preserved.galaxies[0].freight!.loads[0].unload!.completedAtS).toBe(
		delayedAt,
	);
	const early = advanceTo(preserved, completion + 1);
	expect(early.galaxies[0].freight!.loads).toHaveLength(1);
	expect(early.galaxies[0].freight!.stations[pending.to]).toBeUndefined();
	expect(advanceTo(early, delayedAt).galaxies[0].freight!.loads).toEqual([]);
	const old = structuredClone(approaching);
	delete old.galaxies[0].freight!.loads[0].unload;
	const resumed = advanceTo(reload(old), due + 1);
	expect(resumed.galaxies[0].freight!.loads[0].unload!.completedAtS).toBe(
		completion,
	);
	expect(advanceTo(resumed, completion).galaxies[0].freight!.loads).toEqual([]);
	const absent = structuredClone(helped);
	delete absent.galaxies[0].freight;
	const legacy = advanceTo(reload(absent), completion + 1);
	expect(legacy.galaxies[0].freight).toBeUndefined();
	expect(legacy.galaxies[0].deficits).toEqual(helped.galaxies[0].deficits);
});

test("a booked damaged hold unloads only its unrecovered goods at completion", () => {
	const f = industrialIncident(55, true);
	const lost = loseFreight(f.world, 0, f.voyage, {
		causeKind: "weapons",
		actorId: "player",
		playerRole: "direct",
	}).world;
	const load = lost.galaxies[0].freight!.loads[0];
	expect(load.lines).toHaveLength(2);
	const first = load.lines[0];
	const other = load.lines[1];
	let recovered = commitFreight(lost, 0, undefined, {
		kind: "recover",
		id: freightLoadId(load),
		good: first.good,
		units: first.units,
	}).world;
	recovered = commitFreight(recovered, 0, undefined, {
		kind: "recover",
		id: freightLoadId(load),
		good: other.good,
		units: 1,
	}).world;
	const completion = recovered.gameTime + 1;
	const booked = commitFreight(recovered, 0, undefined, {
		kind: "book-unload",
		id: freightLoadId(load),
		station: load.to,
		completedAtS: completion,
	}).world;
	const done = reload(advanceTo(booked, completion));
	expect(done.galaxies[0].freight!.loads).toEqual([]);
	expect(done.galaxies[0].freight!.stations[load.to].goods[other.good]).toBe(
		other.units - 1,
	);
	expect(
		done.galaxies[0].freight!.stations[load.to].goods[first.good],
	).toBeUndefined();
	expect(advanceTo(done, completion + 1).galaxies[0].freight).toEqual(
		done.galaxies[0].freight,
	);
});

test("a freighter saved from a live pirate attack keeps its hold until its resumed docking completes", () => {
	const f = industrialIncident(8, true);
	const attacked = advanceTo(
		f.world,
		f.binding.lossAtS + INCIDENT_ATTACK_S - 20,
	);
	expect(attacked.gameTime).toBeGreaterThan(f.leg.completedAtS);
	expect(attacked.galaxies[0].missingShipments[0].phase).toBe("attacked");
	const system = makeSystem(f.record, attacked.gameTime);
	const pose = missingShipmentWreck(attacked, system, attacked.gameTime)!.pose;
	const local = handOverIncident(attacked, {
		system,
		now: attacked.gameTime,
		shipPos: pose.pos,
		free: true,
		scene: null,
	});
	const scene = local.galaxies[0].missingShipments[0].attack!.scene!;
	const moving = withLiveScene(local, {
		system,
		now: local.gameTime,
		shipPos: pose.pos,
		free: true,
		scene: {
			...scene,
			freighter: {
				...scene.freighter,
				offset: { ...scene.freighter.offset, x: scene.freighter.offset.x + 10 },
				vel: { x: 0.05, y: 0, z: 0 },
			},
		},
	});
	const freed = freeAttacked(
		moving,
		0,
		moving.galaxies[0].missingShipments[0],
		moving.gameTime,
	);
	expect(freed.galaxies[0].missingShipments[0].phase).toBe("freed");
	const due = deliveryDueS(freed.galaxies[0].missingShipments[0])!;
	const enroute = advanceTo(freed, due - 1);
	expect(settleFreightAway(enroute, f.galaxy.systems[255])).toBe(enroute);
	const approaching = reload(advanceTo(enroute, due));
	const load = approaching.galaxies[0].freight!.loads[0];
	const freedRow = freed.galaxies[0].missingShipments[0];
	const physical = resumedFlight(
		freed.seed,
		freedVoyage(freed.seed, freedRow),
		cruisesAtS(freedRow),
	)(due + 86400);
	expect(physical.completedAtS).toBeDefined();
	expect(load.unload!.completedAtS).toBe(physical.completedAtS!);
	expect(load.unload!.completedAtS).toBeGreaterThan(due);
	expect(approaching.galaxies[0].freight!.stations[load.to]).toBeUndefined();
	const done = reload(advanceTo(approaching, load.unload!.completedAtS));
	expect(done.galaxies[0].freight!.loads).toEqual([]);
	for (const line of load.lines)
		expect(done.galaxies[0].freight!.stations[load.to].goods[line.good]).toBe(
			line.units,
		);
	expect(done.galaxies[0].deficits).toEqual(f.world.galaxies[0].deficits);
	expect(advanceTo(done, done.gameTime + 1).galaxies[0].freight).toEqual(
		done.galaxies[0].freight,
	);
});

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
		station: marketStationOf(station, world.seed),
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
	const waiting = advanceTo(lost, lost.gameTime + CANISTER_LIFETIME_S + 1);
	expect(waiting.galaxies[0].freight!.loads).toHaveLength(1);
	expect(waiting.galaxies[0].missingShipments[0].items.cargo.state).toBe(
		"wreck",
	);
});

test("a heard wreck retires its expired cargo while an older untimed wreck stays recoverable", () => {
	const f = industrialIncident(2, true);
	const lost = advanceTo(f.world, f.binding.lossAtS + 20);
	const known = identifyMissingShipment(
		lost,
		0,
		memoryIncidentId(lost.galaxies[0].missingShipments[0]),
		lost.gameTime,
		"visual identification",
	);
	const expired = reload(
		advanceTo(known, f.binding.lossAtS + INCIDENT_WRECK_S + 1),
	);
	expect(
		expired.galaxies[0].missingShipments[0].timeline!.expiredAtS,
	).toBeDefined();
	expect(expired.galaxies[0].freight!.loads).toEqual([]);
	for (const line of f.world.galaxies[0].freight!.loads[0].lines)
		expect(
			expired.galaxies[0].freight!.cursors[f.actor.key].losses![line.good],
		).toBe(line.units);
	const first = industrialIncident();
	const untimed = structuredClone(
		advanceTo(first.world, first.binding.arrivalAtS + 1),
	);
	delete untimed.galaxies[0].missingShipments[0].timeline;
	const old = reload(untimed);
	const waiting = advanceTo(old, old.gameTime + CANISTER_LIFETIME_S + 1);
	expect(waiting.galaxies[0].freight!.loads).toHaveLength(1);
	expect(waiting.galaxies[0].missingShipments[0].items.cargo.state).toBe(
		"wreck",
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
	world = advanceTo(world, world.gameTime + CANISTER_LIFETIME_S + 1);
	expect(world.galaxies[0].freight!.loads).toHaveLength(1);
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
	expect(moved.world.galaxies[0].knownPeople).toEqual([
		{
			id: destination,
			lastAtS: world.gameTime,
			remarks: [remarkOf("cargo-returned", world.gameTime, f.binding.good)],
		},
	]);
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
	const retired = advanceTo(moved.world, moved.world.gameTime + 1);
	expect(retired.galaxies[0].freight!.loads).toEqual([]);
	for (const line of f.world.galaxies[0].freight!.loads[0].lines)
		expect(
			retired.galaxies[0].freight!.cursors[f.actor.key].losses?.[line.good] ??
				0,
		).toBe(line.units - Number(line.good === f.binding.good));
	expect(
		retired.galaxies[0].freight!.stations[destination].goods[f.binding.good],
	).toBe(1);
});

for (const [receivingGalaxy, producedFirst] of [
	[0, false],
	[1, false],
	[1, true],
] as const)
	test(`a stolen resale credits the actual fence in galaxy ${receivingGalaxy} once${producedFirst ? " when production came first there" : ""}`, () => {
		const f = industrialIncident();
		let world = structuredClone(advanceTo(f.world, f.binding.arrivalAtS + 1));
		const row = world.galaxies[0].missingShipments[0];
		row.items.cargo.state = "held";
		const fence = fenceOutside(receivingGalaxy, f.record.index);
		const station = fence.station;
		if (producedFirst)
			world = commitFreight(
				world,
				receivingGalaxy,
				{ freight: false, manufacture: true },
				{
					kind: "produce",
					station: carrierKey(fence.record.index, station.localCarrierId),
					goods: { Food: 1 },
					available: {},
				},
			).world;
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
		expect(moved.world.galaxies.flatMap((g) => g.knownPeople ?? [])).toEqual(
			[],
		);
		const key = carrierKey(fence.record.index, station.localCarrierId);
		expect(
			moved.world.galaxies[receivingGalaxy].freight!.stations[key].goods[
				f.binding.good
			],
		).toBe(1);
		expect(
			readDeficit(
				moved.world.galaxies[receivingGalaxy].deficits,
				key,
				f.binding.good,
				moved.world.gameTime / 60,
			),
		).toBe(-1);
		const physical =
			moved.world.galaxies[receivingGalaxy].freight!.stockDeficits!;
		expect(
			readDeficit(physical, key, f.binding.good, moved.world.gameTime / 60),
		).toBe(0);
		if (receivingGalaxy !== 0)
			expect(moved.world.galaxies[0].freight!.stations[key]).toEqual(
				before.world.galaxies[0].freight!.stations[key],
			);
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
	const fresh = newCommanderRecord("courier");
	const commander = {
		...fresh,
		state: { ...fresh.state, cargo: { [line.good]: 3 } },
	};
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
	).toBe(17);
	expect(
		moved.world.galaxies[0].freight!.loads[0].lines[0].units -
			moved.world.galaxies[0].freight!.loads[0].lines[0].recovered,
	).toBe(line.units - 17);
	const refused = applyHoldEvent(moved.holdings, moved.world, {
		kind: "scoop",
		commodity: line.good,
		tonnes: line.units - 20,
		freight: { galaxy: 0, id: freightLoadId(load) },
	});
	expect(refused.world).toBe(moved.world);
	expect(refused.holdings).toBe(moved.holdings);
	const expired = advanceTo(moved.world, lost.gameTime + CANISTER_LIFETIME_S);
	expect(expired.galaxies[0].freight!.loads).toEqual([]);
	expect(expired.galaxies[0].freight!.cursors[load.carrier].losses).toEqual({
		...Object.fromEntries(
			load.lines.map((l) => [l.good, l.units - (l === line ? 17 : 0)]),
		),
	});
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
	expect(
		advanceTo(lost, lost.gameTime + CANISTER_LIFETIME_S - 1).galaxies[0]
			.freight!.loads,
	).toHaveLength(1);
	const retired = reload(advanceTo(lost, lost.gameTime + CANISTER_LIFETIME_S));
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
	const cause = {
		causeKind: "weapons",
		actorId: "player",
		playerRole: "direct" as const,
	};
	const disabled = applyTransition(back, 0, f.actor.key, {
		kind: "disable",
		occurredAt: back.gameTime + 1,
		cause,
	});
	expect(
		disabled.galaxies[0].freight!.loads.find((l) => l.direction === "outbound"),
	).toEqual(old);
	expect(
		disabled.galaxies[0].freight!.loads.find((l) => l.direction === "return")!
			.interruptedAtS,
	).toBe(disabled.gameTime);
	const restored = applyTransition(disabled, 0, f.actor.key, {
		kind: "restore",
		occurredAt: disabled.gameTime + 1,
		cause,
	});
	const refused = unloadFreight(
		advanceTo(restored, route.completedAtS),
		f.record,
		[{ route, instance: 0 }],
	);
	expect(
		refused.galaxies[0].freight!.loads.find((l) => l.direction === "return")!
			.loss?.cause.causeKind,
	).toBe("interrupted-voyage");
	expect(
		refused.galaxies[0].freight!.stations[old.from].goods.Food,
	).toBeUndefined();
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
	expect(
		readDeficit(
			after.galaxies[0].freight!.stockDeficits!,
			key,
			c.binding.good,
			due / 60,
		),
	).toBeCloseTo(0);
	const purchaseMap = {
		[key]: { goods: { [c.binding.good]: 10 }, updatedAt: after.gameTime / 60 },
	};
	const bought = setDeficits(after, 0, purchaseMap, after.gameTime);
	const next = advanceTo(bought, bought.gameTime + 1);
	expect(
		readDeficit(
			next.galaxies[0].deficits,
			key,
			c.binding.good,
			next.gameTime / 60,
		),
	).toBeCloseTo(
		readDeficit(purchaseMap, key, c.binding.good, next.gameTime / 60),
	);
});

test("a legacy delivery relieves only its own decayed shortage in each stock account", () => {
	const c = laterCase(18);
	const aided = c.aided();
	const due = deliveryDueS(c.rowOf(aided))!;
	const before = advanceTo(aided, due - 1);
	const key = carrierKey(c.record.index, c.binding.to);
	const atMin = before.gameTime / 60;
	const original = decayDeficit(
		c.binding.tonnes,
		(due - shortageDueAtS(c.binding)) / 60,
	);
	for (const initial of [-10, 0, c.binding.tonnes + 1]) {
		const physicalMap =
			initial === 0
				? {}
				: { [key]: { goods: { [c.binding.good]: initial }, updatedAt: atMin } };
		const marked = setDeficits(before, 0, physicalMap, before.gameTime);
		const active = commitFreight(marked, 0, undefined, {
			kind: "trade",
			station: key,
			good: "Food",
			units: 1,
		}).world;
		const priceMap = {
			[key]: { goods: { [c.binding.good]: 10 }, updatedAt: atMin },
		};
		const priced = setDeficits(active, 0, priceMap, before.gameTime);
		const stockBefore = readDeficit(
			active.galaxies[0].freight!.stockDeficits!,
			key,
			c.binding.good,
			due / 60,
		);
		const done = advanceTo(priced, due);
		expect(
			readDeficit(
				done.galaxies[0].freight!.stockDeficits!,
				key,
				c.binding.good,
				due / 60,
			),
		).toBeCloseTo(stockBefore - Math.max(0, Math.min(original, stockBefore)));
	}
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
	expect(produced.galaxies[0].freight!.stockDeficits).toBeUndefined();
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

test("a later returning hauler cannot use its previous voyage or an unrelated saved port", () => {
	const f = freightVoyage();
	const contents = (i: number) => generateContents(f.galaxy.systems[i]);
	const plan = buildHaulerPlans(f.galaxy, 18, contents).find(
		(p) => p.actor.key === carrierKey(18, "station-refinery/traffic-02"),
	)!;
	const voyage = haulerFreightVoyages(f.galaxy, plan, 1, 0)[1];
	const loaded = dispatchFreight(
		advanceTo(newWorld(47), voyage.departureAtS),
		f.galaxy,
		{ freight: true, manufacture: false },
		[voyage],
	).world;
	expect(loaded.galaxies[0].freight!.loads).toHaveLength(1);
	const record = f.galaxy.systems[18];
	const trip = routeVoyages(
		f.galaxy,
		plan,
		18,
		voyage.arrivalAtS + 86400,
		contents,
		1,
	).find((v) => v.awayOrdinal === 1)!;
	const route = projectLanePointArrival(
		{
			record,
			actor: plan.actor,
			gameTime: voyage.arrivalAtS + 86400,
			cruiseCache: new Map(),
		},
		trip,
	);
	const done = settleFreightAway(
		advanceTo(loaded, route.completedAtS!),
		f.galaxy.systems[255],
	);
	expect(done.galaxies[0].freight!.loads).toEqual([]);
	const unknownRecord = f.galaxy.systems.find(
		(r) =>
			r.index !== systemIndexOfKey(voyage.from) &&
			r.index !== 18 &&
			contents(r.index).stations.some((s) => s.type === "refinery"),
	)!;
	const unknownStation = contents(unknownRecord.index).stations.find(
		(s) => s.type === "refinery",
	)!;
	const legacy = structuredClone(loaded);
	legacy.galaxies[0].freight!.loads[0].to = carrierKey(
		unknownRecord.index,
		unknownStation.localCarrierId,
	);
	const unmatched = advanceTo(reload(legacy), route.completedAtS! + 1);
	expect(settleFreightAway(unmatched, f.galaxy.systems[255])).toBe(unmatched);
	expect(unmatched.galaxies[0].freight!.loads).toHaveLength(1);
});

test("the pilot's system index does not suppress a receipt in another galaxy", () => {
	const galaxy = generateGalaxy(47, 1);
	const record = galaxy.systems[2];
	const plan = buildHaulerPlans(galaxy, 2, (i) =>
		generateContents(galaxy.systems[i]),
	).find((p) => p.vocation === "local" && p.actor.hullId === "freighter")!;
	const leg = flyFreighter(record, plan.actor, 1).legs[0];
	const voyage = legVoyage(record, plan.actor.hullId, leg);
	const loaded = dispatchFreight(
		advanceTo(newWorld(47), voyage.departureAtS),
		galaxy,
		{ freight: true, manufacture: false },
		[voyage],
	).world;
	expect(loaded.galaxies[1].freight!.loads).toHaveLength(1);
	const done = settleFreightAway(
		advanceTo(loaded, leg.completedAtS + 60),
		generateGalaxy(47, 0).systems[2],
	);
	expect(done.galaxies[1].freight!.loads).toEqual([]);
	expect(done.galaxies[0].freight).toBeUndefined();
	for (const line of loaded.galaxies[1].freight!.loads[0].lines)
		expect(done.galaxies[1].freight!.stations[voyage.to].goods[line.good]).toBe(
			line.units,
		);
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
	for (const kind of ["disable", "destroy"] as const) {
		const cancelled = applyTransition(before, 0, f.actor.key, {
			kind,
			occurredAt: before.gameTime + 1,
			cause: { causeKind: "weapons", actorId: "player", playerRole: "direct" },
		});
		expect(cancelled.galaxies[0].freight!.loads[0].unload).toBeUndefined();
		expect(
			advanceTo(cancelled, completion).galaxies[0].freight!.stations[load.to],
		).toBeUndefined();
	}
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

test("the original voyage cannot deliver a hold its unresolved incident still owns", () => {
	const f = industrialIncident();
	const unresolved = { ...f.world, gameTime: f.leg.completedAtS + 1 };
	expect(settleFreightAway(unresolved, f.galaxy.systems[255])).toBe(unresolved);
	const unbound = {
		...unresolved,
		galaxies: unresolved.galaxies.map((env, i) =>
			i ? env : { ...env, missingShipments: [] },
		),
	};
	expect(
		settleFreightAway(unbound, f.galaxy.systems[255]).galaxies[0].freight!
			.loads,
	).toEqual([]);
});

test("a live receipt at another port cannot take a booked hold", () => {
	const f = freightVoyage();
	const load = f.world.galaxies[0].freight!.loads[0];
	const booked = commitFreight(f.world, 0, undefined, {
		kind: "book-unload",
		id: freightLoadId(load),
		station: load.from,
		completedAtS: f.leg.completedAtS,
	}).world;
	const late = { ...booked, gameTime: f.leg.completedAtS + 1 };
	for (const station of [load.to, undefined]) {
		const out = commitFreight(late, 0, undefined, {
			kind: "receive",
			id: freightLoadId(load),
			station,
			completedAtS: f.leg.completedAtS,
		});
		expect(out.refused).toBe("wrong-port");
		expect(out.world).toBe(late);
	}
	expect(unloadFreight(late, f.record, [{ route: f.route, instance: 0 }])).toBe(
		late,
	);
	expect(advanceTo(late, late.gameTime + 1).galaxies[0].freight!.loads).toEqual(
		[],
	);
});

test("the measurement refuses a lost hold that also reached its destination", () => {
	const f = freightVoyage();
	const load = f.world.galaxies[0].freight!.loads[0];
	const lost = loseFreight(f.world, 0, f.voyage, {
		causeKind: "weapons",
		actorId: "player",
		playerRole: "direct",
	}).world;
	expect(unloadingRows(load, lost)[0].recovered).toBe(0);
	const doubled = structuredClone(lost);
	doubled.galaxies[0].freight!.stations[load.to] = {
		goods: Object.fromEntries(load.lines.map((l) => [l.good, l.units])),
	};
	expect(() => unloadingRows(load, doubled)).toThrow("unaccounted");
});

test("replay leaves a booked load to its booking when the route finishes later", () => {
	const f = freightVoyage();
	const load = f.world.galaxies[0].freight!.loads[0];
	const booked = commitFreight(f.world, 0, undefined, {
		kind: "book-unload",
		id: freightLoadId(load),
		station: load.to,
		completedAtS: f.leg.completedAtS - 1,
	}).world;
	const late = { ...booked, gameTime: f.leg.completedAtS + 600 };
	expect(settleFreightLoad(late, 0, late.galaxies[0].freight!.loads[0])).toBe(
		late,
	);
});
