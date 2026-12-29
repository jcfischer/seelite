import { describe, expect, test } from "bun:test";
import type { Primitive } from "../src/collision";
import {
	advanceSystem,
	makeWorld,
	stationApertureFrame,
	stationObstacles,
} from "../src/sim";
import {
	DRAWN_STATION_TYPES,
	STATION_GEOMETRY,
	type StationType,
} from "../src/station";
import {
	type StationEnd,
	proxyPoses,
	stagedMotion,
	stationProxyOf,
} from "../src/station-proxy";
import { apertureFrame } from "../src/docking";
import { velocityOnOrbit } from "../src/system";
import { cross, length, scale, sub, v3 } from "../src/vec3";

const placed = (type: StationType) => {
	for (let seed = 1; seed < 200; seed++) {
		const { system } = makeWorld(seed);
		const station = system.contents.stations.find((s) => s.type === type);
		if (station) return { system, station };
	}
	throw new Error(`no ${type} in 200 seeds`);
};
const TYPES = [...DRAWN_STATION_TYPES];

describe("what the docking computer steers clear of (node #1753)", () => {
	test.each(TYPES)("%s: its solids and the ships staged there", (type) => {
		const { system, station } = placed(type);
		const primitives: Primitive[] = [
			{ kind: "sphere", centre: v3(), radiusKm: 1 },
		];
		const at = (id: string) =>
			stationObstacles(system, station.id, [
				{ id: "elsewhere", primitives: [] },
				{ id, primitives },
			]);
		const { swing, ...rest } = at(station.id);
		expect(rest).toEqual({
			proxy: stationProxyOf(station),
			staged: primitives,
			spinRpm: station.spinRpm,
			coreRadiusKm: STATION_GEOMETRY[type].coreRadiusKm,
		});
		expect(rest.proxy).toBe(at(station.id).proxy);
		expect(length(swing)).toBeGreaterThan(0);
		expect(at("another").staged).toEqual([]);
		expect(at("another").staged).toBe(at("another").staged);
	});

	test.each(TYPES)("%s: its axis turns as its orbit does", (type) => {
		const { system, station } = placed(type);
		const axisAt = (t: number) => {
			advanceSystem(system, t);
			return stationApertureFrame(system, station.id, t).axis;
		};
		const before = axisAt(1000);
		const { swing } = stationObstacles(system, station.id, []);
		const spanS = station.orbit.periodS * 1e-4;
		const turned = scale(
			sub(axisAt(1000 + spanS), axisAt(1000 - spanS)),
			0.5 / spanS,
		);
		const said = cross(swing, before);
		expect(length(sub(turned, said))).toBeLessThan(1e-3 * length(said));
		const speed = length(velocityOnOrbit(station.orbit, 1000));
		expect(length(swing) * station.orbit.radiusKm).toBeCloseTo(speed, 6);
	});
});

test("a staged ship is met on the static frame, and left whole once overlapped", () => {
	const end = (phaseRad: number, x: number): StationEnd => ({
		gameTime: 0,
		frame: apertureFrame("trade", v3(0, 0, 1), phaseRad, v3(1, 0, 0)),
		origin: v3(x),
		vel: v3(0, x),
	});
	const primitives: Primitive[] = [];
	const [from, to] = [end(0.4, 1), end(0.9, 2)];
	expect(stagedMotion(primitives, from, to)).toEqual({
		primitives,
		start: proxyPoses(from.frame, from.origin).static,
		end: proxyPoses(to.frame, to.origin).static,
		velStart: from.vel,
		velEnd: to.vel,
		ghostsWhole: true,
	});
});
