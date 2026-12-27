import { describe } from "bun:test";
import {
	berlinFlightBed,
	berlinStationBed,
} from "../src/music-generate-berlin";
import { staysInScale } from "./helpers/music-rates";

describe("the sequenced beds at the rates a device may run", () => {
	staysInScale("berlin", berlinFlightBed, berlinStationBed);
});
