import { expect, test } from "bun:test";
import { parentDiskLight } from "../src/planetshine";
import { dot, v3 } from "../src/vec3";

const parent = { pos: v3(), radiusKm: 1, surface: "terran" as const };
const receiver = v3(0, 0, -2);
const flux = (
	sample: NonNullable<ReturnType<typeof parentDiskLight>>,
	normal = v3(0, 0, 1),
) => sample.rays.reduce((sum, ray) => sum + Math.max(0, dot(ray, normal)), 0);

test("four weighted directions illuminate faces toward the real parent", () => {
	const full = parentDiskLight(receiver, parent, v3(0, 0, -100))!;
	expect(full.rays).toHaveLength(4);
	expect(flux(full)).toBeGreaterThan(0.8 / 4);
	expect(flux(full, v3(0, 0, -1))).toBe(0);
	expect(flux(full, v3(1))).toBeGreaterThan(0);
	expect(flux(full, v3(1))).toBeCloseTo(flux(full, v3(-1)), 8);
	const half = parentDiskLight(receiver, parent, v3(100))!;
	expect(flux(half)).toBeLessThan(flux(full));
	expect(flux(half, v3(1))).toBeGreaterThan(flux(half, v3(-1)));
	const rotated = parentDiskLight(v3(-2), parent, v3(-100))!;
	expect(flux(rotated, v3(1))).toBeCloseTo(flux(full), 8);
});

test("unlit disk, missing parent and smaller apparent radius", () => {
	expect(parentDiskLight(receiver, parent, v3(0, 0, 100))).toBeNull();
	expect(parentDiskLight(receiver, null, v3(100))).toBeNull();
	const distant = (range: number) =>
		flux(parentDiskLight(v3(0, 0, -range), parent, v3(0, 0, -100))!);
	expect(distant(100) / distant(200)).toBeCloseTo(4, 1);
});

test("world class tints the same disk's incident energy", () => {
	const sun = v3(0, 0, -100);
	const cool = parentDiskLight(receiver, parent, sun)!;
	const warm = parentDiskLight(
		receiver,
		{ ...parent, surface: "desert" },
		sun,
	)!;
	expect(cool.rays).toEqual(warm.rays);
	expect(cool.tint[2]).toBeGreaterThan(cool.tint[0]);
	expect(warm.tint[0]).toBeGreaterThan(warm.tint[2]);
});
