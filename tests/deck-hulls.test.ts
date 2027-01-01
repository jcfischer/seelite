import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { cabinForHull, hullHasDeck } from "../src/cockpit-eye";
import { CONTROLS } from "../src/controls-catalogue";
import { instrumentPage, schematic } from "../src/courier-deck/instruments";
import pinned from "./fixtures/deck-schematic-pin.json";
import { HULL_IDS, type HullId, PURCHASABLE_HULL_IDS } from "../src/hull";

/** https://github.com/jcfischer/seelite/issues/1716 */
const FLOWN_WITH_DECK: Record<(typeof PURCHASABLE_HULL_IDS)[number], boolean> =
	{
		courier: true,
		interceptor: true,
		freighter: true,
		explorer: true,
		tug: true,
		prospector: true,
		miner: false,
	};
const others = PURCHASABLE_HULL_IDS.filter(
	(hull) => FLOWN_WITH_DECK[hull] && hull !== "courier",
);

describe("which hulls fly the deck", () => {
	for (const hull of PURCHASABLE_HULL_IDS)
		test(`${hull}: ${FLOWN_WITH_DECK[hull] ? "the deck" : "its own cockpit"}`, () => {
			expect(hullHasDeck(hull)).toBe(FLOWN_WITH_DECK[hull]);
		});

	test("a hull nobody can buy has no deck", () => {
		const unsold = HULL_IDS.filter(
			(hull) => !(PURCHASABLE_HULL_IDS as readonly HullId[]).includes(hull),
		);
		expect(unsold.filter(hullHasDeck)).toEqual([]);
	});

	test("a hull with the deck keeps the cabin the deck was fitted in", () => {
		for (const hull of HULL_IDS.filter(hullHasDeck))
			expect(cabinForHull(hull)).toBe("courier");
	});

	test("the game asks the rule and never compares the flown hull with the Courier", () => {
		const main = readFileSync("src/main.ts", "utf8");
		expect(main).not.toMatch(/flownHull\s*[!=]==?\s*["']courier["']/);
		expect(main).toContain("hullHasDeck(this.flownHull)");
	});
});

describe("the Systems page belongs to the flown ship", () => {
	for (const hull of others)
		test(`${hull} is named, and nothing on the page is the Courier's`, () => {
			const page = instrumentPage("Systems", hull);
			expect(page.toLowerCase()).toContain(`${hull} · component view`);
			expect(page).not.toMatch(/courier/i);
			for (const part of [0, 1, 2, 3])
				expect(schematic(hull, 0.44, part)).not.toBe(
					schematic("courier", 0.44, part),
				);
		});

	test("the Courier keeps its caption and label", () => {
		const page = instrumentPage("Systems", "courier");
		expect(page).toContain("Courier · component view");
		expect(page).toContain('aria-label="Courier schematic"');
	});

	test("each selector lights a part of the drawing on every hull", () => {
		for (const hull of ["courier", ...others] as const) {
			const drawn = [0, 1, 2, 3].map((part) => schematic(hull, 0.44, part));
			expect(new Set(drawn).size).toBe(drawn.length);
			for (const svg of drawn) expect(svg).toContain("#ffcc6a");
		}
	});
});

function roundedPolygons(svg: string) {
	const drawn = [
		...svg.matchAll(
			/<polygon points="([^"]+)" fill="(#\w{6})" stroke="(#\w{6})" stroke-width="1\.4" stroke-linejoin="round"\/>/g,
		),
	];
	expect(drawn.map(([polygon]) => polygon).join("")).toBe(svg);
	return {
		outlines: drawn.map(([, points]) =>
			points
				.split(" ")
				.map((point) =>
					point
						.split(",")
						.map((at) => Math.round(Number(at) * 1000) / 1000)
						.join(","),
				)
				.join(" "),
		),
		fills: drawn.map(([, , fill]) => fill).join(" "),
		strokes: drawn.map(([, , , stroke]) => stroke).join(" "),
	};
}

describe("the approved Systems drawings", () => {
	for (const hull of ["courier", ...others] as const)
		for (const view of pinned[hull === "courier" ? "courier" : "neutral"])
			test(`${hull} is drawn as approved at yaw ${view.yaw}, whichever part is lit`, () => {
				for (const part of [0, 1, 2, 3])
					expect(roundedPolygons(schematic(hull, view.yaw, part))).toEqual({
						outlines: view.outlines,
						fills: view.fills[part],
						strokes: view.strokes[part],
					});
			});
});

test("no control is named after the Courier, because every deck hull prints the list", () => {
	expect(JSON.stringify(CONTROLS)).not.toMatch(/courier/i);
});
