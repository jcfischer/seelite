import { settleFreightLoad } from "./settle-freight";
import { carrierKey } from "./carrier-key";
import { activeFreightLoad, findLoad, freightLoadId } from "./freight-state";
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
		const before = current.galaxies[record.galaxy];
		const carrier = effectiveCarrier(
			before,
			route.key,
			world.gameTime,
			current,
		);
		if (carrier.instanceOrdinal !== instance) continue;
		const active = activeFreightLoad(before.freight?.loads, {
			key: route.key,
			instance,
		});
		if (
			active &&
			(active.interruptedAtS !== undefined ||
				carrier.condition === "repairing" ||
				((route.departureStartedAtS ?? -Infinity) > active.departedAtS &&
					((route.visitAwayOrdinal ?? -1) > active.voyage ||
						(active.direction === "outbound" &&
							route.phase === "parked-home"))))
		)
			current = settleFreightLoad(current, record.galaxy, active);
		const env = current.galaxies[record.galaxy];
		const load = findLoad(env.freight?.loads, {
			key: route.key,
			instance,
			voyage: route.visitAwayOrdinal ?? -1,
		});
		if (
			!load ||
			(route.phase !== "docked-away" && route.phase !== "parked-home") ||
			route.arrivalStartedAtS === undefined ||
			carrier.condition !== "operational" ||
			load.departedAtS !== route.departureStartedAtS
		)
			continue;
		const station = generateContents(record).stations.find(
			(s) => s.id === route.terminalStationId,
		);
		if (!station || route.completedAtS === undefined) continue;
		current = commitFreight(current, record.galaxy, undefined, {
			kind: "receive",
			id: freightLoadId(load),
			station: carrierKey(record.index, station.localCarrierId),
			completedAtS: route.completedAtS,
		}).world;
	}
	return current;
}
