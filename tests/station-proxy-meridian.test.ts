import { expect, test } from "bun:test";
import { generateGalaxy } from "../src/galaxy";
import {
	approachProxy,
	stationProxyOf,
	proxyListDistanceKm,
} from "../src/station-proxy";
import { generateContents } from "../src/system";

const ports = generateContents(
	generateGalaxy(5, 0).systems[95],
).stations.filter((s) => s.meridian);
test("the fixed collision frame encloses a full turn with a bounded stand-off and orthonormal contact normals", () => {
	for (const port of ports) {
		const proxy = stationProxyOf(port);
		expect(proxy.spinning).toEqual([]);
		const solids = proxy.static;
		for (const box of solids) {
			if (box.kind !== "box") throw new Error("Expected a box");
			if (!box.axes) continue;
			const [u, v, w] = box.axes;
			expect(w).toEqual({ x: 0, y: 0, z: 1 });
			expect(Math.hypot(u.x, u.y)).toBeCloseTo(1, 10);
			expect(u.z).toBe(0);
			expect(v.z).toBe(0);
			expect(u.x).toBe(v.y);
			expect(-u.y).toBe(v.x);
		}
		for (let i = 0; i < 720; i++) {
			const a = (i * Math.PI) / 360;
			const radial = (r: number) =>
				proxyListDistanceKm(solids, r * Math.cos(a), r * Math.sin(a), -16.4);
			expect(radial(3.0499)).toBeLessThan(0);
			expect(radial(3.077)).toBeGreaterThan(0);
		}
		for (const z of [-31.99, -0.81]) {
			const x = -port.meridian! * 4.99;
			expect(proxyListDistanceKm(solids, x, 0, z)).toBeCloseTo(-0.01, 6);
			expect(proxyListDistanceKm(solids, -x, 0, z)).toBeGreaterThan(1);
		}
		expect(proxyListDistanceKm(solids, 0, 0, -34)).toBeCloseTo(0.9, 6);
		expect(proxyListDistanceKm(solids, 0, 0, 0.4)).toBeGreaterThan(0.01);
		for (const side of [-1, 1]) {
			expect(proxyListDistanceKm(solids, side * 0.41, 0, 1)).toBeCloseTo(
				0.547,
				6,
			);
			expect(
				proxyListDistanceKm(solids, side * 0.41, 0.3, 0.3),
			).toBeGreaterThan(0.03);
		}
	}
});
test("the sibling bridge reaches the midpoint from the far side and the approach contains each hull once", () => {
	for (const port of ports) {
		const own = stationProxyOf(port);
		const pair = approachProxy(port);
		expect(pair.static).toHaveLength(2 * own.static.length);
		expect(approachProxy(port)).toBe(pair);
		expect(
			proxyListDistanceKm(pair.static, -port.meridian! * 6, 0, -0.81),
		).toBeCloseTo(-0.16, 6);
	}
});
