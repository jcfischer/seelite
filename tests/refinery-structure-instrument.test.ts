import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { STATION_TYPES } from "../src/station";
import { generateGalaxy } from "../src/galaxy";
import { generateContents } from "../src/system";
import { assertRefineryStructureWork } from "../scripts/lib/refinery-structure-work.mjs";

const source = readFileSync(
	new URL("../scripts/measure-refinery-structure.mjs", import.meta.url),
	"utf8",
);
test("focused refinery instrument selects an actual station type", () => {
	const types = [...source.matchAll(/s\.type === "([^"]+)"/g)].map((m) => m[1]);
	expect(types.length).toBeGreaterThan(0);
	for (const type of types)
		expect(STATION_TYPES.some((t) => t === type)).toBe(true);
});
test("all four focused instrument systems contain their requested refinery form", () => {
	const fixtures = [
		...source.matchAll(/\["([abcd])", (\d+), "(warren|collar|spar|works)"\]/g),
	];
	expect(fixtures).toHaveLength(4);
	const galaxy = generateGalaxy(42, 0);
	for (const [, form, index] of fixtures) {
		const refinery = generateContents(
			galaxy.systems[Number(index)],
		).stations.find((s) => s.type === "refinery");
		expect(refinery?.formId === form).toBe(true);
	}
});

for (const [form, triangles] of [
	["a", 1692],
	["b", 8400],
	["c", 2328],
	["d", 1656],
] as const) {
	test(`${form}: submitted work requires all four draws and the complete triangle count`, () => {
		const before = { calls: 125, triangles: 234567 };
		const after = {
			calls: before.calls + 4,
			triangles: before.triangles + triangles,
		};
		expect(() =>
			assertRefineryStructureWork(form, before, after),
		).not.toThrow();
		for (const delta of [0, 1, 3, 5])
			expect(() =>
				assertRefineryStructureWork(form, before, {
					...after,
					calls: before.calls + delta,
				}),
			).toThrow("added draw calls");
		for (const delta of [0, 1, triangles - 1, triangles + 1])
			expect(() =>
				assertRefineryStructureWork(form, before, {
					...after,
					triangles: before.triangles + delta,
				}),
			).toThrow("added triangles");
	});
}
