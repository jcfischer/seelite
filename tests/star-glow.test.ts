import { expect, test } from "bun:test";
import {
	hasRoundStarGlow,
	measureStarGlow,
	STAR_GLOW,
} from "../scripts/lib/star-glow.mjs";

const frame = (light: (x: number, y: number) => number) => {
	const width = STAR_GLOW.halfWidth * 2 + 1;
	const data = new Uint8ClampedArray(width * width * 4);
	for (let y = 0; y < width; y++)
		for (let x = 0; x < width; x++) {
			const i = (y * width + x) * 4;
			data[i + 2] =
				21 + light(x - STAR_GLOW.halfWidth, y - STAR_GLOW.halfWidth);
			data[i + 3] = 255;
		}
	return { width, height: width, data };
};

const background = frame(() => 0);
const core = (x: number, y: number) => 225 * Math.exp(-(x * x + y * y));

test("a circular fading halo passes against its own background", () => {
	const star = frame(
		(x, y) => core(x, y) + 50 * Math.exp(-(x * x + y * y) / 60),
	);
	const reading = measureStarGlow(star, background);
	expect(hasRoundStarGlow(reading)).toBe(true);
	expect(reading.outerSpread).toBeLessThanOrEqual(2);
});

test("the reported square plateau fails at equal distances from the core", () => {
	const star = frame(
		(x, y) => core(x, y) + (Math.abs(x) <= 11 && Math.abs(y) <= 11 ? 28 : 0),
	);
	const reading = measureStarGlow(star, background);
	expect(reading.outerSpread).toBe(28);
	expect(hasRoundStarGlow(reading)).toBe(false);
});

test("a missing bright core, disabled bloom or a uniform patch cannot pass", () => {
	for (const star of [
		background,
		frame(core),
		frame((x, y) => 50 * Math.exp(-(x * x + y * y) / 60)),
		frame((x, y) => core(x, y) + 28),
	])
		expect(hasRoundStarGlow(measureStarGlow(star, background))).toBe(false);
});

test("background light is subtracted before measuring the rings", () => {
	const sky = frame((x, y) => x + y + 60);
	const star = frame(
		(x, y) => x + y + 60 + core(x, y) + 50 * Math.exp(-(x * x + y * y) / 60),
	);
	expect(hasRoundStarGlow(measureStarGlow(star, sky))).toBe(true);
});

test("mismatched frame sizes refuse the comparison", () => {
	expect(() =>
		measureStarGlow(background, { ...background, width: 1 }),
	).toThrow();
});
