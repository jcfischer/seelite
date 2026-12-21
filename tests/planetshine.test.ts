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

test("the four world-space moments agree with the study's disk across phase and altitude", () => {
	// Sampled from https://github.com/jcfischer/seelite/blob/d4133bdf/spikes/planetshine/light.ts
	const cases = [
		{
			distance: 1.05,
			phase: 12,
			rays: [
				[0.152509700098, 0.151731863632, 0.222974934864],
				[-0.148179619644, 0.148957456111, 0.219445353472],
				[-0.148179619644, -0.148957456111, 0.219445353472],
				[0.152509700098, -0.151731863632, 0.222974934864],
			],
		},
		{
			distance: 2,
			phase: 53,
			rays: [
				[0.011811771512, 0.010219708904, 0.046500929579],
				[-0.003205128846, 0.004620494067, 0.020397451281],
				[-0.003205128846, -0.004620494067, 0.020397451281],
				[0.011811771512, -0.010219708904, 0.046500929579],
			],
		},
		{
			distance: 2,
			phase: 118,
			rays: [
				[0.000820045967, 0.000311064852, 0.001682500371],
				[0, 0, 0],
				[0, 0, 0],
				[0.000820045967, -0.000311064852, 0.001682500371],
			],
		},
		{
			distance: 25,
			phase: 87,
			rays: [
				[0.000004128143, 0.000002723784, 0.000180313876],
				[-2.39e-10, 2.321e-9, 2.2555e-7],
				[-2.39e-10, -2.321e-9, 2.2555e-7],
				[0.000004128143, -0.000002723784, 0.000180313876],
			],
		},
	];
	for (const { distance, phase, rays } of cases) {
		const angle = (phase * Math.PI) / 180;
		const sun = v3(Math.sin(angle), 0, -Math.cos(angle));
		const result = parentDiskLight(v3(0, 0, -distance), parent, sun)!;
		for (const [i, [x, y, z]] of rays.entries()) {
			expect(result.rays[i].x).toBeCloseTo(x, 10);
			expect(result.rays[i].y).toBeCloseTo(y, 10);
			expect(result.rays[i].z).toBeCloseTo(z, 10);
		}
	}
});

test("degenerate disk geometry has no incident light", () => {
	const sun = v3(0, 0, -100);
	expect(parentDiskLight(receiver, { ...parent, radiusKm: 0 }, sun)).toBeNull();
	expect(
		parentDiskLight(receiver, { ...parent, surface: "star" }, sun),
	).toBeNull();
	expect(parentDiskLight(v3(0, 0, -1), parent, sun)).toBeNull();
	expect(parentDiskLight(v3(0, 0, -0.5), parent, sun)).toBeNull();
	expect(parentDiskLight(receiver, parent, v3())).toBeNull();
	expect(
		parentDiskLight(
			v3(0, 0, -1),
			{ ...parent, radiusKm: 0.6 },
			v3(0.6, 0, 0.8),
		),
	).toBeNull();
});
