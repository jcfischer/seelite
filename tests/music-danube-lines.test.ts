import { expect, test } from "bun:test";
import {
	phraseFill,
	strikes,
	type WeaveSpec,
	weave,
	without,
} from "../src/music-danube-lines";

const line = (over: Partial<WeaveSpec> = {}) =>
	weave({
		part: "seq",
		beatsPerBar: 3,
		bars: 8,
		step: 0.25,
		notes: [0, 1, 2, 3],
		accents: [1, 0, 0],
		gates: [0.5],
		pitch: (_, n) => 40 + n,
		vel: () => 1,
		...over,
	});

test("a line fills every bar of a 3/4 section, inside its bars", () => {
	const events = line();
	expect(events.length).toBe(8 * 12);
	for (const e of events) {
		expect(e.beat).toBeGreaterThanOrEqual(0);
		expect(e.beat).toBeLessThan(3);
		expect(e.bar).toBeLessThan(8);
		expect(e.vel).toBeLessThanOrEqual(1);
	}
});

test("the accent moves to another note each time round", () => {
	const loud = line()
		.filter((e) => e.vel === 1)
		.map((e) => e.pitch);
	expect(new Set(loud.slice(0, 4)).size).toBe(4);
});

test("a fill replaces the steps under it, rising into the next phrase", () => {
	const events = line({ fill: phraseFill(4, { span: 0.5, hits: 3 }) });
	const end = events.filter((e) => e.bar === 3 && e.beat >= 2.5);
	expect(end.length).toBe(3);
	expect(new Set(end.map((e) => e.pitch)).size).toBe(1);
	expect(end[2].vel).toBeGreaterThan(end[0].vel);
	expect(events.filter((e) => e.bar === 2).length).toBe(12);
});

test("a silent bar and a rest write nothing", () => {
	expect(line({ vel: (bar) => (bar < 4 ? 0 : 1) }).length).toBe(4 * 12);
	expect(line({ notes: [0, null] }).length).toBe(8 * 6);
});

test("a fill's strikes are even, end at the bar line and rise to full", () => {
	const hits = strikes({
		part: "clap",
		bar: 2,
		beatsPerBar: 4,
		span: 1.5,
		hits: 3,
		pitch: 50,
		vel: 0.8,
		soft: 0.5,
	});
	expect(hits.map((e) => [e.part, e.bar, e.beat, e.pitch])).toEqual([
		["clap", 2, 2.5, 50],
		["clap", 2, 3, 50],
		["clap", 2, 3.5, 50],
	]);
	hits.forEach((e, h) => {
		expect(e.dur).toBeCloseTo(0.3, 9);
		expect(e.vel).toBeCloseTo([0.4, 0.6, 0.8][h], 9);
	});
});

test("the gates run on their own cycle, as shares of a step", () => {
	const events = line({ gates: [0.5, 0.8, 0.4] });
	events.forEach((e, i) => {
		expect(e.dur).toBeCloseTo(0.25 * [0.5, 0.8, 0.4][i % 3], 9);
	});
});

test("a bar with a fill keeps every step before it", () => {
	const bar = line({ fill: phraseFill(4, { span: 0.5, hits: 3 }) }).filter(
		(e) => e.bar === 3,
	);
	expect(bar.map((e) => +e.beat.toFixed(3))).toEqual([
		0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.667, 2.833,
	]);
});

test("a fill before any note was played strikes the line's first note", () => {
	const events = line({
		bars: 1,
		notes: [null, 5, 7],
		fill: () => ({ span: 3, hits: 4 }),
	});
	expect(events.map((e) => e.pitch)).toEqual([45, 45, 45, 45]);
});

test("without drops one part's strikes on the named beats and no other", () => {
	const strike = (part: string, bar: number, beat: number) => ({
		part,
		bar,
		beat,
		dur: 0.2,
		pitch: 40,
		vel: 1,
	});
	const kit = [
		strike("kick", 8, 0),
		strike("kick", 8, 1),
		strike("clap", 8, 1),
		strike("kick", 9, 1),
	];
	expect(without(kit, "kick", [33])).toEqual([kit[0], kit[2], kit[3]]);
});
