import { describe, expect, test } from "bun:test";
import { Linter } from "eslint";
import { unitsByValue } from "../scripts/eslint/probe-reads-page-constants.mjs";
import { probeLint, seeliteLint } from "../scripts/eslint/seelite.mjs";
import { AU_KM, C_KMS } from "../src/units";

const linter = new Linter({ configType: "flat" });

function restated(code: string, file = "scripts/probe-x.mjs"): string[] {
	return linter
		.verify(code, [{ files: ["**/*.mjs"], ...seeliteLint }, probeLint], file)
		.filter((m) => m.ruleId === "seelite/probe-reads-page-constants")
		.map((m) => `${m.line}: ${m.message}`);
}

describe("seelite/probe-reads-page-constants", () => {
	test("flags a market row count compared with a literal, naming CARGO_COMMODITIES", () => {
		const found = restated(
			"const ok = liveConsole.marketRows === 17 && marketRows.length === 32;",
		);
		expect(found).toHaveLength(2);
		for (const message of found) {
			expect(message).toContain("CARGO_COMMODITIES.length");
			expect(message).toContain("/src/market.ts");
			expect(message).toContain("instead of restating it");
		}
	});

	test("flags any rows count compared with a literal of three or more", () => {
		const code = "if (measured.rows.length === 17) {}\nif (5 <= rows) {}";
		expect(restated(code).map((m) => m.split(":")[0])).toEqual(["1", "2"]);
	});

	test("keeps small and named counts", () => {
		const code = [
			"const a = rows.length === 0 && flyRows === 1 && run.rows.length >= 2;",
			"const b = rows.length === CARGO_ROWS && items.length === 17;",
			"const c = rows.length > 100 && rows[3] === 7;",
			"const d = arrows.length === 4 && throws === 3 && borrows.length === 5;",
		].join("\n");
		expect(restated(code)).toEqual([]);
	});

	test("flags a distinctive unit value, naming it on window.__seelite.units", () => {
		const found = restated(
			"const C = 299792.458;\nconst far = -1.495978707e8;",
		);
		expect(found).toHaveLength(2);
		expect(found[0]).toContain("read units.C_KMS off window.__seelite");
		expect(found[0]).toContain("src/units.ts");
		expect(found[1]).toContain("units.AU_KM");
	});

	test("keeps round values a tolerance or timeout shares with a unit", () => {
		expect(
			restated(
				"const ok = err < 1e-5 && dt === 0.1 && wait(2000) && f * 1.05;",
			),
		).toEqual([]);
	});

	test("reads the units it names from src/units.ts", () => {
		const byValue = unitsByValue();
		expect(byValue.get(C_KMS)).toBe("C_KMS");
		expect(byValue.get(AU_KM)).toBe("AU_KM");
		expect(byValue.has(0.1)).toBe(false);
	});

	test("flags a seed named in a string or a template", () => {
		const code = [
			'bail("seed 47 has the trade station this probe is written against");',
			"const url = `${origin}/?seed=481&raider=off`;",
		].join("\n");
		const found = restated(code);
		expect(found).toHaveLength(2);
		expect(found[0]).toContain("seed 47");
		expect(found[0]).toContain("read world.seed off window.__seelite");
	});

	test("keeps a seed declared once and built into the text", () => {
		const code = [
			"const SEED = 481;",
			"const url = gameUrl(origin, { seed: SEED });",
			"bail(`seed ${SEED} has the trade station`);",
		].join("\n");
		expect(restated(code)).toEqual([]);
	});

	test("binds only the browser probes", () => {
		const code = 'const ok = rows.length === 17 && "seed 47";';
		expect(restated(code, "scripts/measure-x.mjs")).toEqual([]);
		expect(restated(code, "scripts/lib/probe-x.mjs")).toEqual([]);
	});
});
