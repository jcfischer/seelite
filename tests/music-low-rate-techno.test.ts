import { describe } from "bun:test";
import {
	technoFlightBed,
	technoStationBed,
} from "../src/music-generate-techno";
import { staysInScale } from "./helpers/music-rates";

describe("the techno and piano beds at the rates a device may run", () => {
	staysInScale("techno", technoFlightBed, technoStationBed);
});
