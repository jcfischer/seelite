import { carrierKey } from "./carrier-key";
import { type DerelictPose, deathWreckPose } from "./derelict";
import { memoryIncidentId, openShipmentIn } from "./missing-shipment-rows";
import { wreckGone } from "./incident-time";
import { identifyRangeKm } from "./long-range-scanner";
import { relayScannerFitted, relaySignal } from "./pirate-relay";
import type { System } from "./sim";
import { placeBodies } from "./system";
import { NEAR_FAR_KM } from "./units";
import { length, sub, type Vec3 } from "./vec3";
import { identifyMissingShipment, type WorldState } from "./world-state";

const WRECK_ID = "missing-freighter";

/** The body a loss at `pos` hangs from: the nearest inside flight's near
 *  range, else the star at the origin. */
export function anchorFor(
	bodies: readonly { id: string; pos: Vec3 }[],
	pos: Vec3,
	starId: string,
) {
	let anchor = { id: starId, pos: { x: 0, y: 0, z: 0 } };
	let best = NEAR_FAR_KM;
	for (const body of bodies) {
		const km = length(sub(body.pos, pos));
		if (km < best) {
			anchor = body;
			best = km;
		}
	}
	return { bodyId: anchor.id, offset: sub(pos, anchor.pos) };
}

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
	const anchor = anchorFor(
		placeBodies(system.contents, lossAtS),
		row.loss.pos,
		system.contents.star.id,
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
	return {
		key: carrierKey(index, WRECK_ID),
		incidentId: memoryIncidentId(row),
		row: { instanceOrdinal: instance, stored: true, containers: tethers },
		identified: row.identifiedAtS !== undefined,
		pose: poseAt(at),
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
