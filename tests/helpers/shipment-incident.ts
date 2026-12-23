import { carrierKey } from "../../src/carrier-key";
import { generateGalaxy } from "../../src/galaxy";
import { buildHaulerPlans } from "../../src/inter-system-traffic";
import { generateContents } from "../../src/system";
import { memoryIncidentId } from "../../src/missing-shipment-rows";
import {
	advanceTo,
	newWorld,
	reserveMissingShipment,
	shortageDueAtS,
	type WorldState,
} from "../../src/world-state";

export function incident(seed: number, system: number) {
	const galaxy = generateGalaxy(seed, 0);
	const record = galaxy.systems[system];
	const roster = buildHaulerPlans(galaxy, system, (i) =>
		generateContents(galaxy.systems[i]),
	).map((p) => p.actor);
	const reserved = reserveMissingShipment(newWorld(seed), record, roster);
	const binding = reserved.galaxies[0].missingShipments[0]!.binding;
	const due = shortageDueAtS(binding);
	const contents = generateContents(record);
	return {
		record,
		binding,
		due,
		reserved,
		lost: advanceTo(reserved, due + 60),
		stationName: (id: string) =>
			contents.stations.find((s) => s.id === id)!.name,
	};
}

export const carriers = [
	{ key: carrierKey(2, "traffic-99"), callsign: "AD-77" },
];

export const incidentIdOf = (world: WorldState, galaxy = 0): string => {
	const row = world.galaxies[galaxy].missingShipments[0];
	return row ? memoryIncidentId(row) : "none";
};
