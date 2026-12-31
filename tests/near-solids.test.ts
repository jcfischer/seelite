import { describe, expect, test } from "bun:test";
import {
	type Pose,
	type Primitive,
	pairSeparation,
	reachKm,
	type SolidMotion,
	shipPose,
	sweepShip,
} from "../src/collision";
import {
	boxesStand,
	gapToPointKm,
	LOOK_AROUND_KM,
	nearSolids,
	toSweep,
} from "../src/near-solids";
import { seededRand } from "../src/rng";
import {
	add,
	cross,
	normalizeOr,
	rotateAbout,
	scale,
	type Vec3,
	v3,
} from "../src/vec3";
import { box } from "./helpers/route-fixtures";

type Box = Primitive & { kind: "box" };
const AT_REST: Pose = {
	origin: v3(),
	x: v3(1, 0, 0),
	y: v3(0, 1, 0),
	z: v3(0, 0, 1),
};
const still = (primitives: readonly Primitive[]): SolidMotion => ({
	primitives,
	start: AT_REST,
	end: AT_REST,
	velStart: v3(),
	velEnd: v3(),
});

function chance(seed: number) {
	const rand = seededRand(seed);
	const spread = (most: number) => (2 * rand() - 1) * most;
	const point = (most: number) => v3(spread(most), spread(most), spread(most));
	const way = () => normalizeOr(point(1), v3(1, 0, 0));
	const facing = () => {
		const nose = way();
		return { nose, up: normalizeOr(cross(nose, way()), v3(0, 1, 0)) };
	};
	const turnedBox = (at: Vec3, most: number): Box => {
		const { x, y, z } = shipPose(v3(), ...facingPair());
		const half = () => 0.001 + rand() * most;
		return {
			kind: "box",
			centre: at,
			axes: [x, y, z],
			half: [half(), half(), half()],
		};
	};
	const facingPair = (): [Vec3, Vec3] => {
		const { nose, up } = facing();
		return [nose, up];
	};
	return { rand, spread, point, way, facing, turnedBox };
}

describe("how far a point is from a primitive", () => {
	test.each<[string, Primitive, Vec3, number]>([
		["a ball", { kind: "sphere", centre: v3(1), radiusKm: 2 }, v3(6), 3],
		[
			"a capsule's side",
			{ kind: "capsule", a: v3(), b: v3(0, 0, 4), radiusKm: 1 },
			v3(3, 0, 2),
			2,
		],
		[
			"a capsule's end",
			{ kind: "capsule", a: v3(), b: v3(0, 0, 4), radiusKm: 1 },
			v3(0, 0, 9),
			4,
		],
		[
			"a capsule with no length",
			{ kind: "capsule", a: v3(1), b: v3(1), radiusKm: 1 },
			v3(4),
			2,
		],
		["a box's face", box(v3(1, 0, 0), [1, 2, 3]), v3(5, 1, 1), 3],
		["a box's corner", box(v3(), [1, 1, 1]), v3(4, 5, 1), 5],
		["the inside of a box", box(v3(), [1, 1, 1]), v3(0.5), 0],
	])("%s", (_, primitive, at, gapKm) => {
		expect(gapToPointKm(primitive, at)).toBeCloseTo(gapKm, 12);
	});
});

test("two boxes are told apart, or overlapping, only where they are", () => {
	const { rand, point, turnedBox } = chance(1765);
	const seen = { apart: 0, overlapping: 0, unsure: 0 };
	for (let i = 0; i < 4000; i++) {
		const a = turnedBox(v3(), 0.05);
		const b = turnedBox(point(0.08), 0.05);
		const slackKm = rand() * 0.02;
		const stand = boxesStand(a, b, slackKm);
		seen[stand]++;
		const gap = pairSeparation(a, AT_REST, b, AT_REST);
		if (stand === "overlapping") expect(gap.overlap).toBe(true);
		if (stand === "apart")
			expect(gap.overlap ? 0 : gap.distanceKm).toBeGreaterThan(slackKm);
	}
	expect(seen.apart).toBeGreaterThan(500);
	expect(seen.overlapping).toBeGreaterThan(500);
	expect(seen.unsure).toBeLessThan(1500);
});

describe("a sweep of the near solids alone", () => {
	const DT = 0.05;
	const SPIN = 0.4;
	const HULL = [box(v3(0.002, 0.001, 0), [0.02, 0.008, 0.03])];

	test.each([
		["a short list", 60],
		["a list long enough for the grid", 600],
	])("says what a sweep of everything says, among %s", (_, count) => {
		const { rand, spread, point, way, facing, turnedBox } = chance(count);
		const most = count > 128 ? 0.4 : 0.2;
		const seen = { met: 0, inside: 0, clear: 0, left: 0 };
		for (let i = 0; i < 400; i++) {
			const primitives: Primitive[] = Array.from({ length: count }, (_, n) =>
				n % 10 === 0
					? { kind: "sphere", centre: point(most), radiusKm: rand() * 0.02 }
					: turnedBox(point(most), 0.03),
			);
			const about = way();
			const turned = spread(SPIN * DT);
			const solid: SolidMotion = {
				...still(primitives),
				end: {
					origin: v3(),
					x: rotateAbout(AT_REST.x, about, turned),
					y: rotateAbout(AT_REST.y, about, turned),
					z: rotateAbout(AT_REST.z, about, turned),
				},
			};
			const vel = scale(way(), rand() * 0.6);
			const from = point(most);
			const to = add(from, scale(vel, DT));
			const { nose, up } = facing();
			const roll = way();
			const rolled = spread(0.05);
			const ship: SolidMotion = {
				primitives: HULL,
				start: shipPose(from, nose, up),
				end: shipPose(
					to,
					rotateAbout(nose, roll, rolled),
					rotateAbout(up, roll, rolled),
				),
				velStart: vel,
				velEnd: vel,
			};
			const near = nearSolids(() => [solid], SPIN, 0)(
				[from, to],
				[0, DT],
				reachKm(HULL),
			);
			const { solids, inside } = toSweep(ship, near);
			const all = sweepShip(ship, [solid], DT);
			const some = sweepShip(ship, solids, DT);
			expect({ ...some, ghosts: [] }).toEqual({ ...all, ghosts: [] });
			expect(inside || some.ghosts.length > 0).toBe(all.ghosts.length > 0);
			if (all.impacts.length > 0) seen.met++;
			else if (all.ghosts.length > 0) seen.inside++;
			else seen.clear++;
			seen.left += solids.reduce((sum, s) => sum + s.primitives.length, 0);
		}
		expect(seen.met).toBeGreaterThan(20);
		expect(seen.inside).toBeGreaterThan(20);
		expect(seen.clear).toBeGreaterThan(20);
		expect(seen.left).toBeLessThan(0.1 * 400 * count);
	});
});

describe("the free way round a ship", () => {
	const HULL_KM = 0.04;
	const fly = (wall: Primitive, turnRate: number, stepKm: number) => {
		let asked = 0;
		const near = nearSolids(
			() => {
				asked++;
				return [still([wall])];
			},
			turnRate,
			0,
		);
		const met: number[] = [];
		for (let i = 0; i < 100; i++) {
			const at = (n: number) => v3(1 + n * stepKm);
			const { solids } = near([at(i), at(i + 1)], [i, i + 1], HULL_KM);
			if (solids.length > 0) met.push(i);
		}
		return { asked, met };
	};

	test("nothing is asked again before the ship has flown it", () => {
		const { asked, met } = fly(box(v3(50), [1, 1, 1]), 0, 0.001);
		expect(met).toEqual([]);
		expect(asked).toBeLessThanOrEqual(1 + Math.ceil(0.1 / LOOK_AROUND_KM));
	});

	test("a station that turns uses it up as well", () => {
		const quiet = fly(box(v3(50), [1, 1, 1]), 0, 0);
		const turning = fly(box(v3(50), [1, 1, 1]), 0.01, 0);
		expect(quiet.asked).toBe(1);
		expect(turning.asked).toBeGreaterThan(5);
	});

	test("a wall is near from the first step that can reach it", () => {
		const wallKm = 1.2;
		const { met } = fly(box(v3(wallKm + 1), [1, 1, 1]), 0, 0.001);
		const first = Math.floor((wallKm - 1 - HULL_KM) / 0.001);
		expect(met).toEqual([]);
		const closer = fly(box(v3(1.1 + 1), [1, 1, 1]), 0, 0.001);
		expect(first).toBeGreaterThan(100);
		expect(closer.met[0]).toBeGreaterThanOrEqual(57);
		expect(closer.met[0]).toBeLessThanOrEqual(60);
		expect(closer.met.at(-1)).toBe(99);
	});
});
