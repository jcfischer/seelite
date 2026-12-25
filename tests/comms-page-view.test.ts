import { describe, expect, test } from "bun:test";
import type { CommsPageReading } from "../src/comms-page";
import { CommsPageView, commsWalk, spokenLine } from "../src/comms-page-view";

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

test("a visit to Events leaves the people as they were, and opens at the newest line", () => {
	const parts = new Map<string, ReturnType<typeof element>>();
	const element = () => ({
		hidden: true,
		innerHTML: "",
		textContent: "",
		scrollTop: 0,
		contains: () => false,
		querySelector: () => null,
		querySelectorAll: () => [],
	});
	const part = (selector: string) => {
		const found = parts.get(selector) ?? element();
		parts.set(selector, found);
		return found;
	};
	const reading = (view: CommsPageReading["view"]): CommsPageReading => ({
		view,
		groups: [],
		target: null,
		events: view === "Events" ? [{ at: 5, text: "something" }] : [],
		person:
			view === "Events"
				? null
				: {
						party: { id: "a", type: "ship", name: "ARAN", does: null },
						distance: 5,
						waitS: null,
						missed: false,
						parts: [
							{ atS: 1, lines: [{ by: "speaker", text: "Go ahead.", atS: 1 }] },
						],
						replies: [],
						note: null,
					},
	});
	const page = globalThis as { document?: unknown };
	const before = page.document;
	page.document = { activeElement: null };
	try {
		const view = new CommsPageView({ querySelector: part } as never);
		const rail = { clearance: "", hails: "", standing: "" };
		const lines = part('[data-comms-part="lines"]');
		const events = part('[data-comms-part="events"]');
		view.draw(reading("People"), rail);
		expect(lines.innerHTML).toContain("Go ahead.");
		lines.scrollTop = -40;
		events.scrollTop = 99;
		view.draw(reading("Events"), rail);
		expect(events.scrollTop).toBe(0);
		events.scrollTop = 30;
		view.draw(reading("Events"), rail);
		expect(events.scrollTop).toBe(30);
		expect(lines.innerHTML).toContain("Go ahead.");
		view.draw(reading("People"), rail);
		expect(lines.scrollTop).toBe(-40);
	} finally {
		page.document = before;
	}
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
