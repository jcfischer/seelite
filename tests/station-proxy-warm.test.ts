import { describe, expect, test } from "bun:test";
import { generateGalaxy } from "../src/galaxy";
import {
	proxyReachKm,
	stationProxyOf,
	warmStationProxies,
} from "../src/station-proxy";
import { generateContents } from "../src/system";

describe("warmStationProxies", () => {
	const systems = generateGalaxy(47, 0).systems.map(generateContents);
	const record = systems.find((c) => c.stations.length > 1);
	if (!record) throw new Error("no multi-station system in galaxy 0");

	test("each step measures one station, in order, as the flight step will read it", () => {
		const reaches = [...warmStationProxies(record.stations)];
		expect(reaches).toEqual(
			record.stations.map((s) => proxyReachKm(stationProxyOf(s))),
		);
	});

	test("a step measures its station before it yields", () => {
		const steps = warmStationProxies(record.stations);
		const first = steps.next();
		expect(first.done).toBe(false);
		expect(first.value).toBe(proxyReachKm(stationProxyOf(record.stations[0])));
	});

	test("a charge to any system in the galaxy warms every station without throwing", () => {
		const reaches = systems.flatMap(({ stations }) => [
			...warmStationProxies(stations),
		]);
		expect(reaches.length).toBeGreaterThan(systems.length);
		expect(reaches.every((r) => r > 0)).toBe(true);
	});
});
