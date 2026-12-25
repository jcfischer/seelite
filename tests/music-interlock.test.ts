import { describe, expect, test } from "bun:test";
import {
	drawLines,
	drawRatchet,
	type Line,
	playBar,
	type Ratchet,
} from "../src/music-interlock";
import { CHARACTERS } from "../src/music-school-types";
import { seededRand } from "../src/rng";
import { APPROVED, written } from "./helpers/music-digest";

test("the beds are the approved ones, note for note", () => {
	expect(written.calm()).toEqual(APPROVED.calm);
	expect(written.techno()).toEqual(APPROVED.techno);
});

const DRIVE = CHARACTERS.drive.lines.map((l) => l.pools ?? []);
const SEEDS = Array.from({ length: 200 }, (_, i) => (i * 2654435761) >>> 0);
const LADDER = [36, 39, 43, 48, 51, 55];

const struck = (
	line: Line,
	bars: number,
	{ step = 0.25, ratchet = null as Ratchet | null } = {},
) => {
	const out: { beat: number; dur: number; pitch: number; vel: number }[] = [];
	for (let bar = 0; bar < bars; bar++)
		playBar((_, beat, dur, pitch, vel) => out.push({ beat, dur, pitch, vel }), {
			part: "p",
			line,
			bar,
			step,
			pitch: (n) => LADDER[n],
			loud: 1,
			ratchet,
		});
	return out;
};

describe("interlocking sequences", () => {
	test("every accent cycle visits every step of its notes", () => {
		for (const seed of SEEDS)
			for (const { notes, accents } of drawLines(seededRand(seed), DRIVE)) {
				const met = new Set<number>();
				for (let g = 0; g < notes.length * accents.length; g++)
					if (g % accents.length === 0) met.add(g % notes.length);
				expect(met.size).toBe(notes.length);
			}
	});

	test("the lines share no cycle length", () => {
		for (const seed of SEEDS) {
			const lines = drawLines(seededRand(seed), DRIVE);
			expect(new Set(lines.map((l) => l.notes.length)).size).toBe(3);
			expect(new Set(lines.map((l) => l.accents.length)).size).toBe(3);
		}
	});

	test("systems differ in their cycle lengths", () => {
		const shapes = new Set(
			SEEDS.map((seed) =>
				drawLines(seededRand(seed), DRIVE)
					.map((l) => `${l.notes.length}/${l.accents.length}`)
					.join(),
			),
		);
		expect(shapes.size).toBeGreaterThan(20);
	});

	test("a slow or triplet clock runs unbroken across the bar lines", () => {
		const line = { notes: [0, 1], accents: [1], gates: [0.5] };
		for (const step of [1 / 3, 0.75, 1.5]) {
			const beats = struck(line, 6, { step }).map((n) => n.beat);
			expect(beats.length).toBe(Math.round(24 / step));
			beats.forEach((b, i) => expect(b).toBeCloseTo(i * step, 6));
		}
	});

	test("an accent is louder, and moves along the notes", () => {
		const line = { notes: [0, 1, 2, 3], accents: [1, 0, 0], gates: [0.5] };
		const notes = struck(line, 1);
		const loudest = Math.max(...notes.map((n) => n.vel));
		expect(notes.filter((n) => n.vel === loudest).map((n) => n.pitch)).toEqual([
			36, 48, 43, 39, 36, 48,
		]);
	});

	test("a ratchet replaces its steps with even hits on one note", () => {
		const line = { notes: [0, 1, null, 3], accents: [1], gates: [0.5] };
		const plain = struck(line, 1);
		const notes = struck(line, 1, {
			ratchet: { at: 3.5, span: 0.5, hits: 4, rising: true },
		});
		const hits = notes.filter((n) => n.beat >= 3.5);
		expect(hits.map((n) => n.beat)).toEqual([3.5, 3.625, 3.75, 3.875]);
		expect(new Set(hits.map((n) => n.pitch))).toEqual(new Set([39]));
		for (let i = 1; i < hits.length; i++)
			expect(hits[i].vel).toBeGreaterThan(hits[i - 1].vel);
		expect(notes.filter((n) => n.beat < 3.5)).toEqual(
			plain.filter((n) => n.beat < 3.5),
		);
	});

	test("ratchets come now and then, and gather at the ends of phrases", () => {
		const rand = seededRand(7);
		let all = 0;
		let last = 0;
		const bars = 8000;
		for (let b = 0; b < bars; b++) {
			const r = drawRatchet(rand, b, 8);
			if (!r) continue;
			all++;
			if (b % 8 === 7) last++;
			expect(r.at + r.span).toBeLessThanOrEqual(4);
			expect(r.hits).toBeGreaterThanOrEqual(3);
		}
		expect(all / bars).toBeGreaterThan(0.12);
		expect(all / bars).toBeLessThan(0.3);
		expect(last / (bars / 8)).toBeGreaterThan(0.75);
	});
});
