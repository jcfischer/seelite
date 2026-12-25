import { describe, expect, test } from "bun:test";
import { fieldRocks, systemFields } from "../src/asteroid-field";
import {
	canonicalDeposits,
	depositKey,
	emptyDeposits,
	isDerivable,
	parseDeposits,
	rebasedRow,
} from "../src/deposit-state";
import { generateGalaxy } from "../src/galaxy";
import { generateContents } from "../src/system";

const fixture = () => {
	for (const record of generateGalaxy(1, 0).systems) {
		const field = systemFields(record, generateContents(record))[0];
		if (field)
			return {
				record,
				key: depositKey(
					record.index,
					field.id,
					fieldRocks(record, field)[0].slot,
				),
			};
	}
	throw new Error("fixture has no fields");
};

describe("water debits in a deposit row", () => {
	test("only a positive debit is kept, and it stamps the time", () => {
		const row = (water?: number) =>
			rebasedRow(undefined, undefined, undefined, 50, water);
		expect(row(5)).toStrictEqual({ water: 5, at: 50 });
		expect(row(0)).toStrictEqual({});
		expect(row(-1)).toStrictEqual({});
		expect(row()).toStrictEqual({});
	});

	test("any one debit stamps the time and a survey alone does not", () => {
		expect(rebasedRow(2, undefined, undefined, 50)).toStrictEqual({
			surface: 2,
			at: 50,
		});
		expect(rebasedRow(undefined, 2, undefined, 50)).toStrictEqual({
			deep: 2,
			at: 50,
		});
		expect(rebasedRow(undefined, undefined, 40, 50)).toStrictEqual({
			surveyedAt: 40,
		});
	});

	test("a row is live until its water has recovered", () => {
		expect(isDerivable({ water: 5, at: 0 }, 0)).toBe(false);
		expect(isDerivable({ water: 5, at: 0 }, 3600)).toBe(true);
	});

	test("the debit survives the canonical form and a parse", () => {
		const { key } = fixture();
		for (const row of [{ water: 3, at: 10 }, { surveyedAt: 10 }]) {
			const canonical = canonicalDeposits(
				{ ...emptyDeposits(), rows: { [key]: row } },
				1,
				0,
			);
			expect(canonical?.rows[key]).toStrictEqual(row);
			expect(
				parseDeposits(JSON.parse(JSON.stringify(canonical)), 1, 0, 10).rows[
					key
				],
			).toStrictEqual(row);
		}
	});

	test("a water debit with no time is refused by name", () => {
		const { key } = fixture();
		const canonical = canonicalDeposits(
			{ ...emptyDeposits(), rows: { [key]: { water: 3, at: 10 } } },
			1,
			0,
		);
		expect(() =>
			parseDeposits({ ...canonical, rows: { [key]: { water: 3 } } }, 1, 0, 10),
		).toThrow(`${key}.at`);
	});
});
