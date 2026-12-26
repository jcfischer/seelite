import { expect, test } from "bun:test";
import { stationFormsForSystem } from "../src/station-form";
test("the Metropolis requires an Assembly, rich industry and TL13 or higher", () => {
	const pick = (seed: number, economy: number, displayTL: number) =>
		stationFormsForSystem({ seed, economy, displayTL }).trade;
	expect(pick(0, 0, 13)).toBe("f");
	expect(pick(0, 0, 14)).toBe("f");
	expect(pick(0, 0, 12)).toBe("d");
	expect(pick(0, 1, 13)).toBe("d");
	expect(pick(1, 0, 13)).toBe("e");
});
