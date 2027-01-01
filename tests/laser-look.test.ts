import { describe, expect, test } from "bun:test";
import * as THREE from "three";
import { BeamLayer } from "../src/beam-layer";
import { drawEnemyBeam, drawTracerSegments } from "../src/laser-canvas";
import {
	LASER_LIGHT_GLSL,
	LASER_LOOK,
	laserLight,
	laserPhase,
	laserShare,
} from "../src/laser-look";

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

	test("a pulse's crest is full light at the near end and loses only the fade at the far one", () => {
		const cyclesToFarEnd = Math.log(14) * 2.1;
		expect(laserLight(0, -0.25)).toBeCloseTo(1, 9);
		expect(laserLight(0, 0)).toBeCloseTo(0.625, 9);
		expect(laserLight(0, 0.25)).toBeCloseTo(0.5, 9);
		expect(laserLight(1, cyclesToFarEnd - 0.25)).toBeCloseTo(0.7, 9);
		expect(laserLight(1, cyclesToFarEnd + 0.25)).toBeCloseTo(0.35, 9);
	});

	test("one point on the beam dims by half within a pulse period, so one snapshot can miss it", () => {
		const overOnePeriod = steps.map((k) =>
			laserLight(0.75, laserPhase(k / LASER_LOOK.pulseHz)),
		);
		expect(Math.min(...overOnePeriod) / Math.max(...overOnePeriod)).toBeCloseTo(
			LASER_LOOK.pulseFloor,
			3,
		);
	});

	test("the cockpit's shader gives the same light as the chase canvas", () => {
		const js = LASER_LIGHT_GLSL.replace(
			"float laserLight(float s, float phase) {",
			"",
		)
			.replace(/\}\s*$/, "")
			.replaceAll("float ", "let ");
		const shader = new Function("s", "phase", "log", "sin", "mix", js);
		const mix = (a: number, b: number, t: number) => a + (b - a) * t;
		for (const phase of [-0.7, 0, 0.3])
			for (const s of steps)
				expect(shader(s, phase, Math.log, Math.sin, mix)).toBeCloseTo(
					laserLight(s, phase),
					3,
				);
	});

	test("the canvas samples every pulse alike, the farthest included", () => {
		expect(laserShare(0)).toBe(0);
		expect(laserShare(1)).toBe(1);
		const depthAt = (s: number) => 1 / (1 - s * (1 - 1 / LASER_LOOK.depth));
		for (const u of [0.25, 0.5, 0.9])
			expect(Math.log(depthAt(laserShare(u)))).toBeCloseTo(
				u * Math.log(LASER_LOOK.depth),
				9,
			);
	});

	test("a pulse runs away from the near end as the phase grows", () => {
		const at = brightest(0.4, 0, 0.35);
		expect(brightest(0.5, at, at + 0.15)).toBeGreaterThan(at);
	});

	test("the phase turns 4.5 times a second", () => {
		expect(laserPhase(0.1)).toBeCloseTo(0.45, 9);
		expect(laserPhase(0.3)).toBeCloseTo(0.35, 9);
	});

	test("the phase wraps on a long clock without a jump in speed", () => {
		const step = 1 / 60;
		for (const t of [0, 10, 4.2e9]) {
			const moved = (laserPhase(t + step) - laserPhase(t) + 1) % 1;
			expect(moved).toBeCloseTo(step * LASER_LOOK.pulseHz, 4);
		}
	});
});

const ship = { x: 0, y: 0 };
const away = { x: 100, y: 0 };

const widths = (draw: (ctx: CanvasRenderingContext2D) => void) => {
	const points: { x: number; y: number }[] = [];
	const stops: number[] = [];
	let atShip = 0;
	const at = (x: number, y: number) => points.push({ x, y });
	draw({
		save() {},
		restore() {},
		beginPath() {},
		closePath() {},
		fill() {},
		moveTo: at,
		lineTo: at,
		createLinearGradient: () => ({
			addColorStop: (s: number, rgba: string) => {
				stops.push(s);
				if (s === 0) atShip = Number(rgba.split(",")[3].replace(")", ""));
			},
		}),
	} as unknown as CanvasRenderingContext2D);
	const span = (x: number) => {
		const ys = points.filter((p) => p.x === x).map((p) => p.y);
		return Math.max(...ys) - Math.min(...ys);
	};
	return { ship: span(0), away: span(100), stops, atShip };
};

test("in chase a crest reaches the ship as the raider's pulses arrive, and has left it as the player's go out", () => {
	const t = 0.05;
	const mine = widths((ctx) =>
		drawTracerSegments(ctx, [{ from: ship, to: away }], t),
	);
	const theirs = widths((ctx) => drawEnemyBeam(ctx, away, ship, t));
	expect(theirs.atShip).toBeGreaterThan(1.5 * mine.atShip);
});

test("in chase the wide end is at the pilot's own ship for both beams", () => {
	for (const { ship: near, away: far, stops } of [
		widths((ctx) => drawTracerSegments(ctx, [{ from: ship, to: away }], 0)),
		widths((ctx) => drawEnemyBeam(ctx, away, ship, 0)),
	]) {
		expect(near).toBeGreaterThan(10);
		expect(far).toBeCloseTo(near * LASER_LOOK.taper, 9);
		expect(Math.min(...stops)).toBe(0);
		expect(Math.max(...stops)).toBe(1);
	}
});

test("three.js can size the beam geometry it sorts, so firing logs no NaN radius", () => {
	const { geometry } = new BeamLayer().mesh;
	expect(geometry.boundingSphere).toBeInstanceOf(THREE.Sphere);
	expect(Number.isFinite(geometry.boundingSphere?.radius)).toBe(true);
});
