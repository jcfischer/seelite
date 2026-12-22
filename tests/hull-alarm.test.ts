import { expect, test } from "bun:test";
import {
	HULL_ALARM_QUIET,
	HULL_ALARM_REPEAT_S,
	HULL_ALARM_SHARE,
	HULL_ALARM_STRUCK_S,
	type HullAlarmFacts,
	hullAlarmText,
	stepHullAlarm,
} from "../src/hull-alarm";

const line = 100 * HULL_ALARM_SHARE;
const low: HullAlarmFacts = {
	hull: line - 1,
	hullMax: 100,
	flying: true,
	alive: true,
	sinceStruckS: 0,
};

const fly = (facts: HullAlarmFacts, seconds: number) => {
	const dt = 1 / 60;
	let alarm = HULL_ALARM_QUIET;
	let sounds = 0;
	for (let i = 0; i < Math.round(seconds / dt); i++) {
		const step = stepHullAlarm(alarm, facts, dt);
		alarm = step.alarm;
		if (step.sound) sounds += 1;
	}
	return { alarm, sounds };
};

test("the alarm stands below the line and not on it", () => {
	expect(stepHullAlarm(HULL_ALARM_QUIET, low, 0.1).alarm.due).toBe(true);
	expect(
		stepHullAlarm(HULL_ALARM_QUIET, { ...low, hull: line }, 0.1).alarm.due,
	).toBe(false);
});

test("a docked or a lost ship raises no alarm", () => {
	for (const off of [{ flying: false }, { alive: false }])
		expect(stepHullAlarm(HULL_ALARM_QUIET, { ...low, ...off }, 0.1)).toEqual({
			alarm: HULL_ALARM_QUIET,
			sound: false,
		});
});

test("it repeats under fire and says it once when the hits have stopped", () => {
	const seconds = HULL_ALARM_REPEAT_S * 3.5;
	expect(fly(low, seconds).sounds).toBe(4);
	const quiet = { ...low, sinceStruckS: HULL_ALARM_STRUCK_S };
	const after = fly(quiet, seconds);
	expect(after.sounds).toBe(1);
	expect(after.alarm.due).toBe(true);
});

test("a repaired hull re-arms the first sounding", () => {
	const { alarm } = fly(low, 0.5);
	const healed = stepHullAlarm(alarm, { ...low, hull: 100 }, 0.1);
	expect(healed.sound).toBe(false);
	expect(stepHullAlarm(healed.alarm, low, 0.1).sound).toBe(true);
});

test("the line names what is left", () => {
	expect(hullAlarmText(38)).toBe("HULL DAMAGED · 38%");
});

test("a repeat is due on the interval itself", () => {
	const standing = { due: true, sinceSoundS: 0 };
	expect(stepHullAlarm(standing, low, HULL_ALARM_REPEAT_S).sound).toBe(true);
	expect(stepHullAlarm(standing, low, HULL_ALARM_REPEAT_S / 2).sound).toBe(
		false,
	);
});
