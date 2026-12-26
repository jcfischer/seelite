import { describe, expect, test } from "bun:test";
import { TRAFFIC_STATION_LOCAL_SPEED_KM_S } from "../src/station-traffic";
import {
	approachAt,
	approachFrom,
	beginYield,
	settleApproach,
	yieldAt,
	yieldClearsAtS,
} from "../src/traffic-yield";

const LINE_KM = 5;
const APPROACH = approachFrom(100, LINE_KM, 0);
const MIDWAY_S = 100 + APPROACH.durationS / 2;

describe("a carrier that gives way on its approach (#1672)", () => {
	test("an approach starts from rest where it is told to and ends at rest at the aperture", () => {
		for (const fromU of [0, 0.4, 0.8]) {
			const approach = approachFrom(100, LINE_KM, fromU);
			const endS = 100 + approach.durationS;
			expect(approachAt(approach, 100)).toEqual({ u: fromU, perS: 0 });
			expect(approachAt(approach, endS).u).toBeCloseTo(1, 12);
			expect(approachAt(approach, endS).perS).toBeCloseTo(0, 12);
			expect(approachAt(approach, (100 + endS) / 2).perS * LINE_KM).toBeCloseTo(
				TRAFFIC_STATION_LOCAL_SPEED_KM_S,
				12,
			);
		}
	});

	for (const fromU of [0, 0.5])
		for (const raw of [0.001, 0.05, 0.5, 0.93, 0.999])
			test(`from ${fromU} of its line, turned ${raw * 100}% of the way in time, it slows without a jump and keeps what it flew`, () => {
				const approach = approachFrom(100, LINE_KM, fromU);
				const turnS = 100 + raw * approach.durationS;
				const course = beginYield(approach, turnS);
				const was = approachAt(approach, turnS);
				expect(yieldAt(course, turnS).u).toBeCloseTo(was.u, 12);
				expect(yieldAt(course, turnS).perS).toBeCloseTo(was.perS, 12);
				const dt = 0.01;
				let before = yieldAt(course, turnS);
				for (let t = turnS + dt; t <= course.endS + 1; t += dt) {
					const now = yieldAt(course, t);
					expect(now.u).toBeLessThan(1);
					expect(
						Math.abs(now.u - before.u - ((now.perS + before.perS) / 2) * dt),
					).toBeLessThan(2e-6);
					expect(Math.abs(now.perS) * LINE_KM).toBeLessThanOrEqual(
						TRAFFIC_STATION_LOCAL_SPEED_KM_S + 1e-12,
					);
					before = now;
				}
				const rest = yieldAt(course, course.endS);
				expect(rest.perS).toBe(0);
				expect(rest.u).toBeGreaterThanOrEqual(Math.min(was.u, 0.8));
				expect((1 - rest.u) * LINE_KM).toBeGreaterThanOrEqual(1 - 1e-12);
				expect(course.endS * 10).toBeCloseTo(Math.round(course.endS * 10), 9);
			});

	test("far out it only brakes; near the aperture it backs off to a kilometre, gently", () => {
		const far = beginYield(APPROACH, MIDWAY_S);
		expect(far.endS - MIDWAY_S).toBeLessThan(6.2);
		expect(yieldAt(far, MIDWAY_S + 5.9).perS).toBeGreaterThan(0);
		expect(yieldAt(far, far.endS).u).toBeGreaterThan(0.5);

		const near = beginYield(APPROACH, 174);
		const speed = (t: number) => yieldAt(near, t).perS * LINE_KM;
		expect(yieldAt(near, near.endS).u).toBeCloseTo(0.8, 12);
		let hardest = 0;
		for (
			let t = near.fromS + near.brakeS + 0.02;
			t < near.endS - 0.2;
			t += 0.01
		)
			hardest = Math.max(hardest, Math.abs(speed(t) - speed(t - 0.01)) / 0.01);
		expect(hardest).toBeGreaterThan(0.0095);
		expect(hardest).toBeLessThanOrEqual(0.01 + 1e-9);
	});

	test("a long way back is flown at the station's local speed", () => {
		const long = beginYield(approachFrom(0, 40, 0), 590);
		const backing = { ...long, waitU: 0, backS: (1.5 * long.restU * 40) / 0.1 };
		let fastest = 0;
		for (let t = 590; t < 590 + backing.brakeS + backing.backS; t += 0.5)
			fastest = Math.max(fastest, -yieldAt(backing, t).perS * 40);
		expect(fastest).toBeCloseTo(TRAFFIC_STATION_LOCAL_SPEED_KM_S, 3);
	});

	test("wherever it is turned it is out of the way within ten seconds, and never in it if it did not come near", () => {
		const outKm = (course: ReturnType<typeof beginYield>, atS: number) =>
			(1 - yieldAt(course, atS).u) * LINE_KM;
		let longest = 0;
		for (let t = 100.1; t < 100 + APPROACH.durationS; t += 0.1) {
			const course = beginYield(APPROACH, t);
			const clearsAtS = yieldClearsAtS(course, t);
			if (clearsAtS === undefined) {
				expect(outKm(course, t + course.brakeS)).toBeGreaterThanOrEqual(0.2);
				continue;
			}
			longest = Math.max(longest, clearsAtS - t);
			expect(outKm(course, clearsAtS)).toBeCloseTo(0.2, 9);
			expect(yieldClearsAtS(course, clearsAtS - 0.01)).toBe(clearsAtS);
			expect(yieldClearsAtS(course, clearsAtS)).toBeUndefined();
		}
		expect(longest).toBeGreaterThan(5);
		expect(longest).toBeLessThan(10);
		expect(
			yieldClearsAtS(beginYield(APPROACH, MIDWAY_S), MIDWAY_S),
		).toBeUndefined();
	});

	test("each turn on the way holds it up, and it goes on from where it stopped", () => {
		const settled = settleApproach(APPROACH, [90, 130, 131, 210, 900], (s) =>
			Math.max(s, s < 200 ? 200 : 260),
		);
		const first = beginYield(APPROACH, 130);
		const second = beginYield(approachFrom(200, LINE_KM, first.waitU), 210);
		expect(settled.gaveWay).toEqual(second);
		expect(settled.approach).toEqual(approachFrom(260, LINE_KM, second.waitU));
		expect(second.waitU).toBeGreaterThan(first.waitU);
		expect(settled.approach.durationS).toBeLessThan(APPROACH.durationS);
		expect(settleApproach(APPROACH, [100, 175], (s) => s).gaveWay).toBeNull();
	});
});
