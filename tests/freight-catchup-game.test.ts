import { expect, test } from "bun:test";
import { sampleFlights } from "../scripts/measure-freight-catchup";
import { dispatchFreight } from "../src/load-freight";
import { freightVoyage } from "./helpers/freight-voyage";
import { gameWith } from "./lib/game-methods";
import { FreighterIncident } from "../src/freighter-incident";
import { generateContents } from "../src/system";
import { marketStationOf, QUANTITY_CAP } from "../src/market";
import { carrierKey, systemIndexOfKey } from "../src/carrier-key";
import { applyHoldEvent, type HoldOutcome } from "../src/holdings";
import { changeCash } from "../src/commodity-pools";
import {
	occupiedRescueBerths,
	custodyTonnesAboard,
} from "../src/missing-shipment-hold";
import {
	armMissingShipment,
	parseWorld,
	serializeWorld,
	departShipmentSystem,
	shipmentSearch,
	stationServices,
	freightStockNow,
	advanceTo,
	type WorldState,
} from "../src/world-state";
import { emptyPending, TOP_RUNGS } from "../src/ladder";
import { newCommanderRecord } from "../src/save-envelope";
import { transactAtStation, isYardActionType } from "../src/station-commerce";
import { stationMarketScreen } from "../src/station-console";
import { chooseShipment } from "../src/late-departure";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import type { MissingShipmentInput } from "../src/missing-shipment";

test("a docked quote, its transaction and a new shipment reservation all wait for the same receipt", async () => {
	const { world, voyage, record, galaxy } = freightVoyage();
	const line = world.galaxies[0].freight!.loads[0].lines[0];
	const now = world.gameTime + 86400;
	const prior = freightStockNow(advanceTo(world, now), record).ports[voyage.to]
		.goods[line.good].stock;
	const station = generateContents(record).stations.find(
		(s) => carrierKey(record.index, s.localCarrierId) === voyage.to,
	)!;
	const searches: MissingShipmentInput[] = [];
	const actor = gameWith(
		[
			"lossFacts",
			"advanceShipmentClock",
			"arriveShipmentSystem",
			"ensureTrafficActors",
			"freightPending",
			"settleFreight",
			"updateTrafficAuthority",
			"dockedStationContext",
			"consoleInput",
			"transactStation",
			"holdings",
		],
		{
			stationOf: () => station,
			marketStationOf,
			occupiedRescueBerths,
			custodyTonnesAboard,
			stationServices,
			transactAtStation,
			isYardActionType,
			applyHoldEvent,
			departShipmentSystem,
			shipmentSearch,
			armMissingShipment,
			missingShipmentThread(input: MissingShipmentInput) {
				searches.push(input);
				return { found: Promise.resolve(chooseShipment(input)) };
			},
		},
	);
	const saved = newCommanderRecord("courier");
	Object.assign(actor, {
		...saved,
		commander: changeCash(saved.state, 100000),
		ladderPending: emptyPending(),
		rungs: () => TOP_RUNGS,
		stationCommits: { pending: false },
		stationConsoleRevision: 0,
		dock: { phase: "docked", stationId: station.id },
		world: { system: { record }, gameTime: now, seed: world.seed, ship: {} },
		stationKey: () => voyage.to,
		commerceWorld: world,
		industryPolicy: { freight: true },
		freighterIncident: new FreighterIncident({} as never, {} as never),
		leg: {},
		trafficCandidates: () => [],
		attackFacts: () => ({}),
		trafficActors: buildHaulerPlans(galaxy, record.index, (i) =>
			generateContents(galaxy.systems[i]),
		).map((p) => p.actor),
		traffic: {
			haulers: [],
			advance() {},
			enter(callback: () => void) {
				actor.trafficSystemIndex = record.index;
				callback();
			},
		},
		worldAtClock: () => actor.commerceWorld,
		clearTrafficPresentation() {},
		clearStationRefusal() {},
		adoptWorld(next: WorldState) {
			actor.commerceWorld = next;
		},
		adoptHoldings(out: HoldOutcome) {
			actor.commerceWorld = out.world;
			actor.commander = out.holdings.commander;
		},
	});
	const action = { type: "buy-commodity", commodity: line.good, quantity: 1 };
	expect(actor.dockedStationContext()).toBeNull();
	expect(actor.transactStation(action)).toBe(false);
	expect(actor.commerceWorld).toBe(world);
	expect(searches).toHaveLength(0);
	expect(actor.updateTrafficAuthority()).toBe(true);
	expect(searches).toHaveLength(1);
	expect(searches[0].freight!.ports[voyage.to].goods[line.good].stock).toBe(
		prior + line.units,
	);
	await Promise.resolve();
	expect(actor.commerceWorld.galaxies[0].missingShipments).toHaveLength(1);
	const input = actor.consoleInput(actor.dockedStationContext());
	const row = stationMarketScreen({
		...input,
		cargo: input.commander.cargo,
		holdT: 20,
		deficitOf: () => 0,
	}).find((r) => r.commodity.name === line.good)!;
	expect(row.quantity).toBe(Math.min(QUANTITY_CAP, prior + line.units));
	expect(actor.transactStation(action)).toBe(true);
	expect(actor.commander.cargo[line.good]).toBe(1);
	expect(actor.dockedStationContext()).not.toBeNull();
	expect(actor.transactStation(action)).toBe(true);
	expect(actor.commander.cargo[line.good]).toBe(2);
	expect(
		actor.commerceWorld.galaxies[0].freight.stations[voyage.to].goods[
			line.good
		],
	).toBe(line.units - 2);
	expect(actor.updateTrafficAuthority()).toBe(true);
	expect(searches).toHaveLength(1);
});
test("the policy switch replaces the every-second scan with on-demand settlement only", () => {
	const { world, record, galaxy, leg } = freightVoyage();
	const incident = new FreighterIncident({} as never, {} as never);
	const remote = {
		world,
		record: galaxy.systems[255],
		now: leg.completedAtS,
		actors: [],
		engaged: new Map(),
		shipPos: { x: 0, y: 0, z: 0 },
		raider: null,
	};
	const lazy = { ...remote, lazyFreight: true };
	expect(incident.advance(remote)?.galaxies[0].freight!.loads).toEqual([]);
	expect(incident.advance(lazy)).toBeNull();
	const later = incident.worldAt(lazy);
	expect(later.galaxies[0].freight!.loads.length).toBe(1);
	incident.freight.enter(record, []);
	const touched = incident.advanceFreight(
		{ ...lazy, world: later, record },
		[],
	);
	expect(touched.world.galaxies[0].freight!.loads).toEqual([]);
	const quiet = incident.advanceFreight(
		{ ...lazy, world: touched.world, record },
		[],
	);
	expect(quiet.world).toBe(touched.world);
	const next = incident.advanceFreight(
		{ ...lazy, world: quiet.world, record, now: quiet.world.gameTime + 1 },
		[],
	);
	expect(next.world.gameTime).toBe(quiet.world.gameTime + 1);
});
test("a cold arrival at a booked receipt’s exact time advances the clock before allowing a reservation", () => {
	const { world, record, voyage, leg } = freightVoyage();
	world.galaxies[0].freight!.loads[0].unload = {
		station: voyage.to,
		completedAtS: leg.completedAtS,
	};
	const saved = parseWorld(
		serializeWorld({ ...world, gameTime: leg.completedAtS }),
	);
	const incident = new FreighterIncident({} as never, {} as never);
	incident.freight.enter(record, []);
	const settled = incident.advanceFreight(
		{
			world: saved,
			record,
			lazyFreight: true,
			now: saved.gameTime,
			actors: [],
			engaged: new Map(),
			shipPos: { x: 0, y: 0, z: 0 },
		},
		[],
	);
	expect(settled.arrived).toBe(true);
	expect(settled.world.galaxies[0].freight!.loads).toEqual([]);
	expect(incident.freight.ready(settled.world, saved.gameTime)).toBe(true);
});
test("a partial batch holds the actual simulation step before reservation, Traffic, or clocks can move", () => {
	const { record, galaxy, before } = freightVoyage();
	const departures = sampleFlights(47)
		.filter((v) => v.direction === "outbound")
		.map((v) => ({ ...v, departureAtS: 400, arrivalAtS: 700 }));
	const world = advanceTo(
		dispatchFreight(
			advanceTo(before, 400),
			galaxy,
			{ freight: true, manufacture: false },
			departures,
		).world,
		86400,
	);
	const actor = gameWith(
		[
			"step",
			"freightPending",
			"settleFreight",
			"updateTrafficAuthority",
			"ensureTrafficActors",
			"lossFacts",
			"dockedStationContext",
		],
		{ stepSaturationCue: () => null },
	);
	const timeline: string[] = [];
	Object.assign(actor, {
		world: { system: { record }, gameTime: world.gameTime, ship: {} },
		commerceWorld: world,
		industryPolicy: { freight: true },
		freighterIncident: new FreighterIncident({} as never, {} as never),
		advanceShipmentClock() {},
		trafficCandidates: () => [],
		attackFacts: () => ({}),
		clearTrafficPresentation() {},
		traffic: {
			haulers: [
				{
					homeRecord: record,
					eligible: departures.map((v) => ({
						systemIndex: systemIndexOfKey(v.from),
					})),
				},
			],
			enter(callback: () => void) {
				actor.trafficSystemIndex = record.index;
				callback();
			},
			advance() {
				timeline.push("traffic");
			},
		},
		adoptWorld(next: WorldState) {
			actor.commerceWorld = next;
		},
		arriveShipmentSystem() {
			timeline.push("arrived");
		},
		dock: { phase: "docked", stationId: "trade" },
		stationConsoleRevision: 0,
	});
	actor.step(1);
	expect(timeline).toEqual([]);
	expect(actor.dockedStationContext()).toBeNull();
	expect(actor.world.gameTime).toBe(world.gameTime);
	expect(actor.commerceWorld.galaxies[0].freight.loads).toHaveLength(2);
	expect(actor.updateTrafficAuthority()).toBe(true);
	expect(timeline).toEqual(["arrived", "traffic"]);
	expect(actor.commerceWorld.galaxies[0].freight.loads).toHaveLength(0);
});
