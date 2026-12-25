import { expect, test } from "bun:test";
import { phraseFill, type WeaveSpec, weave } from "../src/music-danube-lines";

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
