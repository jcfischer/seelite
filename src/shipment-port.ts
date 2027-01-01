import {
	type CarrierKey,
	carrierKey,
	localCarrierIdOfKey,
	systemIndexOfKey,
} from "./carrier-key";
import { generateGalaxy, type SystemRecord } from "./galaxy";
import { dockingRefusedByLaw } from "./legal";
import { hasMarket } from "./market";
import { generateContents, type Station } from "./system";
import { effectiveCarrier, type WorldState } from "./world-state";

/** The berth a pilot is docked at. `hostile` is the docking protocol's own
 *  flip; the law and the station's condition are read from the world. */
export interface ShipmentPort {
	galaxy: number;
	system: number;
	stationId: string;
	hostile: boolean;
}

const stations = new Map<
	string,
	{ record: SystemRecord; station: Station | undefined }
>();

/** The generated station with this id, and the system it stands in. */
export function stationAt(
	seed: number,
	galaxy: number,
	system: number,
	id: string,
) {
	const key = `${seed}|${galaxy}|${system}|${id}`;
	let found = stations.get(key);
	// Stryker disable next-line ConditionalExpression: a memo hit and a rebuild give equal stations
	if (!found) {
		const record = generateGalaxy(seed, galaxy).systems[system];
		found = {
			record,
			station: generateContents(record).stations.find((s) => s.id === id),
		};
		// Stryker disable next-line CallExpression: without the memo the station is rebuilt equal
		stations.set(key, found);
	}
	return found;
}

const ofCarriers = new Map<string, Station | undefined>();

/** The generated station with this key. */
export function stationOfCarrier(
	seed: number,
	galaxy: number,
	key: CarrierKey,
): Station | undefined {
	const memo = `${seed}|${galaxy}|${key}`;
	// Stryker disable next-line ConditionalExpression: a memo hit and a rebuild give equal stations
	if (!ofCarriers.has(memo)) {
		const record = generateGalaxy(seed, galaxy).systems[systemIndexOfKey(key)];
		const local = localCarrierIdOfKey(key);
		ofCarriers.set(
			memo,
			generateContents(record).stations.find((s) => s.localCarrierId === local),
		);
	}
	return ofCarriers.get(memo);
}

/** Why nothing may be handed over at this berth, or null. */
export function shipmentPortRefusal(
	world: WorldState,
	port: ShipmentPort,
	at: number,
): string | null {
	const { station } = stationAt(
		world.seed,
		port.galaxy,
		port.system,
		port.stationId,
	);
	if (!station || !hasMarket(station)) return "This is not a lawful port.";
	const env = world.galaxies[port.galaxy];
	const key = carrierKey(port.system, station.localCarrierId);
	if (
		port.hostile ||
		dockingRefusedByLaw(env.legalStatus, { key, type: station.type }, at)
	)
		return "This port is hostile to you.";
	if (effectiveCarrier(env, key, at, world).condition !== "operational")
		return "This port is not operational.";
	return null;
}
