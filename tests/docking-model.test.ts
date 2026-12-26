import { describe, expect, test } from "bun:test";
import {
	checkDockingModel,
	DEEP_PROFILES,
	describeDockingViolation,
	UNIT_PROFILES,
} from "./helpers/docking-model";

const profiles =
	process.env.DOCKING_MODEL_DEEP === "1" ? DEEP_PROFILES : UNIT_PROFILES;

describe("docking clearance, the docking computer and the launch hold, every interleaving within bounds", () => {
	const reached = new Map<string, number>();

	for (const [name, bounds] of Object.entries(profiles))
		test(`${name}: no event order demotes a live grant, shows a refusal on an engaged computer, loses a held launch's place or a closing pilot's turn, leaves a launch without priority or its turn open, or moves a docked ship's berth`, async () => {
			const result = await checkDockingModel(bounds);
			const report = result.violations
				.map(describeDockingViolation)
				.join("\n\n");
			expect(report).toBe("");
			expect(result.states).toBeGreaterThan(1000);
			for (const [name, count] of Object.entries(result.observed))
				reached.set(name, (reached.get(name) ?? 0) + count);
		}, 600_000);

	test("the profiles between them reach every case an invariant guards", () => {
		expect(reached.size).toBeGreaterThan(0);
		expect([...reached].filter(([, count]) => count === 0)).toEqual([]);
	});
});
