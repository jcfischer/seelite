import { expect, test } from "bun:test";
import { checkPlan, clauseRows } from "../scripts/lib/destination-run.mjs";

const runner = async () => {};
const complete = clauseRows.map((row) => [row.key, runner]);

test("a plan with one runner for every report row passes in any order", () => {
	expect(() => checkPlan([...complete].reverse())).not.toThrow();
});

test("a report row with no runner is refused", () => {
	expect(() => checkPlan(complete.filter(([key]) => key !== "death"))).toThrow(
		"death has no runner",
	);
});

test("a report row with two runners is refused", () => {
	expect(() => checkPlan([...complete, ["death", runner]])).toThrow(
		"death has more than one runner",
	);
});

test("a runner with no report row is refused", () => {
	expect(() => checkPlan([...complete, ["deaths", runner]])).toThrow(
		"deaths has no report row",
	);
});
