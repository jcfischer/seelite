import { expect, test } from "bun:test";
import { HANDOFF_HYSTERESIS, HANDOFF_KM, massiveLayerFor } from "../src/units";

test("a remote giant's annulus crosses the camera seam before the far camera clips its ice", () => {
	const surface = 5 * HANDOFF_KM;
	const band = HANDOFF_KM * ((1 + HANDOFF_HYSTERESIS) / 2);
	expect(massiveLayerFor("far", surface)).toBe("far");
	expect(massiveLayerFor("far", surface, 0)).toBe("approach");
	expect(massiveLayerFor("far", surface, HANDOFF_KM)).toBe("approach");
	expect(massiveLayerFor("far", surface, band)).toBe("far");
	expect(massiveLayerFor("approach", surface, band)).toBe("approach");
	expect(massiveLayerFor("approach", surface, surface)).toBe("far");
	expect(massiveLayerFor("far", 1, surface)).toBe("approach");
});
