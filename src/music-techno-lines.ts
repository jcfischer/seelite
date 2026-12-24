import {
	drawLines,
	drawRatchet,
	type Line,
	playBar,
	type Strike,
} from "./music-interlock";
import { ARRANGE_PARTS, ladderOf } from "./music-school-arrange";
import type { PartSpec } from "./music-score";

/**
 * What each techno style plays over its kick and bass: up to three lines on
 * the interlocking rules (`music-interlock.ts`), each with a cycle and a sound
 * of its own.
 *
 * - **deep** — chord-memory stabs that walk across the bar, electric piano
 *   between them, a round blip.
 * - **dub** — one chord thrown now and then into a long echo, a slow bell,
 *   a reed far back.
 * - **acid** — the squelching line in front, its accents moving; a second one
 *   answers high up.
 * - **minimal** — dry plucks and wooden blips on short, odd loops.
 * - **hypnotic** — a rolling ladder line that never stops, a second against
 *   it, a stab.
 * - **detroit** — two bright sequences left and right, and stabs.
 * - **industrial** — an overdriven low line, struck metal, bursts of noise.
 */
export type TechnoLineStyle =
	| "deep"
	| "dub"
	| "acid"
	| "minimal"
	| "hypnotic"
	| "detroit"
	| "industrial";

/**
 * One line. Its notes are places on the ladder of the chord's tones from
 * `floor` up; with `source` they are the system's own acid line or blip, in
 * semitones over the root there. `chord` strikes the whole voicing on every
 * note. `rests` leaves in a breakdown.
 */
export interface TechnoLine {
	readonly part: string;
	readonly step: number;
	readonly floor: number;
	readonly pools: readonly Line["notes"][];
	readonly source?: "acid" | "blip";
	readonly chord?: boolean;
	readonly rests?: boolean;
	readonly ratchets?: boolean;
}

const RUNS: readonly Line["notes"][] = [
	[0, 0, 3, 2, 0, 4, 1],
	[0, 2, 0, 3, 1, 4, 0, 2],
	[0, 3, 0, 4, 2],
	[0, 1, 3, 0, 4, 2, 5, 3, 1],
	[0, 0, 4, 0, 2, 0, 5, 0, 3, 1, 2],
];
const GAPS: readonly Line["notes"][] = [
	[0, null, 3, 1, null, 4, 2],
	[2, 0, null, 3, null],
	[0, null, null, 3, 1, null, 4, null, 2],
	[null, 2, 4, null, 1, 3, null, null, 4, 2, null],
];
const FEW: readonly Line["notes"][] = [
	[4, null, null, 2, null, null, 3, null, 1],
	[2, null, null, 5, null, null, 1, null, null, 3, null],
	[0, null, null, null, 3, null, null],
	[1, null, null, null, 4, null, null, 2, null, null, null, 0, null],
];
const STABS: readonly Line["notes"][] = [
	[0, null, null, 0, null],
	[0, null, null, 0, null, null, null],
	[0, null, null, 0, null, null, 1, null, null, 0, null],
];
const THROWS: readonly Line["notes"][] = [
	[null, null, 0, null, null, null, null, 0, null, null, null],
	[null, null, null, 0, null, null, null, null, null, null, 0, null, null],
];

/** Every style's lines, in the order they enter. */
export const TECHNO_LINES: Readonly<
	Record<TechnoLineStyle, readonly TechnoLine[]>
> = {
	deep: [
		{ part: "deepStab", step: 0.25, floor: 57, pools: STABS, chord: true },
		{
			part: "deepKeys",
			step: 0.25,
			floor: 60,
			pools: GAPS,
			rests: true,
			ratchets: true,
		},
		{ part: "deepBlip", step: 0.25, floor: 72, pools: [], source: "blip" },
	],
	dub: [
		{ part: "dubChord", step: 0.25, floor: 57, pools: THROWS, chord: true },
		{ part: "dubReed", step: 0.25, floor: 60, pools: GAPS, rests: true },
		{ part: "dubBell", step: 0.75, floor: 72, pools: FEW },
	],
	acid: [
		{
			part: "acidLead",
			step: 0.25,
			floor: 45,
			pools: [],
			source: "acid",
			ratchets: true,
		},
		{ part: "acidReply", step: 0.25, floor: 62, pools: GAPS, rests: true },
		{ part: "acidGlint", step: 0.75, floor: 76, pools: FEW },
	],
	minimal: [
		{
			part: "minPluck",
			step: 0.25,
			floor: 48,
			pools: GAPS,
			ratchets: true,
		},
		{ part: "minWood", step: 0.25, floor: 72, pools: [], source: "blip" },
		{ part: "minTick", step: 0.25, floor: 79, pools: FEW, rests: true },
	],
	hypnotic: [
		{
			part: "hypLow",
			step: 0.25,
			floor: 40,
			pools: RUNS,
			ratchets: true,
			rests: true,
		},
		{ part: "hypHigh", step: 0.25, floor: 64, pools: GAPS, ratchets: true },
		{ part: "hypStab", step: 0.25, floor: 60, pools: THROWS, chord: true },
	],
	detroit: [
		{ part: "detLeft", step: 0.25, floor: 60, pools: RUNS, ratchets: true },
		{ part: "detStab", step: 0.25, floor: 57, pools: STABS, chord: true },
		{ part: "detRight", step: 0.25, floor: 72, pools: GAPS, rests: true },
	],
	industrial: [
		{
			part: "indGrind",
			step: 0.25,
			floor: 36,
			pools: RUNS,
			ratchets: true,
			rests: true,
		},
		{ part: "indMetal", step: 0.25, floor: 60, pools: GAPS, ratchets: true },
		{ part: "indBurst", step: 0.25, floor: 88, pools: FEW },
	],
};

/** How loud each style's pads are: the dry styles leave more room. */
export const TECHNO_PADS: Readonly<Record<TechnoLineStyle, number>> = {
	deep: 1,
	dub: 1,
	acid: 0.65,
	minimal: 0.5,
	hypnotic: 0.8,
	detroit: 0.9,
	industrial: 0.55,
};

const { low, mid, high, veil, heights, deep } = ARRANGE_PARTS;

const STAB: PartSpec = {
	voice: "analog",
	level: 0.2,
	unison: 4,
	detune: 0.09,
	spread: 0.9,
	attackS: 0.004,
	decayS: 0.28,
	sustain: 0.1,
	releaseS: 0.12,
	cutoffHz: 520,
	open: 2.2,
	envAmount: 1.6,
	envDecayS: 0.14,
	resonance: 0.25,
	drive: 0.25,
	lowCutHz: 220,
	duck: 0.2,
	reverb: 0.4,
	echo: 0.5,
};
const BLIP: PartSpec = {
	voice: "fm",
	level: 0.32,
	ratio: 2,
	index: 1.8,
	indexDecayS: 0.1,
	detune: 0.08,
	attackS: 0.002,
	decayS: 0.22,
	sustain: 0,
	releaseS: 0.1,
	lowCutHz: 300,
	pan: -0.35,
	reverb: 0.35,
	echo: 0.55,
};
const SQUELCH: PartSpec = {
	voice: "acid",
	level: 0.4,
	cutoffHz: 330,
	envAmount: 3.2,
	envDecayS: 0.2,
	resonance: 0.84,
	drive: 0.6,
	glideS: 0.05,
	sweepS: 37,
	sweepOct: 2.2,
	lowCutHz: 90,
	duck: 0.15,
	reverb: 0.15,
	echo: 0.3,
};
const PLUCK: PartSpec = {
	voice: "pluck",
	level: 0.9,
	decayS: 0.5,
	releaseS: 0.08,
	cutoffHz: 6500,
	lowCutHz: 160,
	pan: -0.2,
	duck: 0.1,
	reverb: 0.18,
	echo: 0.35,
};
const REED: PartSpec = {
	voice: "pulse",
	level: 0.6,
	width: 0.28,
	pwmHz: 0.3,
	pwmDepth: 0.14,
	attackS: 0.004,
	decayS: 0.25,
	sustain: 0.1,
	releaseS: 0.1,
	cutoffHz: 2800,
	lowCutHz: 260,
	duck: 0.15,
	reverb: 0.45,
	echo: 0.6,
};

/** The lines' sounds, and what the bed under them plays on: `haze` and `glow`
 *  the pads, `under` the bass, `air` the off-beat hat. */
export const TECHNO_LINE_PARTS: Readonly<Record<string, PartSpec>> = {
	haze: { ...veil, level: 0.085, attackS: 1.2, duck: 0.75 },
	glow: { ...heights, level: 0.09, duck: 0.6 },
	under: { ...deep, level: 0.4, index: 0.8, cutoffHz: 190 },
	air: {
		voice: "noise",
		level: 0.42,
		attackS: 0.001,
		decayS: 0.1,
		sustain: 0,
		releaseS: 0.05,
		resonance: 0.2,
		pan: 0.12,
		reverb: 0.08,
	},
	deepStab: { ...STAB, level: 0.45, pan: 0.15 },
	deepKeys: {
		voice: "epiano",
		level: 0.9,
		decayS: 1.2,
		index: 2.8,
		lowCutHz: 200,
		pan: -0.4,
		duck: 0.15,
		reverb: 0.3,
		echo: 0.4,
	},
	deepBlip: { ...BLIP, level: 0.8, pan: 0.5 },
	dubChord: {
		...STAB,
		level: 0.4,
		decayS: 0.5,
		releaseS: 0.25,
		cutoffHz: 420,
		sweepS: 29,
		sweepOct: 1.4,
		reverb: 0.7,
		echo: 1,
	},
	dubReed: { ...REED, level: 0.95, pan: -0.5 },
	dubBell: {
		...BLIP,
		level: 0.6,
		ratio: 3.5,
		decayS: 1.4,
		pan: 0.45,
		reverb: 0.7,
	},
	acidLead: { ...SQUELCH, level: 1 },
	acidReply: { ...SQUELCH, level: 0.8, cutoffHz: 700, sweepS: 23, pan: 0.5 },
	acidGlint: { ...BLIP, level: 1, decayS: 0.9, pan: -0.5 },
	minPluck: { ...PLUCK, level: 1, decayS: 0.9 },
	minWood: {
		...BLIP,
		level: 1,
		ratio: 1.41,
		index: 1.2,
		decayS: 0.12,
		pan: 0.45,
	},
	minTick: { ...PLUCK, level: 1, decayS: 1, pan: -0.6, echo: 0.6 },
	hypLow: { ...low, sweepS: 31, sweepOct: 2 },
	hypHigh: { ...mid, pan: 0.45 },
	hypStab: { ...STAB, level: 0.4, pan: -0.4 },
	detLeft: { ...mid, level: 0.45, pan: -0.55 },
	detStab: { ...STAB, level: 0.4, cutoffHz: 750 },
	detRight: { ...high, level: 0.42, pan: 0.6 },
	indGrind: {
		...low,
		level: 0.5,
		drive: 1,
		resonance: 0.65,
		cutoffHz: 210,
		reverb: 0.08,
	},
	indMetal: {
		...BLIP,
		level: 1,
		ratio: 1.414,
		index: 5,
		indexDecayS: 0.07,
		feedback: 0.6,
		decayS: 0.16,
		pan: 0.45,
	},
	indBurst: {
		voice: "noise",
		level: 1,
		attackS: 0.001,
		decayS: 0.07,
		sustain: 0,
		releaseS: 0.04,
		resonance: 0.55,
		pan: -0.5,
		reverb: 0.4,
		echo: 0.5,
	},
};

/** A phrase as the lines hear it: how hot it is at each end, how many lines
 *  play, and whether it is a breakdown. */
export interface Heat {
	readonly from: number;
	readonly to: number;
	readonly lines: number;
	readonly breakdown: boolean;
}

/** What a style's lines are played over: its phrases of `phraseBars`, the
 *  root's pitch and the voicing over it in each bar, and the system's own acid
 *  and blip patterns. */
export interface TechnoScene {
	readonly style: TechnoLineStyle;
	readonly bars: number;
	readonly phraseBars: number;
	readonly heat: readonly Heat[];
	readonly root: (bar: number) => number;
	readonly voicing: readonly number[];
	readonly own: Readonly<Record<"acid" | "blip", Line["notes"]>>;
}

/** The heat of a bar, `0`..`1`. */
export function heatOf(scene: TechnoScene, bar: number): number {
	const { from, to } = scene.heat[Math.floor(bar / scene.phraseBars)];
	return from + ((to - from) * (bar % scene.phraseBars)) / scene.phraseBars;
}

const onFloor = (pitch: number, floor: number) =>
	floor + ((((pitch - floor) % 12) + 12) % 12);

/** Write a style's lines through `strike`. New cycles are drawn after every
 *  breakdown, so what comes back at the drop is not what left. */
export function technoLines(
	strike: Strike,
	scene: TechnoScene,
	rand: () => number,
) {
	const { bars, phraseBars, heat, root, voicing, own } = scene;
	const specs = TECHNO_LINES[scene.style];
	const fixedFirst = [...specs].sort(
		(a, b) => Number(!a.source) - Number(!b.source),
	);
	const draw = () =>
		drawLines(
			rand,
			fixedFirst.map((s) => (s.source ? [own[s.source]] : s.pools)),
		);
	let lines = draw();
	for (let bar = 0; bar < bars; bar++) {
		const p = Math.floor(bar / phraseBars);
		if (bar % phraseBars === 0 && heat[p - 1]?.breakdown) lines = draw();
		const playing = heat[p].breakdown
			? specs.filter((s) => !s.rests)
			: specs.slice(0, heat[p].lines);
		const ratchet = drawRatchet(rand, bar, phraseBars);
		const able = playing.filter((s) => s.ratchets);
		const struck = able[Math.floor(rand() * able.length)];
		const now = root(bar);
		for (const spec of playing) {
			const base = onFloor(now, spec.floor);
			const chord = voicing.map((v) => base + v);
			const ladder = ladderOf([now, now + 7, ...chord], base);
			const place = (n: number) => ladder[Math.min(ladder.length - 1, n)];
			const bend: Strike = spec.chord
				? (part, beat, dur, pitch, vel) => {
						for (const c of chord)
							strike(part, beat, dur, c + (pitch - base), vel);
					}
				: strike;
			const chordStep = (n: number) => base + 12 * n;
			const melody = spec.source ? (n: number) => base + n : place;
			playBar(bend, {
				part: spec.part,
				line: lines[fixedFirst.indexOf(spec)],
				bar,
				step: spec.step,
				pitch: spec.chord ? chordStep : melody,
				loud: 0.55 + 0.45 * heatOf(scene, bar),
				ratchet: spec === struck ? ratchet : null,
			});
		}
	}
}
