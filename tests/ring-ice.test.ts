import { expect, test } from "bun:test";
import {
	iceFamilies,
	iceFamily,
	iceSurface,
	ringHeightfield,
} from "../src/ring-ice";
import { fnv1a } from "../src/rng";
import { dirOf, ROCK_HEIGHTFIELD_RES } from "../src/rock-heightfields";

test("the five approved drill surfaces retain their shape on all six faces and repeat by family", () => {
	const fingerprints = [
		2060507248, 3167124295, 186746345, 3044121334, 14000163,
	];
	expect(iceFamilies).toBe(fingerprints.length);
	for (const [shapeSeed, expected] of fingerprints.entries()) {
		const h = ringHeightfield({ shapeSeed });
		const twin = { shapeSeed: shapeSeed + 3 * iceFamilies };
		expect(iceFamily(twin)).toBe(shapeSeed);
		expect(ringHeightfield(twin)).toBe(h);
		expect(h.res).toBe(ROCK_HEIGHTFIELD_RES);
		expect(h.r.length).toBe(6 * h.res ** 2);
		expect(fnv1a(Array.from(h.r, (r) => Math.round(r * 10000)).join(","))).toBe(
			expected,
		);
	}
});
test("each face samples its own texel centres and outward directions tangent to cuts stay finite", () => {
	for (let k = 0; k < iceFamilies; k++) {
		const { res, r } = ringHeightfield({ shapeSeed: k });
		for (let f = 0; f < 6; f++) {
			const i = 19,
				j = 44;
			const dir = dirOf(f, (2 * i + 1) / res - 1, (2 * j + 1) / res - 1);
			const sample = iceSurface(k, dir);
			expect(r[(f * res + j) * res + i]).toBeCloseTo(sample.radius, 6);
			expect(Number.isFinite(sample.fault)).toBeTrue();
		}
		for (const x of [0, -0])
			for (const z of [0, -0]) {
				const cut = iceSurface(k, [x, -1, z]);
				expect(cut.radius).toBeGreaterThan(0);
				expect(cut.radius).toBeLessThanOrEqual(1);
			}
	}
});
