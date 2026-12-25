import { describe, expect, test } from "bun:test";
import { displacedDocs } from "../scripts/eslint/displaced-docs.mjs";

const BASE = [
	"/** The hull the page asked for. */",
	"const ASKED = 1;",
	"class Game {",
	"	/** Plays one cue. */",
	"	play() {}",
	"}",
].join("\n");

const edit = (from: string, to: string) => {
	expect(BASE).toContain(from);
	return displacedDocs(BASE, BASE.replace(from, to));
};

describe("displacedDocs", () => {
	test("reports a declaration inserted between a doc and its subject", () => {
		expect(edit("const ASKED", "const isDeck = 2;\nconst ASKED")).toEqual([
			{ line: 1, from: "ASKED", to: "isDeck" },
		]);
	});

	test("reports a method inserted under another method's doc", () => {
		expect(edit("	play()", "	detonate() {}\n	play()")).toEqual([
			{ line: 4, from: "Game.play", to: "Game.detonate" },
		]);
	});

	test("a declaration inserted above the doc or below its subject is fine", () => {
		expect(edit("/** The hull", "const isDeck = 2;\n/** The hull")).toEqual([]);
		expect(edit("ASKED = 1;", "ASKED = 1;\nconst isDeck = 2;")).toEqual([]);
	});

	test("a renamed or exported subject keeps its doc", () => {
		expect(edit("const ASKED", "const ASKED_HULL")).toEqual([]);
		expect(edit("const ASKED", "export const ASKED")).toEqual([]);
	});

	test("putting a displaced doc back is not a displacement", () => {
		const wrong = "/** Lit pixels. */\nconst other = 1;\nconst lit = 2;";
		const right = "const other = 1;\n/** Lit pixels. */\nconst lit = 2;";
		expect(displacedDocs(wrong, right)).toEqual([]);
		expect(displacedDocs(right, wrong)).toEqual([]);
	});

	test("the same words on two declarations identify neither", () => {
		const twice = "/** Same. */\nconst a = 1;\n/** Same. */\nconst b = 2;";
		expect(
			displacedDocs(twice, twice.replace("const a", "const c = 3;\nconst a")),
		).toEqual([]);
	});
});
