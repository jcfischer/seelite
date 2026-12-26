import { TRAFFIC_STATION_LOCAL_SPEED_KM_S } from "./station-traffic";

const TICK_HZ = 10;

/** How long Traffic waits between two arbitrations. */
export const TRAFFIC_TICK_S = 1 / TICK_HZ;

const BRAKE_S = 6;
const BRAKE_ACCEL_KMS2 = TRAFFIC_STATION_LOCAL_SPEED_KM_S / BRAKE_S;
const BACK_ACCEL_KMS2 = 0.01;
const CLEAR_KM = 0.2;
const WAIT_KM = 1;

/** A carrier's flight to the aperture along the straight line from its hold, eased at both ends, from rest at `fromU` of that line. */
export interface HoldApproach {
	startS: number;
	durationS: number;
	lineKm: number;
	fromU: number;
}

/** A carrier giving way on its approach (#1672): it brakes, backs off if it stopped too near the aperture, and waits there. */
export interface TrafficYield {
	startS: number;
	fromS: number;
	brakeS: number;
	backS: number;
	endS: number;
	fromU: number;
	speedU: number;
	restU: number;
	waitU: number;
	lineKm: number;
}

/** A place on that line, 0 at the hold and 1 at the aperture, and how fast it changes. */
export interface LinePlace {
	u: number;
	perS: number;
}

const smooth = (u: number) => u * u * (3 - 2 * u);

/** The approach that starts at `startS` from rest at `fromU`. */
export function approachFrom(
	startS: number,
	lineKm: number,
	fromU: number,
): HoldApproach {
	const durationS =
		(1.5 * lineKm * (1 - fromU)) / TRAFFIC_STATION_LOCAL_SPEED_KM_S;
	return { startS, durationS, lineKm, fromU };
}

/** Where an undisturbed ship is on its line. */
export function approachAt(
	{ startS, durationS, fromU }: HoldApproach,
	atS: number,
): LinePlace {
	const raw = (atS - startS) / durationS;
	return {
		u: fromU + (1 - fromU) * smooth(raw),
		perS: ((1 - fromU) * 6 * raw * (1 - raw)) / durationS,
	};
}

/** The approach broken off at `fromS`, which must fall inside it. */
export function beginYield(
	approach: HoldApproach,
	fromS: number,
): TrafficYield {
	const { startS, lineKm } = approach;
	const { u: fromU, perS: speedU } = approachAt(approach, fromS);
	const brakeS = Math.min(
		(speedU * lineKm) / BRAKE_ACCEL_KMS2,
		(1 - fromU) / speedU,
	);
	const restU = fromU + (speedU * brakeS) / 2;
	const waitU = Math.min(restU, 1 - WAIT_KM / lineKm);
	const backKm = (restU - waitU) * lineKm;
	const backS = Math.sqrt((6 * backKm) / BACK_ACCEL_KMS2);
	const endS = Math.ceil((fromS + brakeS + backS) * TICK_HZ) / TICK_HZ;
	return {
		startS,
		fromS,
		brakeS,
		backS,
		endS,
		fromU,
		speedU,
		restU,
		waitU,
		lineKm,
	};
}

/** Where a ship giving way is on its line. */
export function yieldAt(
	{ fromS, brakeS, backS, fromU, speedU, restU, waitU }: TrafficYield,
	atS: number,
): LinePlace {
	const t = atS - fromS;
	// Stryker disable next-line EqualityOperator: at the end of the brake both laws are at rest on the same point
	if (t < brakeS)
		return {
			u: fromU + speedU * t * (1 - t / (2 * brakeS)),
			perS: speedU * (1 - t / brakeS),
		};
	if (t >= brakeS + backS) return { u: waitU, perS: 0 };
	const raw = (t - brakeS) / backS;
	return {
		u: restU - (restU - waitU) * smooth(raw),
		perS: (-6 * (restU - waitU) * raw * (1 - raw)) / backS,
	};
}

/** When a ship giving way is far enough out for another to cross, or `undefined` once it is. */
export function yieldClearsAtS(
	{ fromS, brakeS, backS, restU, waitU, lineKm }: TrafficYield,
	atS: number,
): number | undefined {
	const clearU = 1 - CLEAR_KM / lineKm;
	// Stryker disable next-line ConditionalExpression,EqualityOperator: short of the clear point asin has no answer and the last line says undefined too, and a rest exactly on it is a single value no route lands on
	if (restU <= clearU) return undefined;
	const share = (restU - clearU) / (restU - waitU);
	const raw = 0.5 - Math.sin(Math.asin(1 - 2 * share) / 3);
	const clearsAtS = fromS + brakeS + raw * backS;
	return atS < clearsAtS ? clearsAtS : undefined;
}

/** The approach a ship ends up flying, after giving way to every turn that opened while it was on its line. */
export function settleApproach(
	first: HoldApproach,
	turnsAtS: readonly number[],
	resumesAtS: (notBeforeS: number) => number,
): {
	approach: HoldApproach;
	gaveWay: TrafficYield | null;
} {
	let approach = first;
	let gaveWay: TrafficYield | null = null;
	for (;;) {
		const { startS, durationS, lineKm } = approach;
		const turnAtS = Math.min(
			...turnsAtS.filter((atS) => atS > startS && atS < startS + durationS),
		);
		if (turnAtS === Number.POSITIVE_INFINITY) return { approach, gaveWay };
		gaveWay = beginYield(approach, turnAtS);
		approach = approachFrom(resumesAtS(gaveWay.endS), lineKm, gaveWay.waitU);
	}
}
