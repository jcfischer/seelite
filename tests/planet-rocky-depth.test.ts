import { expect, test } from "bun:test";
import {
	bakedFragmentFor,
	bakeFragmentFor,
	fragmentFor,
	reliefPathsFor,
} from "../src/planet-shaders";

test("desert dust stays view-dependent across the bake handoff", () => {
	const dust = "vec3(0.71, 0.32, 0.11)";
	const baked = bakedFragmentFor("desert");
	const start = baked.indexOf("float edge =");
	expect(start).toBeGreaterThan(baked.indexOf("vec3 col = shade"));
	const haze = baked.slice(start, baked.indexOf("col += emissive;")).trim();
	expect(haze).toContain(dust);
	for (const path of reliefPathsFor("desert"))
		expect(fragmentFor("desert", path)).toContain(haze);
	for (const channel of ["albedo", "normal"] as const)
		expect(bakeFragmentFor("desert", channel)).not.toContain(dust);
	expect(fragmentFor("venusian")).toContain(
		haze.replace(dust, "vec3(0.96, 0.63, 0.27)"),
	);
});

test("the baked classes use the same relief and ice response in both paths", () => {
	for (const [surface, pattern] of [
		["desert", "reliefNormal(p, N, 5.3)"],
		["ice", "reliefNormal(p, N, 4.2)"],
		["ice", "specMask  = 0.84"],
		["airless", "craterRelief(p, N, 4.4)"],
		["airless", "reliefNormal(p, N, 4.4)"],
	] as const) {
		for (const source of [
			fragmentFor(surface),
			bakeFragmentFor(surface, "albedo"),
			bakeFragmentFor(surface, "normal"),
		])
			expect(source.includes(pattern), pattern).toBe(true);
	}
});

test("the broad lava halo and hot core both supply their own emission", () => {
	const source = fragmentFor("lava");
	expect(source.includes("pow(crack, 5.0)")).toBe(true);
	expect(source.includes("rift(p, 1.9, 0.145)")).toBe(true);
	expect(source.includes("* halo * halo")).toBe(true);
});
