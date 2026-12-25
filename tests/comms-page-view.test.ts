import { describe, expect, test } from "bun:test";
import { commsWalk, spokenLine } from "../src/comms-page-view";

const walk = (chosen: string | null) =>
	commsWalk(
		["People", "Events", "ARAN", "LEESTI", "ZAON", "lines", "Hail"],
		(item) => item === chosen,
		(item) => item === "lines" || item === "Hail",
	);

describe("walking the Comms page by keyboard or pad", () => {
	test("the conversation follows the chosen person, before the next one", () => {
		expect(walk("LEESTI")).toEqual([
			"People",
			"Events",
			"ARAN",
			"LEESTI",
			"lines",
			"Hail",
			"ZAON",
		]);
	});

	test("with nobody chosen the page is walked as it is drawn", () => {
		expect(walk(null)).toEqual([
			"People",
			"Events",
			"ARAN",
			"LEESTI",
			"ZAON",
			"lines",
			"Hail",
		]);
	});
});

describe("a line of a conversation", () => {
	test("the pilot's words stand apart from the label before them", () => {
		expect(spokenLine({ by: "pilot", text: "Request docking", atS: 1 })).toBe(
			'<p data-by="pilot"><b>You:</b> Request docking</p>',
		);
		expect(spokenLine({ by: "speaker", text: "Go <ahead>.", atS: 1 })).toBe(
			'<p data-by="speaker">Go &lt;ahead&gt;.</p>',
		);
	});
});
