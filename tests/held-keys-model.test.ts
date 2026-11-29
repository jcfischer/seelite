import { expect, test } from "bun:test";
import {
	checkHeldKeysModel,
	describeHeldKeysViolation,
} from "./helpers/held-keys-model";

test("no interleaving of keys, focus, visibility and screens leaves a key held that the window cannot release", async () => {
	const result = await checkHeldKeysModel();
	expect(result.violations.map(describeHeldKeysViolation).join("\n\n")).toBe(
		"",
	);
	expect(result.states).toBeGreaterThan(250);
	const unreached = Object.entries(result.observed)
		.filter(([, count]) => count === 0)
		.map(([name]) => name);
	expect(unreached).toEqual([]);
});

test("reading the eject off the flight set breaks the physical promise (#710)", async () => {
	const result = await checkHeldKeysModel({ separatePhysical: false });
	expect(result.violations.map((v) => v.invariant)).toContain(
		"physical-cleared-only-by-keyup",
	);
});
