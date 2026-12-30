import { carrierKey, systemIndexOfKey } from "./carrier-key";
import { freightLoadId, type FreightLoad } from "./freight-state";
import { haulerFreightVoyages } from "./freight-plan";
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

const cruises = new Map<string, TrafficCruiseCache>();

/** Replay only an existing hold through Traffic's physical leg, never a new departure. */
export function settleFreightLoad(
	world: WorldState,
	galaxyIndex: number,
	load: FreightLoad,
): WorldState {
	if (load.loss || load.unload) return world;
	const env = world.galaxies[galaxyIndex];
	const carrier = effectiveCarrier(env, load.carrier, world.gameTime, world);
	if (
		carrier.instanceOrdinal !== load.instance ||
		(load.interruptedAtS !== undefined && carrier.condition === "operational")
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
	if (
		env.missingShipments.some(
			(row) =>
				row.binding.key === load.carrier &&
				row.binding.instance === load.instance &&
				row.binding.voyage === load.voyage &&
				row.binding.direction === load.direction &&
				row.phase !== "scheduled",
		)
	)
		return world;
	if (carrier.condition !== "operational" || world.gameTime < load.arrivalAtS)
		return world;
	const galaxy = generateGalaxy(world.seed, galaxyIndex);
	const contentsFor = (i: number) => generateContents(galaxy.systems[i]);
	const plan = buildHaulerPlans(
		galaxy,
		systemIndexOfKey(load.carrier),
		contentsFor,
	).find((p) => p.actor.key === load.carrier);
	if (!plan) return world;
	const record = galaxy.systems[systemIndexOfKey(load.to)];
	const to = contentsFor(record.index).stations.find(
		(s) => carrierKey(record.index, s.localCarrierId) === load.to,
	);
	if (!to) return world;
	const key = `${world.seed}|${galaxyIndex}|${freightLoadId(load)}|${load.departedAtS}`;
	let cruiseCache = cruises.get(key);
	if (!cruiseCache) {
		if (cruises.size >= 256) cruises.delete(cruises.keys().next().value!);
		cruiseCache = new Map();
		cruises.set(key, cruiseCache);
	}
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
		if (!voyage) return world;
		const scheduled = haulerFreightVoyages(
			galaxy,
			plan,
			load.voyage,
			load.instance,
		).find((v) => v.direction === load.direction)!;
		const late = Math.max(0, load.departedAtS - scheduled.departureAtS);
		route = projectLanePointArrival(
			{ record, actor: plan.actor, gameTime: world.gameTime, cruiseCache },
			{
				...voyage,
				arrival: { ...voyage.arrival, atS: voyage.arrival.atS + late },
			},
		);
	} else {
		const from = contentsFor(record.index).stations.find(
			(s) => carrierKey(record.index, s.localCarrierId) === load.from,
		);
		if (!from) return world;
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
			timeline: [],
			cruiseCache,
			originStationId: from.id,
			originBerthId: berths[plan.actor.ordinal % berths.length].id,
			destinationStationId: to.id,
			readyAtS: load.departedAtS,
			committedDepartureAtS: load.departedAtS,
			awayOrdinal: load.voyage,
			finalPhase:
				to.id === plan.actor.homeStationId ? "parked-home" : "docked-away",
			pendingIntent: null,
		});
	}
	if (
		route.completedAtS === undefined ||
		route.completedAtS > world.gameTime ||
		(route.phase !== "docked-away" && route.phase !== "parked-home")
	)
		return world;
	return commitFreight(world, galaxyIndex, undefined, {
		kind: "receive",
		id: freightLoadId(load),
		station: load.to,
		completedAtS: route.completedAtS,
	}).world;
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
