import { describe, expect, test } from "bun:test";
import {
	type Primitive,
	type SolidMotion,
	shipPose,
	type SweepOptions,
	sweepShip,
} from "../src/collision";
import { add, scale, type Vec3, v3 } from "../src/vec3";

const DT_S = 1;
const FAR = v3(4000, -7000, 2500);
const FORE = v3(0, 0, 1);
const UP = v3(0, 1, 0);

const box = (centre: Vec3, half: number): Primitive => ({
	kind: "box",
	centre,
	axes: [v3(1, 0, 0), v3(0, 1, 0), v3(0, 0, 1)],
	half: [half, half, half],
});

const still = (origin: Vec3) => shipPose(origin, FORE, UP);

const hull = (ghostsWhole?: boolean): SolidMotion => ({
	primitives: [box(v3(0, 0, 0), 0.1), box(v3(0, 0, 0.4), 0.1)],
	start: still(FAR),
	end: still(FAR),
	velStart: v3(),
	velEnd: v3(),
	ghostsWhole,
});

const fly = (
	from: number,
	options: SweepOptions,
	solid = hull(true),
	others: SolidMotion[] = [],
) => {
	const velocity = scale(FORE, 0.4);
	const start = add(FAR, scale(FORE, from));
	return sweepShip(
		{
			primitives: [box(v3(0, 0, 0), 0.01), box(v3(0, 0.02, 0), 0.01)],
			start: still(start),
			end: still(add(start, scale(velocity, DT_S))),
			velStart: velocity,
			velEnd: velocity,
		},
		[...others, solid],
		DT_S,
		options,
	);
};
const away: SolidMotion = {
	...hull(),
	start: still(add(FAR, v3(50, 0, 0))),
	end: still(add(FAR, v3(50, 0, 0))),
};

describe("a hull that lets out a ship placed inside it", () => {
	test("ignores every part of it after a placement, and says so", () => {
		const out = fly(0, { placed: true });
		expect(out.impacts).toEqual([]);
		expect(out.ghosts).toEqual([0]);
		expect(out.rockGhosts).toEqual([0]);
	});

	test("keeps ignoring it while the ghost is carried, under the hull's own index", () => {
		const out = fly(0, { rockGhosts: [1] }, hull(true), [away]);
		expect(out.impacts).toEqual([]);
		expect(out.ghosts).toEqual([1]);
		expect(out.rockGhosts).toEqual([1]);
		expect(
			fly(0, { rockGhosts: [0] }, hull(true), [away]).impacts,
		).toHaveLength(1);
	});

	test("ignores only the overlapped part of it in normal flight", () => {
		for (const options of [{}, { placed: false, rockGhosts: [] }]) {
			const out = fly(0, options);
			expect(out.impacts).toHaveLength(1);
			expect(out.ghosts).toEqual([0]);
			expect(out.rockGhosts).toEqual([]);
		}
	});

	test("is solid at once to a ship placed outside it", () => {
		const out = fly(-0.3, { placed: true });
		expect(out.impacts).toHaveLength(1);
		expect(out.ghosts).toEqual([]);
	});

	test("asks for it: any other solid ignores only the overlapped part", () => {
		expect(fly(0, { placed: true }, hull()).impacts).toHaveLength(1);
	});

	test("counts an overlap by any one part of the ship", () => {
		const solid = {
			...hull(true),
			primitives: [box(v3(0, 0.12, 0), 0.1), box(v3(0, 0, 0.4), 0.1)],
		};
		expect(fly(0, { placed: true }, solid).impacts).toEqual([]);
	});
});
