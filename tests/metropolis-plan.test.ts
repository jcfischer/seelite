import { describe, expect, test } from "bun:test";
import {
	CAPACITY,
	createGrowthPlan,
	SPINE_OFFSET_M,
	towerRadius,
	annexOffset,
	type GrowthModule,
} from "../src/metropolis-plan";

describe("metropolis expansion", () => {
	test("each district follows its parent in deterministic construction order", () => {
		for (let seed = 0; seed < 16; seed++) {
			const plan = createGrowthPlan(seed);
			expect(plan.modules).toHaveLength(CAPACITY);
			expect(plan.fallback).toBe(false);
			expect(createGrowthPlan(seed)).toEqual(plan);
			const built = plan.modules;
			const ids = new Set<string>(["spine"]);
			for (const module of built) {
				expect(ids.has(module.parentId)).toBe(true);
				expect(ids.has(module.id)).toBe(false);
				ids.add(module.id);
				expect(Math.abs(module.x)).toBeLessThan(1400);
				expect(
					Math.abs(module.y) - module.radius > 35 ||
						Math.abs(module.x) - module.radius > 60,
				).toBe(true);
			}
		}
	});
	test("districts occupy all four radial sectors with unequal reach", () => {
		const plan = createGrowthPlan(47);
		const sectors = new Map<string, number>();
		for (const m of plan.modules) {
			const key = m.angle + ":" + m.side;
			sectors.set(
				key,
				Math.max(sectors.get(key) ?? 0, Math.hypot(m.y, m.z + 170)),
			);
		}
		expect(sectors.size).toBe(4);
		expect(new Set([...sectors.values()].map(Math.round)).size).toBeGreaterThan(
			1,
		);
	});
	test("seed changes modules without moving the fixed socket lattice", () => {
		const a = createGrowthPlan(1),
			b = createGrowthPlan(2);
		expect(a.modules.map((m) => m.kind)).not.toEqual(
			b.modules.map((m) => m.kind),
		);
		const sockets = (ms: GrowthModule[]) =>
			ms.map(({ id, x, y, z, parentId }) => ({ id, x, y, z, parentId }));
		expect(sockets(a.modules)).toEqual(sockets(b.modules));
	});
	test("invalid seeds are refused, never silently rerolled or rounded", () => {
		for (const n of [-1, 1.5, NaN, Infinity, 2 ** 32])
			expect(() => createGrowthPlan(n)).toThrow("seed must be uint32");
	});
});

test("the approved study keeps each seed's district mix and order", () => {
	const layouts = new Map([
		[0, "hueuheetuhehteteetehhetttthuheethetthhetee"],
		[1, "heehhuetthuhethheeetthhheteeeehhtheeeethhh"],
		[47, "eetuteeuehhueeehehettthueeehuuuhhteeuhehte"],
		[0xffffffff, "uuhutetehhhtehhehhhehhteheetehhuthtehuheth"],
	]);
	for (const [seed, expected] of layouts) {
		const plan = createGrowthPlan(seed);
		expect(plan.seed).toBe(seed);
		expect(plan.version).toBe(2);
		expect(plan.modules.map((m) => m.kind[0]).join("")).toBe(expected);
	}
});

test("districts follow the study's radial sockets, diameters and end caps", () => {
	expect(SPINE_OFFSET_M).toBe(-240);
	for (const seed of [0, 1, 2, 47, 66]) {
		const { modules } = createGrowthPlan(seed);
		const parents = new Set(modules.map((m) => m.parentId));
		for (const m of modules) {
			const col = m.x / 430;
			const alongY = Number.isInteger(col / 2);
			const reach = m.side * (400 + m.tier * 240);
			expect(m.y).toBeCloseTo(alongY ? reach : 0);
			expect(m.z).toBeCloseTo(alongY ? -170 : reach - 170);
			expect(m.id).toBe("district-" + col + "-" + m.side + "-" + m.tier);
			expect(m.terminal).toBe(!parents.has(m.id));
			const sizes = {
				habitat: 110,
				utilities: 110,
				exchange: 135,
				terrace: 175,
			};
			const central = col === 0 && m.kind !== "terrace";
			expect(m.radius).toBe(sizes[m.kind] + (central ? 25 : 0));
			const radius = m.radius * [1, 0.83, 1.08, 0.91, 1, 0.83][m.tier];
			expect(towerRadius(m)).toBeCloseTo(radius);
			if (m.kind === "utilities" || (!m.terminal && m.tier % 2 === 1))
				expect(annexOffset(m)).toBeNull();
			else
				expect(annexOffset(m)).toBeCloseTo(
					(m.tier % 2 === 1 ? -0.6 : 0.6) * radius,
				);
		}
	}
});
