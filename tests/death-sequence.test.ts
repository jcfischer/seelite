import { describe, expect, test } from "bun:test";
import {
	DeathSequence,
	deathCamera,
	ejectCamera,
	DEATH_TIMING,
} from "../src/death-sequence";
import { explosionCloudKm } from "../src/kill-explosion";
import { type Vec3, length, sub } from "../src/vec3";

const scene = {
	pos: { x: 0, y: 0, z: 0 },
	reachKm: 0.036,
	right: { x: 1, y: 0, z: 0 },
	up: { x: 0, y: 1, z: 0 },
	back: { x: 0, y: 0, z: 1 },
};

describe("lost ship sequence", () => {
	test("power loss holds for 0.7 seconds, outside for 3 and fade for 0.5", () => {
		const run = new DeathSequence(deathCamera(scene));
		expect(run.beat).toBe("power-loss");
		run.frame(0.699, true, false);
		expect(run.beat).toBe("power-loss");
		run.frame(0.001, true, false);
		expect(run.beat).toBe("outside");
		expect(run.hullVisible).toBe(true);
		expect(run.exploding).toBe(false);
		run.frame(DEATH_TIMING.hullS, true, false);
		expect(run.hullVisible).toBe(false);
		expect(run.exploding).toBe(true);
		expect(run.explosionAgeS).toBeCloseTo(0);
		run.frame(DEATH_TIMING.outsideS - DEATH_TIMING.hullS, true, false);
		expect(run.beat).toBe("fade");
		run.frame(0.25, true, false);
		expect(run.fade).toBeCloseTo(0.5);
		expect(run.explosionAgeS).toBeCloseTo(3.1);
		run.frame(0.25, true, false);
		expect(run.beat).toBe("dark");
	});
	test("unsettled restore keeps the panels dark and starts a whole outside shot when settled", () => {
		const run = new DeathSequence(deathCamera(scene));
		run.frame(9, false, false);
		expect(run.beat).toBe("power-loss");
		run.frame(0, true, false);
		expect(run.beat).toBe("outside");
		expect(run.outsideS).toBe(0);
	});
	test("early edges are discarded; fresh edges after the blackout skip even an unsettled write", () => {
		const run = new DeathSequence(deathCamera(scene));
		run.frame(0.2, false, true);
		run.frame(0.5, false, false);
		expect(run.beat).toBe("power-loss");
		run.frame(0, false, true);
		expect(run.beat).toBe("dark");
		run.frame(9, true, false);
		expect(run.beat).toBe("dark");
	});
	test("no camera fades the panels after the restore settles", () => {
		const run = new DeathSequence(null);
		run.frame(0.7, false, false);
		expect(run.beat).toBe("power-loss");
		run.frame(0, true, false);
		expect(run.beat).toBe("fade");
		run.frame(0.5, true, false);
		expect(run.beat).toBe("dark");
	});
	test("any edge in the outside shot or fade skips", () => {
		for (const seconds of [0, 2, 3.1]) {
			const run = new DeathSequence(deathCamera(scene));
			run.frame(0.7, true, false);
			run.frame(seconds, true, false);
			run.frame(0, true, true);
			expect(run.beat).toBe("dark");
		}
	});
	test("camera stands at twice the final cloud radius, away from the blow", () => {
		const camera = deathCamera({ ...scene, struckPos: { x: 0, y: 0, z: -1 } });
		expect(camera).not.toBeNull();
		expect(length(sub(camera!.pos, scene.pos))).toBeCloseTo(
			2 * explosionCloudKm(scene.reachKm),
		);
		expect(camera!.pos.z).toBeGreaterThan(0);
	});
	test("blocked preferred side tries ship axes in fixed order; fully enclosed drops the shot", () => {
		const sphere = (x: number, y: number, z: number, radiusKm: number) => ({
			pos: { x, y, z },
			radiusKm,
		});
		const solids = [sphere(0, 0, 0.432, 0.2)];
		const clearOf =
			(spheres: readonly { pos: Vec3; radiusKm: number }[]) => (eye: Vec3) =>
				spheres.every((s) => length(sub(eye, s.pos)) > s.radiusKm + 0.01);
		const camera = deathCamera(scene, clearOf(solids));
		expect(camera!.pos.x).toBeGreaterThan(0);
		expect(deathCamera(scene, clearOf(solids))).toEqual(camera);
		expect(deathCamera(scene, clearOf([sphere(0, 0, 0, 9)]))).toBeNull();
	});
	test("the live solid clearance query can refuse any candidate, including all of them", () => {
		expect(deathCamera(scene, (eye) => eye.x > 0)?.pos.x).toBeGreaterThan(0);
		expect(deathCamera(scene, () => false)).toBeNull();
	});
	test("a blocked collision side never falls back toward the struck body", () => {
		const struck = { ...scene, struckPos: { x: 0, y: 0, z: 1 } };
		const camera = deathCamera(struck, (eye) => eye.z >= 0);
		expect(camera).not.toBeNull();
		expect(camera!.pos.z).toBeLessThanOrEqual(0);
	});
});

describe("lost ship sequence: what each beat shows", () => {
	test("the hull shows only in the outside shot, and the explosion is over once the panels are dark", () => {
		const run = new DeathSequence(deathCamera(scene));
		expect(run.hullVisible).toBe(false);
		expect(run.exploding).toBe(false);
		run.frame(0.7, true, false);
		run.frame(DEATH_TIMING.outsideS, true, false);
		run.frame(DEATH_TIMING.fadeS, true, false);
		expect(run.beat).toBe("dark");
		expect(run.outsideS).toBe(DEATH_TIMING.outsideS);
		expect(run.exploding).toBe(false);
		expect(run.hullVisible).toBe(false);
	});
	test("a skip from the outside shot is fully dark at once", () => {
		const run = new DeathSequence(deathCamera(scene));
		run.frame(0.7, true, false);
		run.frame(1, true, false);
		run.frame(0, true, true);
		expect(run.beat).toBe("dark");
		expect(run.fade).toBe(1);
		expect(run.exploding).toBe(false);
	});
	test("frames after dark change nothing", () => {
		const run = new DeathSequence(deathCamera(scene));
		run.frame(0.7, true, false);
		run.frame(0, true, true);
		const before = { ...run, age: run.explosionAgeS, fade: run.fade };
		run.frame(2, true, false);
		expect({ ...run, age: run.explosionAgeS, fade: run.fade }).toEqual(before);
	});
	test("the power-loss flash starts full and is gone after 0.12 seconds", () => {
		const run = new DeathSequence(deathCamera(scene));
		expect(run.flash).toBe(1);
		run.frame(0.06, true, false);
		expect(run.flash).toBeCloseTo(0.5);
		run.frame(0.06, true, false);
		expect(run.flash).toBeCloseTo(0);
		run.frame(0.5, true, false);
		expect(run.flash).toBe(0);
	});
});

describe("lost ship camera: where it stands and how it looks", () => {
	const distance = 2 * explosionCloudKm(scene.reachKm);
	const at = (v: Vec3) => ({
		x: v.x * distance,
		y: v.y * distance,
		z: v.z * distance,
	});
	const only = (axis: "x" | "y" | "z", sign: 1 | -1) => (eye: Vec3) =>
		eye[axis] * sign > 0;
	test("each ship axis is tried, in both senses", () => {
		const cases: [ReturnType<typeof only>, Vec3][] = [
			[only("x", -1), { x: -1, y: 0, z: 0 }],
			[only("y", 1), { x: 0, y: 1, z: 0 }],
			[only("y", -1), { x: 0, y: -1, z: 0 }],
			[only("z", -1), { x: 0, y: 0, z: -1 }],
		];
		for (const [clear, direction] of cases) {
			const camera = deathCamera(scene, clear)!;
			expect(camera.pos.x).toBeCloseTo(at(direction).x);
			expect(camera.pos.y).toBeCloseTo(at(direction).y);
			expect(camera.pos.z).toBeCloseTo(at(direction).z);
		}
	});
	test("the camera looks at the lost hull", () => {
		for (const clear of [undefined, only("x", -1), only("y", 1)]) {
			const camera = deathCamera(scene, clear)!;
			const toShip = sub(scene.pos, camera.pos);
			expect(camera.forward.x).toBeCloseTo(toShip.x / distance);
			expect(camera.forward.y).toBeCloseTo(toShip.y / distance);
			expect(camera.forward.z).toBeCloseTo(toShip.z / distance);
		}
	});
	test("looking along the ship's up, the frame takes the ship's back as up", () => {
		expect(deathCamera(scene, only("y", 1))!.up).toEqual(scene.back);
		expect(deathCamera(scene, only("y", -1))!.up).toEqual(scene.back);
		expect(deathCamera(scene)!.up).toEqual(scene.up);
		expect(deathCamera(scene, only("x", 1))!.up).toEqual(scene.up);
	});
	test("the side away from a blow comes first, ahead of the ship's back", () => {
		const camera = deathCamera({ ...scene, struckPos: { x: 0, y: -1, z: 0 } })!;
		expect(camera.pos.x).toBeCloseTo(0);
		expect(camera.pos.y).toBeCloseTo(distance);
		expect(camera.pos.z).toBeCloseTo(0);
	});
	test("a blow at the hull's own position names no side, so every axis stays open", () => {
		const camera = deathCamera(
			{ ...scene, struckPos: { ...scene.pos } },
			only("z", -1),
		);
		expect(camera).not.toBeNull();
		expect(camera!.pos.z).toBeCloseTo(-distance);
	});
});

describe("eject sequence", () => {
	test("whole dark hull recedes for 2.5 seconds without a flash or explosion", () => {
		const run = new DeathSequence(ejectCamera(scene), "eject");
		expect(run.flash).toBe(0);
		run.frame(0.7, true, false);
		const start = length(sub(run.camera!.pos, scene.pos));
		expect(start).toBeCloseTo(scene.reachKm * 1.2);
		for (let i = 0; i < 5; i++) {
			expect(run.hullVisible).toBe(true);
			expect(run.exploding).toBe(false);
			run.frame(0.5, true, false);
		}
		expect(length(sub(run.camera!.pos, scene.pos))).toBeGreaterThan(start);
		expect(run.beat).toBe("fade");
		expect(run.hullVisible).toBe(true);
		run.frame(0.5, true, false);
		expect(run.beat).toBe("dark");
		expect(run.exploding).toBe(false);
	});
	test("path prefers up and refuses an obstacle between clear endpoints", () => {
		expect(ejectCamera(scene)!.pos.y).toBeGreaterThan(0);
		const camera = ejectCamera(
			scene,
			(eye, start) => !(start.y < 0.2 && eye.y > 0.2),
		);
		expect(camera!.pos.y).toBe(0);
		expect(camera!.pos.x).toBeGreaterThan(0);
		expect(ejectCamera(scene, () => false)).toBeNull();
	});
	for (const camera of [null, ejectCamera(scene)]) {
		test(`write wait and fresh-press skipping share the lost-ship rules (${!!camera})`, () => {
			const run = new DeathSequence(camera, "eject");
			run.frame(0.2, false, true);
			run.frame(5, false, false);
			expect(run.beat).toBe("power-loss");
			run.frame(0, true, false);
			expect(run.beat).toBe(camera ? "outside" : "fade");
			run.frame(0, true, true);
			expect(run.beat).toBe("dark");
		});
	}
});
