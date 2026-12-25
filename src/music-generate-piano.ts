import {
	FLIGHT_LEVELS,
	LEVEL_MODE,
	type ModeName,
	type MusicLevel,
	musicTheme,
	pickOf,
	STATION_ROLES,
} from "./music-generate";
import { PIANO_PARTS } from "./music-piano-parts";
import { PIANO_WRITERS, type PianoStyle } from "./music-piano-styles";
import { calmArc, PHRASE_BARS } from "./music-school-arrange";
import type { NoteEvent, PartSpec, Song, SongSpace } from "./music-score";
import { mix, seededRand } from "./rng";
import type { StationType } from "./station";

export type { PianoStyle } from "./music-piano-styles";

/** What a style fixes: its tempo range, the modes its calm draws from, its
 *  meters and its room. */
export interface PianoStyleSpec {
	readonly bpm: readonly [number, number];
	readonly modes: readonly ModeName[];
	readonly beats: readonly number[];
	readonly space: SongSpace;
}

/** A piano bed: each system draws a style, each variant another one. Ritual
 *  is after Nik Bärtsch's Ronin, felt after Nils Frahm, island after Ólafur
 *  Arnalds, river after Hania Rani; every note is generated and none is theirs. */
export const PIANO_STYLES: Readonly<Record<PianoStyle, PianoStyleSpec>> = {
	ritual: {
		bpm: [100, 114],
		modes: ["dorian", "aeolian"],
		beats: [4, 4, 5, 3],
		space: { reverbS: 2, echoBeats: 0.75, echoFeedback: 0.3 },
	},
	felt: {
		bpm: [66, 76],
		modes: ["aeolian", "dorian"],
		beats: [4],
		space: { reverbS: 4.5, echoBeats: 1, echoFeedback: 0.4 },
	},
	island: {
		bpm: [64, 74],
		modes: ["aeolian"],
		beats: [4, 4, 3],
		space: { reverbS: 5.5, echoBeats: 0.75, echoFeedback: 0.4 },
	},
	river: {
		bpm: [112, 126],
		modes: ["dorian", "aeolian"],
		beats: [3, 4, 5],
		space: { reverbS: 4, echoBeats: 0.75, echoFeedback: 0.35 },
	},
};
export const PIANO_STYLE_NAMES = Object.keys(PIANO_STYLES) as PianoStyle[];

/** Calm is at least this long at the cruise lift, so the director's refresh
 *  comes in before it loops. */
export const PIANO_CALM_S = 196;
/** Each level's tempo as a multiple of calm's. */
export const PIANO_LEVEL_TEMPO: Readonly<Record<MusicLevel, number>> = {
	calm: 1,
	wary: 1.04,
	threat: 1.12,
	combat: 1.22,
};

const PIANO_TAG = 0x7069616e;
const DANGER_BARS = 32;
const STATION_BARS = 48;
const HEAT: Readonly<Record<MusicLevel, number>> = {
	calm: 0,
	wary: 0.5,
	threat: 0.72,
	combat: 0.86,
};
const STATION_HEAT: Readonly<Record<StationType, number>> = {
	trade: 0.5,
	refinery: 0.42,
	shipyard: 0.58,
	outpost: 0.24,
};

/** How often each style plays (the principal, 2026-12-25). */
export const PIANO_SHARES: Readonly<Record<PianoStyle, number>> = {
	ritual: 0.1,
	felt: 0.3,
	island: 0.3,
	river: 0.3,
};
/** What a style weighs in the draw after another one, which leaves out the
 *  last. A style's share is in proportion to its weight times the sum of the
 *  others', so these keep `PIANO_SHARES`: 1 × 12 to 4 × 9 is 0.1 to 0.3. */
export const PIANO_FOLLOWS: Readonly<Record<PianoStyle, number>> = {
	ritual: 1,
	felt: 4,
	island: 4,
	river: 4,
};

function weighted(
	rand: () => number,
	styles: readonly PianoStyle[],
	weights: Readonly<Record<PianoStyle, number>>,
): PianoStyle {
	let at = rand() * styles.reduce((n, s) => n + weights[s], 0);
	for (const s of styles) {
		at -= weights[s];
		if (at < 0) return s;
	}
	return styles[styles.length - 1];
}

const streamOf = (systemSeed: number, variant: number, stream: number) =>
	seededRand(mix(mix(systemSeed >>> 0, PIANO_TAG + stream), variant));

/** The style of a system's variant: the seed's first by `PIANO_SHARES`, then
 *  each variant a style other than the one before it, so weighted that every
 *  variant keeps those shares. */
export function pianoStyle(systemSeed: number, variant: number): PianoStyle {
	let style = weighted(
		streamOf(systemSeed, 0, 0),
		PIANO_STYLE_NAMES,
		PIANO_SHARES,
	);
	for (let v = 1; v <= variant; v++) {
		const others = PIANO_STYLE_NAMES.filter((s) => s !== style);
		style = weighted(streamOf(systemSeed, v, 0), others, PIANO_FOLLOWS);
	}
	return style;
}

function drawTune(systemSeed: number, variant: number, forced?: PianoStyle) {
	const style = forced ?? pianoStyle(systemSeed, variant);
	const spec = PIANO_STYLES[style];
	const rand = streamOf(systemSeed, variant, 7);
	const [lo, hi] = spec.bpm;
	return {
		style,
		space: spec.space,
		tonic: musicTheme(systemSeed).tonic,
		bpm: lo + Math.floor(rand() * (hi - lo + 1)),
		mode: pickOf(rand, spec.modes),
		beats: pickOf(rand, spec.beats),
	};
}

/** Calm's length in bars: whole phrases, at least `PIANO_CALM_S`. */
export const pianoCalmBars = (bpm: number, beats: number) =>
	PHRASE_BARS *
	Math.ceil((PIANO_CALM_S * 1.06 * bpm) / 60 / beats / PHRASE_BARS);

const partsOf = (
	sections: readonly { readonly events: readonly NoteEvent[] }[],
): Record<string, PartSpec> => {
	const used = new Set(["arp"]);
	for (const s of sections) for (const e of s.events) used.add(e.part);
	return Object.fromEntries(
		Object.entries(PIANO_PARTS).filter(([name]) => used.has(name)),
	);
};

/** A system's piano flight bed for a variant: calm built in phrases, then
 *  wary, threat and combat, each driven harder. */
export function pianoFlightBed(
	systemSeed: number,
	variant: number,
	forced?: PianoStyle,
): Song {
	const tune = drawTune(systemSeed, variant, forced);
	const sections = FLIGHT_LEVELS.map((level, i) => {
		const rand = streamOf(systemSeed, variant, 11 + i);
		const calm = level === "calm";
		const bars = calm ? pianoCalmBars(tune.bpm, tune.beats) : DANGER_BARS;
		return {
			name: level,
			bars,
			events: PIANO_WRITERS[tune.style]({
				...tune,
				mode: calm ? tune.mode : LEVEL_MODE[level],
				bars,
				level,
				phrases: calm ? calmArc(rand, bars) : null,
				heat: HEAT[level],
				beat: true,
				cruise: calm || level === "wary",
				rand,
			}),
		};
	});
	let bar = 0;
	const tempo = sections.map((s, i) => {
		const bpm = Math.round(tune.bpm * PIANO_LEVEL_TEMPO[FLIGHT_LEVELS[i]]);
		const point = { bar, bpm };
		bar += s.bars;
		return point;
	});
	return {
		name: `piano ${tune.style} ${systemSeed >>> 0}/${variant}`,
		beatsPerBar: tune.beats,
		parts: partsOf(sections),
		sections,
		tempo,
		space: tune.space,
	};
}

/** A station's piano bed: the system's style a little slower and held at the
 *  role's heat, without the kit. */
export function pianoStationBed(
	systemSeed: number,
	role: StationType,
	variant: number,
	forced?: PianoStyle,
): Song {
	const tune = drawTune(systemSeed, variant, forced);
	const at = variant * STATION_ROLES.length + STATION_ROLES.indexOf(role);
	const sections = [
		{
			name: "bed",
			bars: STATION_BARS,
			events: PIANO_WRITERS[tune.style]({
				...tune,
				bars: STATION_BARS,
				level: "calm",
				phrases: null,
				heat: STATION_HEAT[role],
				beat: false,
				cruise: false,
				rand: streamOf(systemSeed, at, 21),
			}),
		},
	];
	return {
		name: `piano station ${role} ${tune.style} ${systemSeed >>> 0}/${variant}`,
		beatsPerBar: tune.beats,
		parts: partsOf(sections),
		sections,
		tempo: [{ bar: 0, bpm: Math.round(tune.bpm * 0.94) }],
		loop: { from: "bed", to: "bed" },
		space: tune.space,
	};
}
