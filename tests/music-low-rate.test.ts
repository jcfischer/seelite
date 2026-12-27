import { describe } from "bun:test";
import { flightBed, stationBed } from "../src/music-generate";
import {
	flightBed as legacyFlightBed,
	stationBed as legacyStationBed,
} from "../src/music-generate-legacy";
import { staysInScale } from "./helpers/music-rates";

describe("the legacy and second beds at the rates a device may run", () => {
	staysInScale("legacy", legacyFlightBed, legacyStationBed);
	staysInScale("second", flightBed, stationBed);
});
