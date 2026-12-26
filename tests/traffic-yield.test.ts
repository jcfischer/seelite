import { describe, expect, test } from "bun:test";
import { TRAFFIC_STATION_LOCAL_SPEED_KM_S } from "../src/station-traffic";
import { beginYield, yieldAt, yieldClearsAtS } from "../src/traffic-yield";

const APPROACH = { startS: 100, durationS: 75, km: 5 };
const share = (raw: number) => raw * raw * (3 - 2 * raw);
const pace = (raw: number) => (6 * raw * (1 - raw)) / APPROACH.durationS;

describe("a carrier that gives way on its approach (#1672)", () => {
	for (const raw of [0.001, 0.05, 0.5, 0.93, 0.999])
		test(`broken off ${raw * 100}% of the way in time, it leaves its line smoothly and reaches its hold`, () => {
			const fromS = APPROACH.startS + raw * APPROACH.durationS;
			const course = beginYield(APPROACH, fromS);
			expect(yieldAt(course, fromS).u).toBeCloseTo(share(raw), 12);
			expect(yieldAt(course, fromS).perS).toBeCloseTo(pace(raw), 12);
			const dt = 0.01;
			let before = yieldAt(course, fromS);
			let restedAtS = 0;
			for (let t = fromS + dt; t <= course.endS + 1; t += dt) {
				const now = yieldAt(course, t);
				expect(now.u).toBeLessThan(1);
				expect(now.u).toBeGreaterThanOrEqual(0);
				expect(now.u - before.u).toBeCloseTo(
					((now.perS + before.perS) / 2) * dt,
					6,
				);
				expect(Math.abs(now.perS) * APPROACH.km).toBeLessThanOrEqual(
					TRAFFIC_STATION_LOCAL_SPEED_KM_S + 1e-12,
				);
				if (!restedAtS && now.perS <= 0) restedAtS = t;
				before = now;
			}
			expect(restedAtS - fromS).toBeLessThanOrEqual(6 + 2 * dt);
			expect(yieldAt(course, course.endS)).toEqual({
				u: 0,
				perS: expect.closeTo(0, 12),
			});
			expect(yieldAt(course, course.endS - 0.2).u).toBeGreaterThan(0);
			expect(course.endS * 10).toBeCloseTo(Math.round(course.endS * 10), 9);
		});

	test("a short way back is flown gently, at no more than ten metres a second squared", () => {
		const course = beginYield(APPROACH, 104);
		const at = (t: number) => yieldAt(course, t).perS * APPROACH.km;
		let hardest = 0;
		for (let t = 110.02; t < course.endS - 0.2; t += 0.01)
			hardest = Math.max(hardest, Math.abs(at(t) - at(t - 0.01)) / 0.01);
		expect(hardest).toBeGreaterThan(0.0095);
		expect(hardest).toBeLessThanOrEqual(0.01 + 1e-9);
	});

	test("from mid-flight it brakes for six seconds, then backs out at up to the station's local speed", () => {
		const course = beginYield(APPROACH, 137.5);
		expect(yieldAt(course, 143.4).perS).toBeGreaterThan(0);
		expect(yieldAt(course, 143.6).perS).toBeLessThan(0);
		let fastest = 0;
		for (let t = 137.5; t < course.endS; t += 0.1)
			fastest = Math.max(fastest, -yieldAt(course, t).perS * APPROACH.km);
		expect(fastest).toBeCloseTo(TRAFFIC_STATION_LOCAL_SPEED_KM_S, 4);
	});

	test("it is in the way until it is two hundred metres out, and never if it did not come that near", () => {
		const outKm = (course: ReturnType<typeof beginYield>, atS: number) =>
			(1 - yieldAt(course, atS).u) * APPROACH.km;
		const near = beginYield(APPROACH, 174);
		const clearsAtS = yieldClearsAtS(near, 174) as number;
		expect(outKm(near, clearsAtS)).toBeCloseTo(0.2, 9);
		expect(clearsAtS - 174).toBeGreaterThan(5);
		expect(clearsAtS - 174).toBeLessThan(10);
		expect(yieldClearsAtS(near, clearsAtS - 0.01)).toBe(clearsAtS);
		expect(yieldClearsAtS(near, clearsAtS)).toBeUndefined();
		expect(yieldClearsAtS(beginYield(APPROACH, 137.5), 137.5)).toBeUndefined();
		const grazing = beginYield({ ...APPROACH, km: 0.5 }, 110);
		expect(yieldAt(grazing, 116).u).toBeLessThan(0.6);
		expect(yieldClearsAtS(grazing, 110)).toBeUndefined();
	});
});
