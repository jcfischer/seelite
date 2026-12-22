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
import { drawEnemyBeam, drawTracerSegments } from "../src/laser-canvas";
import {
	LASER_LIGHT_GLSL,
	LASER_LOOK,
	laserLight,
	laserPhase,
	laserShare,
} from "../src/laser-look";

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

	test("a pulse's crest is full light at the near end and loses only the fade at the far one", () => {
		const cyclesToFarEnd = Math.log(14) * 2.1;
		expect(laserLight(0, -0.25)).toBeCloseTo(1, 9);
		expect(laserLight(0, 0)).toBeCloseTo(0.625, 9);
		expect(laserLight(0, 0.25)).toBeCloseTo(0.5, 9);
		expect(laserLight(1, cyclesToFarEnd - 0.25)).toBeCloseTo(0.7, 9);
		expect(laserLight(1, cyclesToFarEnd + 0.25)).toBeCloseTo(0.35, 9);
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

	test("writes both beams corner by corner, one after the other", () => {
		const W = 1600;
		const H = 1000;
		const from = { x: 0.25, y: 0.5 };
		const mine = tracerStrokes([from], TRACER_AIM, 0.1)[0];
		const theirs = { ...raiderBeamStroke(from, 0.1), to: TRACER_AIM };
		const q = writeBeamQuads([mine, theirs], W, H, 1, newBeamQuads(2));
		expect(q.count).toBe(12);
		expect(q.laser).toHaveLength(2 * 6 * 3);
		const corners = [
			[0, -1],
			[1, -1],
			[1, 1],
			[0, -1],
			[1, 1],
			[0, 1],
		];
		[mine, theirs].forEach((stroke, n) => {
			const half = stroke.widthPx / 2;
			const reach = half * 4 + 1;
			corners.forEach(([atTo, side], c) => {
				const v = n * 6 + c;
				const far = n === 0 ? atTo : 1 - atTo;
				expect(q.position[v * 2]).toBeCloseTo(atTo ? 0 : -0.5, 6);
				expect(q.position[v * 2 + 1]).toBeCloseTo((-side * reach * 2) / H, 6);
				expect(q.edge[v * 2]).toBeCloseTo(side * reach, 5);
				expect(q.edge[v * 2 + 1]).toBeCloseTo(half * (far ? 0.22 : 1), 5);
				expect(q.laser[v * 3]).toBe(far);
				expect(q.laser[v * 3 + 1]).toBeCloseTo(n === 0 ? 0.45 : -0.45, 5);
				expect(q.laser[v * 3 + 2]).toBe(1);
			});
		});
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

test("in chase the wide end is at the pilot's own ship for both beams", () => {
	const widths = (draw: (ctx: CanvasRenderingContext2D) => void) => {
		const points: { x: number; y: number }[] = [];
		const stops: number[] = [];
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
				addColorStop: (s: number) => stops.push(s),
			}),
		} as unknown as CanvasRenderingContext2D);
		const span = (x: number) => {
			const ys = points.filter((p) => p.x === x).map((p) => p.y);
			return Math.max(...ys) - Math.min(...ys);
		};
		return { ship: span(0), away: span(100), stops };
	};
	const ship = { x: 0, y: 0 };
	const away = { x: 100, y: 0 };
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
