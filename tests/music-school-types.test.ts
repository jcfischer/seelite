import { expect, test } from "bun:test";
import { CHARACTERS } from "../src/music-school-types";
import { APPROVED, written } from "./helpers/music-digest";

test("every calm form is the approved one, note for note", () => {
	expect(written.calm()).toEqual(APPROVED.calm);
});

test("every calm type names a bass and a beat the arranger plays", () => {
	const basses = ["hold", "pulse", "roll"];
	const beats = ["none", "heart", "soft", "full"];
	for (const [type, { bass, beat }] of Object.entries(CHARACTERS)) {
		expect(basses, type).toContain(bass);
		expect(beats, type).toContain(beat);
	}
});
