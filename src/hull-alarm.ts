import type { HullReading } from "./ship-condition";

/** The share of its hull left below which every pilot is warned, pod or not. */
export const HULL_ALARM_SHARE = 0.5;

/** A hit within this long keeps the alarm sounding, s. */
export const HULL_ALARM_STRUCK_S = 2;

/** The time between two soundings while the hits keep coming, s. */
export const HULL_ALARM_REPEAT_S = 1.5;

/** Whether the alarm stands, and how long since it last sounded. */
export interface HullAlarm {
	readonly due: boolean;
	readonly sinceSoundS: number;
}

/** No alarm. */
export const HULL_ALARM_QUIET: HullAlarm = Object.freeze({
	due: false,
	sinceSoundS: 0,
});

/** What the alarm reads off the ship each step. */
export interface HullAlarmFacts extends HullReading {
	readonly flying: boolean;
	readonly alive: boolean;
	readonly sinceStruckS: number;
}

/**
 * One step of the low-hull alarm. It sounds as the hull crosses the line, then
 * repeats only while the ship is still being hit, so a damaged ship flying home
 * keeps the line on the glass in silence.
 */
export function stepHullAlarm(
	alarm: HullAlarm,
	facts: HullAlarmFacts,
	dt: number,
): { alarm: HullAlarm; sound: boolean } {
	const due =
		facts.flying &&
		facts.alive &&
		facts.hull < facts.hullMax * HULL_ALARM_SHARE;
	if (!due) return { alarm: HULL_ALARM_QUIET, sound: false };
	const sinceSoundS = alarm.sinceSoundS + dt;
	const sound =
		!alarm.due ||
		(sinceSoundS >= HULL_ALARM_REPEAT_S &&
			facts.sinceStruckS < HULL_ALARM_STRUCK_S);
	return { alarm: { due, sinceSoundS: sound ? 0 : sinceSoundS }, sound };
}

/** The alarm's line on the glass. */
export const hullAlarmText = (percent: number): string =>
	`HULL DAMAGED · ${percent}%`;
