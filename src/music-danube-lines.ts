import type { NoteEvent } from "./music-score";

/** `hits` quick strikes on one note over the last `span` beats of a bar. */
export interface Fill {
	readonly span: number;
	readonly hits: number;
}

/** A fill's strikes: spaced evenly to the bar line, rising to `vel` from
 *  `soft` of it. */
export const strikes = (
	o: Fill & {
		readonly part: string;
		readonly bar: number;
		readonly beatsPerBar: number;
		readonly pitch: number;
		readonly vel: number;
		readonly soft: number;
	},
): NoteEvent[] =>
	Array.from({ length: o.hits }, (_, h) => ({
		part: o.part,
		bar: o.bar,
		beat: o.beatsPerBar - o.span + (h * o.span) / o.hits,
		dur: (o.span / o.hits) * 0.6,
		pitch: o.pitch,
		vel: o.vel * (o.soft + ((1 - o.soft) * h) / Math.max(1, o.hits - 1)),
	}));

/** One line over a section. Steps count from the section's first beat, each
 *  `step` beats long; a `null` note is a rest. `pitch` turns a note into what
 *  it sounds as in a bar, and `vel` is the bar's loudness, `0` for silent.
 *  `fill`, where it answers, replaces the steps under it. */
export interface WeaveSpec {
	readonly part: string;
	readonly beatsPerBar: number;
	readonly bars: number;
	readonly step: number;
	readonly notes: readonly (number | null)[];
	readonly accents: readonly number[];
	readonly gates: readonly number[];
	readonly pitch: (bar: number, note: number) => number;
	readonly vel: (bar: number) => number;
	readonly fill?: (bar: number) => Fill | null;
}

const EDGE = 1e-6;

const stepsInto = (fill: Fill, beat: number, o: WeaveSpec) =>
	Math.round((beat - (o.beatsPerBar - fill.span)) / o.step);

/** Write a line's events, its bars counted from 0. The notes, the accents and
 *  the gate lengths each run on a cycle of their own, so an accent lands on
 *  another note every time round: `music-interlock.ts`'s way, in any metre.
 *  It is outside `music-danube-variants/` because the loader takes every
 *  module in that folder for a version. */
export function weave(o: WeaveSpec): NoteEvent[] {
	const { part, beatsPerBar, notes, accents, gates, step } = o;
	const out: NoteEvent[] = [];
	const total = Math.round((o.bars * beatsPerBar) / step);
	let held = notes.find((n) => n !== null) ?? 0;
	const struck = new Set<number>();
	for (let g = 0; g < total; g++) {
		const t = g * step;
		const bar = Math.floor(t / beatsPerBar + EDGE);
		const beat = Math.max(0, t - bar * beatsPerBar);
		const loud = o.vel(bar);
		if (loud <= 0) continue;
		const fill = o.fill?.(bar);
		if (fill && stepsInto(fill, beat, o) >= 0) {
			if (struck.has(bar)) continue;
			struck.add(bar);
			out.push(
				...strikes({
					...fill,
					part,
					bar,
					beatsPerBar,
					pitch: o.pitch(bar, held),
					vel: loud,
					soft: 0.5,
				}),
			);
			continue;
		}
		const n = notes[g % notes.length];
		if (n === null) continue;
		held = n;
		out.push({
			part,
			bar,
			beat,
			dur: step * gates[g % gates.length],
			pitch: o.pitch(bar, n),
			vel: loud * (0.4 + 0.6 * accents[g % accents.length]),
		});
	}
	return out;
}

/** `events` without `part`'s strikes on `beats`, counted in 4/4 from the
 *  section's start. */
export const without = (
	events: readonly NoteEvent[],
	part: string,
	beats: readonly number[],
): NoteEvent[] =>
	events.filter((e) => e.part !== part || !beats.includes(e.bar * 4 + e.beat));

/** A fill in the last bar of every `phrase` bars. */
export const phraseFill =
	(phrase: number, fill: Fill) =>
	(bar: number): Fill | null =>
		bar % phrase === phrase - 1 ? fill : null;
