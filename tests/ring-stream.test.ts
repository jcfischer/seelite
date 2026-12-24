import { expect, test } from "bun:test";
import { fieldCentre, rockPose } from "../src/asteroid-field";
import {
	canonicalDeposits,
	parseDeposits,
	depositKey,
} from "../src/deposit-state";
import { fieldRockSolids } from "../src/field-collision";
import { nearestFieldPlan } from "../src/field-contact";
import { fieldCameraLocal } from "../src/field-lod";
import { generateGalaxy } from "../src/galaxy";
import { fieldInWindow } from "../src/live-fields";
import {
	ringFields,
	ringPoint,
	ringRocks,
	RingStream,
	ringRockAt,
} from "../src/ring-field";
import { generateContents } from "../src/system";
import type { System } from "../src/sim";
import { length, sub, add, v3 } from "../src/vec3";
const seed = 6218014;
const record = generateGalaxy(seed, 0).systems[37],
	contents = generateContents(record);
const plan = ringFields(record, contents)[0];
const time = 350;
const system = { record, contents } as System;
const local = (fraction: number, angle = 0) =>
	fieldCameraLocal(plan, time, ringPoint(plan, time, fraction, angle));
test("EDVESO ice reaches around both sides, thins at the rim and vanishes in the division", () => {
	const stream = new RingStream(record, plan);
	expect(
		length(sub(ringPoint(plan, time), fieldCentre(plan, time))),
	).toBeLessThan(1e-5);
	const original = ringRocks(record, plan);
	const first = stream.at(local(0.45));
	expect(first.filter((r) => r.slot < 2809)).toEqual(original);
	for (const angle of [0.004, Math.PI / 2, Math.PI]) {
		const point = ringPoint(plan, time, 0.45, angle);
		expect(fieldInWindow(plan, point, time, false)).toBeTrue();
		expect(nearestFieldPlan(system, point, time, 5)?.id).toBe(plan.id);
		const band = stream.at(local(0.45, angle));
		expect(band.length).toBeGreaterThan(800);
		expect(band.length).toBeLessThan(5000);
		expect(stream.at(local(0.67, angle))).toHaveLength(0);
		expect(stream.at(local(0.01, angle)).length).toBeLessThan(band.length / 5);
		expect(stream.at(local(1.01, angle))).toHaveLength(0);
		expect(stream.at(local(0.45, angle))).toEqual(band);
	}
	expect(stream.at(local(0.45))).toEqual(first);
});
test("far-side rocks survive tile changes, save recovery, and collide at their rendered centre", () => {
	const stream = new RingStream(record, plan);
	const p = local(0.45, Math.PI);
	const rocks = stream.at(p);
	const rock = rocks.find((r) => length(sub(r.anchor, p)) < 3)!;
	expect(rock.slot).toBeGreaterThan(2808);
	expect(stream.at(add(p, v3(8))).find((r) => r.slot === rock.slot)).toEqual(
		rock,
	);
	expect(ringRockAt(record, plan, rock.slot)).toEqual(rock);
	const key = depositKey(record.index, plan.id, rock.slot);
	const d = { rows: { [key]: { surveyedAt: time, at: time, surface: 1 } } };
	const save = canonicalDeposits(d, seed, 0);
	expect(parseDeposits(save, seed, 0, time)).toEqual(d);
	expect(() =>
		canonicalDeposits(
			{
				rows: {
					[depositKey(record.index, plan.id, Number.MAX_SAFE_INTEGER)]: {
						surveyedAt: time,
					},
				},
			},
			seed,
			0,
		),
	).toThrow();
	const start = rockPose(plan, rock, time).pos;
	const solids = fieldRockSolids(
		system,
		{ start, end: start, reachKm: 0.005 },
		{ fromTime: time, toTime: time },
	);
	expect(solids.owner).toEqual([plan.id + ":rock-" + rock.slot]);
	expect(solids.motions[0].start.origin).toEqual(start);
});
