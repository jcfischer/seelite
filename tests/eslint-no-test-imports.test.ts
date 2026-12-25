import { expect, test } from "bun:test";
import { Linter } from "eslint";
import { seeliteLint, testLint } from "../scripts/eslint/seelite.mjs";

test("a test file may import a helper and never another test file", () => {
	const code = [
		'import "./missing-shipment-loss.test";',
		'import { rows } from "../tests/market.test.ts";',
		'import { fixture } from "./helpers/shipment-incident";',
		"rows(fixture);",
	].join("\n");
	const lines = new Linter({ configType: "flat" })
		.verify(
			code,
			[{ files: ["**/*.ts"], ...seeliteLint }, testLint],
			"tests/x.test.ts",
		)
		.filter((m) => m.ruleId === "no-restricted-imports")
		.map((m) => m.line);
	expect(lines).toEqual([1, 2]);
});
