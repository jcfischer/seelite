import { describe, expect, test } from "bun:test";
import * as THREE from "three";
import {
	newBeamQuads,
	raiderBeamStroke,
	tracerStrokes,
	writeBeamQuads,
} from "../src/beam-glass";
import { BeamLayer } from "../src/beam-layer";
import { TRACER_AIM } from "../src/gun-feedback";
import { LASER_LOOK, laserLight, laserPhase } from "../src/laser-look";

const PORT = { x: 0.2, y: 0.6 };
const steps = Array.from({ length: 401 }, (_, i) => i / 400);

function brightest(phase: number, from: number, to: number) {
	return steps
		.filter((s) => s >= from && s <= to)
		.reduce((a, b) => (laserLight(b, phase) > laserLight(a, phase) ? b : a));
}

describe("the combat laser's light", () => {
	test("never goes out along the beam and never exceeds full", () => {
		for (const phase of [0, 0.25, 0.5, 0.9])
			for (const s of steps) {
				expect(laserLight(s, phase)).toBeGreaterThan(0.3);
				expect(laserLight(s, phase)).toBeLessThanOrEqual(1);
			}
	});

	test("a pulse runs away from the near end as the phase grows", () => {
		const at = brightest(0.4, 0, 0.35);
		expect(brightest(0.5, at, at + 0.15)).toBeGreaterThan(at);
	});

	test("the phase wraps on a long clock without a jump in speed", () => {
		const step = 1 / 60;
		for (const t of [0, 10, 4.2e9]) {
			const moved = (laserPhase(t + step) - laserPhase(t) + 1) % 1;
			expect(moved).toBeCloseTo(step * LASER_LOOK.pulseHz, 4);
		}
	});
});

describe("the combat laser's quad", () => {
	const quads = (stroke: Parameters<typeof writeBeamQuads>[0][number]) =>
		writeBeamQuads([stroke], 1600, 1000, 1, newBeamQuads(1));
	const halfAt = (q: ReturnType<typeof quads>, along: number) =>
		[...Array(q.count).keys()]
			.filter((i) => q.laser[i * 3] === along)
			.map((i) => q.edge[i * 2 + 1]);

	test("is thin at its far end: the player's at the aim, the raider's at the raider", () => {
		for (const stroke of [
			tracerStrokes([PORT], TRACER_AIM, 0)[0],
			raiderBeamStroke(PORT, 0),
		]) {
			const q = quads(stroke);
			const [near, far] = [halfAt(q, 0), halfAt(q, 1)];
			expect(near).toHaveLength(3);
			expect(far).toHaveLength(3);
			for (const h of near) expect(h).toBeCloseTo(stroke.widthPx / 2, 5);
			for (const h of far)
				expect(h).toBeCloseTo((stroke.widthPx * LASER_LOOK.taper) / 2, 5);
		}
		const aimX = TRACER_AIM.x * 2 - 1;
		const q = quads(tracerStrokes([PORT], TRACER_AIM, 0)[0]);
		for (let i = 0; i < q.count; i++)
			if (q.laser[i * 3] === 1) expect(q.position[i * 2]).toBeCloseTo(aimX, 1);
	});

	test("leaves room for the whole glow at its near end", () => {
		const stroke = tracerStrokes([PORT], TRACER_AIM, 0)[0];
		const q = quads(stroke);
		for (let i = 0; i < q.count; i++)
			expect(Math.abs(q.edge[i * 2])).toBeGreaterThanOrEqual(
				(stroke.widthPx / 2) * LASER_LOOK.glow,
			);
	});

	test("runs its pulses outward for the player and at the pilot for the raider", () => {
		const t = 0.05;
		const phase = (s: Parameters<typeof quads>[0]) => quads(s).laser[1];
		expect(phase(tracerStrokes([PORT], TRACER_AIM, t)[0])).toBeCloseTo(
			laserPhase(t),
			5,
		);
		expect(phase(raiderBeamStroke(PORT, t))).toBeCloseTo(-laserPhase(t), 5);
	});

	test("a plain stroke, as the mining laser draws, keeps its flat look", () => {
		const q = quads({
			from: PORT,
			to: TRACER_AIM,
			widthPx: 4,
			rgb: [1, 1, 1],
			alpha: 1,
		});
		for (let i = 0; i < q.count; i++) {
			expect(q.laser[i * 3 + 2]).toBe(0);
			expect(q.edge[i * 2 + 1]).toBe(2);
		}
	});
});

test("three.js can size the beam geometry it sorts, so firing logs no NaN radius", () => {
	const { geometry } = new BeamLayer().mesh;
	expect(geometry.boundingSphere).toBeInstanceOf(THREE.Sphere);
	expect(Number.isFinite(geometry.boundingSphere?.radius)).toBe(true);
});
