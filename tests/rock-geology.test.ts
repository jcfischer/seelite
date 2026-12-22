import { expect, test } from "bun:test";
import { fieldRocks, systemFields } from "../src/asteroid-field";
import { rockArchetype } from "../src/field-lod";
import { generateGalaxy } from "../src/galaxy";
import { fieldGeology, rockGeology } from "../src/rock-geology";
import { rockContents } from "../src/rock-survey";
import { generateContents } from "../src/system";

const names = ["carbonaceous", "stony", "metallic"] as const;
test("the three field mixes preserve the approved percentages", () => {
	const weights = [
		[85, 13, 2],
		[15, 80, 5],
		[5, 20, 75],
	];
	for (const [i, dominant] of names.entries()) {
		const counts = [0, 0, 0];
		for (let a = 0; a < 100; a++)
			for (let b = 0; b < 100; b++) {
				const family = rockGeology(dominant, (a + 0.5) / 100, (b + 0.5) / 100);
				counts[names.indexOf(family)]++;
			}
		counts.forEach((n, j) =>
			expect(Math.abs(n / 100 - weights[i][j])).toBeLessThan(0.5),
		);
	}
});
test("field populations show all sixteen forms and metallic rocks favour better surveys", () => {
	const forms = names.map(() => new Set<number>());
	const dominant = new Set<string>();
	const rich = [0, 0, 0],
		total = [0, 0, 0];
	for (const record of generateGalaxy(0x5ee11e, 0).systems.slice(0, 70)) {
		for (const plan of systemFields(record, generateContents(record))) {
			const family = fieldGeology(record.seed, plan.slot);
			dominant.add(family);
			const rocks = fieldRocks(record, plan);
			expect(rocks.filter((r) => r.geology === family).length).toBeGreaterThan(
				rocks.length * 0.6,
			);
			for (const rock of rocks) {
				const i = names.indexOf(rock.geology);
				forms[i].add(rockArchetype(rock));
				total[i]++;
				if (
					rockContents(record.seed, plan.slot, plan.profile, rock).grade ===
					"rich"
				)
					rich[i]++;
			}
		}
	}
	expect(dominant.size).toBe(3);
	expect(forms.map((f) => f.size)).toEqual([6, 5, 5]);
	expect(new Set(forms.flatMap((f) => [...f])).size).toBe(16);
	expect(rich[2] / total[2]).toBeGreaterThan(rich[0] / total[0]);
});

test("the geological breaks include the lower end of each band", () => {
	for (const [family, lo, hi] of [
		["carbonaceous", 0.85, 0.98],
		["stony", 0.15, 0.95],
		["metallic", 0.05, 0.25],
	] as const) {
		for (const [rank, expected] of [
			[lo - 0.00001, "carbonaceous"],
			[lo + 0.00001, "stony"],
			[hi - 0.00001, "stony"],
			[hi + 0.00001, "metallic"],
		] as const) {
			const mid =
				rank < 0.5 ? Math.sqrt(rank / 2) : 1 - Math.sqrt((1 - rank) / 2);
			expect(rockGeology(family, mid, mid)).toBe(expected);
		}
	}
});
test("each geology uses the corresponding export range", () => {
	for (let seed = 0; seed < 60; seed++) {
		expect(rockArchetype({ geology: "carbonaceous", shapeSeed: seed })).toBe(
			seed % 6,
		);
		expect(rockArchetype({ geology: "stony", shapeSeed: seed })).toBe(
			6 + (seed % 5),
		);
		expect(rockArchetype({ geology: "metallic", shapeSeed: seed })).toBe(
			11 + (seed % 5),
		);
	}
});

test("survey ranks on the boundary belong to the next family", () => {
	const atFive = Math.sqrt(0.1) / 2;
	expect(rockGeology("metallic", atFive, atFive)).toBe("stony");
	expect(rockGeology("carbonaceous", 0.9, 0.9)).toBe("metallic");
});
