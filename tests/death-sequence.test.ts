import { describe, expect, test } from "bun:test";
import {
	DeathSequence,
	deathCamera,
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
