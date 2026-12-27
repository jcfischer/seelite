import { describe, expect, test } from "bun:test";
import {
	schoolFlightBed,
	schoolStationBed,
} from "../src/music-generate-school";
import { peakOf, staysInScale } from "./helpers/music-rates";

describe("the sequenced beds at the rates a device may run", () => {
	staysInScale("school", schoolFlightBed, schoolStationBed);

	for (const seed of [1234, 987654, 42, 7, 31337, 2024])
		test(`the school bed's calm holds at 24 kHz to the end of its sweeps, seed ${seed}`, () => {
			const peak = peakOf(schoolFlightBed(seed, 0), "calm", 24000, 40, 100);
			expect(peak).toBeLessThan(1);
		}, 60_000);
});
