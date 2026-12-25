import { describe, expect, test } from "bun:test";
import { flightBed, stationBed } from "../src/music-generate";
import {
	berlinFlightBed,
	berlinStationBed,
} from "../src/music-generate-berlin";
import {
	flightBed as legacyFlightBed,
	stationBed as legacyStationBed,
} from "../src/music-generate-legacy";
import {
	schoolFlightBed,
	schoolStationBed,
} from "../src/music-generate-school";
import { peakOf, staysInScale } from "./helpers/music-rates";

describe("the sequenced beds at the rates a device may run", () => {
	staysInScale("legacy", legacyFlightBed, legacyStationBed);
	staysInScale("second", flightBed, stationBed);
	staysInScale("berlin", berlinFlightBed, berlinStationBed);
	staysInScale("school", schoolFlightBed, schoolStationBed);

	test("the school bed's calm holds at 24 kHz to the end of its sweeps", () => {
		const loud: string[] = [];
		for (const seed of [1234, 987654, 42, 7, 31337, 2024]) {
			const p = peakOf(schoolFlightBed(seed, 0), "calm", 24000, 40, 100);
			if (!(p < 1)) loud.push(`${seed}: ${p}`);
		}
		expect(loud).toEqual([]);
	}, 60_000);
});
