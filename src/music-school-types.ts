import type { Line } from "./music-interlock";
import type { PartSpec } from "./music-score";

/**
 * What each of calm's sequence types is: its lines, their clocks, registers
 * and sounds, and the bass and beat under them. Every type is played by the
 * same rules (`music-interlock.ts`, `music-school-arrange.ts`); what differs
 * is here.
 *
 * - **mirage** — slow and weightless: a fat, round line in quarters, electric
 *   piano every beat and a half, bells every three quarters. No beat.
 * - **breathing** — two resonant ladders whose filters open and close at
 *   their own periods, one in eighths and one in dotted eighths, over a
 *   heartbeat.
 * - **canopy** — a high line in eighths against plucked triplets, three
 *   over two, with glints above it. A light beat.
 * - **modal** — three lines on root, fourth and fifth alone, so the choir can
 *   turn from major to minor over them.
 * - **mantra** — four notes that never change, while the accents walk round
 *   them; a fast run below and a plucked answer across the bar.
 * - **drive** — the full machine: three sixteenth lines, rolling bass, kick.
 */
export type CalmType =
	| "mirage"
	| "breathing"
	| "canopy"
	| "modal"
	| "mantra"
	| "drive";

export type Bass = "hold" | "pulse" | "roll";
export type Beat = "none" | "heart" | "soft" | "full";

/**
 * One line of a type. `step` is its clock in beats, and `floor` the lowest
 * pitch its ladder of chord tones may start on, or for a `melody` its
 * register. A `melody` plays the type's own pattern as degrees over the chord,
 * drawn by the system; any other line draws from `pools`. `rests` leaves in a
 * rest phrase, and `ratchets` may be struck as one.
 */
export interface LineSpec {
	readonly part: string;
	readonly step: number;
	readonly floor: number;
	readonly pools: readonly Line["notes"][];
	readonly melody?: boolean;
	readonly rests?: boolean;
	readonly ratchets?: boolean;
}

/** One type: its lines in the order they enter. `fixed` keeps its melody on
 *  the tonic and unchanged; `bare` keeps thirds out of its ladders. */
export interface Character {
	readonly lines: readonly LineSpec[];
	readonly bass: Bass;
	readonly beat: Beat;
	readonly fixed?: boolean;
	readonly bare?: boolean;
}

const LOW_RUNS: readonly Line["notes"][] = [
	[0, 2, 3, 1, 4, 3, 2, 5],
	[0, 0, 3, 2, 4, 1, 3, 5],
	[0, 3, 1, 4, 2, 5, 3, 1],
	[0, 3, 2, 4, 0, 5, 3],
	[0, 1, 3, 0, 4, 2, 5, 3, 1],
];

const MID_RUNS: readonly Line["notes"][] = [
	[0, null, 3, 1, null, 4, 2],
	[2, 0, null, 3, 1],
	[0, 3, null, 1, 4, null, 2, 5, null],
	[null, 2, 4, null, 1, 3, 0, null, 4, 2, null],
];

const HIGH_RUNS: readonly Line["notes"][] = [
	[2, null, null, 4, 1, null, 3, null, 0, null, 5],
	[4, null, null, 2, null, 1, 3, null, null],
	[0, null, null, 3, null, 5, null],
	[1, null, 4, null, null, 2, null, null, 5, null, 0, null, 3],
];

const SPARSE: readonly Line["notes"][] = [
	[0, null, 3, null, null, 2, null, 4],
	[2, null, null, 4, 1, null, 3, null, 0, null, 5],
	[4, null, 2, null, null, 1, null, 3, null],
	[1, null, 4, null, null, 2, null, null, 5, null, 0, null, 3],
];

const SLOW: readonly Line["notes"][] = [
	[0, 2, null, 4, 1],
	[3, null, 1, 4, null, 2, 0],
	[2, 4, 1, null, 3, 0, null, 5, null],
	[4, 2, null, 0, 3, null, 1, null, 5, 2, null],
];

const TRIPLETS: readonly Line["notes"][] = [
	[0, 2, 4, 3, 1],
	[0, 3, 1, 4, 2, 5, 3],
	[4, 2, 0, 3, 1, 5, 2, 4, 1],
	[0, 1, 2, 4, 3, 2, 5, 4, 3, 1, 2],
];

/** Every type, by name. */
export const CHARACTERS: Readonly<Record<CalmType, Character>> = {
	mirage: {
		lines: [
			{ part: "mirageLead", step: 1, floor: 48, pools: [], melody: true },
			{ part: "mirageKeys", step: 1.5, floor: 60, pools: SLOW },
			{ part: "mirageBell", step: 0.75, floor: 79, pools: SPARSE },
		],
		bass: "hold",
		beat: "none",
	},
	breathing: {
		lines: [
			{
				part: "breathLead",
				step: 0.5,
				floor: 48,
				pools: [],
				melody: true,
				ratchets: true,
			},
			{
				part: "breathLow",
				step: 0.75,
				floor: 40,
				pools: LOW_RUNS,
				rests: true,
			},
			{ part: "breathAir", step: 0.25, floor: 74, pools: SPARSE },
		],
		bass: "hold",
		beat: "heart",
	},
	canopy: {
		lines: [
			{
				part: "canopyLead",
				step: 0.5,
				floor: 72,
				pools: [],
				melody: true,
				ratchets: true,
			},
			{ part: "canopyPluck", step: 1 / 3, floor: 60, pools: TRIPLETS },
			{ part: "canopyGlint", step: 0.25, floor: 86, pools: SPARSE },
		],
		bass: "pulse",
		beat: "soft",
	},
	modal: {
		lines: [
			{
				part: "modalLead",
				step: 0.25,
				floor: 48,
				pools: [],
				melody: true,
				rests: true,
				ratchets: true,
			},
			{
				part: "modalReed",
				step: 0.25,
				floor: 60,
				pools: MID_RUNS,
				ratchets: true,
			},
			{ part: "modalHigh", step: 0.5, floor: 72, pools: SLOW },
		],
		bass: "roll",
		beat: "soft",
		bare: true,
	},
	mantra: {
		lines: [
			{ part: "mantraLead", step: 0.5, floor: 72, pools: [], melody: true },
			{
				part: "mantraRun",
				step: 0.25,
				floor: 48,
				pools: TRIPLETS,
				rests: true,
				ratchets: true,
			},
			{ part: "mantraPluck", step: 0.75, floor: 64, pools: SLOW },
		],
		bass: "pulse",
		beat: "soft",
		fixed: true,
	},
	drive: {
		lines: [
			{
				part: "low",
				step: 0.25,
				floor: 36,
				pools: LOW_RUNS,
				rests: true,
				ratchets: true,
			},
			{
				part: "mid",
				step: 0.25,
				floor: 60,
				pools: MID_RUNS,
				ratchets: true,
			},
			{ part: "high", step: 0.25, floor: 72, pools: HIGH_RUNS },
		],
		bass: "roll",
		beat: "full",
	},
};

const LOW: PartSpec = {
	voice: "moog",
	level: 0.77,
	unison: 3,
	detune: 0.07,
	drift: 0.3,
	spread: 0.6,
	attackS: 0.005,
	decayS: 0.45,
	sustain: 0.25,
	releaseS: 0.09,
	cutoffHz: 170,
	open: 2.7,
	envAmount: 2.6,
	envDecayS: 0.24,
	resonance: 0.55,
	drive: 0.35,
	sweepS: 47,
	sweepOct: 1.3,
	lowCutHz: 110,
	duck: 0.1,
	reverb: 0.14,
	echo: 0.25,
};

const MID: PartSpec = {
	voice: "analog",
	level: 0.72,
	unison: 2,
	detune: 0.09,
	spread: 0.8,
	attackS: 0.004,
	decayS: 0.35,
	sustain: 0.12,
	releaseS: 0.09,
	cutoffHz: 420,
	open: 2.21,
	envAmount: 2.2,
	envDecayS: 0.16,
	resonance: 0.45,
	drive: 0.35,
	sweepS: 37,
	sweepOct: 1.4,
	lowCutHz: 180,
	duck: 0.1,
	pan: -0.6,
	reverb: 0.24,
	echo: 0.4,
};

const HIGH: PartSpec = {
	voice: "analog",
	level: 0.6,
	unison: 2,
	detune: 0.09,
	spread: 0.8,
	attackS: 0.004,
	decayS: 0.35,
	sustain: 0.12,
	releaseS: 0.09,
	cutoffHz: 700,
	open: 2.08,
	envAmount: 2.2,
	envDecayS: 0.16,
	resonance: 0.45,
	drive: 0.35,
	sweepS: 29,
	sweepOct: 1.4,
	lowCutHz: 350,
	duck: 0.1,
	pan: 0.6,
	reverb: 0.24,
	echo: 0.4,
};

/** Each line's sound. The drive's three are version E's, scored 7.5 by the
 *  principal (2026-12-25); the others are set to sit as far forward. */
export const TYPE_PARTS: Readonly<Record<string, PartSpec>> = {
	low: LOW,
	mid: MID,
	high: HIGH,
	mirageLead: {
		...LOW,
		level: 0.5,
		index: 0.5,
		attackS: 0.03,
		decayS: 2.4,
		sustain: 0.4,
		releaseS: 0.8,
		cutoffHz: 320,
		open: 2.2,
		envAmount: 1.6,
		envDecayS: 0.9,
		resonance: 0.3,
		drive: 0.5,
		pan: -0.1,
		reverb: 0.4,
		echo: 0.6,
	},
	mirageKeys: {
		voice: "epiano",
		level: 0.6,
		index: 2.6,
		lowCutHz: 160,
		pan: -0.35,
		duck: 0.1,
		reverb: 0.5,
		echo: 0.6,
	},
	mirageBell: {
		voice: "fm",
		level: 0.55,
		ratio: 3.5,
		index: 2,
		indexDecayS: 0.5,
		detune: 0.06,
		attackS: 0.002,
		decayS: 2,
		sustain: 0,
		releaseS: 1,
		lowCutHz: 500,
		pan: 0.4,
		reverb: 0.7,
		echo: 0.7,
	},
	breathLead: {
		...LOW,
		level: 0.55,
		attackS: 0.01,
		decayS: 0.9,
		sustain: 0.5,
		releaseS: 0.2,
		cutoffHz: 260,
		open: 1.6,
		envAmount: 1.2,
		envDecayS: 0.5,
		resonance: 0.8,
		sweepS: 17,
		sweepOct: 3,
		pan: -0.35,
		reverb: 0.3,
		echo: 0.5,
	},
	breathLow: {
		...LOW,
		level: 0.6,
		attackS: 0.02,
		decayS: 1.2,
		sustain: 0.5,
		releaseS: 0.25,
		cutoffHz: 200,
		open: 1.4,
		envAmount: 1,
		envDecayS: 0.7,
		resonance: 0.72,
		sweepS: 23,
		sweepOct: 3,
		pan: 0.35,
		reverb: 0.3,
		echo: 0.4,
	},
	breathAir: {
		voice: "pulse",
		level: 0.85,
		width: 0.3,
		pwmHz: 0.4,
		pwmDepth: 0.18,
		attackS: 0.004,
		decayS: 0.3,
		sustain: 0.1,
		releaseS: 0.12,
		cutoffHz: 3200,
		lowCutHz: 400,
		pan: 0.1,
		duck: 0.1,
		reverb: 0.45,
		echo: 0.6,
	},
	canopyLead: {
		...HIGH,
		level: 0.42,
		decayS: 0.7,
		sustain: 0.2,
		releaseS: 0.18,
		cutoffHz: 900,
		open: 2,
		resonance: 0.25,
		pan: 0.2,
		reverb: 0.35,
		echo: 0.5,
	},
	canopyPluck: {
		voice: "pluck",
		level: 1,
		decayS: 1.2,
		releaseS: 0.2,
		cutoffHz: 6000,
		lowCutHz: 200,
		pan: -0.5,
		duck: 0.1,
		reverb: 0.35,
		echo: 0.35,
	},
	canopyGlint: {
		voice: "keys",
		level: 0.4,
		decayS: 1.2,
		releaseS: 0.4,
		lowCutHz: 600,
		pan: 0.55,
		reverb: 0.65,
		echo: 0.6,
	},
	modalLead: {
		...LOW,
		level: 0.85,
		cutoffHz: 230,
		open: 2.6,
		resonance: 0.62,
		decayS: 0.35,
		pan: -0.15,
	},
	modalReed: {
		voice: "pulse",
		level: 1,
		width: 0.3,
		pwmHz: 0.23,
		pwmDepth: 0.1,
		attackS: 0.003,
		decayS: 0.25,
		sustain: 0.1,
		releaseS: 0.08,
		cutoffHz: 4200,
		drive: 0.2,
		lowCutHz: 200,
		pan: 0.5,
		duck: 0.1,
		reverb: 0.3,
		echo: 0.45,
	},
	modalHigh: {
		...HIGH,
		level: 0.45,
		decayS: 0.8,
		sustain: 0.2,
		pan: -0.55,
		echo: 0.55,
	},
	mantraLead: {
		...MID,
		level: 0.45,
		cutoffHz: 800,
		open: 2.6,
		decayS: 0.6,
		sustain: 0.15,
		pan: 0.15,
		reverb: 0.35,
		echo: 0.5,
	},
	mantraRun: { ...LOW, cutoffHz: 220, decayS: 0.3, sustain: 0.1, pan: -0.45 },
	mantraPluck: {
		voice: "pluck",
		level: 1,
		decayS: 1.6,
		releaseS: 0.3,
		cutoffHz: 7000,
		lowCutHz: 220,
		pan: 0.55,
		duck: 0.1,
		reverb: 0.45,
		echo: 0.55,
	},
};
