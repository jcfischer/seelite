import { expect, test } from "bun:test";
import { STATION_ORBIT_R_OVER_R as low } from "../../src/system";
import { diskLight } from "./light";

function at(phase: number, distance = low) {
	const rays = diskLight(distance, phase);
	const flux = (x: number, y: number, z: number) =>
		rays.reduce((sum, r) => sum + Math.max(0, x * r.x + y * r.y + z * r.z), 0);
	return {
		front: flux(0, 0, 1),
		back: flux(0, 0, -1),
		east: flux(1, 0, 0),
		west: flux(-1, 0, 0),
	};
}
test("full phase is symmetric, bounded by projected area, and reaches grazing surfaces", () => {
	const day = at(0);
	expect(day.front).toBeGreaterThan(0.8 / low ** 2);
	expect(day.front).toBeLessThan(1 / low ** 2);
	expect(day.back).toBe(0);
	expect(day.east).toBeGreaterThan(0);
	expect(day.east).toBeCloseTo(day.west, 8);
});
test("phase shifts the light toward the illuminated limb and vanishes on the night side", () => {
	const half = at(90);
	expect(half.front).toBeGreaterThan(0);
	expect(half.front).toBeLessThan(at(45).front);
	expect(half.east).toBeGreaterThan(half.west);
	expect(at(180).front).toBe(0);
	expect(at(150).front).toBe(0);
});
test("distant disk approaches inverse square falloff", () => {
	expect(at(0, 100).front / at(0, 200).front).toBeCloseTo(4, 1);
	expect(at(0, 10).front).toBeLessThan(at(0).front / 30);
});
