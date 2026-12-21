import { deathWreckPose, type DerelictPose } from "./derelict";
import { carrierKey } from "./carrier-key";
import { identifyRangeKm } from "./long-range-scanner";
import { relayScannerFitted, relaySignal } from "./pirate-relay";
import type { MissingShipmentRow } from "./missing-shipment-state";
import type { System } from "./sim";
import { placeBodies } from "./system";
import { NEAR_FAR_KM } from "./units";
import { length, sub, type Vec3 } from "./vec3";
import { identifyMissingShipment, type WorldState } from "./world-state";

const WRECK_ID = "missing-freighter";

function anchorAt(system: System, pos: Vec3, at: number) {
	let anchor = { id: system.contents.star.id, pos: { x: 0, y: 0, z: 0 } };
	let best = NEAR_FAR_KM;
	for (const body of placeBodies(system.contents, at)) {
		const km = length(sub(body.pos, pos));
		if (km < best) {
			anchor = body;
			best = km;
		}
	}
	return { bodyId: anchor.id, offset: sub(pos, anchor.pos) };
}

const anchors = new WeakMap<
	NonNullable<MissingShipmentRow["loss"]>,
	ReturnType<typeof anchorAt>
>();

/** The lost freighter adrift in this system, with a container left only for an
 *  item still aboard. Never a derelict slot, so no scoop or job reaches it. */
export function missingShipmentWreck(
	world: WorldState,
	system: System,
	at: number,
) {
	const { galaxy, index } = system.record;
	const row = world.galaxies[galaxy].missingShipment;
	if (
		!row?.loss ||
		row.binding.system !== index ||
		row.resolvedAtS !== undefined ||
		at < row.binding.lossAtS
	)
		return null;
	const { lossAtS, instance, good } = row.binding;
	let anchor = anchors.get(row.loss);
	if (!anchor) {
		anchor = anchorAt(system, row.loss.pos, lossAtS);
		anchors.set(row.loss, anchor);
	}
	const frozen = anchor;
	const poseAt = (t: number): DerelictPose =>
		deathWreckPose(
			system,
			{ ...frozen, hull: "freighter", lostAt: lossAtS },
			t,
		);
	const tethers = [
		{ label: "Sealed survivor pod", item: row.items.pod },
		{ label: `1 t claimed ${good}`, item: row.items.cargo },
		{ label: "Flight recorder", item: row.items.recorder },
	].map(({ label, item }) => ({ label, left: item.state === "wreck" ? 1 : 0 }));
	return {
		key: carrierKey(index, WRECK_ID),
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
		at,
		relayScannerFitted(modules)
			? "scanner identification"
			: "visual identification",
	);
}
