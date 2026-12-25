import { expect, test } from "bun:test";
import {
	TECHNO_STYLE_NAMES,
	technoFlightBed,
} from "../src/music-generate-techno";
import { APPROVED, written } from "./helpers/music-digest";

test("every techno style is the approved one, note for note", () => {
	expect(written.techno()).toEqual(APPROVED.techno);
});

test("every line note of 200 systems has a pitch", () => {
	for (let i = 0; i < 200; i++)
		for (const style of TECHNO_STYLE_NAMES)
			for (const { events } of technoFlightBed((i * 2654435761) >>> 0, 0, style)
				.sections)
				expect(events.every((e) => Number.isFinite(e.pitch))).toBe(true);
}, 60000);
