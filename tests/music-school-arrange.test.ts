import { describe, expect, test } from "bun:test";
import { MusicEngine } from "../src/music-engine";
import { musicTheme } from "../src/music-generate";
import { berlinFlightBed } from "../src/music-generate-berlin";
import {
	CALM_FORM_NAMES,
	calmSpans,
	SCHOOL_CALM_REVERB_S,
	schoolFlightBed,
	schoolStationBed,
} from "../src/music-generate-school";
import {
	ARRANGE_PARTS,
	calmArc,
	heatAt,
	ladderOf,
	PHRASE_BARS,
} from "../src/music-school-arrange";
import { CHARACTERS } from "../src/music-school-types";
import type { NoteEvent, PartSpec, Song } from "../src/music-score";
import { compileSong } from "../src/music-sequencer";
import { seededRand } from "../src/rng";
import { APPROVED, written } from "./helpers/music-digest";

test("the beds are the approved ones, note for note", () => {
	expect(written.calm()).toEqual(APPROVED.calm);
});

const SR = 48000;
const SEEDS = Array.from({ length: 12 }, (_, i) => (i * 2654435761) >>> 0);

const calmOf = (song: Song) => {
	const calm = song.sections.find((s) => s.name === "calm");
	if (!calm) throw new Error("no calm");
	return calm;
};

const songOf = (
	parts: Record<string, PartSpec>,
	events: NoteEvent[],
	reverbS?: number,
): Song => ({
	name: "t",
	beatsPerBar: 4,
	parts,
	sections: [{ name: "a", bars: 4, events, reverbS }],
	tempo: [{ bar: 0, bpm: 120 }],
	space: { reverbS: 1 },
});

function rendered(song: Song, seconds: number): Float32Array {
	const e = new MusicEngine(SR);
	e.command({ type: "load", id: "s", song }, 0);
	e.command({ type: "play", id: "s", at: "bar" }, 0);
	const out = new Float32Array(Math.ceil((seconds * SR) / 128) * 128);
	const block = new Float32Array(128);
	for (let f = 0; f < out.length; f += 128) {
		e.render(block, f);
		out.set(block, f);
	}
	return out;
}

const rms = (x: Float32Array, from: number, to: number) => {
	let sum = 0;
	for (let i = Math.round(from * SR); i < to * SR; i++) sum += x[i] * x[i];
	return Math.sqrt(sum / ((to - from) * SR));
};

const brightness = (x: Float32Array) => {
	let slope = 0;
	let level = 0;
	for (let i = 1; i < x.length; i++) {
		slope += (x[i] - x[i - 1]) ** 2;
		level += x[i] ** 2;
	}
	return Math.sqrt(slope / level);
};

const note = (part: string, beat: number, dur: number, vel: number) => ({
	part,
	bar: 0,
	beat,
	dur,
	pitch: 48,
	vel,
});

describe("the synth under the arrangement", () => {
	for (const voice of ["analog", "moog"] as const)
		test(`${voice} opens with velocity only where its part says so`, () => {
			const ratio = (open: number) => {
				const at = (vel: number) =>
					brightness(
						rendered(
							songOf({ p: { voice, level: 0.05, cutoffHz: 300, open } }, [
								note("p", 0, 2, vel),
							]),
							1,
						),
					);
				return at(1) / at(0.2);
			};
			expect(ratio(3)).toBeGreaterThan(1.5);
			expect(ratio(0)).toBeCloseTo(1, 1);
		});

	test("a kick ducks the parts that ask for it, and they come back", () => {
		const held = (duck: number, vel: number) =>
			rendered(
				songOf(
					{
						p: { voice: "flute", level: 0.3, duck },
						k: { voice: "kick", level: 0 },
					},
					[note("p", 0, 4, 1), note("k", 2, 0.5, vel)],
				),
				2,
			);
		const free = held(0.8, 0);
		const ducked = held(0.8, 1);
		const deaf = held(0, 1);
		expect(rms(ducked, 1.01, 1.06) / rms(free, 1.01, 1.06)).toBeLessThan(0.5);
		expect(rms(ducked, 1.85, 1.95) / rms(free, 1.85, 1.95)).toBeGreaterThan(
			0.95,
		);
		expect(rms(deaf, 1.01, 1.06) / rms(free, 1.01, 1.06)).toBeCloseTo(1, 2);
	});

	test("a section's own hall rings longer than the song's", () => {
		const tail = (reverbS?: number) =>
			rms(
				rendered(
					songOf(
						{ p: { voice: "pluck", level: 0.5, decayS: 0.2, reverb: 1 } },
						[note("p", 0, 0.2, 1)],
						reverbS,
					),
					4,
				),
				3,
				3.5,
			);
		expect(tail(8)).toBeGreaterThan(5 * tail());
	});

	test("a section with no decay is refused", () => {
		expect(() =>
			compileSong(songOf({ p: { voice: "pluck", level: 1 } }, [], 0)),
		).toThrow("reverbS");
	});
});

describe("calm's arc", () => {
	test("it opens thin, arrives by the third phrase and ends in dusk", () => {
		for (const seed of SEEDS)
			for (const bars of [80, 88, 96, 104]) {
				const arc = calmArc(seededRand(seed), bars);
				expect(arc.length).toBe(bars / PHRASE_BARS);
				expect(arc.slice(0, 3)).toEqual(["dawn", "build", "full"]);
				expect(arc.slice(-2)).toEqual(["full", "dusk"]);
				expect(arc).toContain("rest");
				const heats = arc.map((_, p) => heatAt(arc, p * PHRASE_BARS + 4));
				expect(Math.max(...heats) - Math.min(...heats)).toBeGreaterThan(0.6);
			}
	});

	test("bass and melody come and go, and the pad never stops", () => {
		for (const seed of SEEDS) {
			const calm = calmOf(schoolFlightBed(seed, 0));
			const bars = (part: string) =>
				new Set(calm.events.filter((e) => e.part === part).map((e) => e.bar));
			for (const part of ["deep", "hymn"]) {
				expect(bars(part).size, part).toBeGreaterThan(4);
				expect(bars(part).size, part).toBeLessThan(calm.bars);
			}
			const veil = calm.events.filter((e) => e.part === "veil");
			for (let b = 0; b < calm.bars; b++)
				expect(
					veil.some(
						(e) => e.bar <= b && e.bar * 4 + e.beat + e.dur > b * 4 + 0.5,
					),
					`bar ${b}`,
				).toBe(true);
		}
	});

	test("the melody climbs the chord it is sung over", () => {
		expect(ladderOf([48, 51, 55], 60).slice(0, 4)).toEqual([60, 63, 67, 72]);
		expect(ladderOf([50, 57], 60).slice(0, 3)).toEqual([62, 69, 74]);
	});

	test("the drive's held notes stay on its minor triad", () => {
		for (const seed of SEEDS) {
			const { events } = calmOf(schoolFlightBed(seed, 0, "drive"));
			const at = (e: NoteEvent) => e.bar * 4 + e.beat;
			const chords = events.filter((e) => e.part === "phased");
			for (const e of events) {
				if (e.part !== "hymn" && e.part !== "veil" && e.part !== "deep")
					continue;
				const under = chords.filter(
					(c) => at(c) <= at(e) && at(c) + c.dur > at(e),
				);
				if (under.length < 4) continue;
				const tones = new Set(under.map((c) => c.pitch % 12));
				expect(tones.has(e.pitch % 12), `${e.part} at bar ${e.bar}`).toBe(true);
			}
		}
	});

	test("a beat never plays without all the sequences of its type", () => {
		for (const form of CALM_FORM_NAMES) {
			const calm = calmOf(schoolFlightBed(5, 0, form));
			const spans = calmSpans(form, calm.bars);
			const inPhrase = (part: string, b: number) => {
				const p = Math.floor(b / PHRASE_BARS);
				return calm.events.some(
					(e) => e.part === part && Math.floor(e.bar / PHRASE_BARS) === p,
				);
			};
			for (const { bar, part } of calm.events) {
				if (part !== "heart") continue;
				const here = spans.filter(([, from, to]) => bar >= from && bar < to);
				const [type] = here[here.length - 1];
				for (const line of CHARACTERS[type].lines)
					expect(inPhrase(line.part, bar), `${line.part} ${bar}`).toBe(true);
			}
		}
	});

	test("each type plays its own lines, only inside its spans", () => {
		for (const form of CALM_FORM_NAMES) {
			const calm = calmOf(schoolFlightBed(1234, 0, form));
			const spans = calmSpans(form, calm.bars);
			for (const [type, { lines }] of Object.entries(CHARACTERS)) {
				const own = spans.filter(([t]) => t === type);
				const bars = calm.events
					.filter((e) => lines.some((l) => l.part === e.part))
					.map((e) => e.bar);
				expect(bars.length > 0, `${form} ${type}`).toBe(own.length > 0);
				for (const b of bars)
					expect(own.some(([, from, to]) => b >= from && b < to)).toBe(true);
			}
		}
	});

	test("no two types share a sound, or a set of clocks, bass and beat", () => {
		const all = Object.values(CHARACTERS);
		const parts = all.flatMap((c) => c.lines.map((l) => l.part));
		expect(new Set(parts).size).toBe(parts.length);
		const shapes = all.map((c) =>
			[...c.lines.map((l) => l.step), c.bass, c.beat].join(),
		);
		expect(new Set(shapes).size).toBe(all.length);
	});

	test("the mantra's four notes never change", () => {
		for (const seed of SEEDS) {
			const { events } = calmOf(schoolFlightBed(seed, 0, "ascent"));
			const pitches = new Set(
				events.filter((e) => e.part === "mantraLead").map((e) => e.pitch),
			);
			expect(pitches.size).toBeLessThanOrEqual(4);
		}
	});

	test("the modal lines hold only root, fourth, fifth and octave", () => {
		for (const seed of SEEDS) {
			const { tonic } = musicTheme(seed);
			const allowed = new Set([0, 5, 7].map((k) => (tonic + k) % 12));
			for (const e of calmOf(schoolFlightBed(seed, 0, "cathedral")).events)
				if (e.part.startsWith("modal"))
					expect(allowed.has(e.pitch % 12), e.part).toBe(true);
		}
	});

	test("the arrangement's names are its own, so no other level changes", () => {
		const berlin = berlinFlightBed(5, 0).parts;
		for (const name of Object.keys(ARRANGE_PARTS))
			expect(berlin[name], name).toBeUndefined();
	});

	test("only calm is arranged", () => {
		const song = schoolFlightBed(5, 0);
		const own = new Set(Object.keys(ARRANGE_PARTS));
		for (const s of song.sections) {
			expect(s.reverbS, s.name).toBe(
				s.name === "calm" ? SCHOOL_CALM_REVERB_S : undefined,
			);
			if (s.name !== "calm")
				expect(s.events.filter((e) => own.has(e.part))).toEqual([]);
		}
		for (const part of Object.values(schoolStationBed(5, "trade", 0).parts))
			expect(part.open).toBeUndefined();
	});
});

test("a calm's phrases follow the approved shape at every length", () => {
	const rand = seededRand(3);
	const shape = (bars: number) =>
		calmArc(rand, bars)
			.map((p) => p[0])
			.join("");
	const shapes = [48, 56, 64, 72, 80, 88, 96, 104].map(
		(bars) => `${shape(bars)} ${Math.floor(rand() * 1000)}`,
	);
	expect(shapes).toEqual([
		"dbfffd 237",
		"dbffrfd 873",
		"dbffrbfd 383",
		"dbffrbffd 636",
		"dbffrbfffd 33",
		"dbffrbfrbfd 792",
		"dbffrbffrbfd 691",
		"dbffrbfrbfffd 357",
	]);
});

test("every note of 200 systems' calm has a pitch and a place", () => {
	for (let i = 0; i < 200; i++)
		for (const form of CALM_FORM_NAMES) {
			const calm = calmOf(schoolFlightBed((i * 2654435761) >>> 0, i % 3, form));
			const lost = calm.events.filter(
				(e) => !Number.isFinite(e.pitch) || !(e.bar >= 0 && e.bar < calm.bars),
			);
			expect(lost, `${form} ${i}`).toEqual([]);
		}
}, 60000);
