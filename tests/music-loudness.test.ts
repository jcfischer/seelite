import { describe, expect, test } from "bun:test";
import { MusicEngine } from "../src/music-engine";
import { schoolFlightBed } from "../src/music-generate-school";
import {
	TECHNO_STYLE_NAMES,
	technoFlightBed,
} from "../src/music-generate-techno";
import type { Song } from "../src/music-score";

function loudness(song: Song, name: string) {
	const SR = 16000;
	const at = song.sections.findIndex((x) => x.name === name);
	const e = new MusicEngine(SR);
	e.command({ type: "load", id: "s", song }, 0);
	e.command({ type: "play", id: "s", section: name, at: "bar", hold: true }, 0);
	const end = ((song.sections[at].bars * 240) / song.tempo[at].bpm) * SR;
	const L = new Float32Array(128);
	const R = new Float32Array(128);
	let sum = 0;
	for (let f = 0; f < end; f += 128) {
		e.render(L, f, R);
		for (let i = 0; i < 128; i++) sum += (L[i] ** 2 + R[i] ** 2) / 2;
	}
	return sum / end;
}

describe("the levels' loudness", () => {
	const songs: [string, Song][] = [
		...TECHNO_STYLE_NAMES.map((style): [string, Song] => [
			style,
			technoFlightBed(1234, 0, style),
		]),
		...[1234, 99, 7].map((seed): [string, Song] => [
			`school ${seed}`,
			schoolFlightBed(seed, 0),
		]),
	];
	for (const [name, song] of songs)
		test(`${name}: every danger level is within 3 dB of calm`, () => {
			const calm = loudness(song, "calm");
			for (const level of ["wary", "threat", "combat"]) {
				const db = 10 * Math.log10(loudness(song, level) / calm);
				expect(Math.abs(db), `${level} ${db.toFixed(1)} dB`).toBeLessThan(3);
			}
		}, 60000);
});

