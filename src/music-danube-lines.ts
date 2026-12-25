import type { NoteEvent } from "./music-score";

/** `hits` quick strikes on one note over the last `span` beats of a bar. */
export interface Fill {
	readonly span: number;
	readonly hits: number;
}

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
		const fill = o.fill?.(bar) ?? null;
		const from = beatsPerBar - (fill?.span ?? 0);
		if (fill && beat > from - EDGE) {
			if (struck.has(bar)) continue;
			struck.add(bar);
			const each = fill.span / fill.hits;
			for (let h = 0; h < fill.hits; h++)
				out.push({
					part,
					bar,
					beat: from + h * each,
					dur: each * 0.6,
					pitch: o.pitch(bar, held),
					vel: loud * (0.5 + (0.5 * h) / Math.max(1, fill.hits - 1)),
				});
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

/** A fill in the last bar of every `phrase` bars. */
export const phraseFill =
	(phrase: number, fill: Fill) =>
	(bar: number): Fill | null =>
		bar % phrase === phrase - 1 ? fill : null;
