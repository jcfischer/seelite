/**
 * Interlocking sequences, the Berlin school's way with a step sequencer: the
 * notes, the accents and the gate lengths of one line each run on a cycle of
 * their own, so an accent lands on another note every time round, and three
 * lines of different lengths do not meet again within a movement.
 *
 * An accent is loud and, through `PartSpec.open`, bright. A line's steps are
 * counted from the first bar of the piece, each `step` beats long, so lines on
 * different clocks drift against each other too. Now and then a moment is
 * struck as a **ratchet**, three or four quick hits on one note (two sound
 * like a glitch, the principal, 2026-12-25), most often into a phrase's end.
 *
 * A line's `notes` are numbers its player turns into pitches, a `null` a rest;
 * its `accents` run `0`..`1`, and its `gates` are the shares of a step a note
 * is held.
 */
export interface Line {
	readonly notes: readonly (number | null)[];
	readonly accents: readonly number[];
	readonly gates: readonly number[];
}

const ACCENTS: readonly (readonly number[])[] = [
	[1, 0.2, 0.5],
	[1, 0.1, 0.4, 0.2, 0.8],
	[1, 0.15, 0.45, 0, 0.75, 0.1, 0.3],
	[1, 0, 0.3, 0.7, 0.1, 0.2, 0.85, 0, 0.4, 0.1, 0.6],
];

const GATES: readonly (readonly number[])[] = [
	[0.9, 0.4, 0.6],
	[0.8, 0.45],
	[0.6, 1.2],
	[0.5, 0.9, 0.4, 0.4, 1.1],
];

/** Accents that stand still, on the beat: they give the ear its pulse before
 *  the drifting ones take over. */
export const STEADY: readonly number[] = [1, 0.1, 0.35, 0.1];

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

const drawFrom = <T>(rand: () => number, list: readonly T[]): T =>
	list[Math.floor(rand() * list.length) % list.length];

/** A line for each of `pools`, whose cycles share no length: no two have as
 *  many notes or as many accents, and a line's accents never divide its
 *  notes. */
export function drawLines(
	rand: () => number,
	pools: readonly (readonly Line["notes"][])[],
): Line[] {
	const lengths = new Set<number>();
	const beats = new Set<number>();
	return pools.map((pool) => {
		const notes = drawFrom(
			rand,
			pool.filter((n) => !lengths.has(n.length)),
		);
		lengths.add(notes.length);
		const accents = drawFrom(
			rand,
			ACCENTS.filter(
				(a) => !beats.has(a.length) && gcd(a.length, notes.length) === 1,
			),
		);
		beats.add(accents.length);
		return { notes, accents, gates: drawFrom(rand, GATES) };
	});
}

/** `hits` quick strikes over `span` beats from beat `at` of a bar, `rising`
 *  into what follows or falling away. */
export interface Ratchet {
	readonly at: number;
	readonly span: number;
	readonly hits: number;
	readonly rising: boolean;
}

const RATCHETS = [
	[0.25, 3],
	[0.5, 3],
	[0.5, 4],
] as const;
const RATCHET_BEATS = [1.5, 2.5, 3.5] as const;

/** Whether a bar has a ratchet, and where: likely into the end of a phrase,
 *  sometimes at the end of a half, rarely elsewhere. */
export function drawRatchet(
	rand: () => number,
	bar: number,
	phraseBars: number,
): Ratchet | null {
	const last = bar % phraseBars === phraseBars - 1;
	const within = bar % 4 === 3 ? 0.45 : 0.08;
	const hit = rand();
	const [span, hits] = drawFrom(rand, RATCHETS);
	const at = last ? 4 - span : drawFrom(rand, RATCHET_BEATS);
	const chance = last ? 0.85 : within;
	// Stryker disable next-line EqualityOperator: a draw never lands on the chance exactly
	return hit < chance ? { at, span, hits, rising: last } : null;
}

export type Strike = (
	part: string,
	beat: number,
	dur: number,
	pitch: number,
	vel: number,
) => void;

/** One bar of one line: `step` beats a step, `loud` a share of full, `pitch`
 *  what its notes sound as in this bar. Its ratchet, if it has one, replaces
 *  the steps under it. */
export interface BarOf {
	readonly part: string;
	readonly line: Line;
	readonly bar: number;
	readonly step: number;
	readonly pitch: (note: number) => number;
	readonly loud: number;
	readonly ratchet: Ratchet | null;
}

const EDGE = 1e-6;

/** Write one bar of one line through `strike`. */
export function playBar(
	strike: Strike,
	{ part, line, bar, step, pitch, loud, ratchet }: BarOf,
) {
	const { notes, accents, gates } = line;
	const start = bar * 4;
	const from = ratchet ? start + ratchet.at : 0;
	const to = ratchet ? from + ratchet.span : 0;
	for (
		let g = Math.ceil(start / step - EDGE);
		// Stryker disable next-line EqualityOperator: no step lands a millionth of a beat before the bar line
		g * step < start + 4 - EDGE;
		g++
	) {
		const beat = g * step;
		// Stryker disable next-line EqualityOperator: no step lands a millionth of a beat before a ratchet's edge
		if (beat > from - EDGE && beat < to - EDGE) continue;
		const n = notes[g % notes.length];
		if (n === null) continue;
		strike(
			part,
			beat,
			step * gates[g % gates.length],
			pitch(n),
			loud * (0.3 + 0.7 * accents[g % accents.length]),
		);
	}
	if (!ratchet) return;
	const at = Math.floor(from / step + EDGE);
	const noteAt = (g: number) =>
		notes[((g % notes.length) + notes.length) % notes.length];
	let k = at;
	while (noteAt(k) === null) k--;
	const held = noteAt(k) as number;
	const each = ratchet.span / ratchet.hits;
	for (let h = 0; h < ratchet.hits; h++) {
		const t = h / (ratchet.hits - 1);
		const grow = ratchet.rising ? 0.5 + 0.55 * t : 1 - 0.5 * t;
		strike(part, from + h * each, each * 0.6, pitch(held), loud * grow);
	}
}
