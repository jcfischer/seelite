import { describe, expect, test } from "bun:test";
import {
	checkSaveRestoreModel,
	DEEP_PROFILES,
	describeViolation,
	UNIT_PROFILES,
} from "./helpers/save-restore-model";

const profiles =
	process.env.SAVE_MODEL_DEEP === "1" ? DEEP_PROFILES : UNIT_PROFILES;

describe("the save, checkpoint and death-restore path, every interleaving within bounds", () => {
	for (const [name, bounds] of Object.entries(profiles))
		test(`${name}: no event order breaks a death restore, a committed transaction, a purchase, a request's pay, the uncertain refusal or the first checkpoint`, async () => {
			const result = await checkSaveRestoreModel(bounds);
			const report = result.violations.map(describeViolation).join("\n\n");
			expect(report).toBe("");
			expect(result.states).toBeGreaterThan(1000);
			const { observed } = result;
			const reached = {
				launchRestores: observed.launchRestores > 0,
				firstLifeRestores: observed.firstLifeRestores > 0,
				committed: bounds.commits === 0 || observed.committed > 0,
				uncertain:
					bounds.commits === 0 ||
					bounds.readFailures === 0 ||
					observed.uncertain > 0,
				refused:
					bounds.commits < 2 ||
					bounds.readFailures === 0 ||
					observed.refused > 0,
				reloads: bounds.reloads === 0 || observed.reloads > 0,
				buysHeld:
					bounds.buys === 0 || bounds.commits === 0 || observed.buysHeld > 0,
				settlesHeld:
					bounds.settles === 0 ||
					bounds.commits === 0 ||
					observed.settlesHeld > 0,
			};
			expect(reached).toEqual({
				launchRestores: true,
				firstLifeRestores: true,
				committed: true,
				uncertain: true,
				refused: true,
				reloads: true,
				buysHeld: true,
				settlesHeld: true,
			});
		}, 600_000);
});
