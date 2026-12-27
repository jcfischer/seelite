import { expect, test } from "bun:test";
import { planetLimbEdge } from "../scripts/lib/planet-limb.mjs";

test("dark clouds inside the disc do not replace the outer limb", () => {
	const row = Array(451).fill(0);
	row.fill(64, 246);
	row.splice(293, 3, 9, 7, 8);
	expect(planetLimbEdge(row)).toBe(246);
});

test("isolated background differences do not replace the limb", () => {
	const row = Array(451).fill(0);
	row.fill(64, 246);
	row[50] = 20;
	row[80] = 20;
	row[81] = 20;
	expect(planetLimbEdge(row)).toBe(246);
});

test("a foreground obstruction leaves the detected edge displaced", () => {
	const row = Array(451).fill(0);
	row.fill(64, 296);
	expect(planetLimbEdge(row)).toBe(296);
});

test("a missing planet has no limb", () => {
	expect(planetLimbEdge(Array(451).fill(0))).toBe(-1);
});

test("three adjacent pixels must reach the existing contrast floor", () => {
	expect(planetLimbEdge([0, 9, 10, 10, 10])).toBe(2);
	expect(planetLimbEdge([0, 10, 10])).toBe(-1);
	expect(planetLimbEdge([])).toBe(-1);
});
