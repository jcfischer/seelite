import type { NoteEvent } from "./music-score";

/** The pitch class of `p`, 0 to 11. */
export const pitchClass = (p: number) => ((p % 12) + 12) % 12;

/** The lowest pitch of class `pc` at or above `floor`. */
export const atOrAbove = (pc: number, floor: number) =>
	floor + pitchClass(pc - floor);

function shapes(pcs: readonly number[], count: number, lo: number): number[][] {
	const set = [...new Set(pcs.map(pitchClass))];
	const out: number[][] = [];
	for (const first of set) {
		const v: number[] = [];
		let p = atOrAbove(first, lo);
		while (v.length < count) {
			if (set.includes(p % 12)) v.push(p);
			p++;
		}
		out.push(v);
		if (count > 3) {
			const dropped = [...v];
			dropped[count - 2] -= 12;
			out.push(dropped.sort((a, b) => a - b));
		}
	}
	return out;
}

/** The voicing of `pcs` that moves the hand least from `prev`, its lowest
 *  note near `lo`; from an empty hand, the first closed one. */
export function lead(
	prev: readonly number[],
	pcs: readonly number[],
	count: number,
	lo: number,
): number[] {
	// Stryker disable next-line ArrayDeclaration: the first voicing always replaces it
	let best: number[] = [];
	let least = Number.POSITIVE_INFINITY;
	for (const at of [lo - 5, lo, lo + 5])
		for (const v of shapes(pcs, count, at)) {
			const moved = v.reduce((s, p, i) => s + Math.abs(p - (prev[i] ?? p)), 0);
			const strayed = Math.abs(v[0] - lo) * 0.6;
			const semitones = v.filter((p, i) => p - v[i - 1] === 1).length;
			const cost = moved + strayed + semitones * 3;
			if (cost < least) {
				least = cost;
				best = v;
			}
		}
	return best;
}

/** The notes of `pcs` from `lo` up, `count` of them. */
export function ladder(
	pcs: readonly number[],
	lo: number,
	count: number,
): number[] {
	const set = new Set(pcs.map(pitchClass));
	const out: number[] = [];
	for (let p = lo; out.length < count; p++) if (set.has(p % 12)) out.push(p);
	return out;
}

/** The sustain pedal over a whole section: a note of `parts` rings until the
 *  pedal lifts (`lifts`, in beats), until its key is struck again, or for
 *  `most` beats, whichever is first. A note already longer keeps its length
 *  unless its key is struck again. */
export function sustain(
	events: readonly NoteEvent[],
	parts: ReadonlySet<string>,
	beatsPerBar: number,
	lifts: (beat: number) => number,
	most: number,
): NoteEvent[] {
	const at = (e: NoteEvent) => e.bar * beatsPerBar + e.beat;
	const next = new Map<string, number>();
	return [...events]
		.sort((a, b) => at(b) - at(a))
		.map((e) => {
			if (!parts.has(e.part)) return e;
			const key = `${e.part}/${e.pitch}`;
			const start = at(e);
			const again = next.get(key) ?? Number.POSITIVE_INFINITY;
			next.set(key, start);
			const held = Math.max(e.dur, Math.min(lifts(start) - start, most));
			return { ...e, dur: Math.max(0.05, Math.min(held, again - start)) };
		})
		.reverse();
}

/** A player rather than a grid: writes through `write`, each note a little
 *  late and a little louder or softer; a chord is rolled from its lowest
 *  note. */
export function touch(
	write: (
		part: string,
		beat: number,
		dur: number,
		pitch: number,
		vel: number,
	) => void,
	rand: () => number,
	loose: number,
) {
	const note = (
		part: string,
		beat: number,
		dur: number,
		pitch: number,
		vel: number,
	) =>
		write(
			part,
			beat + rand() * loose,
			dur,
			pitch,
			Math.max(0.04, Math.min(1, vel * (0.93 + 0.14 * rand()))),
		);
	const chord = (
		part: string,
		beat: number,
		dur: number,
		pitches: readonly number[],
		vel: number,
	) =>
		pitches.forEach((p, i) => {
			note(
				part,
				beat + i * loose * 0.8,
				dur,
				p,
				vel * (i === pitches.length - 1 ? 1 : 0.8),
			);
		});
	return { note, chord };
}
