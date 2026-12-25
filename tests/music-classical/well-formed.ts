/**
 * The checks every #589 set-piece owes: it compiles, every event names a
 * part and sits inside its section and bar, and it never asks the synth for
 * more voices than it has. `MUSIC_VOICE_CAP` steals the oldest voice without
 * a word, so a score over it loses notes silently.
 */
import { expect, test } from "bun:test";
import { MusicEngine } from "../../src/music-engine";
import { MUSIC_VOICE_CAP, type Song } from "../../src/music-score";
import { compileSong } from "../../src/music-sequencer";
import { resolvePart } from "../../src/music-voices";

/** Voices left free for release tails: a note's body may use the rest. */
export const TAIL_HEADROOM = 4;

/** The most notes whose bodies (onset to onset + dur) overlap, in beats
 *  counted across the song's sections in order. */
export function peakBodies(song: Song): number {
	const edges: [number, number][] = [];
	let offset = 0;
	for (const s of song.sections) {
		for (const e of s.events) {
			const t = offset + e.bar * song.beatsPerBar + e.beat;
			edges.push([t, 1], [t + e.dur, -1]);
		}
		offset += s.bars * song.beatsPerBar;
	}
	edges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
	let now = 0;
	let peak = 0;
	for (const [, d] of edges) {
		now += d;
		peak = Math.max(peak, now);
	}
	return peak;
}

const LISTEN_SR = 8000;
const LONGEST_S = 120;

/** The most voices the engine sounds at once over the whole song, release
 *  tails included. */
export function peakVoices(song: Song): number {
	const e = new MusicEngine(LISTEN_SR);
	e.command({ type: "load", id: "s", song }, 0);
	e.command({ type: "play", id: "s", at: "bar" }, 0);
	const block = new Float32Array(128);
	let peak = 0;
	for (let f = 0; f < LONGEST_S * LISTEN_SR; f += block.length) {
		e.render(block, f);
		peak = Math.max(peak, e.sounding);
	}
	return peak;
}

export function wellFormed(song: Song) {
	test(`${song.name}: compiles`, () => {
		expect(() => compileSong(song)).not.toThrow();
	});
	test(`${song.name}: every event names a part and sits inside its bar`, () => {
		for (const s of song.sections)
			for (const e of s.events) {
				expect(song.parts[e.part]).toBeDefined();
				expect(e.beat).toBeGreaterThanOrEqual(0);
				expect(e.beat).toBeLessThan(song.beatsPerBar);
				expect(e.bar).toBeGreaterThanOrEqual(0);
				expect(e.bar).toBeLessThan(s.bars);
				expect(e.dur).toBeGreaterThan(0);
				expect(e.vel).toBeGreaterThan(0);
				expect(e.vel).toBeLessThanOrEqual(1);
			}
	});
	test(`${song.name}: never more than the synth's voices at once`, () => {
		expect(peakBodies(song)).toBeLessThanOrEqual(
			MUSIC_VOICE_CAP - TAIL_HEADROOM,
		);
	});
	test(`${song.name}: its release tails never fill the synth`, () => {
		expect(peakVoices(song)).toBeLessThan(MUSIC_VOICE_CAP);
	});
	test(`${song.name}: every part names a voice the synth has`, () => {
		for (const p of Object.values(song.parts))
			expect(resolvePart(p, LISTEN_SR).kind).toBeDefined();
	});
	test(`${song.name}: no brass, which the principal heard as bad (#547 D14)`, () => {
		for (const p of Object.values(song.parts))
			expect(p.voice).not.toBe("brass");
	});
}
