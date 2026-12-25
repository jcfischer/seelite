import { describe, expect, test } from "bun:test";
import {
	PIANO_STYLE_NAMES,
	pianoFlightBed,
	pianoStationBed,
} from "../src/music-generate-piano";
import { type SampleManifest, secondsPlayed } from "../src/music-samples";
import type { Song } from "../src/music-score";

const SEEDS = Array.from({ length: 8 }, (_, i) => (i * 2654435761) >>> 0);

describe("the samples a bed holds", () => {
	test("any two flight beds and any station's stay under 130 MB", async () => {
		const sets = new Map<string, SampleManifest & { bytesPerS: number }>();
		for (const set of ["piano-grand-rich", "piano-upright", "bass-pizz"]) {
			const m = await Bun.file(
				new URL(
					`../public/music-samples/${set}/manifest.json`,
					import.meta.url,
				),
			).json();
			sets.set(set, { ...m, bytesPerS: 2 * m.format.channels * 48000 });
		}
		const megabytes = (songs: readonly Song[]) => {
			let bytes = 0;
			for (const [set, m] of sets) {
				const most = new Map<string, number>();
				for (const song of songs)
					for (const [k, s] of secondsPlayed(song, set, m))
						most.set(k, Math.max(most.get(k) ?? 0, s));
				for (const s of most.values()) bytes += s * m.bytesPerS;
			}
			return bytes / 1e6;
		};
		const beds = (seed: number) =>
			Object.fromEntries(
				PIANO_STYLE_NAMES.map((s) => [s, pianoFlightBed(seed, 0, s)]),
			);
		for (const [i, seed] of SEEDS.entries()) {
			const flights = beds(seed);
			const elsewhere = beds(SEEDS[(i + 1) % SEEDS.length]);
			for (const style of PIANO_STYLE_NAMES)
				expect(megabytes([flights[style]]), `${style} ${seed}`).toBeLessThan(
					80,
				);
			for (const a of PIANO_STYLE_NAMES)
				for (const b of PIANO_STYLE_NAMES)
					for (const c of PIANO_STYLE_NAMES)
						for (const other of [flights, elsewhere])
							expect(
								megabytes([
									flights[a],
									other[b],
									pianoStationBed(seed, "shipyard", 0, c),
								]),
								`${seed} ${a} ${other === flights ? "" : "elsewhere "}${b} ${c}`,
							).toBeLessThan(130);
		}
	});
});
