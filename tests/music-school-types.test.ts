import { expect, test } from "bun:test";
import { APPROVED, written } from "./helpers/music-digest";

test("every calm form is the approved one, note for note", () => {
	expect(written.calm()).toEqual(APPROVED.calm);
});
