import {
	MODES,
	type ModeName,
	type MusicLevel,
	pickOf,
	writer,
} from "./music-generate";
import { atOrAbove, ladder, lead, sustain, touch } from "./music-piano-hand";
import { PEDALLED } from "./music-piano-parts";
import { heatAt, type Phrase, PHRASE_BARS } from "./music-school-arrange";
import type { NoteEvent } from "./music-score";
import { euclid } from "./music-techno-patterns";

/** The four ways the piano is played: **ritual**, interlocking odd cycles on
 *  a dry kit, changed all at once; **felt**, a soft rolling piano over a
 *  sequence that opens; **island**, a slow melody, two pianos answering it
 *  and strings; **river**, two hands crossing in one fast light figure whose
 *  accents sing, the harmony moving one note at a time. */
export type PianoStyle = "ritual" | "felt" | "island" | "river";

/** One section to write. `heat` runs `0`..`1`; with `phrases` it follows
 *  them, without one it holds. */
export interface PianoScene {
	readonly tonic: number;
	readonly mode: ModeName;
	readonly beats: number;
	readonly bars: number;
	readonly level: MusicLevel;
	readonly phrases: readonly Phrase[] | null;
	readonly heat: number;
	readonly beat: boolean;
	readonly cruise: boolean;
	readonly rand: () => number;
}

const PROGRESSIONS: Readonly<
	Record<Exclude<PianoStyle, "ritual">, readonly (readonly number[])[]>
> = {
	river: [
		[0, 2, 5, 3],
		[0, 5, 3, 2],
		[0, 4, 2, 6],
		[5, 0, 2, 4],
	],
	felt: [
		[0, 5, 2, 6],
		[0, 2, 5, 3],
		[5, 3, 0, 4],
		[0, 3, 5, 5],
	],
	island: [
		[0, 5, 2, 6],
		[5, 6, 0, 2],
		[0, 4, 5, 3],
		[0, 6, 5, 3],
		[3, 0, 6, 5],
	],
};

const tenseLevel = (l: MusicLevel) => l === "threat" || l === "combat";

function tools(s: PianoScene, loose: number) {
	const w = writer(s.beats);
	const mode = MODES[s.mode];
	const deg = (base: number, d: number) =>
		base + s.tonic + mode[((d % 7) + 7) % 7] + 12 * Math.floor(d / 7);
	const heat = (bar: number) => (s.phrases ? heatAt(s.phrases, bar) : s.heat);
	const pcsOf = (root: number, ...colour: readonly number[]) =>
		[0, 2, 4, ...colour].map((k) => deg(0, root + k) % 12);
	const low = (root: number, floor: number) => atOrAbove(deg(0, root), floor);
	return { w, deg, heat, pcsOf, low, ...touch(w.at, s.rand, loose) };
}

type Tools = ReturnType<typeof tools>;

const pedal = (s: PianoScene, t: Tools, span: number, most: number) =>
	sustain(
		t.w.events,
		PEDALLED,
		s.beats,
		(b) => (Math.floor(b / span) + 1) * span,
		most,
	);

const HAMMER = [1, 0.35, 0.45, 0.85, 0.35, 0.45, 0.9, 0.5];

function danger(s: PianoScene, t: Tools, rootAt: (bar: number) => number) {
	if (s.level === "calm") return;
	const full = s.level === "combat";
	const step = s.level === "wary" ? 0.5 : 0.25;
	for (let bar = 0; bar < s.bars; bar++) {
		const from = bar * s.beats;
		const low = t.low(rootAt(bar), 33);
		for (let k = 0; k * step < s.beats; k++) {
			const loud = HAMMER[k % HAMMER.length];
			// Stryker disable next-line EqualityOperator: no blow is 0.4
			if (s.level === "threat" && loud < 0.4) continue;
			t.note(
				"thud",
				from + k * step,
				0.2,
				// Stryker disable next-line EqualityOperator: no blow is 0.8
				low + (loud > 0.8 && k > 0 ? 12 : 0),
				loud * (full ? 0.82 : 0.72),
			);
		}
		for (let b = 0; b < s.beats; b++) {
			if (full || b % 2 === 0)
				t.w.at("kick", from + b, 0.5, 31, full ? 0.72 : 0.85);
			if (tenseLevel(s.level))
				t.note("tom", from + b + 0.75, 0.3, 45 - (b % 3) * 4, 0.55);
			if (full)
				for (const h of [0, 0.5]) t.note("ride", from + b + h, 0.3, 110, 0.6);
		}
		if (full && bar % 2 === 1)
			for (let k = 0; k < 4; k++)
				t.note("tom", from + s.beats - 1 + k / 4, 0.2, 48 - k * 3, 0.5 + k / 8);
	}
}

interface Cell {
	readonly length: number;
	readonly hits: readonly boolean[];
	readonly notes: readonly number[];
	readonly accent: number;
}

const HANDS = [
	[0, 1, 4, 2],
	[0, 4, 1, 6, 4],
	[2, 0, 4, 1],
	[0, 6, 4, 8],
	[4, 0, 1],
	[1, 4, 0, 6, 2],
] as const;

function cell(
	rand: () => number,
	lengths: readonly number[],
	fill: number,
	notes: readonly number[],
): Cell {
	const length = pickOf(rand, lengths);
	const k = Math.max(2, Math.round(length * fill));
	return {
		length,
		hits: euclid(k, length, Math.floor(rand() * length)),
		notes,
		accent: pickOf(rand, [3, 5, 7]),
	};
}

const KICKS = ["X-----x---X-----", "X--x------x-----", "X-----X--x------"];
const RIMS = ["----x--o----x---", "---x----x--o----", "----x-----o-x--o"];
const WALKS = [
	"r-----r--7----f-",
	"r--r------7-r---",
	"r-------f--7----",
	"r--7--r-----f--7",
];

const WALK_STEP: Readonly<Record<string, number>> = { r: 0, f: 4, "7": 6 };

function drawModule(rand: () => number) {
	const hand = pickOf(rand, HANDS);
	return {
		root: pickOf(rand, [0, 0, 0, 3, 5, 6]),
		right: cell(rand, [7, 9, 11], 0.55, hand),
		left: cell(rand, [5, 10, 13], 0.4, [0, 4, 0, 7]),
		muted: cell(rand, [3, 5, 8], 0.6, [0, 0, 4, 0]),
		high: cell(rand, [9, 13], 0.35, [4, 8, 7, 11]),
		kick: pickOf(rand, KICKS),
		rim: pickOf(rand, RIMS),
		walk: pickOf(rand, WALKS),
		hat: pickOf(rand, [3, 5, 7]),
	};
}
type Module = ReturnType<typeof drawModule>;

interface Sixteenth {
	readonly i: number;
	readonly g: number;
	readonly at: number;
	readonly h: number;
	readonly danced: boolean;
}

const place = (pattern: string, i: number) => pattern[i % pattern.length];

function ritualBass(t: Tools, m: Module, { i, at, h }: Sixteenth) {
	const c = place(m.walk, i);
	if (h <= 0.3 || c === "-") return;
	const above = t.deg(0, m.root + (WALK_STEP[c] ?? 0)) - t.deg(0, m.root);
	const root = c === "r";
	t.note(
		"bass",
		at,
		root ? 1.1 : 0.45,
		t.low(m.root, 28) + above,
		root ? 0.85 : 0.6,
	);
}

function ritualKit(t: Tools, m: Module, { i, g, at, h, danced }: Sixteenth) {
	const kick = place(m.kick, i);
	if (h > 0.45 && !danced && kick !== "-")
		t.note("kick", at, 0.4, 31, kick === "X" ? 0.85 : 0.55);
	const rim = place(m.rim, i);
	if (h > 0.55 && rim !== "-")
		t.note("rim", at, 0.05, 91, rim === "x" ? 0.85 : 0.35);
	if (h > 0.35)
		t.note("hat", at, 0.05, 114, g % m.hat === 0 ? 0.8 : 0.22 + 0.15 * h);
}

const MODULE_BARS = PHRASE_BARS * 2;

function ritual(s: PianoScene): NoteEvent[] {
	const t = tools(s, 0.012);
	const steps = s.beats * 4;
	const danced = s.level !== "calm";
	const plan = Array.from({ length: Math.ceil(s.bars / MODULE_BARS) }, () =>
		drawModule(s.rand),
	);
	const moduleAt = (bar: number) => plan[Math.floor(bar / MODULE_BARS)];
	const play = (c: Cell, g: number, f: (n: number, loud: number) => void) => {
		const i = g % c.length;
		if (!c.hits[i]) return;
		const nth = c.hits.slice(0, i).filter(Boolean).length;
		f(c.notes[nth % c.notes.length], g % c.accent === 0 ? 1 : 0.62);
	};
	for (let bar = 0; bar < s.bars; bar++) {
		const m = moduleAt(bar);
		const h = t.heat(bar);
		const first = bar % MODULE_BARS === 0;
		const from = bar * s.beats;
		const loud = 0.42 + 0.38 * h;
		const break_ = bar % PHRASE_BARS === PHRASE_BARS - 1 && h > 0.5;
		if (first || (h < 0.35 && bar % 4 === 0)) {
			const root = t.low(m.root, 28);
			t.chord("left", from, s.beats * 2, [root, root + 12], 0.7);
			t.chord(
				"right",
				from,
				s.beats * 2,
				lead([], t.pcsOf(m.root, 8), 3, 62),
				0.5,
			);
		}
		for (let i = 0; i < steps; i++) {
			const g = bar * steps + i;
			const at = from + i / 4;
			const stop = break_ && i >= steps - 6;
			play(m.muted, g, (n, a) => {
				t.note("muted", at, 0.2, t.deg(48, m.root + n), a * loud * 0.9);
			});
			if (stop) continue;
			if (h > 0.22)
				play(m.right, g, (n, a) => {
					t.note("right", at, 0.45, t.deg(60, m.root + n), a * loud);
				});
			if (h > 0.4)
				play(m.left, g, (n, a) => {
					t.note("left", at, 0.4, t.deg(36, m.root + n), a * loud * 0.85);
				});
			if (h > 0.75 && !danced)
				play(m.high, g, (n, a) => {
					t.note("star", at, 1, t.deg(72, m.root + n), a * 0.42);
				});
			if (s.cruise)
				play(m.high, g + 3, (n, a) => {
					t.note("arp", at, 0.6, t.deg(72, m.root + n), a * 0.36);
				});
			const now: Sixteenth = { i, g, at, h, danced };
			ritualBass(t, m, now);
			if (s.beat) ritualKit(t, m, now);
		}
	}
	danger(s, t, (bar) => moduleAt(bar).root);
	return sustain(
		t.w.events,
		new Set(["star", "arp"]),
		s.beats,
		(b) => (Math.floor(b / s.beats) + 1) * s.beats,
		4,
	);
}

const ROLLS = [
	[0, 2, 4, 3, 5, 4, 6, 4, 5, 3, 4, 2],
	[0, 3, 2, 4, 3, 5, 4, 6, 5, 3, 4, 2],
	[0, 2, 3, 5, 3, 2, 4, 6, 4, 3, 5, 3],
	[0, 4, 2, 5, 3, 6, 4, 5, 2, 4, 3, 1],
] as const;

function chordPlan(
	s: PianoScene,
	style: Exclude<PianoStyle, "ritual">,
	every: number,
) {
	const a = pickOf(s.rand, PROGRESSIONS[style]);
	const b = pickOf(
		s.rand,
		PROGRESSIONS[style].filter((x) => x !== a),
	);
	const rootAt = (bar: number) => {
		const i = Math.floor(bar / every);
		const list = Math.floor(i / 8) % 3 === 2 ? b : a;
		return list[i % 4];
	};
	return rootAt;
}

const TRIPLET = 3;

interface FeltBar {
	readonly bar: number;
	readonly from: number;
	readonly h: number;
	readonly pcs: readonly number[];
}

function feltMelody(s: PianoScene, t: Tools, { bar, from, h, pcs }: FeltBar) {
	const sing = bar % 4;
	if (h > 0.4 && sing !== 3) {
		const up = ladder(pcs, 74, 5);
		const p = up[(sing * 2 + Math.floor(bar / 4)) % up.length];
		t.note("melody", from, s.beats, p, 0.26 + 0.24 * h);
		if (h > 0.7)
			t.note("melody", from + s.beats / 2, 2, up[(sing + 1) % 5], 0.3);
	}
}

function feltSequence(
	s: PianoScene,
	t: Tools,
	turn: number,
	{ bar, from, h, pcs }: FeltBar,
) {
	const line = ladder(pcs, 45, turn + 1);
	for (let k = 0; k < s.beats * TRIPLET; k++) {
		const g = bar * s.beats * TRIPLET + k;
		const i = (g * 2) % turn;
		t.w.at(
			"juno",
			from + k / TRIPLET,
			0.28,
			line[i] + (h > 0.9 && g % 4 === 3 ? 12 : 0),
			(h - 0.3) * (g % 5 === 0 ? 1.25 : 0.85),
		);
	}
}

function feltKit(s: PianoScene, t: Tools, { from }: FeltBar) {
	for (let b = 0; b < s.beats; b++) {
		if (s.level === "calm" && b % 2 === 0)
			t.w.at("kick", from + b, 0.5, 30, 0.45);
		t.note("brush", from + b + 2 / 3, 0.2, 103, b % 2 ? 0.7 : 0.35);
	}
}

function felt(s: PianoScene): NoteEvent[] {
	const t = tools(s, 0.035);
	const every = tenseLevel(s.level) ? 1 : 2;
	const rootAt = chordPlan(s, "felt", every);
	const rolls = [pickOf(s.rand, ROLLS), pickOf(s.rand, ROLLS)];
	const colour = pickOf(s.rand, [[8], [6], [6, 8]]);
	const turn = pickOf(s.rand, [5, 7, 9]);
	let hand: number[] = [];
	for (let bar = 0; bar < s.bars; bar++) {
		const h = t.heat(bar);
		const from = bar * s.beats;
		const root = rootAt(bar);
		const low = t.low(root, 31);
		const pcs = t.pcsOf(root, ...colour);
		if (bar % every === 0) {
			hand = lead(hand, pcs, 4, 57);
			t.note("feltLow", from, s.beats * every, low, 0.3 + 0.2 * h);
			t.note("feltLow", from + 0.05, s.beats * every, low + 12, 0.2 + 0.15 * h);
			for (const p of hand)
				t.w.at("haze", from, s.beats * every, p, 0.25 + 0.6 * h);
			if (h > 0.3)
				t.w.at("sub", from, s.beats * every - 0.1, low, 0.3 + 0.6 * h);
		}
		const steps = ladder(pcs, hand[0], 9);
		const roll = rolls[Math.floor(bar / 4) % 2];
		for (let k = 0; k < s.beats * TRIPLET; k++) {
			const n = roll[k % roll.length];
			const thin = h < 0.3 && k % 2 === 1;
			if (thin) continue;
			const top = k % TRIPLET === 0 ? 1 : 0.68;
			t.note("felt", from + k / TRIPLET, 1, steps[n], (0.15 + 0.3 * h) * top);
		}
		const now: FeltBar = { bar, from, h, pcs };
		feltMelody(s, t, now);
		if (h > 0.45) feltSequence(s, t, turn, now);
		if (s.cruise)
			for (let k = 0; k < s.beats * TRIPLET; k += 2)
				t.note(
					"arp",
					from + (k + 1) / TRIPLET,
					1,
					steps[roll[(k + 5) % roll.length]] + 12,
					0.24,
				);
		if (s.beat && h > 0.6) feltKit(s, t, now);
	}
	danger(s, t, rootAt);
	return pedal(s, t, s.beats * every, 5);
}

const TUNES = [
	[
		[0, 1.5],
		[1.5, 0.5],
		[2, 2],
	],
	[
		[0, 1],
		[1, 1],
		[2, 2],
	],
	[
		[0.5, 0.5],
		[1, 2.5],
	],
	[
		[0, 3],
		[3, 1],
	],
] as const;

function motif(rand: () => number) {
	const rhythm = [pickOf(rand, TUNES), pickOf(rand, TUNES)];
	let d = pickOf(rand, [2, 4]);
	const shape = Array.from({ length: 12 }, () => {
		d += pickOf(rand, [-1, -1, 1, 1, -2, 2, 0]);
		if (d < 0) d = 1;
		if (d > 8) d = 6;
		return d;
	});
	return { rhythm, shape };
}

type Motif = ReturnType<typeof motif>;

const drawGhosts = (rand: () => number) => [
	{ part: "ghostL", step: 0.75, turn: pickOf(rand, [5, 7]) },
	{ part: "ghostR", step: 1 / 3, turn: pickOf(rand, [8, 11]) },
];

interface IslandBar {
	readonly bar: number;
	readonly from: number;
	readonly h: number;
	readonly plain: readonly number[];
}

function islandMelody(
	s: PianoScene,
	t: Tools,
	m: Motif,
	{ bar, from, h, plain }: IslandBar,
) {
	const half = Math.floor(bar / 2) % 2;
	const sings = h > 0.15 && bar % 8 !== 7;
	if (sings) {
		const rhythm = m.rhythm[bar % 2].filter(([at]) => at < s.beats);
		rhythm.forEach(([at, dur], i) => {
			const d = m.shape[(bar % 2) * 3 + i + half * 6];
			const strong = at === 0 || at === 2;
			const raw = t.deg(72, d) - (s.tonic > 6 ? 12 : 0);
			const p = strong ? ladder(plain, raw - 2, 1)[0] : raw;
			t.note("melody", from + at, dur, p, 0.36 + 0.3 * h);
			if (h > 0.85) t.w.at("solo", from + at, dur, p, 0.5);
		});
	}
}

function islandGhosts(
	s: PianoScene,
	t: Tools,
	ghosts: ReturnType<typeof drawGhosts>,
	{ from, h, plain }: IslandBar,
) {
	for (const g of ghosts) {
		const up = ladder(plain, 67, 7);
		for (let k = Math.ceil(from / g.step - 1e-6); ; k++) {
			const at = k * g.step;
			// Stryker disable next-line EqualityOperator: no step lands a millionth before the bar
			if (at >= from + s.beats - 1e-6) break;
			const i = k % g.turn;
			const fade = 1 - 0.55 * ((at - from) / s.beats);
			// Stryker disable next-line EqualityOperator: a draw is never exactly the bound
			if (s.rand() > h * 0.95 - (i % 3 === 1 ? 0.35 : 0)) continue;
			t.note(g.part, at, 0.8, up[(i * 3) % up.length], 0.3 * fade);
		}
	}
}

function islandKit(s: PianoScene, t: Tools, { from, h }: IslandBar) {
	if (s.level === "calm")
		for (const at of [0, 2.5]) t.note("kick", from + at, 0.5, 30, 0.6);
	for (let k = 0; k < s.beats * 4; k++) {
		if (k % 8 === 4) t.note("rim", from + k / 4, 0.05, 88, 0.45);
		// Stryker disable next-line EqualityOperator: a draw is never exactly the bound
		if (s.rand() < 0.5 * h) t.note("hat", from + k / 4, 0.05, 112, 0.35);
	}
}

function island(s: PianoScene): NoteEvent[] {
	const t = tools(s, 0.03);
	const rootAt = chordPlan(s, "island", 1);
	const a = motif(s.rand);
	const b = motif(s.rand);
	const ghosts = drawGhosts(s.rand);
	let hand: number[] = [];
	let bowed: number[] = [];
	for (let bar = 0; bar < s.bars; bar++) {
		const h = t.heat(bar);
		const from = bar * s.beats;
		const root = rootAt(bar);
		const plain = t.pcsOf(root);
		const pcs = bar % 2 ? plain : t.pcsOf(root, 8);
		const low = t.low(root, 33);
		hand = lead(hand, pcs, 3, 55);
		bowed = lead(bowed, plain, 3, 60);
		t.note("left", from, s.beats, low, 0.3 + 0.25 * h);
		if (h > 0.5) t.note("left", from + 0.03, s.beats, low + 12, 0.25 + 0.2 * h);
		const broken = [hand[0], hand[1], hand[2], hand[1]];
		const each = h > 0.55 ? 0.5 : 1;
		for (let k = 1; k * each < s.beats; k++)
			t.note(
				"left",
				from + k * each,
				1,
				broken[k % broken.length],
				(0.2 + 0.2 * h) * (k % 2 ? 0.8 : 1),
			);
		const now: IslandBar = { bar, from, h, plain };
		islandMelody(s, t, Math.floor(bar / 8) % 3 === 2 ? b : a, now);
		islandGhosts(s, t, ghosts, now);
		if (h > 0.25) {
			for (const p of bowed.slice(1))
				t.w.at("violins", from, s.beats + 0.2, p, 0.25 + 0.6 * h);
			t.w.at("cello", from, s.beats + 0.2, low + 12, 0.3 + 0.55 * h);
		}
		if (h > 0.6) t.w.at("sub", from, s.beats - 0.1, low, 0.65 * h);
		if (s.cruise)
			for (let k = 0; k < s.beats * 4; k++) {
				const up = ladder(plain, 72, 5);
				if (k % 4 !== 2)
					t.note("arp", from + k / 4, 0.5, up[(k * 2 + bar) % 5], 0.22);
			}
		if (s.beat && h > 0.55) islandKit(s, t, now);
	}
	danger(s, t, rootAt);
	return pedal(s, t, s.beats, 3.5);
}

const FIGURES = [
	["L0", "R1", "L2", "R0", "L1", "R2"],
	["L0", "R2", "R0", "L2", "R1", "L1", "R2", "R0"],
	["L0", "L2", "R1", "L1", "R0", "R2", "L2"],
	["L0", "R0", "L1", "R2", "L2", "R1", "R3", "L1", "R0", "R2"],
] as const;

const SINGS = [
	[1, 0, 0, 1, 0, 0, 1, 0],
	[1, 0, 0, 0, 1, 0, 0, 1, 0, 0],
	[1, 0, 0, 0, 0, 1, 0],
] as const;

interface RiverBar {
	readonly bar: number;
	readonly from: number;
	readonly h: number;
	readonly low: readonly number[];
	readonly high: readonly number[];
}

function riverFigure(
	s: PianoScene,
	t: Tools,
	figure: readonly string[],
	sings: readonly number[],
	{ bar, from, h, low, high }: RiverBar,
) {
	const steps = s.beats * 4;
	const lift = h > 0.8 && bar % PHRASE_BARS >= 4 ? 12 : 0;
	for (let i = 0; i < steps; i++) {
		const g = bar * steps + i;
		const key = figure[g % figure.length];
		const left = key[0] === "L";
		if (left && h < 0.3 && g % 2 === 1) continue;
		const n = Number(key[1]);
		const sung = !left && sings[g % sings.length] === 1;
		const swell = 0.85 + 0.15 * Math.sin((2 * Math.PI * bar) / 4 + i / steps);
		t.note(
			left ? "weaveL" : "weaveR",
			from + i / 4,
			0.5,
			left ? low[n] : high[n] + (sung ? lift : 0),
			(sung ? 0.4 + 0.3 * h : 0.2 + 0.2 * h) * swell,
		);
		if (s.cruise && g % 3 === 1)
			t.note("arp", from + i / 4, 0.8, high[(g * 2) % 4] + 12, 0.2);
	}
}

function riverBreath(
	s: PianoScene,
	t: Tools,
	up: readonly number[],
	root: number,
	{ bar, from, h }: RiverBar,
) {
	const at = (Math.floor(bar / 2) * 2 + root) % 5;
	t.w.at("breath", from, s.beats + 0.05, up[at], 0.4 + 0.3 * h);
	t.w.at("breath", from + s.beats, s.beats * 0.8, up[at + 1], 0.35 + 0.3 * h);
}

function river(s: PianoScene): NoteEvent[] {
	const t = tools(s, 0.02);
	const every = tenseLevel(s.level) ? 2 : 4;
	const rootAt = chordPlan(s, "river", every);
	const figures = [pickOf(s.rand, FIGURES), pickOf(s.rand, FIGURES)];
	const sings = pickOf(s.rand, SINGS);
	const colour = pickOf(s.rand, [[8], [6], [10]]);
	let low: number[] = [];
	let high: number[] = [];
	for (let bar = 0; bar < s.bars; bar++) {
		const h = t.heat(bar);
		const from = bar * s.beats;
		const root = rootAt(bar);
		const pcs = t.pcsOf(root, ...colour);
		if (bar % every === 0) {
			low = lead(low, pcs, 3, 50);
			high = lead(high, pcs, 4, 64);
			for (const p of [...low.slice(1), high[1]])
				t.w.at("haze", from, s.beats * every, p, 0.2 + 0.6 * h);
			if (h > 0.45)
				t.w.at("sub", from, s.beats * every - 0.1, t.low(root, 31), 0.65 * h);
		}
		if (bar % 2 === 0 || h > 0.7)
			t.note(
				"weaveLow",
				from,
				s.beats * (bar % 2 === 0 ? 2 : 1),
				t.low(root, 33),
				0.3 + 0.3 * h,
			);
		const now: RiverBar = { bar, from, h, low, high };
		riverFigure(s, t, figures[Math.floor(bar / PHRASE_BARS) % 2], sings, now);
		if (h > 0.6 && bar % 2 === 0 && bar % PHRASE_BARS < 6)
			riverBreath(s, t, ladder(pcs, 67, 6), root, now);
		if (s.beat && h > 0.7 && s.level === "calm")
			for (let b = 0; b < s.beats; b++) {
				t.w.at("kick", from + b, 0.4, 30, b === 0 ? 0.6 : 0.35);
				t.note("brush", from + b + 0.5, 0.15, 106, 0.45);
			}
	}
	danger(s, t, rootAt);
	return pedal(s, t, s.beats * every, 3);
}

/** Each style's writer. */
export const PIANO_WRITERS: Readonly<
	Record<PianoStyle, (s: PianoScene) => NoteEvent[]>
> = { ritual, felt, island, river };
