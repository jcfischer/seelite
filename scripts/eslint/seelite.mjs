import tsParser from "@typescript-eslint/parser";
import { importsFirst } from "./imports-first.mjs";
import { noComments } from "./no-comments.mjs";
import { noStackedDocs } from "./no-stacked-docs.mjs";
import { probeReadsPageConstants } from "./probe-reads-page-constants.mjs";

/** @type {import("eslint").ESLint.Plugin} */
export const seelite = {
	rules: {
		"imports-first": importsFirst,
		"no-comments": noComments,
		"no-stacked-docs": noStackedDocs,
		"probe-reads-page-constants": probeReadsPageConstants,
	},
};

/**
 * The lint settings for every source file, shared by `eslint.config.mjs` and
 * the rule's tests so the tests run what CI runs.
 * @type {import("eslint").Linter.Config}
 */
export const seeliteLint = {
	linterOptions: { noInlineConfig: true },
	languageOptions: { parser: tsParser },
	plugins: { seelite },
	rules: {
		"seelite/imports-first": "error",
		"seelite/no-comments": "error",
		"seelite/no-stacked-docs": "error",
		"max-params": ["error", 5],
		"no-nested-ternary": "error",
	},
};

/**
 * The rules that bind only the browser probes, which read the page they test.
 * @type {import("eslint").Linter.Config}
 */
export const probeLint = {
	files: ["scripts/probe-*.mjs"],
	plugins: { seelite },
	rules: { "seelite/probe-reads-page-constants": "error" },
};

/**
 * A test file that imports another registers its tests a second time, under a
 * name that is not theirs.
 * @type {import("eslint").Linter.Config}
 */
export const testLint = {
	files: ["tests/**/*.{ts,mjs}", "scripts/**/*.test.ts"],
	rules: {
		"no-restricted-imports": [
			"error",
			{
				patterns: [
					{
						regex: "\\.test(?:\\.ts)?$",
						message:
							"Importing a test file runs its tests again under this one. Share a fixture through tests/helpers/. The mutation job selects a changed test by itself; list a lasting pairing in `supplements` (scripts/mutation-changed.ts).",
					},
				],
			},
		],
	},
};
