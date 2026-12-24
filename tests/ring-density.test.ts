import { test, expect, spyOn } from "bun:test";
import { ringDensity } from "../src/ring-density";
test("EDVESO radial opacity samples pin both rim tapers, core, braid and resonances", () => {
	for (const [fraction, density] of [
		[-0.1, 0],
		[0, 0],
		[0.04, 0.18040536958550918],
		[0.13, 0.5305163705622706],
		[0.22, 0.9557050596810508],
		[0.39, 0.1567839097534039],
		[0.45, 1],
		[0.59, 0.9572891071302935],
		[0.65, 0.46599373253362225],
		[0.67, 0],
		[0.69, 0.5228173746558212],
		[0.94, 0.27122957034407313],
		[1, 0],
		[1.1, 0],
	]) {
		expect(ringDensity(fraction, 939 / 97)).toBeCloseTo(density, 10);
	}
});
test("tiles touching either rim skip the braid entirely outside the open annulus", () => {
	const braid = spyOn(Math, "cos");
	try {
		for (const t of [-0.01, 0, 1, 1.01]) expect(ringDensity(t, 0)).toBe(0);
		expect(braid).not.toHaveBeenCalled();
		expect(ringDensity(0.01, 0)).toBeCloseTo(0.014113858573307093, 12);
		expect(braid).toHaveBeenCalledTimes(1);
	} finally {
		braid.mockRestore();
	}
});
