import { expect, test } from "bun:test";
import { parseBootTimeout } from "../scripts/lib/capture-boot-timeout.mjs";
import { bootBudgetMs, bootedGame } from "../scripts/probe-guard.mjs";

function fakePage(full: boolean) {
	const timeouts: number[] = [];
	const page = {
		url: () =>
			`http://localhost:5173/play/?boot=direct${full ? "&models-full" : ""}`,
		waitForFunction: async (
			_predicate: unknown,
			_sky: unknown,
			options: { timeout: number },
		) => {
			timeouts.push(options.timeout);
		},
	};
	return { page, timeouts };
}

test("a missing capture timeout inherits the page budget and an override replaces it", async () => {
	for (const { raw, override } of [
		{ raw: undefined, override: undefined },
		{ raw: "4321", override: 4321 },
		{ raw: "8765", override: 8765 },
	]) {
		const timeout = parseBootTimeout(raw);
		expect(timeout).toBe(override);
		for (const full of [false, true]) {
			const { page, timeouts } = fakePage(full);
			await bootedGame(page, timeout);
			expect(timeouts.length).toBeGreaterThan(0);
			for (const observed of timeouts)
				expect(observed).toBe(override ?? bootBudgetMs(page));
		}
	}
});

test("capture timeout overrides must be positive safe integers", () => {
	for (const raw of [
		"",
		"0",
		"-1",
		"NaN",
		"Infinity",
		"20000.5",
		"9007199254740992",
	])
		expect(() => parseBootTimeout(raw)).toThrow(
			"--boot-timeout-ms must be a positive integer",
		);
});
