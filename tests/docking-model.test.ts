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
	for (const [name, bounds] of Object.entries(profiles))
		test(`${name}: no event order demotes a live grant, shows a refusal on an engaged computer, or loses a held launch's place`, async () => {
			const result = await checkDockingModel(bounds);
			const report = result.violations
				.map(describeDockingViolation)
				.join("\n\n");
			expect(report).toBe("");
			expect(result.states).toBeGreaterThan(1000);
			const { observed } = result;
			expect({
				requestsOnLiveGrant: observed.requestsOnLiveGrant > 0,
				requestsOnFullStation: observed.requestsOnFullStation > 0,
				engagesAfterRefusal: observed.engagesAfterRefusal > 0,
				heldRetries: observed.heldRetries > 0,
				holdsCancelled: observed.holdsCancelled > 0,
			}).toEqual({
				requestsOnLiveGrant: true,
				requestsOnFullStation: true,
				engagesAfterRefusal: true,
				heldRetries: true,
				holdsCancelled: true,
			});
		}, 600_000);
});
