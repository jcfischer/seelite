import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { installShippedSevenShip } from "../scripts/lib/shipped-seven-ships";
import type { Primitive } from "../src/collision";
import { installAuthoredHull } from "../src/ship-mesh";
import { activityModel } from "../src/station-crews";
import { STAGED_HULLS, stagedHull } from "../src/staged-hulls";
import { cross, dot, length, sub, v3 } from "../src/vec3";
import { hullFit } from "./helpers/hull-fit";

type Box = Extract<Primitive, { kind: "box" }>;

const FULL_DETAIL_KM = 0.5;
const boxes = (primitives: readonly Primitive[]) =>
	primitives.filter((p): p is Box => p.kind === "box");

beforeAll(() => installShippedSevenShip("dreadnought"));
afterAll(() => installAuthoredHull("dreadnought", undefined));

describe("the megaship's solid shape in its own frame", () => {
	test("covers the drawn hull and no empty space", () => {
		const { root, animate } = activityModel("yard");
		animate(0, FULL_DETAIL_KM, "high");
		const fit = hullFit(root, STAGED_HULLS.yard);
		expect(fit.samples).toBeGreaterThan(10_000);
		expect(fit.drawnOutsideKm).toBeLessThan(0.006);
		expect(fit.emptyKm).toBeLessThan(0.01);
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
			axes.forEach((axis, k) => {
				expect(length(axis)).toBeCloseTo(1, 9);
				expect(dot(axis, bow)).toBeCloseTo(own[i].axes[k].x, 9);
				expect(dot(axis, crown)).toBeCloseTo(own[i].axes[k].y, 9);
				expect(dot(axis, starboard)).toBeCloseTo(own[i].axes[k].z, 9);
			});
		});
	});
});
