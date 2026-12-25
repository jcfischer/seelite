import { carrierKey } from "./carrier-key";
import { carrierName } from "./carrier-name";
import { type DerelictPose, deathWreckPose } from "./derelict";
import { adriftPose, isUnderWay } from "./incident-adrift";
import { anchorFor } from "./incident-resume";
import { causeOf } from "./incident-cause";
import {
	heardOf,
	memoryIncidentId,
	openShipmentIn,
} from "./missing-shipment-rows";
import { wreckGone } from "./incident-time";
import { identifyRangeKm } from "./long-range-scanner";
import { relayScannerFitted, relaySignal } from "./pirate-relay";
import type { System } from "./sim";
import { placeBodies } from "./system";
import { length, sub, type Vec3 } from "./vec3";
import { identifyMissingShipment, type WorldState } from "./world-state";

const WRECK_ID = "missing-freighter";

const FAR_REGION = "Far from any station";

/** What a lost freighter looks like: torn by fire, torn by a collision, whole
 *  and dark, or whole and flying again. */
export type HullDamage = "attack" | "collision" | "none" | "under-way";

const LEFT_BY = {
	piracy: "attack",
	accident: "collision",
	failure: "none",
} as const;

export const lostFreighterId = (system: number) => carrierKey(system, WRECK_ID);

/** The lost freighter adrift in this system, with a container left only for an
 *  item still aboard. Its pickup writes incident custody, never a derelict slot. */
export function missingShipmentWreck(
	world: WorldState,
	system: System,
	at: number,
) {
	const { galaxy, index } = system.record;
	const row = openShipmentIn(world.galaxies[galaxy], index);
	if (!row?.loss || at < row.binding.lossAtS || wreckGone(row, at)) return null;
	const { lossAtS, instance, good } = row.binding;
	const starId = system.contents.star.id;
	const regionOf = ({ bodyId }: DerelictPose) =>
		row.binding.enRoute && bodyId === starId ? FAR_REGION : undefined;
	const found = {
		key: lostFreighterId(index),
		incidentId: memoryIncidentId(row),
		identified: row.identifiedAtS !== undefined,
		beacon: row.identifiedAtS === undefined && heardOf(row),
		solid: true,
		damage: LEFT_BY[causeOf(row)] as HullDamage,
		name:
			row.cause === "failure"
				? carrierName(system.record.seed, row.binding.key, instance)
				: undefined,
	};
	if (row.cause === "failure") {
		const poseAt = (t: number) => adriftPose(world.seed, system, row, t);
		const pose = poseAt(at);
		return {
			...found,
			region: regionOf(pose),
			solid: !(row.binding.enRoute && isUnderWay(row, at)),
			damage: isUnderWay(row, at) ? ("under-way" as const) : found.damage,
			row: { instanceOrdinal: instance, stored: true, containers: [] },
			pose,
			poseAt,
		};
	}
	const anchor = anchorFor(
		placeBodies(system.contents, lossAtS),
		row.loss.pos,
		starId,
	);
	const poseAt = (t: number): DerelictPose =>
		deathWreckPose(
			system,
			{ ...anchor, hull: "freighter", lostAt: lossAtS },
			t,
		);
	const tethers = [
		{ label: "Sealed survivor pod", item: row.items.pod },
		{ label: `1 t claimed ${good}`, item: row.items.cargo },
		{ label: "Flight recorder", item: row.items.recorder },
	].map(({ label, item }) => ({ label, left: item.state === "wreck" ? 1 : 0 }));
	const pose = poseAt(at);
	return {
		...found,
		region: regionOf(pose),
		row: { instanceOrdinal: instance, stored: true, containers: tethers },
		pose,
		poseAt,
	};
}

/** The wreck as the scanner and target adapters read a derelict. What is
 *  tethered to it is observed only when identified and in range. */
export function missingShipmentReading(
	wreck: ReturnType<typeof missingShipmentWreck>,
	shipPos: Vec3,
	modules: readonly string[],
	signalRangeKm?: number,
) {
	if (!wreck) return null;
	const km = length(sub(wreck.pose.pos, shipPos));
	return {
		...wreck,
		name: wreck.identified ? wreck.name : undefined,
		km,
		signal: relayScannerFitted(modules)
			? relaySignal(shipPos, wreck.pose.pos, signalRangeKm)
			: null,
		observed:
			wreck.identified && km <= identifyRangeKm(modules)
				? wreck.row.containers.filter((c) => c.left > 0).map((c) => c.label)
				: undefined,
	};
}

export function identifyShipmentWreck(
	world: WorldState,
	system: System,
	shipPos: Vec3,
	modules: readonly string[],
	at: number,
): WorldState {
	const wreck = missingShipmentWreck(world, system, at);
	if (
		!wreck ||
		wreck.identified ||
		length(sub(wreck.pose.pos, shipPos)) > identifyRangeKm(modules)
	)
		return world;
	return identifyMissingShipment(
		world,
		system.record.galaxy,
		wreck.incidentId,
		at,
		relayScannerFitted(modules)
			? "scanner identification"
			: "visual identification",
	);
}
