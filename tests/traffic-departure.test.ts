import { describe, expect, test } from "bun:test";
import {
	LAUNCH_CLEAR_HULL_LENGTHS,
	LAUNCH_EXIT_KMS,
	LAUNCH_RELEASE_KM,
} from "../src/arrival";
import { TRAVERSAL_SECONDS_NEAR } from "../src/docking";
import { HULL_SPECS } from "../src/hull";
import {
	exitIsBusy,
	TRAFFIC_HULL_POOLS,
	TRAFFIC_STATION_LOCAL_SPEED_KM_S,
} from "../src/station-traffic";
import {
	departureAside,
	departureAt,
	departureSeconds,
	EXIT_BUSY_S,
} from "../src/traffic-departure";

const LINE_KM = 5.3;
const TOTAL_S = departureSeconds(LINE_KM);
const LONGEST_KM = Math.max(
	...Object.values(TRAFFIC_HULL_POOLS)
		.flat()
		.map((id) => HULL_SPECS[id].env.lengthKm),
);

describe("a carrier's flight clear of its station (#1673)", () => {
	test("it takes as long as before, so no saved arrival moves, and ends on the end of its line", () => {
		expect(TOTAL_S).toBeCloseTo(79.5, 9);
		expect(departureAt(LINE_KM, 0)).toEqual({ km: 0, kmS: 0 });
		expect(departureAt(LINE_KM, TOTAL_S)).toEqual({ km: LINE_KM, kmS: 0 });
		expect(departureAt(LINE_KM, TOTAL_S + 9)).toEqual({ km: LINE_KM, kmS: 0 });
		expect(departureAt(LINE_KM, TOTAL_S - 1e-6).km).toBeCloseTo(LINE_KM, 6);
	});

	test("it is soon at the speed a pilot is let go at, and coasts at the end", () => {
		for (const [atS, km, kmS] of [
			[2, 0.05, 0.05],
			[4, 0.2, 0.1],
			[10, 0.8, 0.1],
			[45, 4.3, 0.1],
			[TOTAL_S - 20, LINE_KM - 0.3, 0.015],
			[TOTAL_S - 2, LINE_KM - 0.03, 0.015],
		]) {
			expect(departureAt(LINE_KM, atS).km).toBeCloseTo(km, 9);
			expect(departureAt(LINE_KM, atS).kmS).toBeCloseTo(kmS, 9);
		}
		expect(TRAFFIC_STATION_LOCAL_SPEED_KM_S).toBe(LAUNCH_EXIT_KMS);
	});

	test("it brakes onto the coast at the rate it sped up at", () => {
		const coastFromS = 4.452 / 0.085;
		const coastKm = (atS: number) => LINE_KM - 0.015 * (TOTAL_S - atS);
		for (const [beforeS, behindKm, kmS] of [
			[3.4, 0.1445, 0.1],
			[2, 0.05, 0.065],
			[1, 0.0125, 0.04],
			[0, 0, 0.015],
		]) {
			const atS = coastFromS - beforeS;
			const at = departureAt(LINE_KM, atS);
			expect(coastKm(atS) - at.km).toBeCloseTo(behindKm, 9);
			expect(at.kmS).toBeCloseTo(kmS, 9);
		}
	});

	test("it stands aside while it coasts, and is back on its line at the end", () => {
		for (const [atS, km, kmS] of [
			[0, 0, 0],
			[10, 0, 0],
			[25, 0.075, 0.0075],
			[40, 0.15, 0],
			[TOTAL_S - 10, 0.15, 0],
			[TOTAL_S - 5, 0.075, -0.0225],
			[TOTAL_S, 0, 0],
			[TOTAL_S + 3, 0, 0],
		]) {
			expect(departureAside(LINE_KM, atS).km).toBeCloseTo(km, 9);
			expect(departureAside(LINE_KM, atS).kmS).toBeCloseTo(kmS, 9);
		}
	});

	test("the next carrier out stays more than a hull behind it", () => {
		for (let atS = TRAVERSAL_SECONDS_NEAR; atS <= TOTAL_S; atS += 0.5)
			expect(
				departureAt(LINE_KM, atS).km -
					departureAt(LINE_KM, atS - TRAVERSAL_SECONDS_NEAR).km,
			).toBeGreaterThan(LONGEST_KM);
	});

	test("its speed is the rate its place changes at", () => {
		const h = 1e-3;
		for (let atS = 0.5; atS < TOTAL_S; atS += 0.7) {
			const rate =
				(departureAt(LINE_KM, atS + h).km - departureAt(LINE_KM, atS - h).km) /
				(2 * h);
			expect(departureAt(LINE_KM, atS).kmS).toBeCloseTo(rate, 4);
		}
	});

	test("the exit is busy until any carrier is ahead of any pilot a skip lets go", () => {
		const pilotKm = LAUNCH_CLEAR_HULL_LENGTHS * LONGEST_KM;
		const { km } = departureAt(LINE_KM, EXIT_BUSY_S);
		expect(km - pilotKm).toBeGreaterThan(LONGEST_KM + LAUNCH_RELEASE_KM);
		expect(EXIT_BUSY_S).toBeCloseTo(5, 9);
	});

	test("the exit is busy at the station it left, until its time", () => {
		const routes = [{}, { exitBusy: { stationId: "here", untilS: 5 } }];
		expect(exitIsBusy(routes, "here", 4.9)).toBe(true);
		expect(exitIsBusy(routes, "here", 5)).toBe(false);
		expect(exitIsBusy(routes, "there", 1)).toBe(false);
	});
});
