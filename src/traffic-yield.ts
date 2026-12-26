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

/** A place on that line, 0 at the hold and 1 at the aperture, and how fast it changes. */
export interface LinePlace {
	u: number;
	perS: number;
}

/** Where an undisturbed ship is on its line. */
export function approachAt(
	{ startS, durationS }: HoldApproach,
	atS: number,
): LinePlace {
	const raw = (atS - startS) / durationS;
	return { u: smooth(raw), perS: (6 * raw * (1 - raw)) / durationS };
}

/** The approach broken off at `fromS`, which must fall inside it. */
export function beginYield(
	approach: HoldApproach,
	fromS: number,
): TrafficYield {
	const { km } = approach;
	const { u: fromU, perS: speedU } = approachAt(approach, fromS);
	const brakeS = Math.min(BRAKE_S, (1 - fromU) / speedU);
	const restU = fromU + (speedU * brakeS) / 2;
	const backS = Math.max(
		(1.5 * restU * km) / TRAFFIC_STATION_LOCAL_SPEED_KM_S,
		Math.sqrt((6 * restU * km) / BACK_ACCEL_KMS2),
	);
	const endS = Math.ceil((fromS + brakeS + backS) * TICK_HZ) / TICK_HZ;
	return { fromS, brakeS, backS, endS, fromU, speedU, restU, km };
}

/** Where a ship giving way is on its line. */
export function yieldAt(
	{ fromS, brakeS, backS, fromU, speedU, restU }: TrafficYield,
	atS: number,
): LinePlace {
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

/** The approach a ship ends up flying, after giving way to every turn that opened while it was on its line. */
export function settleApproach(
	first: HoldApproach,
	turnsAtS: readonly number[],
	nextApproach: (notBeforeS: number) => HoldApproach,
): {
	approach: HoldApproach;
	gaveWay: { startS: number; course: TrafficYield } | null;
} {
	let approach = first;
	let gaveWay: { startS: number; course: TrafficYield } | null = null;
	for (;;) {
		const { startS, durationS } = approach;
		const turnAtS = Math.min(
			...turnsAtS.filter((atS) => atS > startS && atS < startS + durationS),
		);
		if (turnAtS === Number.POSITIVE_INFINITY) return { approach, gaveWay };
		const course = beginYield(approach, turnAtS);
		gaveWay = { startS, course };
		approach = nextApproach(course.endS);
	}
}
