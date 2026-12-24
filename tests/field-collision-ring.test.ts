import { expect, spyOn, test } from "bun:test";
import { fieldCentre, rockPose, rotateByQuat } from "../src/asteroid-field";
import * as collision from "../src/collision";
import { fieldRockSolids } from "../src/field-collision";
import { generateGalaxy } from "../src/galaxy";
import * as fields from "../src/live-fields";
import { ringFields, ringRocks } from "../src/ring-field";
import * as ice from "../src/ring-pieces";
import { buildRockPieces, INFLATION_LIMIT } from "../src/rock-pieces";
import type { System } from "../src/sim";
import { generateContents } from "../src/system";
import { add, v3 } from "../src/vec3";

const record = generateGalaxy(0x5ee11e, 0).systems[3];
const contents = generateContents(record);
const plan = ringFields(record, contents)[0];
const clock = { fromTime: 0, toTime: 0 };

test("the broad phase opens an ice site only inside its own extent plus the ship's reach", () => {
	const plans = spyOn(fields, "liveFields").mockReturnValue([plan]);
	const rocks = spyOn(fields, "liveRocks").mockReturnValue([]);
	try {
		const system = { record, contents } as System;
		const visit = (x: number) => {
			const start = add(fieldCentre(plan, 0), v3(x));
			fieldRockSolids(system, { start, end: start, reachKm: 0.05 }, clock);
		};
		visit(plan.extentKm! + 0.1);
		expect(rocks).not.toHaveBeenCalled();
		visit(plan.extentKm! + 0.025);
		expect(rocks).toHaveBeenCalledTimes(1);
	} finally {
		plans.mockRestore();
		rocks.mockRestore();
	}
});

test("a co-bucket miss never requests ice geometry, but drift and inflation are in the local reach", () => {
	const seed = ringRocks(record, plan)[0];
	const hit = {
		...seed,
		anchor: v3(0.5, 0.5, 0.5),
		driftKm: 0.02,
		radiusKm: 0.09,
	};
	const miss = { ...hit, anchor: v3(1.5, 0.5, 0.5), slot: hit.slot + 1 };
	const sample = buildRockPieces({
		res: 10,
		r: new Float32Array(600).fill(0.65),
	});
	const plans = spyOn(fields, "liveFields").mockReturnValue([plan]);
	const rocks = spyOn(fields, "liveRocks").mockReturnValue([hit, miss]);
	const pieces = spyOn(ice, "ringPieces").mockReturnValue(sample);
	const meet = spyOn(collision, "mayMeet");
	try {
		const system = { record, contents } as System;
		const start = rockPose(plan, hit, 0).pos;
		const end = add(start, rotateByQuat(plan.rotation, v3(0.03)));
		const impact = fieldRockSolids(
			system,
			{ start, end, reachKm: 0.013 },
			clock,
		);
		expect(impact.owner).toEqual([plan.id + ":rock-" + hit.slot]);
		expect(impact.motions[0].pieces).toBe(sample);
		expect(pieces).toHaveBeenCalledTimes(1);
		const local = meet.mock.calls.filter(
			([, candidate]) =>
				candidate.start === hit.anchor || candidate.start === miss.anchor,
		);
		expect(local).toHaveLength(2);
		for (const [ship, candidate] of local) {
			expect(ship.start.x).toBeCloseTo(0.52, 5);
			expect(ship.end.x).toBeCloseTo(0.55, 5);
			expect(ship.reachKm).toBeCloseTo(0.013 + 2 * collision.RESTING_KM, 10);
			expect(candidate.end).toEqual(candidate.start);
			expect(candidate.reachKm).toBeCloseTo(
				hit.radiusKm * INFLATION_LIMIT + hit.driftKm,
				10,
			);
		}
	} finally {
		meet.mockRestore();
		pieces.mockRestore();
		rocks.mockRestore();
		plans.mockRestore();
	}
});
test("ordinary rocks do not use the ring-only prefilter", () => {
	const ordinary = { ...plan, kind: "refinery-orbit" as const };
	const rock = { ...ringRocks(record, plan)[0], anchor: v3(1, 0.2, 0.2) };
	const plans = spyOn(fields, "liveFields").mockReturnValue([ordinary]);
	const rocks = spyOn(fields, "liveRocks").mockReturnValue([rock]);
	const meet = spyOn(collision, "mayMeet");
	const shape = spyOn(ice, "ringPieces");
	try {
		const start = add(
			fieldCentre(ordinary, 0),
			rotateByQuat(ordinary.rotation, v3(0.1, 0.2, 0.2)),
		);
		const system = { record, contents } as System;
		fieldRockSolids(system, { start, end: start, reachKm: 0.05 }, clock);
		expect(
			meet.mock.calls.some(([, candidate]) => candidate.start === rock.anchor),
		).toBeFalse();
		expect(shape).not.toHaveBeenCalled();
	} finally {
		meet.mockRestore();
		shape.mockRestore();
		rocks.mockRestore();
		plans.mockRestore();
	}
});
