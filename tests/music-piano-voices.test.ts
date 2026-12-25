import { describe, expect, test } from "bun:test";
import { MusicEngine } from "../src/music-engine";
import { FLIGHT_LEVELS } from "../src/music-generate";
import { PIANO_STYLE_NAMES, pianoFlightBed } from "../src/music-generate-piano";
import { MUSIC_VOICE_CAP, type Song } from "../src/music-score";

const SEEDS = Array.from({ length: 8 }, (_, i) => (i * 2654435761) >>> 0);

function peakVoices(song: Song, section: string): number {
	const SR = 48000;
	const e = new MusicEngine(SR, 128, undefined, { countOnly: true });
	e.command({ type: "load", id: "s", song }, 0);
	e.command({ type: "play", id: "s", section, at: "bar", hold: true }, 0);
	const i = song.sections.findIndex((x) => x.name === section);
	const barS = (song.beatsPerBar * 60) / song.tempo[i].bpm;
	const end = song.sections[i].bars * barS * SR;
	const L = new Float32Array(128);
	const R = new Float32Array(128);
	let peak = 0;
	for (let f = 0; f < end; f += 128) {
		e.render(L, f, R);
		peak = Math.max(peak, e.sounding);
	}
	return peak;
}

describe("the voice cap", () => {
	for (const style of PIANO_STYLE_NAMES)
		test(`${style}: no level steals a voice, cruise line included`, () => {
			for (const seed of SEEDS.slice(0, 3))
				for (const level of FLIGHT_LEVELS)
					expect(
						peakVoices(pianoFlightBed(seed, 0, style), level),
						`${seed} ${level}`,
					).toBeLessThanOrEqual(MUSIC_VOICE_CAP);
		}, 120000);
});
