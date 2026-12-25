import { describe, expect, test } from "bun:test";
import { debitSurface, debitWater } from "../src/rock-extraction";

const row = { surface: 30, deep: 40, water: 50, surveyedAt: 5, at: 0 };

describe("water debits", () => {
	test("a first cut opens the row", () => {
		expect(debitWater(undefined, 100, 4)).toStrictEqual({ water: 4, at: 100 });
	});

	test("a later cut rebases every debit and keeps the survey", () => {
		expect(debitWater(row, 3600, 4)).toStrictEqual({
			surface: 20,
			deep: 30,
			water: 44,
			surveyedAt: 5,
			at: 3600,
		});
		expect(debitSurface(row, 3600, 4)).toStrictEqual({
			surface: 24,
			deep: 30,
			water: 40,
			surveyedAt: 5,
			at: 3600,
		});
	});

	test("a row with no water gains none from an ore cut", () => {
		expect(debitSurface({ surface: 3, at: 0 }, 0, 1)).toStrictEqual({
			surface: 4,
			at: 0,
		});
		expect(debitWater({ surveyedAt: 5 }, 9, 1)).toStrictEqual({
			water: 1,
			surveyedAt: 5,
			at: 9,
		});
	});
});
