import { generateGalaxy } from "../../src/galaxy";
import { generateContents } from "../../src/system";
import { buildHaulerPlans } from "../../src/inter-system-traffic";
import { flyFreighter } from "../../src/freighter-voyages";
import { legVoyage } from "../../src/freight-plan";
import { dispatchFreight } from "../../src/load-freight";
import { projectSystemTrafficAuthority } from "../../src/station-route";
import {
	reserveMissingShipment,
	advanceTo,
	newWorld,
} from "../../src/world-state";

export function freightVoyage() {
	const galaxy = generateGalaxy(47, 0);
	const record = galaxy.systems[2];
	const plan = buildHaulerPlans(galaxy, record.index, (i) =>
		generateContents(galaxy.systems[i]),
	).find((p) => p.vocation === "local" && p.actor.hullId === "freighter")!;
	const leg = flyFreighter(record, plan.actor, 1).legs[0];
	const voyage = legVoyage(record, plan.actor.hullId, leg);
	const before = advanceTo(newWorld(47), leg.departureAtS);
	const world = dispatchFreight(
		before,
		galaxy,
		{ freight: true, manufacture: false },
		[voyage],
	).world;
	const route = projectSystemTrafficAuthority({
		record,
		actor: plan.actor,
		gameTime: leg.completedAtS,
		activeVisit: {
			departureAtS: leg.scheduledDepartureAtS,
			launchReadyAtS: leg.departureAtS,
			awayOrdinal: leg.voyage,
			homeBerthId: leg.homeBerthId,
			outboundDepartureAtS: leg.departureAtS,
			outboundArrivalAtS: leg.arrivalAtS,
		},
	});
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

export function industrialIncident(system = 2, later = false) {
	const f = {
		...freightVoyage(),
		record: generateGalaxy(47, 0).systems[system],
	};
	const actors = buildHaulerPlans(f.galaxy, f.record.index, (i) =>
		generateContents(f.galaxy.systems[i]),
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
	const reserved = reserveMissingShipment(base, f.record, actors, policy);
	const binding = reserved.galaxies[0].missingShipments[0].binding;
	const actor = actors.find((a) => a.key === binding.key)!;
	const leg = flyFreighter(f.record, actor, 8).legs.find(
		(l) => l.voyage === binding.voyage && l.direction === binding.direction,
	)!;
	const voyage = legVoyage(f.record, actor.hullId, leg);
	const world = dispatchFreight(
		advanceTo(reserved, voyage.departureAtS),
		f.galaxy,
		policy,
		[voyage],
	).world;
	return {
		...f,
		actor,
		leg,
		voyage,
		world,
		binding: world.galaxies[0].missingShipments[0].binding,
	};
}
