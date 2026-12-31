import { describe, expect, test } from "bun:test";
import {
	type Pose,
	type Primitive,
	pairSeparation,
	reachKm,
	RESTING_KM,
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

describe("two boxes near each other", () => {
	const block = box(v3(), [1, 1.2, 0.9]) as Box;
	const half = Math.SQRT1_2;
	const plate: Box = {
		kind: "box",
		centre: v3(1.5, 1.5, 0),
		axes: [v3(half, half, 0), v3(-half, half, 0), v3(0, 0, 1)],
		half: [0.1, 3, 1],
	};
	const gapKm = half * (3 - 1 - 1.2) - 0.1;

	test.each([
		["the first", plate, block],
		["the second", block, plate],
	])("are apart by a face of %s", (_, a, b) => {
		expect(boxesStand(a, b, gapKm - 0.001)).toBe("apart");
		expect(boxesStand(a, b, gapKm + 0.001)).toBe("unsure");
	});

	test("are neither apart nor overlapping where they touch", () => {
		const beside = box(v3(2), [1, 1, 1]) as Box;
		expect(boxesStand(box(v3(), [1, 1, 1]) as Box, beside, 0)).toBe("unsure");
	});
});

describe("what a sweep is left to ask", () => {
	const HALF = 0.02;
	const HULL = [box(v3(), [HALF, HALF, HALF])];
	const TILT = 0.03;
	const MOVED_KM = 0.004;
	const TURNED = 0.01;
	const tilted = (y: number, z: number) => v3(0, y, z);
	const ship = (primitives: readonly Primitive[] = HULL): SolidMotion => ({
		...still(primitives),
		end: {
			...AT_REST,
			y: tilted(Math.cos(TILT), Math.sin(TILT)),
			z: tilted(-Math.sin(TILT), Math.cos(TILT)),
		},
	});
	const chord = Math.SQRT2 * 2 * Math.sin(TILT / 2);
	const slackKm =
		MOVED_KM + (chord + TURNED) * Math.sqrt(3) * HALF + 2 * RESTING_KM;
	const left = (p: Primitive, primitives?: readonly Primitive[]) =>
		toSweep(ship(primitives), [
			{
				solid: still([p]),
				primitives: [p],
				movedKm: MOVED_KM,
				turnedRad: TURNED,
			},
		]);
	const wallAt = (gapKm: number) => box(v3(HALF + gapKm + 1), [1, 1, 1]);

	test("is the box the step could reach, and not the one just past it", () => {
		const near = wallAt(slackKm * 0.999);
		expect(left(near).solids.map((s) => s.primitives)).toEqual([[near]]);
		expect(left(wallAt(slackKm * 1.001))).toEqual({
			solids: [],
			inside: false,
		});
	});

	test("is not the box the hull starts inside", () => {
		expect(left(box(v3(), [1, 1, 1]))).toEqual({ solids: [], inside: true });
	});

	test("is every box, for a hull that is not made of boxes alone", () => {
		const ball: Primitive = { kind: "sphere", centre: v3(1), radiusKm: 0.1 };
		const wall = box(v3(2.2), [1, 1, 1]);
		expect(left(wall, [...HULL, ball]).solids).toHaveLength(1);
	});
});

describe("what is near a ship in a step", () => {
	test("comes with how far and how much the two move at most", () => {
		const rad = 0.02;
		const ball: Primitive = { kind: "sphere", centre: v3(), radiusKm: 9 };
		const solid: SolidMotion = {
			...still([ball]),
			start: { ...AT_REST, origin: v3(1) },
			end: {
				origin: v3(3),
				x: rotateAbout(AT_REST.x, AT_REST.z, rad),
				y: rotateAbout(AT_REST.y, AT_REST.z, rad),
				z: AT_REST.z,
			},
		};
		const [near] = nearSolids(() => [solid])([v3(), v3(2)], [0, 0.05], 0.04);
		expect(near.turnedRad).toBeCloseTo(rad, 4);
		expect(near.movedKm).toBeCloseTo(2 + 2 + rad * (2 + 3), 2);
	});

	test("keeps the order of a list searched through its grid", () => {
		const { point } = chance(7);
		const list = Array.from({ length: 600 }, () =>
			box(point(0.3), [0.01, 0.01, 0.01]),
		);
		const [near] = nearSolids(() => [still(list)])(
			[v3(), v3()],
			[0, 0.05],
			0.2,
		);
		const found = near.primitives.map((p) => list.indexOf(p));
		expect(found.length).toBeGreaterThan(50);
		expect(found.length).toBeLessThan(list.length);
		expect(found).toEqual([...found].sort((a, b) => a - b));
	});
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
			const near = nearSolids(() => [solid])(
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
	const DT = 0.05;
	const STEPS = 200;
	const turnedBy = (rad: number, hub: Vec3): Pose => ({
		origin: hub,
		x: rotateAbout(AT_REST.x, AT_REST.z, rad),
		y: rotateAbout(AT_REST.y, AT_REST.z, rad),
		z: AT_REST.z,
	});
	const fly = (
		solids: { list: Primitive[]; rate?: number; hub?: Vec3; hubVel?: Vec3 }[],
		vel: Vec3,
		from = v3(),
	) => {
		let asked = 0;
		const near = nearSolids((t0, t1) => {
			asked++;
			return solids.map(({ list, rate = 0, hub = v3(), hubVel = v3() }) => ({
				...still(list),
				start: turnedBy(rate * t0, add(hub, scale(hubVel, t0))),
				end: turnedBy(rate * t1, add(hub, scale(hubVel, t1))),
			}));
		});
		const met: number[][] = solids.map(() => []);
		for (let i = 0; i < STEPS; i++) {
			const at = (n: number) => add(from, scale(vel, n * DT));
			for (const { solid } of near(
				[at(i), at(i + 1)],
				[i * DT, (i + 1) * DT],
				HULL_KM,
			))
				met[solids.findIndex(({ list }) => list === solid.primitives)].push(i);
		}
		return { asked, met };
	};
	const ball = (at: Vec3): Primitive[] => [
		{ kind: "sphere", centre: at, radiusKm: 0.1 },
	];

	test("nothing is asked again before it is used up", () => {
		expect(fly([{ list: ball(v3(50)) }], v3()).asked).toBe(1);
		const flownKm = 0.1 * STEPS * DT;
		const { asked, met } = fly([{ list: ball(v3(50)) }], v3(0.1));
		expect(met).toEqual([[]]);
		expect(asked).toBeLessThanOrEqual(2 + flownKm / LOOK_AROUND_KM);
	});

	test.each<[string, Parameters<typeof fly>[0][number], Vec3, Vec3, number]>([
		[
			"the ship flies up to it",
			{ list: ball(v3(1.14)) },
			v3(0.2),
			v3(),
			1 / (0.2 * DT),
		],
		[
			"it turns into the ship",
			{ list: ball(v3(0, -2, 0)), rate: 0.2 },
			v3(),
			v3(2),
			(Math.PI / 2 - 0.07) / (0.2 * DT),
		],
		[
			"its hub carries it to the ship",
			{ list: ball(v3()), hub: v3(1.14), hubVel: v3(-0.2) },
			v3(),
			v3(),
			1 / (0.2 * DT),
		],
	])("%s, and it is near by then", (_, solid, vel, from, contactStep) => {
		const [met] = fly([solid], vel, from).met;
		expect(met[0]).toBeLessThanOrEqual(contactStep);
		expect(met[0]).toBeGreaterThan(contactStep - 12);
	});

	test("a solid close by does not have the others asked about", () => {
		const far = ball(v3(50));
		let reads = 0;
		const counted: Primitive[] = [
			{
				kind: "sphere",
				radiusKm: 0.1,
				get centre() {
					reads++;
					return v3(50);
				},
			},
		];
		const { met } = fly([{ list: ball(v3()) }, { list: counted }], v3());
		expect(met[0]).toHaveLength(STEPS);
		expect(met[1]).toEqual([]);
		expect(reads).toBeLessThan(10);
		expect(fly([{ list: far }], v3()).met).toEqual([[]]);
	});

	test("a ship that did not end up where the step led is looked for where it is", () => {
		const near = nearSolids(() => [still(ball(v3(1)))]);
		expect(near([v3(), v3()], [0, DT], HULL_KM)).toEqual([]);
		const held = v3(0.88);
		expect(near([held, held], [DT, 2 * DT], HULL_KM)).toHaveLength(1);
	});

	test("a step that takes no time meets nothing", () => {
		const near = nearSolids(() => [still(ball(v3()))]);
		expect(near([v3(), v3()], [1, 1], HULL_KM)).toEqual([]);
		expect(near([v3(), v3()], [1, 1 + DT], HULL_KM)).toHaveLength(1);
	});
});
