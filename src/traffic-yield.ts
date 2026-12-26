import { TRAFFIC_STATION_LOCAL_SPEED_KM_S } from "./station-traffic";

const TICK_HZ = 10;
const BRAKE_S = 6;
const CLEAR_KM = 0.2;
const BACK_ACCEL_KMS2 = 0.01;

/** A carrier's flight from its hold to the aperture: `km` along a straight line, eased at both ends. */
export interface HoldApproach {
	startS: number;
	durationS: number;
	km: number;
}

/** A carrier giving way on its approach (#1672): it brakes short of the aperture, then backs out to its hold. */
export interface TrafficYield {
	fromS: number;
	brakeS: number;
	backS: number;
	endS: number;
	fromU: number;
	speedU: number;
	restU: number;
	km: number;
}

const smooth = (u: number) => u * u * (3 - 2 * u);

/** The approach broken off at `fromS`, which must fall inside it. */
export function beginYield(
	{ startS, durationS, km }: HoldApproach,
	fromS: number,
): TrafficYield {
	const raw = (fromS - startS) / durationS;
	const fromU = smooth(raw);
	const speedU = (6 * raw * (1 - raw)) / durationS;
	const brakeS = Math.min(BRAKE_S, (1 - fromU) / speedU);
	const restU = fromU + (speedU * brakeS) / 2;
	const backS = Math.max(
		(1.5 * restU * km) / TRAFFIC_STATION_LOCAL_SPEED_KM_S,
		Math.sqrt((6 * restU * km) / BACK_ACCEL_KMS2),
	);
	const endS = Math.ceil((fromS + brakeS + backS) * TICK_HZ) / TICK_HZ;
	return { fromS, brakeS, backS, endS, fromU, speedU, restU, km };
}

/** Where the ship is on its line, 0 at the hold and 1 at the aperture, and how fast that changes. */
export function yieldAt(
	{ fromS, brakeS, backS, fromU, speedU, restU }: TrafficYield,
	atS: number,
): { u: number; perS: number } {
	const t = atS - fromS;
	// Stryker disable next-line EqualityOperator: at the end of the brake both laws are at rest on the same point
	if (t < brakeS)
		return {
			u: fromU + speedU * t * (1 - t / (2 * brakeS)),
			perS: speedU * (1 - t / brakeS),
		};
	const raw = Math.min(1, (t - brakeS) / backS);
	return {
		u: restU * (1 - smooth(raw)),
		perS: (-6 * restU * raw * (1 - raw)) / backS,
	};
}

/** When a ship giving way is far enough out for another to cross, or `undefined` once it is. */
export function yieldClearsAtS(
	{ fromS, brakeS, backS, restU, km }: TrafficYield,
	atS: number,
): number | undefined {
	const clearU = 1 - CLEAR_KM / km;
	// Stryker disable next-line ConditionalExpression,EqualityOperator: short of the clear point asin has no answer and the last line says undefined too, and a rest exactly on it is a single value no route lands on
	if (restU <= clearU) return undefined;
	const raw = 0.5 - Math.sin(Math.asin((2 * clearU) / restU - 1) / 3);
	const clearsAtS = fromS + brakeS + raw * backS;
	return atS < clearsAtS ? clearsAtS : undefined;
}
