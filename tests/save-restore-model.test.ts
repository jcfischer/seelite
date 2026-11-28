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
		test(`${name}: no event order breaks a death restore, a committed transaction, the uncertain refusal or the first checkpoint`, async () => {
			const result = await checkSaveRestoreModel(bounds);
			const report = result.violations.map(describeViolation).join("\n\n");
			expect(report).toBe("");
			expect(result.states).toBeGreaterThan(1000);
		}, 600_000);
});
