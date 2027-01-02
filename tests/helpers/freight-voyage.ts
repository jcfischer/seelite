import { generateGalaxy, type SystemRecord } from "../../src/galaxy";
import { generateContents } from "../../src/system";
import { buildHaulerPlans } from "../../src/inter-system-traffic";
import { flyFreighter, type FreighterLeg } from "../../src/freighter-voyages";
import type { TrafficActor } from "../../src/station-traffic";
import { legVoyage, type FreightVoyage } from "../../src/freight-plan";
import { dispatchFreight } from "../../src/load-freight";
import { projectSystemTrafficAuthority } from "../../src/station-route";
import {
	reserveMissingShipment,
	advanceTo,
	newWorld,
	type WorldState,
} from "../../src/world-state";

export function marketSeedDeficits(world: WorldState, voyage: FreightVoyage) {
	return {
		[voyage.from]: { goods: { Machinery: 2 }, updatedAt: world.gameTime / 60 },
		[voyage.to]: { goods: { Machinery: 10 }, updatedAt: world.gameTime / 60 },
	};
}

export function finishedRoute(
	record: SystemRecord,
	actor: TrafficActor,
	leg: FreighterLeg,
	outbound = leg,
) {
	return projectSystemTrafficAuthority({
		record,
		actor,
		gameTime: leg.completedAtS,
		activeVisit: {
			departureAtS: outbound.scheduledDepartureAtS,
			launchReadyAtS: outbound.departureAtS,
			awayOrdinal: leg.voyage,
			homeBerthId: outbound.homeBerthId,
			outboundDepartureAtS: outbound.departureAtS,
			outboundArrivalAtS: outbound.arrivalAtS,
			...(leg.direction === "return"
				? {
						returnDepartureAtS: leg.departureAtS,
						returnArrivalAtS: leg.arrivalAtS,
					}
				: {}),
		},
	});
}

export function freightVoyage(
	awayOrdinal = 0,
	actorOrdinal = 0,
	direction: FreighterLeg["direction"] = "outbound",
) {
	const galaxy = generateGalaxy(47, 0);
	const record = galaxy.systems[2];
	const plan = buildHaulerPlans(galaxy, record.index, (i) =>
		generateContents(galaxy.systems[i]),
	).find(
		(p) =>
			p.vocation === "local" &&
			p.actor.hullId === "freighter" &&
			p.actor.ordinal === actorOrdinal,
	)!;
	const legs = flyFreighter(record, plan.actor, awayOrdinal + 1).legs;
	const leg = legs.find(
		(l) => l.direction === direction && l.voyage === awayOrdinal,
	)!;
	const voyage = legVoyage(record, plan.actor.hullId, leg);
	const before = advanceTo(newWorld(47), leg.departureAtS);
	const world = dispatchFreight(
		before,
		galaxy,
		{ freight: true, manufacture: false },
		[voyage],
	).world;
	const route = finishedRoute(
		record,
		plan.actor,
		leg,
		legs.find((l) => l.direction === "outbound" && l.voyage === awayOrdinal)!,
	);
	return {
		galaxy,
		record,
		actor: plan.actor,
		leg,
		voyage,
		before,
		world,
		route,
	};
}

export function fenceOutside(galaxyIndex: number, excludedSystem: number) {
	return generateGalaxy(47, galaxyIndex)
		.systems.flatMap((record) =>
			generateContents(record).stations.map((station) => ({ record, station })),
		)
		.find(
			({ record, station }) =>
				record.index !== excludedSystem &&
				station.type === "refinery" &&
				station.blackMarket,
		)!;
}

export function industrialIncident(system = 2, later = false) {
	const galaxy = generateGalaxy(47, 0);
	const record = galaxy.systems[system];
	const actors = buildHaulerPlans(galaxy, record.index, (i) =>
		generateContents(galaxy.systems[i]),
	).map((p) => p.actor);
	const policy = { freight: true, manufacture: false };
	const fresh = newWorld(47);
	const base = later
		? {
				...fresh,
				galaxies: fresh.galaxies.map((env, i) =>
					i ? env : { ...env, shipmentCadence: { heard: 1, jumpsLeft: 0 } },
				),
			}
		: fresh;
	const reserved = reserveMissingShipment(base, record, actors, policy);
	const binding = reserved.galaxies[0].missingShipments[0].binding;
	const actor = actors.find((a) => a.key === binding.key)!;
	const legs = flyFreighter(record, actor, 8).legs;
	const leg = legs.find(
		(l) => l.voyage === binding.voyage && l.direction === binding.direction,
	)!;
	const voyage = legVoyage(record, actor.hullId, leg);
	const world = dispatchFreight(
		advanceTo(reserved, voyage.departureAtS),
		galaxy,
		policy,
		[voyage],
	).world;
	return {
		galaxy,
		record,
		actor,
		leg,
		voyage,
		world,
		route: finishedRoute(
			record,
			actor,
			leg,
			legs.find((l) => l.voyage === leg.voyage && l.direction === "outbound")!,
		),
		binding: world.galaxies[0].missingShipments[0].binding,
	};
}
