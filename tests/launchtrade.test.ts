import { sampleFlights } from "../scripts/measure-freight-catchup";
import { TrafficAuthority } from "../src/traffic-authority";
import { makeSystem } from "../src/sim";
import { carrierManifest } from "../src/carrier-manifest";
import { fittedCapacity } from "../src/loadout";
import { npcFitSeed, npcLoadout } from "../src/npc-loadout";
import { expect, test } from "bun:test";
import * as freight from "../src/load-freight";
import { gameWith } from "./lib/game-methods";
import { freightVoyage } from "./helpers/freight-voyage";
import {
	advanceTo,
	reserveMissingShipment,
	newWorld,
	haulerAvailability,
	parseWorld,
	serializeWorld,
	type WorldState,
} from "../src/world-state";
import { unloadFreight } from "../src/unload-freight";
import { MARKET_PERIOD_MIN } from "../src/market";

const reload = (world: WorldState) =>
	parseWorld(JSON.parse(JSON.stringify(serializeWorld(world))));

test("the ordinary game debits a real load, recovers stock and runs a refinery without opening yard orders", () => {
	const game = gameWith(["industryPolicy", "yardManufacture"], freight);
	const f = freightVoyage(1);
	const dispatch = (world: WorldState) =>
		freight.dispatchFreight(world, f.galaxy, game.industryPolicy, [f.voyage]);
	const { world, committed } = dispatch(reload(f.before));
	expect(committed).toHaveLength(1);
	const state = world.galaxies[0].freight!;
	expect(state.activatedAtS).toBe(f.before.gameTime);
	expect(state.recovering).toBe(true);
	expect(state.stations[f.voyage.from].goods.Machinery).toBeLessThan(0);
	expect(game.yardManufacture).toBe(false);
	const repeat = dispatch(reload(world));
	expect(repeat.committed).toHaveLength(0);
	expect(serializeWorld(repeat.world)).toEqual(serializeWorld(world));
	const delivered = unloadFreight(
		advanceTo(repeat.world, f.leg.completedAtS),
		f.record,
		[{ route: f.route, instance: 0 }],
	);
	const later = advanceTo(
		reload(delivered),
		world.gameTime + MARKET_PERIOD_MIN * 60,
	);
	expect(
		later.galaxies[0].freight!.stations[f.voyage.to].goods.Alloys,
	).toBeGreaterThan(0);
	expect(later.galaxies[1].freight).toBeUndefined();
});

function enterAt(atS: number, active?: WorldState) {
	const f = freightVoyage();
	const game = gameWith(
		[
			"industryPolicy",
			"traffic",
			"trafficManifest",
			"npcFitFor",
			"npcFitSeedFor",
		],
		{
			...freight,
			npcLoadout,
			npcFitSeed,
			haulerAvailability,
			TrafficAuthority,
			carrierManifest,
			fittedCapacity,
			unloadFreight,
		},
	);
	const world = reload(advanceTo(active ?? newWorld(f.before.seed), atS));
	Object.assign(game, {
		world: {
			system: makeSystem(f.record, atS),
			galaxy: f.galaxy,
			gameTime: world.gameTime,
		},
		commerceWorld: world,
		visit: {
			dockingStates: new Map(),
			laneRequests: new Map(),
			dock: { phase: "flying", stationId: null },
		},
		carrierCondition: () => ({ instanceOrdinal: 0, condition: "operational" }),
		trafficHomeRecord: () => f.record,
		worldAtClock: () => advanceTo(game.commerceWorld, game.world.gameTime),
		adoptWorld: (next: WorldState) => {
			game.commerceWorld = next;
		},
		trafficEngagements: new Map(),
	});
	const traffic: TrafficAuthority = game.traffic;
	traffic.enter(() => {});
	for (let i = 0; i < 2000 && !traffic.ready(); i++) traffic.advance();
	expect(traffic.ready()).toBe(true);
	game.world.gameTime += 0.1;
	traffic.advance();
	return game;
}

test("a legacy save taken between a departure and its next traffic tick keeps the old manifest", () => {
	const f = freightVoyage();
	const launch = f.voyage.departureAtS;
	for (const at of [launch, launch + 0.01]) {
		const game = enterAt(at);
		expect(game.commerceWorld.galaxies[0].freight).toBeUndefined();
		expect(game.trafficManifest(f.actor, 0, 0)).toEqual(f.voyage.legacy);
	}
	const before = enterAt(launch - 0.01);
	expect(before.commerceWorld.galaxies[0].freight.loads[0].departedAtS).toBe(
		launch,
	);
	expect(before.trafficManifest(f.actor, 0, 0)).toEqual(
		f.world.galaxies[0].freight!.loads[0].manifest,
	);
});

test("an active save keeps both an unbooked launch and a booked load as they were on entry", () => {
	const f = freightVoyage(1);
	const launch = f.voyage.departureAtS;
	const earlier = sampleFlights(f.before.seed)[0];
	const active = freight.dispatchFreight(
		advanceTo(newWorld(f.before.seed), earlier.departureAtS),
		f.galaxy,
		freight.LIVE_INDUSTRY,
		[earlier],
	).world;
	const booked = freight.dispatchFreight(
		advanceTo(active, launch),
		f.galaxy,
		freight.LIVE_INDUSTRY,
		[f.voyage],
	).world;
	for (const world of [active, booked]) {
		const saved = reload(advanceTo(world, launch + 0.01));
		const game = enterAt(saved.gameTime, saved);
		expect(game.commerceWorld.galaxies[0].freight).toEqual(
			saved.galaxies[0].freight,
		);
		expect(game.trafficManifest(f.actor, 0, 1)).toEqual(
			world === active
				? f.voyage.legacy
				: f.world.galaxies[0].freight!.loads[0].manifest,
		);
	}
});

test("the old shipment's scheduled loss is debited once when the next carrier starts freight", () => {
	const f = freightVoyage();
	const incident = reserveMissingShipment(newWorld(f.before.seed), f.record, [
		f.actor,
	]);
	const binding = incident.galaxies[0].missingShipments[0].binding;
	const legacy = reload(advanceTo(incident, binding.departureAtS + 1));
	const voyage = sampleFlights(f.before.seed)[0];
	expect(voyage.departureAtS).toBeGreaterThan(legacy.gameTime);
	const active = freight.dispatchFreight(
		advanceTo(legacy, voyage.departureAtS),
		f.galaxy,
		freight.LIVE_INDUSTRY,
		[voyage],
	).world;
	const due = reload(advanceTo(reload(active), binding.arrivalAtS));
	const again = advanceTo(due, binding.arrivalAtS).galaxies[0];
	expect(again.missingShipments[0].binding).toEqual(binding);
	expect(again.missingShipments[0].marketAppliedAtS).toBe(binding.arrivalAtS);
	expect(again.deficits[f.voyage.to].goods[binding.good]).toBe(binding.tonnes);
	expect(again.freight!.stockDeficits).toEqual(again.deficits);
});

test("the shipped market shows a saved deficit once and the actual Alloys output across a month", async () => {
	const { launchTradeReport } = await import("../scripts/measure-industry");
	for (const start of ["guided", "free"] as const) {
		const report = launchTradeReport(start);
		expect(report.firstDay).toBe(start);
		expect(report.before).toBe(3);
		expect(report.loaded).toBe(8);
		expect(report.after).toBe(0);
		expect(report.produced).toBe(1);
		expect(report.alloys).toBe(report.control + 1);
		expect(report.runs).toBe(1440);
		expect(report.revisited).toBeGreaterThan(0);
	}
});
