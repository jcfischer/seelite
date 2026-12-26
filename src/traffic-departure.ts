import { TRAFFIC_STATION_LOCAL_SPEED_KM_S } from "./station-traffic";

const RAMP_S = 4;
const ACCEL_KMS2 = TRAFFIC_STATION_LOCAL_SPEED_KM_S / RAMP_S;
const COAST_KM_S = 0.015;
const BRAKE_S = (TRAFFIC_STATION_LOCAL_SPEED_KM_S - COAST_KM_S) / ACCEL_KMS2;
const EXIT_KM = 0.3;
const ASIDE_KM = 0.15;
const ASIDE_FROM_S = 10;
const ASIDE_OUT_S = 30;
const ASIDE_BACK_S = 10;

/** How long after its release a carrier is still where a skipped launch would put the player, whatever the two hulls. */
export const EXIT_BUSY_S =
	EXIT_KM / TRAFFIC_STATION_LOCAL_SPEED_KM_S + RAMP_S / 2;

/** How long a carrier takes over the `lineKm` from its release to where cruise takes over. A saved loss names an arrival this decides, so a change to it refuses that save. */
export const departureSeconds = (lineKm: number): number =>
	(1.5 * lineKm) / TRAFFIC_STATION_LOCAL_SPEED_KM_S;

const rampKm = (elapsedS: number): number => (ACCEL_KMS2 * elapsedS ** 2) / 2;

/**
 * How far along that line a carrier is, and how fast it goes.
 *
 * It is soon at the local speed ceiling, the speed a launching player is let go
 * at, and holds it until the player behind is clear of the station: one who
 * touches nothing does not close on it before then (#1673). It coasts over the
 * rest, fast enough that the next carrier out stays a hull behind.
 */
export function departureAt(
	lineKm: number,
	elapsedS: number,
): { km: number; kmS: number } {
	const totalS = departureSeconds(lineKm);
	if (elapsedS >= totalS) return { km: lineKm, kmS: 0 };
	// Stryker disable next-line EqualityOperator: at the end of the ramp both laws give the same place and speed
	if (elapsedS < RAMP_S)
		return { km: rampKm(elapsedS), kmS: ACCEL_KMS2 * elapsedS };
	const coastKm = lineKm - COAST_KM_S * (totalS - elapsedS);
	const fastKm =
		rampKm(RAMP_S) + TRAFFIC_STATION_LOCAL_SPEED_KM_S * (elapsedS - RAMP_S);
	const untilCoastS =
		(coastKm - fastKm) / (TRAFFIC_STATION_LOCAL_SPEED_KM_S - COAST_KM_S) +
		BRAKE_S / 2;
	// Stryker disable next-line EqualityOperator: at the start of the brake both laws give the same place and speed
	if (untilCoastS > BRAKE_S)
		return { km: fastKm, kmS: TRAFFIC_STATION_LOCAL_SPEED_KM_S };
	const brakingS = Math.max(0, untilCoastS);
	return {
		km: coastKm - rampKm(brakingS),
		kmS: COAST_KM_S + ACCEL_KMS2 * brakingS,
	};
}

/** How far a carrier stands to the side of that line, and how fast that changes: a pilot behind who touches nothing flies past it while it coasts. */
export function departureAside(
	lineKm: number,
	elapsedS: number,
): { km: number; kmS: number } {
	const out = (elapsedS - ASIDE_FROM_S) / ASIDE_OUT_S;
	const back = (departureSeconds(lineKm) - elapsedS) / ASIDE_BACK_S;
	const share = Math.max(0, Math.min(1, out, back));
	// Stryker disable next-line EqualityOperator: the two shares are only equal while the carrier stands fully aside, where its sideways speed is zero
	const perS = back < out ? -1 / ASIDE_BACK_S : 1 / ASIDE_OUT_S;
	return {
		km: ASIDE_KM * share * share * (3 - 2 * share),
		kmS: ASIDE_KM * 6 * share * (1 - share) * perS,
	};
}
