import { fnv1a, mix, seededRand } from "./rng";

/** https://github.com/jcfischer/seelite/issues/1551 */
export const SHIPMENT_JUMPS_MIN = 5;
export const SHIPMENT_JUMPS_MAX = 9;
/** Freed incidents a galaxy keeps while their shortage waits to apply. */
export const SHIPMENT_PENDING_LIMIT = 3;

/** A galaxy's count towards its next incident. Absent means one is due. */
export interface ShipmentCadence {
	heard: number;
	jumpsLeft: number;
}

/** The count drawn when the pilot first hears of a galaxy's `heard`th incident. */
export function drawShipmentCadence(
	seed: number,
	galaxy: number,
	heard: number,
): ShipmentCadence {
	const rand = seededRand(
		mix(mix(mix(fnv1a("shipment-cadence"), seed), galaxy), heard),
	);
	const span = SHIPMENT_JUMPS_MAX - SHIPMENT_JUMPS_MIN + 1;
	return { heard, jumpsLeft: SHIPMENT_JUMPS_MIN + Math.floor(rand() * span) };
}
