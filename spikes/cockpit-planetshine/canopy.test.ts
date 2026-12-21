import { expect, test } from "bun:test";
import { STATION_ORBIT_R_OVER_R as low } from "../../src/system";
import { sampleCanopy } from "./canopy";

const sample = (roll: number, phase = 35, bearing = 47) =>
	sampleCanopy({ roll, phase, bearing, distance: low });
test("a roll carries the parent and the light to the other side", () => {
	const right = sample(0),
		left = sample(180);
	expect(right.planet.x).toBeGreaterThan(0);
	expect(left.planet.x).toBeCloseTo(-right.planet.x);
	expect(right.energy).toBeGreaterThan(0);
	expect(right.energy).toBeCloseTo(left.energy, 6);
	expect(right.rays.reduce((x, v) => x + v.x, 0)).toBeGreaterThan(0);
	expect(left.rays.reduce((x, v) => x + v.x, 0)).toBeLessThan(0);
});
test("the sill cuts off the lower disk and the rear bulkhead blocks the whole planet", () => {
	expect(sample(-90, 0, 47).energy).toBe(0);
	expect(sample(90).energy).toBeGreaterThan(sample(-90).energy);
	expect(sample(0, 0, 180).energy).toBe(0);
});
test("night gives no light and roll preserves phase", () => {
	for (const roll of [0, 37, 90, 180, 270, 360]) {
		const { sun, planet, energy } = sample(roll, 180);
		expect(energy).toBe(0);
		expect(sun.dot(planet)).toBeCloseTo(1, 8);
		const half = sample(roll, 90);
		expect(half.planet.dot(half.sun)).toBeCloseTo(0, 8);
	}
});
