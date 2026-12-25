import {
	drawLines,
	drawRatchet,
	type Line,
	playBar,
	type Strike,
	STEADY,
} from "./music-interlock";
import { type Ear, mutate, type Pattern } from "./music-school-patterns";
import {
	type Beat,
	type CalmType,
	CHARACTERS,
	type LineSpec,
	TYPE_PARTS,
} from "./music-school-types";
import type { NoteEvent, PartSpec } from "./music-score";

/**
 * The arrangement of the sequence school's calm: a piece that opens thin,
 * builds, arrives, falls back and builds again, in eight-bar phrases
 * (`calmArc`), each with a heat, `0`..`1`.
 *
 * In front are the interlocking sequences of the phrase's type
 * (`music-school-types.ts`), drawn anew with every type and after every rest;
 * the first line of a type that is leaving plays on through the phrase it
 * hands over in. Behind them, their lows cut away for the bass:
 *
 * - **halo**, **ground**, **phased** — the bed's own choir, drone and strings.
 * - **veil** — a wide pad over them; **heights** an octave above it in full
 *   phrases.
 * - **deep** — the bass, as the type has it: held, in quarters, or rolling
 *   between the kicks; long notes while it is thin.
 * - **hymn** — a slow melody on the chords, with its lower octave.
 * - **heart**, **hatOpen**, **hatShut** — the beat, from the middle of a
 *   build, once all the sequences play over it, for a type that has one.
 * - **boom**, **crash** — the arrival of a full phrase, and **swell** the
 *   breath drawn before it.
 */
export type Phrase = "dawn" | "build" | "full" | "rest" | "dusk";

export const PHRASE_BARS = 8;

const HEAT: Readonly<Record<Phrase, readonly [number, number]>> = {
	dawn: [0.2, 0.45],
	build: [0.35, 0.85],
	full: [0.95, 1],
	rest: [0.1, 0.3],
	dusk: [0.7, 0.2],
};

/** The phrases of a calm `bars` long: dawn and a build, then one or two full
 *  phrases, a rest and a build again to the end, which is dusk. */
export function calmArc(rand: () => number, bars: number): Phrase[] {
	const n = Math.floor(bars / PHRASE_BARS);
	const out: Phrase[] = ["dawn", "build"];
	while (out.length < n) {
		out.push("full");
		// Stryker disable next-line EqualityOperator: a draw never lands on 0.65 exactly
		if (out.length === 3 || rand() < 0.65) out.push("full");
		out.push("rest", "build");
	}
	out.length = n;
	out[n - 1] = "dusk";
	out[n - 2] = "full";
	return out;
}

/** The arc's heat at `bar`, which may be fractional. */
export function heatAt(arc: readonly Phrase[], bar: number): number {
	const p = Math.floor(bar / PHRASE_BARS);
	const [from, to] = HEAT[arc[p]];
	return from + (to - from) * (bar / PHRASE_BARS - p);
}

const pad: PartSpec = {
	voice: "analog",
	level: 0.077,
	unison: 7,
	detune: 0.17,
	drift: 2,
	spread: 1,
	attackS: 2.2,
	sustain: 0.95,
	releaseS: 2.2,
	cutoffHz: 420,
	open: 2.4,
	envAmount: 0.5,
	envDecayS: 6,
	vibrato: 0.05,
	drive: 0.08,
	duck: 0.55,
	reverb: 0.75,
	lowCutHz: 320,
};

export const ARRANGE_PARTS: Readonly<Record<string, PartSpec>> = {
	...TYPE_PARTS,
	veil: pad,
	heights: {
		...pad,
		level: 0.11,
		unison: 8,
		detune: 0.22,
		attackS: 0.6,
		releaseS: 1.6,
		cutoffHz: 900,
		open: 1.6,
		lowCutHz: 350,
		duck: 0.35,
		reverb: 0.8,
	},
	halo: {
		voice: "analog",
		level: 0.075,
		unison: 7,
		detune: 0.15,
		spread: 1,
		attackS: 1.5,
		sustain: 0.9,
		releaseS: 1,
		cutoffHz: 1000,
		envAmount: 0.6,
		envDecayS: 4,
		vibrato: 0.05,
		drive: 0.1,
		lowCutHz: 260,
		duck: 0.4,
		reverb: 0.65,
	},
	ground: { voice: "drone", level: 0.14, duck: 0.4, reverb: 0.5 },
	hatOpen: {
		voice: "noise",
		level: 0.5,
		attackS: 0.001,
		decayS: 0.12,
		sustain: 0,
		releaseS: 0.05,
		resonance: 0.2,
		pan: 0.12,
		reverb: 0.08,
	},
	hatShut: {
		voice: "noise",
		level: 0.28,
		attackS: 0.001,
		decayS: 0.04,
		sustain: 0,
		releaseS: 0.05,
		resonance: 0.2,
		pan: -0.2,
		reverb: 0.08,
	},
	deep: {
		voice: "moog",
		level: 0.21,
		unison: 3,
		detune: 0.05,
		spread: 0.25,
		index: 0.7,
		attackS: 0.008,
		decayS: 0.4,
		sustain: 0.35,
		releaseS: 0.08,
		cutoffHz: 200,
		open: 1.2,
		envAmount: 1.6,
		envDecayS: 0.35,
		resonance: 0.3,
		drive: 0.5,
		duck: 0.9,
		reverb: 0.06,
	},
	hymn: {
		voice: "analog",
		level: 0.152,
		unison: 5,
		detune: 0.09,
		drift: 1.5,
		spread: 0.7,
		attackS: 0.16,
		decayS: 3,
		sustain: 0.75,
		releaseS: 0.9,
		cutoffHz: 520,
		open: 1.6,
		envAmount: 1.3,
		envDecayS: 2.2,
		resonance: 0.15,
		vibrato: 0.13,
		drive: 0.2,
		duck: 0.25,
		reverb: 0.7,
		echo: 0.45,
		lowCutHz: 220,
	},
	heart: { voice: "kick", level: 0.6, reverb: 0.05 },
	boom: {
		voice: "tone",
		level: 0.4,
		ratio: 1.8,
		attackS: 0.004,
		decayS: 3.5,
		sustain: 0,
		releaseS: 1,
		reverb: 0.5,
	},
	crash: {
		voice: "noise",
		level: 0.07,
		attackS: 0.004,
		decayS: 5,
		sustain: 0,
		releaseS: 2,
		resonance: 0.1,
		pan: -0.15,
		reverb: 0.8,
	},
	swell: {
		voice: "noise",
		level: 0.07,
		attackS: 4,
		sustain: 1,
		releaseS: 0.1,
		resonance: 0.35,
		reverb: 0.6,
	},
};

/** The bed's phased strings as the arrangement plays them: further back, and
 *  opening with the heat. */
export const PHASED_BACK = {
	level: 0.085,
	cutoffHz: 960,
	open: 1.6,
	lowCutHz: 300,
	duck: 0.5,
} as const satisfies Partial<PartSpec>;

/** What the arrangement reads off the bed, bar by bar. `chord` is the root,
 *  third and fifth, the third left out where the bed itself moves it, and
 *  `colour` the pitches a sequence may add to it. `strings` is whether the bed
 *  plays its own four-note strings, which need no fifth from the veil.
 *
 *  `types` is each phrase's: the one leaving, if one is, then the one it
 *  belongs to. `melody` is the pattern a type's melody line plays, and
 *  `degree` the pitch of one of its steps in a bar, in the minor mode for a
 *  `bare` type, whose fourth and fifth are then always pure. */
export interface Scene {
	readonly bars: number;
	readonly chord: (bar: number) => readonly number[];
	readonly colour: (bar: number) => readonly number[];
	readonly ninth: (bar: number) => boolean;
	readonly strings: (bar: number) => boolean;
	readonly types: (phrase: number) => readonly CalmType[];
	readonly melody: Readonly<Partial<Record<CalmType, Pattern>>>;
	readonly degree: (
		bar: number,
		register: number,
		step: number,
		how: {
			readonly pent?: boolean;
			readonly fixed?: boolean;
			readonly bare?: boolean;
		},
	) => number;
}

const CHORD_BARS = 4;
const LOW_FLOOR = 28;
const LONG_BARS = 2;
const KICK_PITCH = 31;

type Hits = readonly (readonly [number, number])[];
const BEATS = [0, 1, 2, 3] as const;
const KICKS: Readonly<Record<Beat, Hits>> = {
	none: [],
	heart: [
		[0, 0.8],
		[0.5, 0.5],
	],
	soft: [
		[0, 0.75],
		[2, 0.65],
	],
	full: BEATS.map((q) => [q, 0.9] as const),
};
const OPEN_HATS: Readonly<Record<Beat, Hits>> = {
	none: [],
	heart: [],
	soft: [],
	full: BEATS.map((q) => [q + 0.5, 0.8] as const),
};
const SHUT_HATS: Readonly<Record<Beat, Hits>> = {
	none: [],
	heart: [],
	soft: BEATS.map((q) => [q + 0.5, 0.55] as const),
	full: BEATS.flatMap((q) => [
		[q + 0.25, 0.6] as const,
		[q + 0.75, 0.6] as const,
	]),
};

const HYMNS: readonly (readonly (readonly [number, number, number])[])[] = [
	[
		[0, 6, 2],
		[6, 2, 3],
		[8, 7, 4],
		[16, 4, 3],
		[20, 4, 2],
		[24, 7.5, 1],
	],
	[
		[0, 3, 0],
		[3, 1, 1],
		[4, 11, 2],
		[16, 3, 4],
		[19, 1, 3],
		[20, 11, 2],
	],
	[
		[2, 6, 4],
		[8, 4, 3],
		[12, 3.5, 2],
		[16, 6, 3],
		[22, 2, 2],
		[24, 7.5, 1],
	],
	[
		[0, 4, 1],
		[4, 4, 2],
		[8, 7.5, 3],
		[16, 4, 5],
		[20, 4, 4],
		[24, 7.5, 3],
	],
];

/** `pitch` moved by octaves to the first one at or over `floor`. */
export const onFloor = (pitch: number, floor: number) =>
	floor + ((((pitch - floor) % 12) + 12) % 12);
const low = (pitch: number) => onFloor(pitch, LOW_FLOOR);

const LADDER_SPAN = 40;
const ROLL = [1, 2, 3, 5, 6, 7, 9, 10, 11, 13, 14, 15];
const HYMN_FLOOR = 60;
const PARTS_OF_BED: Readonly<Record<string, string>> = {
	choir: "halo",
	drone: "ground",
};

/** The tones of `pitches` in every octave from `floor` up, ascending. */
export function ladderOf(pitches: readonly number[], floor: number): number[] {
	const has = new Set(pitches.map((p) => ((p % 12) + 12) % 12));
	const out: number[] = [];
	for (let p = floor; p < floor + LADDER_SPAN; p++)
		if (has.has(p % 12)) out.push(p);
	return out;
}

/** How many of its type's lines play in a bar, in the order they enter. A
 *  rest keeps all but those that leave for it (`LineSpec.rests`), and their
 *  return is the build. */
export function linesIn(
	arc: readonly Phrase[],
	bar: number,
	lines: readonly LineSpec[],
): readonly LineSpec[] {
	const p = Math.floor(bar / PHRASE_BARS);
	const second = bar % PHRASE_BARS >= PHRASE_BARS / 2;
	switch (arc[p]) {
		case "dawn":
			return lines.slice(0, second ? 2 : 1);
		case "build":
			return p > 1 || second ? lines : lines.slice(0, 2);
		case "full":
			return lines;
		case "rest":
			return lines.filter((l) => !l.rests);
		case "dusk":
			return second ? lines.slice(0, 2) : lines;
	}
}

const BARE = [0, 5, 7] as const;
const earFor = (pattern: Pattern): Ear =>
	pattern.pent
		? { octave: 5, ladder: [0, 1, 2, 3, 4, 5, 6, 7, 8] }
		: { octave: 7 };

type Cast = readonly { readonly spec: LineSpec; readonly line: Line }[];

interface Stage {
	readonly scene: Scene;
	readonly arc: readonly Phrase[];
	readonly rand: () => number;
	readonly add: Strike;
}

const phraseIn = (arc: readonly Phrase[], bar: number) =>
	arc[Math.floor(bar / PHRASE_BARS)];

function writePads({ scene, arc, rand, add }: Stage) {
	const { bars } = scene;
	const dur = CHORD_BARS * 4 - 1;
	for (let b = 0; b < bars; b += CHORD_BARS) {
		const chord = scene.chord(b);
		const [root] = chord;
		const fifth = chord[chord.length - 1];
		const heat = heatAt(arc, b + CHORD_BARS / 2);
		// Stryker disable next-line EqualityOperator: a draw never lands on 0.6 exactly
		const top = scene.ninth(b) && rand() < 0.6 ? root + 14 : root + 12;
		const voicing = [fifth, top, chord[1] + 12];
		for (const p of scene.strings(b) ? voicing.slice(1) : voicing) {
			add("veil", b * 4, dur, p, 0.25 + 0.6 * heat);
			if (phraseIn(arc, b) === "full") add("heights", b * 4, dur, p + 12, 0.75);
		}
	}
}

function castOf({ scene, rand }: Stage, type: CalmType, again: boolean): Cast {
	const { lines, bare, fixed } = CHARACTERS[type];
	const own = scene.melody[type];
	const still = fixed || bare || !again || !own;
	const sung = still ? own?.steps : mutate(own.steps, rand, earFor(own));
	const drawn = drawLines(
		rand,
		lines.map((l) => l.pools ?? [sung as Line["notes"]]),
	);
	return lines.map((spec, i) => ({ spec, line: drawn[i] }));
}

function pitchIn(scene: Scene, type: CalmType, spec: LineSpec, bar: number) {
	const { bare, fixed } = CHARACTERS[type];
	if (spec.melody)
		return (n: number) =>
			scene.degree(bar, spec.floor, n, {
				pent: (scene.melody[type] as Pattern).pent,
				fixed,
				bare,
			});
	const [root] = scene.chord(bar);
	const tones = bare
		? // Stryker disable next-line ArithmeticOperator: a fourth down is a fifth up, so the ladder's pitch classes are the same
			BARE.map((k) => root + k)
		: [...scene.chord(bar), ...scene.colour(bar)];
	const ladder = ladderOf(tones, onFloor(root, spec.floor));
	return (n: number) => ladder[n];
}

function writeSequences(stage: Stage) {
	const { scene, arc, rand, add } = stage;
	const { bars } = scene;
	const casts = new Map<CalmType, Cast>();
	for (let b = 0; b < bars; b++) {
		const p = Math.floor(b / PHRASE_BARS);
		const here = scene.types(p);
		const type = here[here.length - 1];
		const leaving = here.length > 1 ? here[0] : null;
		if (b % PHRASE_BARS === 0) {
			const heard = casts.has(type);
			if (!heard || arc[p] === "rest")
				casts.set(type, castOf(stage, type, heard));
		}
		const ratchet = drawRatchet(rand, b, PHRASE_BARS);
		const loud = 0.72 + 0.28 * heatAt(arc, b);
		const playing = linesIn(arc, b, CHARACTERS[type].lines);
		const able = playing.filter((l) => l.ratchets);
		const struck = able[Math.floor(rand() * able.length)];
		for (const { spec, line } of casts.get(type) as Cast) {
			if (!playing.includes(spec)) continue;
			const steady = arc[p] === "dawn" && spec === playing[0];
			playBar(add, {
				part: spec.part,
				line: steady ? { ...line, accents: STEADY } : line,
				bar: b,
				step: spec.step,
				pitch: pitchIn(scene, type, spec, b),
				loud,
				ratchet: spec === struck ? ratchet : null,
			});
		}
		if (leaving) {
			const [last] = casts.get(leaving) as Cast;
			playBar(add, {
				part: last.spec.part,
				line: last.line,
				bar: b,
				step: last.spec.step,
				pitch: pitchIn(scene, leaving, last.spec, b),
				loud: loud * 0.75 * (1 - (b % PHRASE_BARS) / PHRASE_BARS),
				ratchet: null,
			});
		}
	}
}

function writeBassAndBeat({ scene, arc, add }: Stage) {
	const { bars } = scene;
	for (let b = 0; b < bars; b++) {
		const phrase = phraseIn(arc, b);
		if (phrase === "rest" || b < 4) continue;
		const root = low(scene.chord(b)[0]);
		const full = phrase === "full";
		const here = scene.types(Math.floor(b / PHRASE_BARS));
		const { bass, beat } = CHARACTERS[here[here.length - 1]];
		const thin = !full && phrase !== "build";
		const beating = full || b % PHRASE_BARS >= PHRASE_BARS / 2;
		if (thin || bass === "hold") {
			if (b % LONG_BARS === 0)
				add("deep", b * 4, LONG_BARS * 4 - 0.25, root, full ? 0.8 : 0.6);
		} else if (bass === "pulse")
			for (let q = 0; q < 4; q++)
				add("deep", b * 4 + q, 0.7, root, (full ? 0.8 : 0.6) - 0.1 * (q % 2));
		// Stryker disable next-line ConditionalExpression: a bass that neither holds nor pulses is the roll
		else if (bass === "roll")
			for (const k of ROLL) {
				const up = k === 15 ? 12 : 0;
				add("deep", b * 4 + k / 4, 0.2, root + up, full ? 0.85 : 0.6);
			}
		if (thin || !beating) continue;
		for (const [at, vel] of KICKS[beat])
			add("heart", b * 4 + at, 0.5, KICK_PITCH, full ? vel : vel * 0.67);
		if (!full) continue;
		for (const [at, vel] of OPEN_HATS[beat])
			add("hatOpen", b * 4 + at, 0.2, 112, vel);
		for (const [at, vel] of SHUT_HATS[beat])
			add("hatShut", b * 4 + at, 0.1, 116, vel);
	}
}

function writeHymn({ scene, arc, rand, add }: Stage) {
	const draw = <T>(list: readonly T[]) =>
		list[Math.floor(rand() * list.length) % list.length];
	let sung = 0;
	const tune = draw(HYMNS);
	const answer = draw(HYMNS.filter((h) => h !== tune));
	arc.forEach((phrase, p) => {
		const from = p * PHRASE_BARS;
		const start = from * 4;
		if (phrase === "full") {
			const heard = sung++;
			for (const [at, dur, step] of heard % 2 === 0 ? tune : answer) {
				const bar = from + Math.floor(at / 4);
				const ladder = ladderOf(scene.chord(bar), HYMN_FLOOR);
				const pitch = ladder[Math.min(ladder.length - 1, step + 1)];
				add("hymn", start + at, dur, pitch, 0.62);
				if (heard > 0) add("hymn", start + at, dur, pitch - 12, 0.4);
			}
			if (arc[p - 1] !== "full") {
				add("boom", start, 4, low(scene.chord(from)[0]), 0.8);
				add("crash", start, 6, 96, 0.8);
				add("swell", start - 8, 7.75, 84, 0.7);
			}
		}
	});
}

/** Calm's notes arranged: `events` with the arc's dynamics on them, and the
 *  arrangement's own parts among them. */
export function arrangeCalm(
	events: readonly NoteEvent[],
	scene: Scene,
	rand: () => number,
): NoteEvent[] {
	const { bars } = scene;
	const arc = calmArc(rand, bars);
	const out: NoteEvent[] = [];
	const add = (
		part: string,
		beat: number,
		dur: number,
		pitch: number,
		vel: number,
	) => {
		out.push({
			part,
			bar: Math.floor(beat / 4),
			beat: beat % 4,
			dur,
			pitch,
			vel: Math.min(1, vel),
		});
	};

	for (const e of events) {
		const part = PARTS_OF_BED[e.part] ?? e.part;
		const heat = heatAt(arc, e.bar);
		let share = 1;
		if (e.part === "drone") share = 1 - 0.45 * heat;
		else if (!e.part.startsWith("wash")) share = 0.4 + 0.62 * heat;
		out.push({ ...e, part, vel: e.vel * share });
	}

	const stage: Stage = { scene, arc, rand, add };
	writePads(stage);
	writeSequences(stage);
	writeBassAndBeat(stage);
	writeHymn(stage);
	return out;
}
