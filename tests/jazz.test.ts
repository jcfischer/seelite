/**
 * The jazz waltz's rhythm section (`src/music-danube-variants/jazz.ts`),
 * which its trio and upright versions play too.
 */
import { expect, test } from "bun:test";
import { DANUBE_JAZZ } from "../src/music-danube-variants/jazz";

const waltz = DANUBE_JAZZ.sections.find((s) => s.name === "waltz");
const strokes = (part: string, bar: number) =>
	(waltz?.events ?? [])
		.filter((e) => e.part === part && e.bar === bar)
		.map((e) => [+e.beat.toFixed(3), e.pitch, +e.vel.toFixed(3)])
		.sort((a, b) => a[0] - b[0]);

test("the bass walks to the octave in odd bars and the fifth in even ones", () => {
	expect(strokes("bass", 17)).toEqual([
		[0, 38, 0.74],
		[1, 50, 0.592],
		[2, 36, 0.629],
	]);
	expect(strokes("bass", 18)).toEqual([
		[0, 35, 0.74],
		[1, 42, 0.592],
		[2, 39, 0.629],
	]);
});

test("every fourth bar the ride skips into the next and the kick answers", () => {
	const plain = [
		[0, 100, 0.85],
		[1, 100, 0.6],
		[1.667, 100, 0.45],
		[2, 100, 0.65],
	];
	for (const bar of [17, 18, 19]) {
		expect(strokes("ride", bar)).toEqual(plain);
		expect(strokes("kick", bar)).toEqual([[0, 29, 0.5]]);
	}
	expect(strokes("ride", 20)).toEqual([...plain, [2.667, 100, 0.4]]);
	expect(strokes("kick", 20)).toEqual([
		[0, 29, 0.5],
		[1.667, 29, 0.35],
	]);
});

test("every note is on a part the song has, and the kick is a kick", () => {
	for (const s of DANUBE_JAZZ.sections)
		for (const e of s.events)
			expect(Object.keys(DANUBE_JAZZ.parts)).toContain(e.part);
	expect(DANUBE_JAZZ.parts.kick.voice).toBe("kick");
});
