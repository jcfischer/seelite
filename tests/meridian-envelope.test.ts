import { expect, test } from "bun:test";
import { meridianEnvelope } from "../src/meridian-envelope";

test("the cylindrical cap is sliced symmetrically with a 25 metre lip beyond the standard slot", () => {
	const { hub } = meridianEnvelope(1, 0.428);
	expect(hub).toHaveLength(12);
	let edge = -0.444;
	for (const b of hub) {
		expect(b.x0).toBeCloseTo(edge, 9);
		edge += 0.074;
		expect(b.x1).toBeCloseTo(edge, 9);
		expect(b.y1).toBeGreaterThan(0);
		expect(b.y0).toBe(-b.y1);
		expect(
			Math.hypot(b.y1, Math.min(Math.abs(b.x0), Math.abs(b.x1))),
		).toBeCloseTo(0.444, 9);
		expect(b.z0).toBe(-0.45);
		expect(b.z1).toBeCloseTo(0.453, 9);
	}
});

test("twelve diameters per cylinder give six continuous solids and two short bridges per city", () => {
	for (const side of [-1, 1] as const) {
		const { boxes } = meridianEnvelope(side, 0.428);
		const rings = boxes.filter((b) => b.axes);
		expect(rings).toHaveLength(72);
		const spans = [
			[-16.4, 3.05, 15.08],
			[-31.99, 0.53, 0.43],
			[-0.81, 0.53, 0.43],
			[-32.73, 0.45, 0.37],
			[-31.55, 0.72, 0.12],
			[-1.25, 0.72, 0.12],
		];
		for (const [center, radius, half] of spans) {
			const group = rings.filter((b) => Math.abs(b.cz - center) < 1e-6);
			expect(group).toHaveLength(12);
			const degrees = [];
			for (const b of group) {
				expect(b.kind).toBe("box");
				expect([b.cx, b.cy]).toEqual([0, 0]);
				expect(b.hx).toBeCloseTo(radius, 9);
				expect(b.hz).toBeCloseTo(half, 9);
				expect((Math.atan2(b.hy, b.hx) * 180) / Math.PI).toBeCloseTo(7.5, 9);
				const [u, v, w] = b.axes!;
				expect([u.z, v.z, w]).toEqual([0, 0, { x: 0, y: 0, z: 1 }]);
				expect(Math.hypot(u.x, u.y)).toBeCloseTo(1, 9);
				expect(v.x).toBe(-u.y);
				expect(v.y).toBe(u.x);
				degrees.push(Math.round((Math.atan2(u.y, u.x) * 180) / Math.PI));
			}
			expect(degrees).toEqual([
				0, 15, 30, 45, 60, 75, 90, 105, 120, 135, 150, 165,
			]);
		}
		const bridges = boxes.filter((b) => !b.axes);
		expect(bridges).toHaveLength(2);
		for (const b of bridges) {
			expect(b.kind).toBe("box");
			expect([b.cx, b.cy, b.hx, b.hy, b.hz]).toEqual([
				-side * 2.5,
				0,
				2.5,
				0.31,
				0.16,
			]);
			expect(Math.abs(b.cz + 16.4)).toBeCloseTo(15.59, 9);
		}
	}
});
