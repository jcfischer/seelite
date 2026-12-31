import { carrierKey, systemIndexOfKey, type CarrierKey } from "./carrier-key";
import {
	freightLoadId,
	matchesFreightLeg,
	type FreightLoad,
} from "./freight-state";
import { generateGalaxy, type SystemRecord } from "./galaxy";
import { buildHaulerPlans, routeVoyages } from "./inter-system-traffic";
import { STATION_GEOMETRY } from "./station";
import { stationInterior, trafficBerths } from "./station-interior";
import {
	projectTrafficLeg,
	projectLanePointArrival,
	type TrafficCruiseCache,
} from "./station-route";
import { generateContents } from "./system";
import {
	commitFreight,
	effectiveCarrier,
	type WorldState,
} from "./world-state";

const cruises = new WeakMap<FreightLoad, TrafficCruiseCache>();

/** Replay only an existing hold through Traffic's physical leg, never a new departure. */
export function settleFreightLoad(
	world: WorldState,
	galaxyIndex: number,
	load: FreightLoad,
	forecast: { until: number; nextAt?: number } = { until: world.gameTime },
): WorldState {
	// Stryker disable next-line ConditionalExpression: false is equivalent because the reducer refuses a recorded loss; the guard avoids replaying it. https://github.com/jcfischer/seelite/issues/1457
	if (load.loss) return world;
	if (load.unload) return world;
	const env = world.galaxies[galaxyIndex];
	const carrier = effectiveCarrier(env, load.carrier, world.gameTime, world);
	const episode = env.episodes[load.carrier];
	const liveRepair =
		carrier.recovery?.kind === "repair"
			? carrier.recovery.initiatedBy
			: undefined;
	const finishedRepair =
		episode?.initiating.occurredAt === load.interruptedAtS
			? episode?.intervention?.cause
			: undefined;
	const repair = liveRepair ?? finishedRepair;
	let parked: CarrierKey | undefined;
	if (repair?.causeKind === "traffic-repair") {
		const home = systemIndexOfKey(load.carrier);
		const station = generateContents(
			generateGalaxy(world.seed, galaxyIndex).systems[home],
		).stations.find(
			(s) => carrierKey(home, s.localCarrierId) === repair.actorId,
		);
		if (station) parked = carrierKey(home, station.localCarrierId);
	}
	if (
		carrier.instanceOrdinal !== load.instance ||
		(load.interruptedAtS !== undefined &&
			carrier.condition === "operational" &&
			!parked)
	)
		return commitFreight(world, galaxyIndex, undefined, {
			kind: "lose",
			id: freightLoadId(load),
			cause: {
				causeKind: "interrupted-voyage",
				actorId: load.carrier,
				playerRole: "none",
			},
		}).world;
	if (parked)
		return commitFreight(world, galaxyIndex, undefined, {
			kind: "receive",
			id: freightLoadId(load),
			station: parked,
			completedAtS: world.gameTime,
		}).world;

	if (env.missingShipments.some((row) => matchesFreightLeg(load, row.binding)))
		return world;
	if (carrier.condition !== "operational") return world;
	const completedAtS = projectedDocking(
		{ seed: world.seed, gameTime: forecast.until },
		galaxyIndex,
		load,
	);
	if (completedAtS === undefined) return world;
	if (completedAtS > world.gameTime) {
		forecast.nextAt = completedAtS;
		return world;
	}
	return commitFreight(world, galaxyIndex, undefined, {
		kind: "receive",
		id: freightLoadId(load),
		station: load.to,
		completedAtS,
	}).world;
}

export function projectedDocking(
	world: Pick<WorldState, "seed" | "gameTime">,
	galaxyIndex: number,
	load: FreightLoad,
): number | undefined {
	const galaxy = generateGalaxy(world.seed, galaxyIndex);
	const contentsFor = (i: number) => generateContents(galaxy.systems[i]);
	const plan = buildHaulerPlans(
		galaxy,
		systemIndexOfKey(load.carrier),
		contentsFor,
	).find((p) => p.actor.key === load.carrier);
	if (!plan) return;
	const record = galaxy.systems[systemIndexOfKey(load.to)];
	const to = contentsFor(record.index).stations.find(
		(s) => carrierKey(record.index, s.localCarrierId) === load.to,
	);
	if (!to) return;
	// Stryker disable all: a weak memo only avoids recomputing the same immutable load's projection; the projector accepts an absent cache too. https://github.com/jcfischer/seelite/issues/1457
	let cruiseCache = cruises.get(load);
	if (!cruiseCache) {
		cruiseCache = new Map();
		cruises.set(load, cruiseCache);
	}
	// Stryker restore all: projection and settlement remain tested below. https://github.com/jcfischer/seelite/issues/1457
	let route;
	if (plan.vocation === "hauler") {
		const voyage = routeVoyages(
			galaxy,
			plan,
			record.index,
			world.gameTime,
			contentsFor,
			load.voyage,
		).find((v) => v.awayOrdinal === load.voyage);
		if (!voyage) return;
		route = projectLanePointArrival(
			{ record, actor: plan.actor, gameTime: world.gameTime, cruiseCache },
			voyage,
		);
	} else {
		const from = contentsFor(record.index).stations.find(
			(s) => carrierKey(record.index, s.localCarrierId) === load.from,
		);
		if (!from) return;
		const berths = trafficBerths(
			stationInterior(
				from.type,
				STATION_GEOMETRY[from.type].aperturePlaneKm,
				from.berthSeed,
			),
		);
		route = projectTrafficLeg({
			record,
			actor: plan.actor,
			gameTime: world.gameTime,
			// Stryker disable next-line ArrayDeclaration: the inserted string has no Traffic event identity and leaves the leg unchanged. https://github.com/jcfischer/seelite/issues/1457
			timeline: [],
			cruiseCache,
			originStationId: from.id,
			originBerthId: berths[plan.actor.ordinal % berths.length].id,
			destinationStationId: to.id,
			readyAtS: load.departedAtS,
			committedDepartureAtS: load.departedAtS,
			awayOrdinal: load.voyage,
			finalPhase:
				// Stryker disable next-line ConditionalExpression,EqualityOperator,StringLiteral: the replay only reads completion time; terminal phase labels and their cache keys do not change it. https://github.com/jcfischer/seelite/issues/1457
				to.id === plan.actor.homeStationId ? "parked-home" : "docked-away",
			pendingIntent: null,
		});
	}
	return route.completedAtS;
}

/** Settle unobserved ports while live Traffic keeps authority over the pilot's system. */
export function settleFreightAway(
	world: WorldState,
	here: SystemRecord,
): WorldState {
	let current = world;
	for (const env of world.galaxies)
		for (const load of env.freight?.loads ?? []) {
			if (
				env.galaxyIndex === here.galaxy &&
				systemIndexOfKey(load.to) === here.index
			)
				continue;
			current = settleFreightLoad(current, env.galaxyIndex, load);
		}
	return current;
}
