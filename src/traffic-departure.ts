import { TRAFFIC_STATION_LOCAL_SPEED_KM_S } from "./station-traffic";

const RAMP_S = 4;
const ACCEL_KMS2 = TRAFFIC_STATION_LOCAL_SPEED_KM_S / RAMP_S;
const COAST_KM_S = 0.015;
const BRAKE_S = (TRAFFIC_STATION_LOCAL_SPEED_KM_S - COAST_KM_S) / ACCEL_KMS2;
const EXIT_KM = 0.3;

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
