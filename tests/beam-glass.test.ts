import { describe, expect, test } from "bun:test";
import {
	type BeamStroke,
	type FramePoint,
	BEAM_CAPACITY,
	BEAM_FEATHER_PX,
	BEAM_VERTICES_PER_STROKE,
	newBeamQuads,
	PLAYER_BEAM_RGB,
	PLAYER_BEAM_WIDTH_PX,
	RAIDER_BEAM_END,
	RAIDER_BEAM_RGB,
	raiderBeamStroke,
	tracerStrokes,
	writeBeamQuads,
} from "../src/beam-glass";
import { TRACER_AIM, tracerPorts } from "../src/gun-feedback";
import { LASER_LOOK, laserPhase } from "../src/laser-look";
import { EXPOSURE } from "../src/light-rig";

const luminance = (c: readonly number[]) =>
	0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

/** Vertex `i`'s clip-space position back in buffer pixels, y down. */
const px = (
	q: { position: Float32Array },
	i: number,
	w: number,
	h: number,
) => ({
	x: ((q.position[i * 2] + 1) / 2) * w,
	y: ((1 - q.position[i * 2 + 1]) / 2) * h,
});

describe("the cockpit's beam strokes", () => {
	test("one tracer stroke per gun, each from its port to the aim", () => {
		for (const guns of [0, 1, 2, 3]) {
			const ports = tracerPorts(guns);
			const strokes = tracerStrokes(ports, TRACER_AIM, 0);
			expect(strokes).toHaveLength(guns);
			strokes.forEach((s, i) => {
				expect(s.from).toEqual(ports[i]);
				expect(s.to).toEqual(TRACER_AIM);
			});
		}
	});

	test("the raider's beam ends below the frame, where the dash can hide it", () => {
		const s = raiderBeamStroke({ x: 0.3, y: 0.2 }, 0);
		expect(s.to).toEqual(RAIDER_BEAM_END);
		expect(RAIDER_BEAM_END.y).toBeGreaterThanOrEqual(1);
	});

	test("neither beam is bright enough to raise a bloom halo over a fitting", () => {
		for (const rgb of [PLAYER_BEAM_RGB, RAIDER_BEAM_RGB])
			expect(luminance(rgb)).toBeLessThan(EXPOSURE.bloom.threshold);
	});
});

describe("a stroke's quad", () => {
	const W = 1600;
	const H = 1000;
	const plain = (from: FramePoint, to: FramePoint): BeamStroke => ({
		from,
		to,
		widthPx: PLAYER_BEAM_WIDTH_PX,
		rgb: PLAYER_BEAM_RGB,
		alpha: 1,
	});

	test("covers the segment at its width, in buffer pixels", () => {
		const q = newBeamQuads(4);
		const stroke = plain({ x: 0.25, y: 0.75 }, { x: 0.5, y: 0.5 });
		writeBeamQuads([stroke], W, H, 2, q);
		expect(q.count).toBe(BEAM_VERTICES_PER_STROKE);
		const half = (PLAYER_BEAM_WIDTH_PX * 2) / 2;
		const reach = half + BEAM_FEATHER_PX;
		const a = { x: 0.25 * W, y: 0.75 * H };
		const b = { x: 0.5 * W, y: 0.5 * H };
		const len = Math.hypot(b.x - a.x, b.y - a.y);
		for (let i = 0; i < q.count; i++) {
			const p = px(q, i, W, H);
			// Distance from the segment's line equals the stroke's reach.
			const cross =
				((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / len;
			// Float32 clip coordinates hold a pixel to about 1e-4 at this size.
			expect(Math.abs(cross)).toBeCloseTo(reach, 3);
			expect(Math.abs(q.edge[i * 2])).toBeCloseTo(reach, 6);
			expect(Math.sign(q.edge[i * 2])).toBe(Math.sign(cross));
			expect(q.edge[i * 2 + 1]).toBeCloseTo(half, 9);
			// And its ends are the segment's ends.
			const along =
				((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / len;
			expect(Math.min(Math.abs(along), Math.abs(along - len))).toBeLessThan(
				1e-3,
			);
		}
	});

	test("both triangles face the same way and together span the quad", () => {
		const q = newBeamQuads(1);
		const s = plain({ x: 0.7, y: 0.1 }, RAIDER_BEAM_END);
		writeBeamQuads([s], W, H, 1, q);
		const area = (i: number) => {
			const [p0, p1, p2] = [0, 1, 2].map((k) => px(q, i + k, W, H));
			return (
				((p1.x - p0.x) * (p2.y - p0.y) - (p2.x - p0.x) * (p1.y - p0.y)) / 2
			);
		};
		const a0 = area(0);
		const a1 = area(3);
		expect(Math.sign(a0)).toBe(Math.sign(a1));
		const len = Math.hypot((s.to.x - s.from.x) * W, (s.to.y - s.from.y) * H);
		const reach = s.widthPx / 2 + BEAM_FEATHER_PX;
		expect(Math.abs(a0) + Math.abs(a1)).toBeCloseTo(len * 2 * reach, 1);
	});

	test("a width is held on screen whatever the buffer's resolution", () => {
		const stroke = tracerStrokes([{ x: 0.2, y: 0.6 }], TRACER_AIM, 0)[0];
		for (const ratio of [0.5, 1, 2]) {
			const q = writeBeamQuads(
				[stroke],
				W * ratio,
				H * ratio,
				ratio,
				newBeamQuads(1),
			);
			expect(q.edge[1]).toBeCloseTo((PLAYER_BEAM_WIDTH_PX * ratio) / 2, 9);
		}
	});

	test("carries each stroke's colour and alpha to every vertex", () => {
		const q = writeBeamQuads(
			[
				...tracerStrokes([{ x: 0.2, y: 0.6 }], TRACER_AIM, 0),
				raiderBeamStroke({ x: 0.6, y: 0.3 }, 0),
			],
			W,
			H,
			1,
			newBeamQuads(2),
		);
		expect(q.count).toBe(2 * BEAM_VERTICES_PER_STROKE);
		for (let i = 0; i < q.count; i++) {
			const rgb =
				i < BEAM_VERTICES_PER_STROKE ? PLAYER_BEAM_RGB : RAIDER_BEAM_RGB;
			for (let c = 0; c < 3; c++)
				expect(q.colour[i * 4 + c]).toBeCloseTo(rgb[c], 6);
			expect(q.colour[i * 4 + 3]).toBeGreaterThan(0.9);
		}
	});

	test("a stroke with no length draws nothing, and the capacity is not overrun", () => {
		const still = tracerStrokes([TRACER_AIM], TRACER_AIM, 0);
		expect(writeBeamQuads(still, W, H, 1, newBeamQuads(1)).count).toBe(0);
		const many = tracerStrokes(tracerPorts(5), TRACER_AIM, 0);
		const q = writeBeamQuads(many, W, H, 1, newBeamQuads(2));
		expect(q.count).toBe(2 * BEAM_VERTICES_PER_STROKE);
	});
});

test("the cockpit layer holds all 128 mining strokes", () => {
	expect(BEAM_CAPACITY).toBe(128);
	const strokes = Array.from({ length: BEAM_CAPACITY }, () =>
		raiderBeamStroke({ x: 0.2, y: 0.3 }, 0),
	);
	expect(
		writeBeamQuads(strokes, 1280, 800, 1, newBeamQuads(BEAM_CAPACITY)).count,
	).toBe(BEAM_CAPACITY * BEAM_VERTICES_PER_STROKE);
});

const PORT = { x: 0.2, y: 0.6 };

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
