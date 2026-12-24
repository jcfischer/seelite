import { expect, test } from "bun:test";
import {
	WHEEL_AT_REST,
	WHEEL_PAUSE_MS,
	WHEEL_STEP_PX,
	wheelStep,
} from "../src/wheel-steps";

const walk = (events: readonly (readonly [px: number, atMs: number])[]) => {
	let turn = WHEEL_AT_REST;
	return events.map(([px, atMs]) => {
		const next = wheelStep(turn, px, atMs);
		turn = next.turn;
		return next.step;
	});
};

test("the first small notch is a row, whichever way it goes", () => {
	expect(walk([[4, 0]])).toEqual([1]);
	expect(walk([[-4, 1000]])).toEqual([-1]);
});

test("a long turn is one more row for each step of its length", () => {
	const half = WHEEL_STEP_PX / 2;
	expect(
		walk([
			[half, 1000],
			[half, 1010],
			[half, 1020],
			[half + 10, 1030],
			[half - 10, 1040],
		]),
	).toEqual([1, 0, 1, 0, 1]);
	expect(
		walk([
			[-half, 1000],
			[-half, 1010],
			[-half, 1020],
		]),
	).toEqual([-1, 0, -1]);
});

test("a pause or a change of way begins another turn", () => {
	expect(
		walk([
			[4, 1000],
			[4, 1000 + WHEEL_PAUSE_MS],
			[4, 1001 + 2 * WHEEL_PAUSE_MS],
			[-4, 1002 + 2 * WHEEL_PAUSE_MS],
		]),
	).toEqual([1, 0, 1, -1]);
});

test("an event with no movement is nothing", () => {
	expect(wheelStep(WHEEL_AT_REST, 0, 5)).toEqual({
		turn: WHEEL_AT_REST,
		step: 0,
	});
});
