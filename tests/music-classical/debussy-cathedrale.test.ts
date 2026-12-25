import { expect, test } from "bun:test";
import {
	CATHEDRALE,
	CATHEDRALE_SECONDS,
} from "../../src/music-classical/debussy-cathedrale";
import { MusicEngine } from "../../src/music-engine";
import { MUSIC_VOICE_CAP } from "../../src/music-score";
import { wellFormed } from "./well-formed";

wellFormed(CATHEDRALE);

const events = CATHEDRALE.sections[0].events;
const byTime = (part: string) =>
	events
		.filter((e) => e.part === part)
		.sort((a, b) => a.bar - b.bar || a.beat - b.beat || a.pitch - b.pitch);

test("bar 14 as printed: the rising chords D–G–D, E–A–E, B–E–B, D–G–D, E–A–E over C", () => {
	const rh = byTime("rh").filter((e) => e.bar === 0);
	const tops = [...new Set(rh.map((e) => e.beat))].map((beat) =>
		Math.max(...rh.filter((e) => e.beat === beat).map((e) => e.pitch)),
	);
	expect(tops).toEqual([74, 76, 83, 86, 88]);
	expect(
		byTime("pedal")
			.filter((e) => e.bar === 0)
			.map((e) => e.pitch),
	).toEqual([24, 31, 36]);
});

// The page prints C–E–G–C and D–F–A–D, every note of both played since the
// synth has the voices for them.
test("the chorale opens C major then D minor over the low C", () => {
	const chorale = byTime("chorale").filter((e) => e.bar === 14);
	expect(
		chorale.filter((e) => e.beat === 1 && e.pitch >= 60).map((e) => e.pitch),
	).toEqual([60, 64, 67, 72]);
	expect(
		chorale.filter((e) => e.beat === 2 && e.pitch >= 60).map((e) => e.pitch),
	).toEqual([62, 65, 69, 74]);
});

test("about a minute", () => {
	expect(CATHEDRALE_SECONDS).toBeGreaterThan(40);
	expect(CATHEDRALE_SECONDS).toBeLessThan(100);
});

test("its long releases never fill the synth, so no pedal note is stolen", () => {
	const sr = 8000;
	const e = new MusicEngine(sr);
	e.command({ type: "load", id: "c", song: CATHEDRALE }, 0);
	e.command({ type: "play", id: "c", at: "bar" }, 0);
	const block = new Float32Array(128);
	let most = 0;
	for (let f = 0; f < CATHEDRALE_SECONDS * sr; f += 128) {
		e.render(block, f);
		most = Math.max(most, e.sounding);
	}
	expect(most).toBeGreaterThan(20);
	expect(most).toBeLessThan(MUSIC_VOICE_CAP);
});
