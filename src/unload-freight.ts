import { settleFreightLoad } from "./settle-freight";
import { carrierKey } from "./carrier-key";
import { findLoad, freightLoadId } from "./freight-state";
import type { SystemRecord } from "./galaxy";
import type { SystemTrafficProjection } from "./station-route";
import { generateContents } from "./system";
import {
	commitFreight,
	effectiveCarrier,
	type WorldState,
} from "./world-state";

/** A physical docking can settle only the hold loaded on that same departure. */
export function unloadFreight(
	world: WorldState,
	record: SystemRecord,
	arrivals: readonly { route: SystemTrafficProjection; instance: number }[],
): WorldState {
	let current = world;
	for (const { route, instance } of arrivals) {
		const active = current.galaxies[record.galaxy].freight?.loads.find(
			(l) => l.carrier === route.key && l.instance === instance && !l.loss,
		);
		if (
			active &&
			(active.interruptedAtS !== undefined ||
				((route.departureStartedAtS ?? -1) > active.departedAtS &&
					((route.visitAwayOrdinal ?? -1) > active.voyage ||
						(active.direction === "outbound" &&
							route.phase === "parked-home"))))
		)
			current = settleFreightLoad(current, record.galaxy, active);
		const env = current.galaxies[record.galaxy];
		const carrier = effectiveCarrier(env, route.key, world.gameTime, current);
		if (carrier.instanceOrdinal !== instance) continue;
		const station = generateContents(record).stations.find(
			(s) => s.id === route.terminalStationId,
		);
		if (!station) continue;
		const diverted =
			route.phase === "parked-home" &&
			carrier.condition === "repairing" &&
			carrier.recovery?.kind === "repair" &&
			carrier.recovery.initiatedBy.causeKind === "traffic-repair" &&
			carrier.recovery.consequenceArea === `station:${station.id}`;
		let completedAtS = route.completedAtS;
		let load = findLoad(env.freight?.loads, {
			key: route.key,
			instance,
			voyage: route.visitAwayOrdinal ?? -1,
		});
		if (diverted) {
			load = env.freight?.loads.find(
				(l) => l.carrier === route.key && l.instance === instance && !l.loss,
			);
			completedAtS = world.gameTime;
		} else {
			if (
				(route.phase !== "docked-away" && route.phase !== "parked-home") ||
				route.visitAwayOrdinal === undefined ||
				route.arrivalStartedAtS === undefined ||
				carrier.condition !== "operational" ||
				load?.interruptedAtS !== undefined ||
				load?.departedAtS !== route.departureStartedAtS
			)
				continue;
		}
		if (
			!load ||
			load.loss ||
			completedAtS === undefined ||
			completedAtS > world.gameTime
		)
			continue;
		current = commitFreight(current, record.galaxy, undefined, {
			kind: "receive",
			id: freightLoadId(load),
			station: carrierKey(record.index, station.localCarrierId),
			completedAtS,
		}).world;
	}
	return current;
}
