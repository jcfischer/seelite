import { describe } from "bun:test";
import { pianoFlightBed, pianoStationBed } from "../src/music-generate-piano";
import { staysInScale } from "./helpers/music-rates";

describe("the piano bed at the rates a device may run", () => {
	staysInScale("piano", pianoFlightBed, pianoStationBed);
});
