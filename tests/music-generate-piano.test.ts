import { describe, expect, test } from "bun:test";
import {
	CRUISE_TEMPO,
	DEFAULT_MUSIC_ARMS,
	initialMusicState,
	musicArms,
	QUIET_READING,
	REFRESH_S,
	stepMusic,
	systemBed,
} from "../src/music-director";
import { MusicEngine } from "../src/music-engine";
import {
	FLIGHT_LEVELS,
	LEVEL_MODE,
	MODES,
	musicTheme,
	STATION_ROLES,
} from "../src/music-generate";
import {
	PIANO_SHARES,
	PIANO_STYLE_NAMES,
	PIANO_STYLES,
	pianoFlightBed,
	pianoStationBed,
	pianoStyle,
} from "../src/music-generate-piano";
import { ladder, lead, sustain } from "../src/music-piano-hand";
import { PEDALLED, PIANO_PARTS } from "../src/music-piano-parts";
import {
	PIANO_WRITERS,
	type PianoScene,
	type PianoStyle,
} from "../src/music-piano-styles";
import { MUSIC_VOICE_CAP, type NoteEvent, type Song } from "../src/music-score";
import { compileSong } from "../src/music-sequencer";
import { seededRand } from "../src/rng";
import { APPROVED, written } from "./helpers/music-digest";

test("the beds are the approved ones, note for note", () => {
	expect(written.piano()).toEqual(APPROVED.piano);
	expect(written.pianoStations()).toEqual(APPROVED.pianoStations);
});

const SEEDS = Array.from({ length: 8 }, (_, i) => (i * 2654435761) >>> 0);
const UNPITCHED = new Set(["noise", "kick", "tone"]);

const each = (f: (song: Song, label: string, seed: number) => void) => {
	for (const style of PIANO_STYLE_NAMES)
		for (const seed of SEEDS)
			f(pianoFlightBed(seed, 0, style), `${style} ${seed}`, seed);
};

const strikes = (song: Song, name: string) => {
	const s = song.sections.find((x) => x.name === name);
	if (!s) throw new Error(`no section ${name}`);
	return s.events.filter((e) => e.part !== "arp").length / s.bars;
};

describe("the hand", () => {
	test("a chord is voiced by the least movement from the last", () => {
		const c = lead([], [0, 4, 7], 3, 60);
		const am = lead(c, [9, 0, 4], 3, 60);
		const moved = am.reduce((n, p, i) => n + Math.abs(p - c[i]), 0);
		expect(am.map((p) => p % 12).sort((a, b) => a - b)).toEqual([0, 4, 9]);
		expect(moved).toBeLessThanOrEqual(3);
	});

	test("a hand an octave up stays where it is when the chord does", () => {
		expect(lead([72, 76, 79], [0, 4, 7], 3, 60)).toEqual([72, 76, 79]);
	});

	test("a ladder climbs the chord's own notes", () => {
		expect(ladder([0, 4, 7], 60, 5)).toEqual([60, 64, 67, 72, 76]);
	});

	test("the pedal rings a note to its lift, to a restrike, or for the most", () => {
		const n = (beat: number, pitch: number): NoteEvent => ({
			part: "p",
			bar: 0,
			beat,
			dur: 0.2,
			pitch,
			vel: 0.5,
		});
		const out = sustain(
			[n(0, 60), n(1, 60), n(1, 64), n(3.5, 67)],
			new Set(["p"]),
			4,
			() => 4,
			2,
		);
		expect(out.map((e) => e.dur)).toEqual([1, 2, 2, 0.5]);
	});
});

test("every style has a writer, and the pedal holds only parts that exist", () => {
	expect(Object.keys(PIANO_WRITERS)).toEqual(PIANO_STYLE_NAMES);
	for (const p of PEDALLED) expect(Object.keys(PIANO_PARTS)).toContain(p);
});

describe("a writer", () => {
	const pitches = (
		style: PianoStyle,
		part: string,
		heat: number,
		over: Partial<PianoScene> = {},
	) =>
		PIANO_WRITERS[style]({
			tonic: 2,
			mode: "aeolian",
			beats: 4,
			bars: 16,
			level: "calm",
			phrases: null,
			heat,
			beat: true,
			cruise: false,
			rand: seededRand(7),
			...over,
		})
			.filter((e) => e.part === part)
			.map((e) => `${e.bar}:${e.pitch}`)
			.join(" ");

	test.each([
		["ritual", "right", 0.22],
		["ritual", "bass", 0.3],
		["ritual", "left", 0.4],
		["ritual", "kick", 0.45],
		["ritual", "rim", 0.55],
		["ritual", "star", 0.75],
		["felt", "sub", 0.3],
		["felt", "melody", 0.4],
		["felt", "juno", 0.45],
		["felt", "juno", 0.9],
		["island", "left", 0.55],
		["island", "rim", 0.55],
		["island", "solo", 0.85],
		["river", "sub", 0.45],
		["river", "weaveLow", 0.7],
		["river", "weaveR", 0.8],
	] as const)(
		"%s: %s changes above a heat of %d, not at it",
		(style, part, heat) => {
			const at = pitches(style, part, heat);
			expect(at).toBe(pitches(style, part, heat - 0.001));
			expect(at).not.toBe(pitches(style, part, heat + 0.001));
		},
	);

	test.each([
		["felt", "felt"],
		["river", "weaveL"],
	] as const)(
		"%s: %s thins out below a heat of 0.3, not at it",
		(style, part) => {
			const at = pitches(style, part, 0.3);
			expect(at).toBe(pitches(style, part, 0.301));
			expect(at.length).toBeGreaterThan(pitches(style, part, 0.299).length);
		},
	);

	test("in three, island's tune leaves out the note that has no beat", () => {
		for (let seed = 0; seed < 20; seed++) {
			const bars = pitches("island", "melody", 0.5, {
				beats: 3,
				bars: 2,
				rand: seededRand(seed),
			});
			expect(bars).not.toContain("2:");
		}
	});
});

describe("the piano bed", () => {
	test("is the same for the same seed and variant, and another for the next", () => {
		const one = JSON.stringify(pianoFlightBed(1234, 1));
		expect(JSON.stringify(pianoFlightBed(1234, 1))).toBe(one);
		expect(JSON.stringify(pianoFlightBed(1235, 1))).not.toBe(one);
	});

	test("systems draw every style, and each variant a new one", () => {
		const drawn = new Set<string>();
		for (let i = 0; i < 100; i++) {
			const seed = (i * 2654435761) >>> 0;
			drawn.add(pianoStyle(seed, 0));
			for (let v = 1; v < 4; v++)
				expect(pianoStyle(seed, v)).not.toBe(pianoStyle(seed, v - 1));
		}
		expect([...drawn].sort()).toEqual([...PIANO_STYLE_NAMES].sort());
	});

	test("ritual plays one time in ten and the others three, at every variant", () => {
		expect(PIANO_SHARES).toEqual({
			ritual: 0.1,
			felt: 0.3,
			island: 0.3,
			river: 0.3,
		});
		const N = 4000;
		for (const v of [0, 1, 5]) {
			const drawn = { ritual: 0, felt: 0, island: 0, river: 0 };
			for (let i = 0; i < N; i++)
				drawn[pianoStyle((i * 2654435761) >>> 0, v)]++;
			for (const s of PIANO_STYLE_NAMES)
				expect(
					Math.abs(drawn[s] / N - PIANO_SHARES[s]),
					`${s} ${v}`,
				).toBeLessThan(0.025);
		}
	});

	test("every score compiles, inside its bars, with every velocity in range", () => {
		each((song, label) => {
			expect(() => compileSong(song), label).not.toThrow();
			for (const s of song.sections)
				for (const e of s.events) {
					expect(song.parts[e.part], `${label} ${e.part}`).toBeDefined();
					expect(e.bar).toBeLessThan(s.bars);
					expect(e.vel > 0 && e.vel <= 1 && e.dur > 0, label).toBe(true);
				}
		});
	});

	test("every pitched note of calm is in one of the style's modes, and of danger in the level's", () => {
		each((song, label, seed) => {
			const style = PIANO_STYLE_NAMES.find((s) => label.startsWith(s));
			if (!style) throw new Error(label);
			for (const level of FLIGHT_LEVELS) {
				const events =
					song.sections.find((s) => s.name === level)?.events ?? [];
				const pcs = new Set(
					events
						.filter((e) => !UNPITCHED.has(song.parts[e.part].voice))
						.map((e) => (e.pitch - musicTheme(seed).tonic + 120) % 12),
				);
				const modes =
					level === "calm" ? PIANO_STYLES[style].modes : [LEVEL_MODE[level]];
				const fits = modes.some((m) =>
					[...pcs].every((pc) => MODES[m].some((x) => x === pc)),
				);
				expect(fits, `${label} ${level}: ${[...pcs].join(" ")}`).toBe(true);
			}
		});
	});

	test("calm outlasts the refresh at the cruise lift", () => {
		each((song, label) => {
			const s =
				(song.sections[0].bars * song.beatsPerBar * 60) /
				(song.tempo[0].bpm * CRUISE_TEMPO);
			expect(s, label).toBeGreaterThan(REFRESH_S);
		});
	});

	test("the danger rises: combat is busier and faster than wary, and has the kit", () => {
		each((song, label) => {
			expect(strikes(song, "combat"), label).toBeGreaterThan(
				strikes(song, "wary"),
			);
			expect(song.tempo[3].bpm).toBeGreaterThan(song.tempo[1].bpm);
			expect(song.sections[3].events.some((e) => e.part === "kick")).toBe(true);
		});
	});

	test("the cruise line is a part of its own in calm", () => {
		each((song, label) => {
			expect(
				song.sections[0].events.some((e) => e.part === "arp"),
				label,
			).toBe(true);
		});
	});

	test("a station has no kit, and loops", () => {
		for (const style of PIANO_STYLE_NAMES)
			for (const role of STATION_ROLES) {
				const song = pianoStationBed(1234, role, 0, style);
				expect(song.parts.kick).toBeUndefined();
				expect(song.loop).toEqual({ from: "bed", to: "bed" });
			}
	});
});

describe("the director", () => {
	test("plays the piano on ?music=piano and a style on piano-<style>", () => {
		expect(musicArms("piano").arms.bed).toBe("piano");
		for (const s of PIANO_STYLE_NAMES)
			expect(musicArms(`piano-${s}`).arms.bed).toBe(`piano-${s}`);
	});

	test("a system that draws the piano flies and docks to it", () => {
		const seed = SEEDS.find((s) => systemBed(s) === "piano");
		if (seed === undefined) throw new Error("no piano system");
		for (const [scene, name] of [
			["flight", /^piano (ritual|felt|island|river) /],
			["docked", /^piano station /],
		] as const) {
			const [load] = stepMusic(
				initialMusicState(),
				{ ...QUIET_READING, scene, systemSeed: seed, stationRole: "trade" },
				0.1,
				DEFAULT_MUSIC_ARMS,
			).commands;
			if (load.type !== "load") throw new Error(load.type);
			expect(load.song.name).toMatch(name);
		}
	});
});

function peakVoices(song: Song, section: string): number {
	const SR = 48000;
	const e = new MusicEngine(SR, 128, undefined, { countOnly: true });
	e.command({ type: "load", id: "s", song }, 0);
	e.command({ type: "play", id: "s", section, at: "bar", hold: true }, 0);
	const i = song.sections.findIndex((x) => x.name === section);
	const barS = (song.beatsPerBar * 60) / song.tempo[i].bpm;
	const end = song.sections[i].bars * barS * SR;
	const L = new Float32Array(128);
	const R = new Float32Array(128);
	let peak = 0;
	for (let f = 0; f < end; f += 128) {
		e.render(L, f, R);
		peak = Math.max(peak, e.sounding);
	}
	return peak;
}

describe("the voice cap", () => {
	for (const style of PIANO_STYLE_NAMES)
		test(`${style}: no level steals a voice, cruise line included`, () => {
			for (const seed of SEEDS.slice(0, 3))
				for (const level of FLIGHT_LEVELS)
					expect(
						peakVoices(pianoFlightBed(seed, 0, style), level),
						`${seed} ${level}`,
					).toBeLessThanOrEqual(MUSIC_VOICE_CAP);
		}, 120000);
});
