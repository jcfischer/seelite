import { expect, test } from "bun:test";
import { sampleFlights } from "../scripts/measure-freight-catchup";
import { carrierKey } from "../src/carrier-key";
import { FREIGHT_BATCH } from "../src/freight-catchup";
import { freightLoadId } from "../src/freight-state";
import { FreighterIncident } from "../src/freighter-incident";
import { dispatchFreight } from "../src/load-freight";
import { marketStationOf } from "../src/market";
import { stepDockedWorld } from "../src/dock-session";
import { makeWorldAtSystem } from "../src/sim";
import { STATION_GEOMETRY } from "../src/station";
import { stationInterior, trafficBerths } from "../src/station-interior";
import { advanceTo, commitFreight, type WorldState } from "../src/world-state";
import { generateContents } from "../src/system";
import { freightVoyage } from "./helpers/freight-voyage";
import { gameWith } from "./lib/game-methods";

const POLICY = { freight: true, manufacture: false };

function dockedGame(commerceWorld: WorldState, stationKey: string) {
	const { record } = freightVoyage();
	const world = makeWorldAtSystem(47, record.index);
	world.gameTime = commerceWorld.gameTime;
	const station = world.system.contents.stations.find(
		(s) => carrierKey(record.index, s.localCarrierId) === stationKey,
	)!;
	const interior = stationInterior(
		station.type,
		STATION_GEOMETRY[station.type].aperturePlaneKm,
		station.berthSeed,
	);
	const game = gameWith(
		[
			"advanceShipmentClock",
			"dockedStationContext",
			"ensureTrafficActors",
			"freightPending",
			"settleDockedFreight",
			"settleFreight",
			"stepDockPhase",
			"updateTrafficAuthority",
		],
		{ marketStationOf, stationOf: () => station, stepDockedWorld },
	);
	return Object.assign(game, {
		world,
		commerceWorld,
		industryPolicy: POLICY,
		freighterIncident: new FreighterIncident({} as never, {} as never),
		leg: {},
		dock: {
			phase: "docked",
			stationId: station.id,
			berthId: trafficBerths(interior)[0].id,
			elapsedS: 0,
		},
		visit: { endTraversal: () => null },
		stationConsoleRevision: 0,
		trafficSystemIndex: record.index,
		traffic: { haulers: [], advance() {} },
		stationKey: () => stationKey,
		interiorOf: () => interior,
		lossFacts: () => ({
			world: game.commerceWorld,
			now: game.world.gameTime,
			record,
			lazyFreight: true,
			actors: [],
			engaged: new Map(),
			shipPos: { x: 0, y: 0, z: 0 },
		}),
		adoptWorld(next: WorldState) {
			game.commerceWorld = next;
		},
		arriveShipmentSystem() {},
		stepShipmentClues() {},
		stepShipmentHandoff() {},
		stepDockingProtocol() {},
		setAttitude() {},
	});
}

function step(game: ReturnType<typeof dockedGame>, dt: number) {
	expect(game.updateTrafficAuthority()).toBe(true);
	game.stepDockPhase(dt);
}

test("the station screen stays when the clock passes a docked freighter's unloading", () => {
	const { world, leg, voyage } = freightVoyage();
	const load = world.galaxies[0].freight!.loads[0];
	const booked = commitFreight(world, 0, undefined, {
		kind: "book-unload",
		station: voyage.to,
		id: freightLoadId(load),
		completedAtS: leg.completedAtS,
	}).world;
	const game = dockedGame(
		advanceTo(booked, leg.completedAtS - 0.05),
		voyage.to,
	);
	game.updateTrafficAuthority();
	expect(game.dockedStationContext()).not.toBeNull();
	expect(game.commerceWorld.galaxies[0].freight.loads).toHaveLength(1);
	step(game, 0.1);
	const context = game.dockedStationContext();
	expect(context).not.toBeNull();
	expect(context.envelope.freight.loads).toEqual([]);
	const { good, units } = load.lines[0];
	expect(context.envelope.freight.stations[voyage.to].goods[good]).toBe(units);
});

test("the station screen stays when more freighters depart at once than one batch settles", () => {
	const { galaxy, record } = freightVoyage();
	const departures = sampleFlights(47).filter(
		(v) => v.direction === "outbound",
	);
	expect(departures.length).toBeGreaterThan(FREIGHT_BATCH);
	const from = Math.max(...departures.map((v) => v.departureAtS));
	const home = generateContents(record).stations[0];
	const game = dockedGame(
		advanceTo(
			freightVoyage().before,
			Math.max(from, freightVoyage().before.gameTime),
		),
		carrierKey(record.index, home.localCarrierId),
	);
	game.traffic.haulers = [
		{
			homeRecord: record,
			eligible: galaxy.systems.map((s) => ({ systemIndex: s.index })),
		},
	];
	game.updateTrafficAuthority();
	let waiting = departures;
	let dispatched = 0;
	game.traffic.advance = () => {
		game.commerceWorld = dispatchFreight(
			game.commerceWorld,
			galaxy,
			POLICY,
			waiting,
		).world;
		waiting = [];
		dispatched = game.commerceWorld.galaxies[0].freight.loads.length;
	};
	step(game, 0.1);
	expect(dispatched).toBeGreaterThan(FREIGHT_BATCH);
	expect(game.dockedStationContext()).not.toBeNull();
});
