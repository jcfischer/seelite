import { describe, expect, test } from "bun:test";
import { Linter } from "eslint";
import { seeliteLint } from "../scripts/eslint/seelite.mjs";

const linter = new Linter({ configType: "flat" });

function late(code: string): number[] {
	return linter
		.verify(code, [{ files: ["**/*.ts"], ...seeliteLint }], "x.ts")
		.filter((m) => m.ruleId === "seelite/imports-first")
		.map((m) => m.line);
}

describe("seelite/imports-first", () => {
	test("flags every import below the first other statement", () => {
		const code = [
			'import a from "./a";',
			"a();",
			'import b from "./b";',
			'import type { C } from "./c";',
		].join("\n");
		expect(late(code)).toEqual([3, 4]);
	});

	test("keeps a block of imports, after a directive too", () => {
		expect(
			late('"use strict";\nimport a from "./a";\nimport "./b";\na();'),
		).toEqual([]);
	});

	test("a re-export or a dynamic import is not an import statement", () => {
		expect(
			late('export { a } from "./a";\nconst b = await import("./b");'),
		).toEqual([]);
	});
});
