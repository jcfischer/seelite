import { describe, expect, test } from "bun:test";
import {
	type SurveyReading,
	surveyLine,
	surveyReading,
} from "../src/rock-survey";
import { v3 } from "../src/vec3";

const reading: SurveyReading = {
	family: "silicate",
	grade: "rich",
	surfaceLeftT: 9,
	deepLeftT: 3,
	deepDir: null,
	iceT: 50,
	waterTakenT: 0,
	ageS: 0,
	expiresInS: 10,
};

describe("the survey line", () => {
	test("an ore reading is family, grade and tonnes, with the deep seam", () => {
		expect(surveyLine(reading, false)).toMatch(/^SILICATE \S+ · 9 T$/);
		expect(surveyLine({ ...reading, deepDir: v3(1, 0, 0) }, false)).toMatch(
			/^SILICATE \S+ · 9 T · DEEP 3 T$/,
		);
	});

	test("an ice reading leads with the ice and water left", () => {
		const ore = surveyLine(reading, false);
		expect(surveyLine(reading, true)).toBe(
			`ICE 50 T → WATER 40 T · CORE ${ore}`,
		);
		expect(surveyLine({ ...reading, waterTakenT: 4 }, true)).toBe(
			`ICE 45 T → WATER 36 T · CORE ${ore}`,
		);
		expect(surveyLine({ ...reading, waterTakenT: 41 }, true)).toBe(
			`ICE 0 T → WATER 0 T · CORE ${ore}`,
		);
	});

	test("the reading carries the recovered water debit", () => {
		const contents = {
			family: "silicate",
			grade: "rich",
			surfaceT: 50,
			deepT: 0,
			deepDir: null,
		} as const;
		const at = (row: object) =>
			surveyReading(contents, { surveyedAt: 0, ...row }, 3600, 24)?.waterTakenT;
		expect(at({})).toBe(0);
		expect(at({ water: 30, at: 0 })).toBe(20);
	});
});
