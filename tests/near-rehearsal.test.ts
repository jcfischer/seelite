import { describe, expect, test } from "bun:test";
import { EXIT_ROOMS_KM } from "../src/approach-route";
import { AttitudeFollower } from "../src/attitude-hold";
import { type DockingState, apertureFrame } from "../src/docking";
import { rehearseLeg } from "../src/exit-rehearsal";
import type { HullId } from "../src/hull";
import { flightPerformance } from "../src/sim";
import type { StationType } from "../src/station";
import type { StationFormId } from "../src/station";
import type { SolidChoice } from "../src/near-solids";
import { stationProxyOf } from "../src/station-proxy";
import { type Vec3, add, cross, normalizeOr, scale, v3 } from "../src/vec3";
import {
	FASTEST_ORBIT_SWING_RAD_PER_S,
	FIXTURE_AXIS,
	FIXTURE_REFERENCE,
} from "./helpers/fly-the-computer";
import { hullSolid } from "./helpers/hull-solid";
import { direction, obstaclesOf } from "./helpers/route-fixtures";

const EVERYTHING: SolidChoice = {
	nearSolids:
		(between) =>
		(_, [t0, t1]) =>
			between(t0, t1).map((solid) => ({
				solid,
				primitives: [...solid.primitives],
				movedKm: 0,
				turnedRad: 0,
			})),
	toSweep: (_, near) => ({
		solids: near.map(({ solid }) => solid),
		inside: false,
	}),
};

const STATE: DockingState = {
	clearance: { kind: "granted", expiresAtS: 1e9 },
	hostile: false,
	hostileUntilS: null,
	berthId: "overhead-near",
};

const STARTS = 24;

describe("a rehearsal of the near solids alone", () => {
	test.each<[StationType, StationFormId, HullId]>([
		["refinery", "d", "freighter"],
		["trade", "f", "miner"],
		["trade", "a", "courier"],
		["shipyard", "b", "miner"],
	])(
		"flies as one of every solid does, at %s %s with the %s",
		(type, formId, hull) => {
			const proxy = stationProxyOf({
				type,
				formId,
				berthSeed: 1,
				assemblySeed: 0,
			});
			const fly = (
				i: number,
				roomsKm: readonly number[],
				choice?: SolidChoice,
			) => {
				const way = direction((i * 7) % STARTS, STARTS);
				const from = scale(direction(i, STARTS), 0.35 + 0.25 * (i % 4));
				const nose = normalizeOr(way, v3(0, 0, 1));
				const flown: [Vec3, Vec3][] = [];
				const answer = rehearseLeg(
					{
						frame: apertureFrame(type, FIXTURE_AXIS, i, FIXTURE_REFERENCE),
						pose: {
							rel: from,
							vRel: scale(way, 0.1 * (i % 3)),
							nose,
							up: normalizeOr(cross(nose, v3(0.3, 0.5, 0.8)), v3(1, 0, 0)),
						},
						rates: { pitch: 0, yaw: 0, roll: 0 },
						state: STATE,
						previousPhase: "line-up",
						gameTime: 100 * i,
						dt: 0.05,
						follower: new AttitudeFollower(),
						perf: flightPerformance(hull),
						hull: hullSolid(hull),
						obstacles: obstaclesOf({
							proxy,
							spinRpm: 1.2,
							swing: scale(
								normalizeOr(cross(FIXTURE_AXIS, FIXTURE_REFERENCE), v3()),
								FASTEST_ORBIT_SWING_RAD_PER_S,
							),
						}),
					},
					(_, rel) => ({ aim: add(rel, way), pathKm: 5, up: v3(1, 0, 0) }),
					(rel, vRel) => {
						flown.push([{ ...rel }, { ...vRel }]);
						return false;
					},
					roomsKm,
					choice,
				);
				return { answer, flown };
			};
			let stopped = 0;
			let steps = 0;
			for (let i = 0; i < STARTS; i++)
				for (const roomsKm of [EXIT_ROOMS_KM, [0]]) {
					const near = fly(i, roomsKm);
					expect(near).toEqual(fly(i, roomsKm, EVERYTHING));
					steps += near.flown.length;
					if (near.answer.seconds < 14) stopped++;
				}
			expect(stopped).toBeGreaterThan(0);
			expect(stopped).toBeLessThan(2 * STARTS);
			expect(steps).toBeGreaterThan(20 * STARTS);
		},
	);
});
