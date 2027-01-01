import { expect, test } from "bun:test";
import { STOP_SPEED_KMS } from "../src/approach-route";
import { brakingDemand } from "../src/docking-computer";
import { DOCKABLE_HULL_IDS } from "../src/hull";
import { flightPerformance, stepHull } from "../src/sim";
import { stagedHull } from "../src/staged-hulls";
import { stagedPose } from "../src/station-activity";
import { length, scale, v3 } from "../src/vec3";
import { direction } from "./helpers/route-fixtures";
import { requireStagedShip } from "./helpers/staged-yard";
import {
	FIXTURE_AXIS as axis,
	FIXTURE_REFERENCE as reference,
	flyTheComputer,
} from "./helpers/fly-the-computer";

const STARTS = [
	["b", 77, 0.5],
	["b", 79, 0.5],
	["b", 82, 0.5],
	["b", 84, 0.5],
	["b", 87, 0.5],
	["b", 90, 0.5],
	["b", 92, 0.5],
	["b", 95, 0.5],
	["c", 73, 0.5],
	["c", 75, 0.3],
	["c", 75, 0.5],
] as const;

test.each(STARTS)(
	"shipyard/%s direction %i at %f km/s remains safe",
	(form, i, kms) => {
		const way = direction(i, 120);
		const options = {
			type: "shipyard",
			hull: "explorer",
			axis,
			reference,
			spinRpm: 0,
			axisSwingRadPerS: 0,
			from: scale(way, 1.4),
			vel: scale(way, -kms),
			stationPlan: { formId: form, berthSeed: 1, assemblySeed: 0 },
			staged: stagedHull(
				"yard",
				stagedPose(requireStagedShip("shipyard", form)),
			),
			coastAfterRefusal: true,
		} as const;
		const stopped = flyTheComputer({
			...options,
			limitS: 20,
			computer: (input) => ({
				engaged: true,
				phase: "line-up",
				stick: { pitch: 0, yaw: 0, roll: 0 },
				throttle: 0,
				demand: brakingDemand(input),
				assist: false,
			}),
		});
		expect(stopped.impacts).toEqual([]);
		expect(length(stopped.pose.vRel)).toBeLessThan(STOP_SPEED_KMS);
		const run = flyTheComputer(options);
		expect({ docked: run.docked, impacts: run.impacts }).toEqual({
			docked: true,
			impacts: [],
		});
	},
);

test.each([...DOCKABLE_HULL_IDS])(
	"%s brakes every axis at its authority without overshoot",
	(hull) => {
		const perf = flightPerformance(hull);
		const nose = v3(0, 0, -1);
		const up = v3(0, 1, 0);
		for (const dt of [1 / 120, 0.05, 0.1]) {
			for (const sign of [-1, 1])
				for (const speed of [0.00001, 0.3]) {
					const vel = v3(sign * speed, -sign * speed, sign * speed);
					const ship = { pos: v3(), vel };
					const demand = brakingDemand({
						pose: { rel: v3(), vRel: vel, nose, up },
						perf,
						dt,
					});
					stepHull(
						ship,
						{ nose, up, rates: { pitch: 0, yaw: 0, roll: 0 } },
						{
							stick: { pitch: 0, yaw: 0, roll: 0 },
							turnAssist: true,
							translation: { demand, assist: false },
						},
						dt,
						perf,
					);
					const side = Math.max(0, speed - perf.strafeKms2 * dt);
					const along = Math.max(
						0,
						speed - (sign > 0 ? perf.thrustKms2 : perf.retroKms2) * dt,
					);
					expect(ship.vel.x).toBeCloseTo(sign * side, 10);
					expect(ship.vel.y).toBeCloseTo(-sign * side, 10);
					expect(ship.vel.z).toBeCloseTo(sign * along, 10);
				}
		}
		expect(
			brakingDemand({ pose: { rel: v3(), vRel: v3(), nose, up }, perf, dt: 0 }),
		).toEqual({ surge: 0, sway: 0, heave: 0 });
	},
);

test("unequal main and retro drives stop either direction without reversing it", () => {
	const stock = flightPerformance("explorer");
	const retro = new Set(stock.axisSlots.surge.minus);
	const perf = {
		...stock,
		retroKms2: stock.retroKms2 / 2,
		vents: stock.vents.map((vent) =>
			retro.has(vent.slot) ? { ...vent, share: vent.share / 2 } : vent,
		),
	};
	const nose = v3(0, 0, -1);
	const up = v3(0, 1, 0);
	const dt = 0.05;
	for (const kms of [-0.01, 0, 0.01]) {
		const ship = { pos: v3(), vel: scale(nose, kms) };
		const demand = brakingDemand({
			pose: { rel: v3(), vRel: ship.vel, nose, up },
			perf,
			dt,
		});
		stepHull(
			ship,
			{ nose, up, rates: { pitch: 0, yaw: 0, roll: 0 } },
			{
				stick: { pitch: 0, yaw: 0, roll: 0 },
				turnAssist: true,
				translation: { demand, assist: false },
			},
			dt,
			perf,
		);
		expect(length(ship.vel)).toBeLessThan(1e-12);
	}
});
