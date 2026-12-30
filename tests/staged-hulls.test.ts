import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { installShippedInterceptorHull } from "../scripts/lib/shipped-interceptor-hull";
import { installShippedSevenShip } from "../scripts/lib/shipped-seven-ships";
import type { Primitive } from "../src/collision";
import { installAuthoredHull } from "../src/ship-mesh";
import { activityModel } from "../src/station-crews";
import { STAGED_HULLS, stagedHull } from "../src/staged-hulls";
import { cross, dot, length, sub, type Vec3, v3 } from "../src/vec3";
import { depthKm, hullFit } from "./helpers/hull-fit";

type Box = Extract<Primitive, { kind: "box" }>;

const FULL_DETAIL_KM = 0.5;
const boxes = (primitives: readonly Primitive[]) =>
	primitives.filter((p): p is Box => p.kind === "box");

beforeAll(async () => {
	await installShippedSevenShip("dreadnought");
	await installShippedSevenShip("carrier");
	await installShippedInterceptorHull();
});
afterAll(() => {
	for (const hull of ["dreadnought", "carrier", "interceptor"] as const)
		installAuthoredHull(hull, undefined);
});

describe("the trade carrier's solid shape in its own frame", () => {
	const metres = (x: number, y: number, z: number) =>
		v3(x / 1000, y / 1000, z / 1000);
	const inside = (at: Vec3, kind: "carrier" | "carrierWithLance") =>
		depthKm([at], STAGED_HULLS[kind]) > 0;

	test("covers the drawn hull and no empty space, the parked Lance with it", () => {
		const { root, animate, solidHull } = activityModel("carrier");
		animate(0, FULL_DETAIL_KM, "high");
		expect(solidHull()).toBe("carrierWithLance");
		const fit = hullFit(root, STAGED_HULLS.carrierWithLance);
		expect(fit.samples).toBeGreaterThan(10_000);
		expect(fit.drawnOutsideKm).toBeLessThan(0.0048);
		expect(fit.drawnOutsideShare).toBeLessThan(0.03);
		expect(fit.emptyKm).toBeLessThan(0.01);
	});

	test("fits as closely while the Lance is not drawn", () => {
		const { root, animate, solidHull } = activityModel("carrier");
		animate(0, 4, "high");
		expect(solidHull()).toBe("carrier");
		root.getObjectByName("carrier-service")?.removeFromParent();
		const fit = hullFit(root, STAGED_HULLS.carrier);
		expect(fit.drawnOutsideKm).toBeLessThan(0.0048);
		expect(fit.emptyKm).toBeLessThan(0.01);
	});

	test("is made of boxes with an inside", () => {
		for (const { half } of boxes(STAGED_HULLS.carrierWithLance))
			expect(Math.min(...half)).toBeGreaterThan(0);
	});

	test("has the rails, their posts and the deck houses, each in its place", () => {
		const both = (x: number, y: number, z: number) => [
			metres(x, y, z),
			metres(x, y, -z),
		];
		const standing = [
			...[-94, -50, -6, 38, 82, 126, 170].flatMap((x) => both(x, 50, 42)),
			...[-104, 0, 177].flatMap((x) => both(x, 47, 42)),
			...[-42, 110, 162].map((x) => metres(x, 47, -24)),
			metres(30, 63, -24),
		];
		const beside = [
			metres(30, 50, 0),
			metres(85, 47, 0),
			metres(-42, 47, 0),
			...both(16, 50, 42),
			...both(200, 7.5, 38),
			...both(187, 7.5, 33),
		];
		expect(standing.map((at) => inside(at, "carrier"))).toEqual(
			standing.map(() => true),
		);
		expect(beside.map((at) => inside(at, "carrierWithLance"))).toEqual(
			beside.map(() => false),
		);
	});

	test("leaves the bow hangar and the deck's empty pad open", () => {
		for (const open of [metres(200, 0, 0), metres(-5, 50, 17)])
			expect(inside(open, "carrierWithLance")).toBe(false);
		const lance = metres(120, 56, 17);
		expect(inside(lance, "carrier")).toBe(false);
		expect(inside(lance, "carrierWithLance")).toBe(true);
	});
});

describe("the megaship's solid shape in its own frame", () => {
	test("covers the drawn hull and no empty space", () => {
		const { root, animate } = activityModel("yard");
		animate(0, FULL_DETAIL_KM, "high");
		const fit = hullFit(root, STAGED_HULLS.yard);
		expect(fit.samples).toBeGreaterThan(10_000);
		expect(fit.drawnOutsideKm).toBeLessThan(0.0058);
		expect(fit.drawnOutsideShare).toBeLessThan(0.012);
		expect(fit.emptyKm).toBeLessThan(0.01);
	});

	test("carries the habitat ring on four struts, and leaves the deck behind the tower open", () => {
		const metres = (x: number, y: number, z: number) =>
			v3(x / 1000, y / 1000, z / 1000);
		const inside = (p: Vec3) => depthKm([p], STAGED_HULLS.yard) > 0;
		const strut = (deg: number) => {
			const angle = (deg * Math.PI) / 180;
			return metres(-71, 62 * Math.sin(angle), 62 * Math.cos(angle));
		};
		expect([32, 148, 212, 328].map(strut).map(inside)).toEqual([
			true,
			true,
			true,
			true,
		]);
		expect([0, 90, 180, 270].map(strut).some(inside)).toBe(false);
		expect(inside(metres(-2, 57, 15))).toBe(false);
	});

	test("is the same to port and to starboard", () => {
		const key = ({ centre, half }: Box, side: number) =>
			[centre.x, centre.y, side * centre.z, ...half]
				.map((n) => Math.round(n * 1e6) + 0)
				.join();
		const all = boxes(STAGED_HULLS.yard).filter(({ axes }) => axes[1].y === 1);
		expect(all.length).toBeGreaterThan(30);
		expect(all.map((box) => key(box, 1)).sort()).toEqual(
			all.map((box) => key(box, -1)).sort(),
		);
	});

	test("turns and moves whole onto its berth", () => {
		const pos = v3(1, 2, 3);
		const bow = v3(0, -1, 0);
		const crown = v3(0, 0, 1);
		const starboard = cross(bow, crown);
		const own = boxes(STAGED_HULLS.yard);
		const berthed = boxes(stagedHull("yard", { pos, bow, crown }));
		expect(berthed).toHaveLength(own.length);
		berthed.forEach(({ centre, axes, half }, i) => {
			const d = sub(centre, pos);
			expect(dot(d, bow)).toBeCloseTo(own[i].centre.x, 9);
			expect(dot(d, crown)).toBeCloseTo(own[i].centre.y, 9);
			expect(dot(d, starboard)).toBeCloseTo(own[i].centre.z, 9);
			expect(half).toEqual(own[i].half);
			expect(axes).toHaveLength(3);
			axes.forEach((axis, k) => {
				expect(length(axis)).toBeCloseTo(1, 9);
				expect(dot(axis, bow)).toBeCloseTo(own[i].axes[k].x, 9);
				expect(dot(axis, crown)).toBeCloseTo(own[i].axes[k].y, 9);
				expect(dot(axis, starboard)).toBeCloseTo(own[i].axes[k].z, 9);
			});
		});
	});
});
