import { expect, test } from "bun:test";
import { generateGalaxy } from "../src/galaxy";
import { makeSystem, stationPose } from "../src/sim";
import { proxyListDistanceKm, stationProxyOf } from "../src/station-proxy";
import { generateContents } from "../src/system";

const host = generateGalaxy(5, 0).systems[95];
test("Meridian adds exactly two stable carriers at both inclusive thresholds", () => {
	const records = [
		[14, 55, 2],
		[13, 60, 0],
		[15, 54, 0],
		[15, 61, 2],
	];
	for (const [displayTL, population, count] of records) {
		const record = { ...host, displayTL, population };
		const { stations } = generateContents(record);
		expect(stations.filter((s) => s.meridian)).toHaveLength(count);
		expect(new Set(stations.map((s) => s.localCarrierId)).size).toBe(
			stations.length,
		);
		expect(generateContents(record).stations).toEqual(stations);
	}
});
test("the two fixed slots travel together with solid shells behind them", () => {
	for (const t of [0, 12345, 86400]) {
		const sys = makeSystem(host, t);
		const pair = sys.contents.stations.filter((s) => s.meridian);
		expect(pair).toHaveLength(2);
		const [a, b] = pair.map((s) => sys.byId.get(s.id)!.pos);
		expect(b.x - a.x).toBeCloseTo(10, 5);
		expect(b.y).toBe(a.y);
		expect(b.z).toBe(a.z);
		for (const s of pair) {
			expect(stationPose(sys, s.id, t)).toEqual({
				axis: { x: 0, y: 0, z: 1 },
				reference: { x: 1, y: 0, z: 0 },
				phaseRad: 0,
			});
			const p = stationProxyOf(s);
			expect(proxyListDistanceKm(p.static, 2.99, 0, -16.4)).toBeLessThanOrEqual(
				0,
			);
			expect(proxyListDistanceKm(p.static, 3.2, 0, -16.4)).toBeGreaterThan(0);
			expect(proxyListDistanceKm(p.static, 0, 0, 1)).toBeGreaterThan(0);
		}
	}
});
