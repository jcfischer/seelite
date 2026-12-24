import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
	FIELD_EXTENT_KM,
	FIELD_PROFILE,
	fieldCentre,
	fieldId,
	rockSpinSpeedKms,
	SPIN_SURFACE_CAP_KMS,
	systemFields,
} from "../src/asteroid-field";
import { beltFields, beltRocks } from "../src/belt-field";
import { fieldRockSolids, rockId } from "../src/field-collision";
import { rockArchetype } from "../src/field-lod";
import { generateGalaxy } from "../src/galaxy";
import { beamHit } from "../src/rock-extraction";
import { decodeRockHeightfields, radiusAt } from "../src/rock-heightfields";
import { rockContents } from "../src/rock-survey";
import {
	frontRock,
	nearRocks,
	ROCK_SELECT_KM,
	rockDirectionNow,
	rockLocalVector,
} from "../src/rock-target";
import { makeSystem } from "../src/sim";
import { generateContents, orbitalPeriodS } from "../src/system";
import { AU_KM } from "../src/units";
import { add, length, scale, sub, v3 } from "../src/vec3";

test("twelve stellar sites surround only systems with a belt, without touching existing fields or stations", () => {
	for (const record of generateGalaxy(47, 0).systems) {
		const contents = generateContents(record);
		const before = structuredClone([
			contents.stations,
			systemFields(record, contents),
		]);
		const plans = beltFields(record, contents);
		expect(plans).toEqual(beltFields(record, contents));
		expect([contents.stations, systemFields(record, contents)]).toEqual(before);
		if (!contents.belt) {
			expect(plans).toEqual([]);
			continue;
		}
		const { aAu, halfWidthAu } = contents.belt;
		expect(plans.map((p) => p.id)).toEqual(
			Array.from({ length: 12 }, (_, i) => fieldId(i + 2)),
		);
		expect(new Set(plans.map((p) => p.label)).size).toBe(12);
		for (const [index, plan] of plans.entries()) {
			expect(plan.kind).toBe("belt-site");
			expect(plan.slot).toBe(index + 2);
			expect(plan.profile).toBe("rare");
			const radius = plan.orbit.radiusKm / AU_KM;
			expect(Math.abs(radius - aAu)).toBeLessThanOrEqual(halfWidthAu);
			expect(plan.orbit.periodS).toBeCloseTo(
				orbitalPeriodS(radius, contents.star.massSolar),
				3,
			);
			for (const other of [
				...systemFields(record, contents),
				...plans.slice(index + 1),
			])
				expect(
					length(sub(fieldCentre(plan, 0), fieldCentre(other, 0))),
				).toBeGreaterThan(10000);
		}
	}
});
test("Kiln and Shoal are sparse concentrations and Needle is one slow-spinning giant", () => {
	for (const seed of [47, 0x5ee11e, 1337]) {
		const record = generateGalaxy(seed, 0).systems.find(
			(r) => generateContents(r).belt,
		)!;
		const plans = beltFields(record, generateContents(record));
		expect(plans[0].label).toContain("Kiln");
		expect(plans[1].label).toContain("Needle");
		expect(plans[2].label).toContain("Shoal");
		for (const [index, plan] of plans.entries()) {
			const rocks = beltRocks(record, plan);
			expect(rocks).toEqual(beltRocks(record, plan));
			if (index % 3 === 1) {
				expect(rocks).toHaveLength(1);
				expect(rocks[0].slot).toBe(0);
				expect(rocks[0].radiusKm).toBeGreaterThanOrEqual(6);
				expect(rocks[0].radiusKm).toBeLessThanOrEqual(18);
				expect(length(rocks[0].anchor) + rocks[0].driftKm).toBe(0);
			} else {
				expect(rocks.length).toBeGreaterThan(50);
				expect(rocks.length).toBeLessThanOrEqual(240);
			}
			for (const r of rocks) {
				expect(length(r.anchor) + r.radiusKm + r.driftKm).toBeLessThanOrEqual(
					FIELD_EXTENT_KM.rare,
				);
				expect(rockSpinSpeedKms(r)).toBeLessThanOrEqual(
					SPIN_SURFACE_CAP_KMS + 1e-12,
				);
			}
		}
	}
});

test("a giant larger than selection range stays targetable, collidable and mineable with bounded reserves", () => {
	const record = generateGalaxy(47, 0).systems[0];
	const system = makeSystem(record, 0);
	const giant = beltFields(record, system.contents)
		.map((plan) => ({ plan, rocks: beltRocks(record, plan) }))
		.find((p) => p.rocks.length === 1 && p.rocks[0].radiusKm > ROCK_SELECT_KM)!;
	const {
		plan,
		rocks: [rock],
	} = giant;
	const centre = fieldCentre(plan, 0);
	const origin = add(centre, v3(0, 0, rock.radiusKm + 1));
	const near = nearRocks([giant], origin, 0);
	const ref = frontRock(near, origin, v3(0, 0, -1))!;
	expect(ref.distKm).toBeCloseTo(1, 5);
	const fields = decodeRockHeightfields(
		new Uint8Array(readFileSync("src/models/rock-heightfields.bin")),
	);
	const shape = fields.fields[rockArchetype(rock)];
	const outward = rockDirectionNow(ref, v3(0, 0, 1), 0);
	const surface = add(
		centre,
		scale(outward, rock.radiusKm * radiusAt(shape, [0, 0, 1])),
	);
	const laser = beamHit(
		add(surface, scale(outward, 0.1)),
		scale(outward, -1),
		[
			{
				id: ref.id,
				pos: ref.pos,
				vel: ref.vel,
				radiusKm: rock.radiusKm,
				shape: {
					toLocal: (v) => rockLocalVector(ref, v, 0),
					toWorld: (v) => rockDirectionNow(ref, v, 0),
					radiusAt: (v) => radiusAt(shape, [v.x, v.y, v.z]),
				},
			},
		],
		1,
	);
	expect(laser?.distKm).toBeCloseTo(0.1, 5);
	const hits = fieldRockSolids(
		system,
		{ start: surface, end: surface, reachKm: 0.02 },
		{ fromTime: 0, toTime: 0 },
	);
	expect(hits.owner).toContain(rockId(plan, rock));
	const contents = rockContents(record.seed, plan.slot, plan.profile, rock);
	expect(contents.surfaceT).toBeGreaterThan(0);
	expect(contents).toEqual(
		rockContents(record.seed, plan.slot, plan.profile, {
			...rock,
			radiusKm: FIELD_PROFILE.rare.rockRadiusKm[1],
		}),
	);
});

test("the refinery anchors the seeded orbit and frame of Kiln and the catalogue names both site types", () => {
	const record = generateGalaxy(47, 0).systems[0];
	const contents = generateContents(record);
	const [kiln, needle] = beltFields(record, contents);
	const refinery = contents.stations.find((s) => s.type === "refinery")!;
	expect(kiln.label).toBe("Kiln · Belt cluster");
	expect(needle.label).toBe("Needle · Giant asteroid");
	expect(kiln.orbit.radiusKm).toBeCloseTo(377663231.3450705, 5);
	expect(kiln.orbit.theta0).toBeCloseTo(3.9658054273975853, 12);
	expect(kiln.orbit.inclination).toBe(refinery.orbit.inclination);
	expect(kiln.orbit.node).toBe(refinery.orbit.node);
	expect(kiln.rotation.z).toBeCloseTo(0.9991350647888244, 12);
	expect(kiln.rotation.w).toBeCloseTo(0.04158271647489576, 12);
	expect(beltFields(record, { ...contents, belt: null })).toEqual([]);
	expect(
		beltFields(record, {
			...contents,
			stations: contents.stations.filter((s) => s.type !== "refinery"),
		}),
	).toEqual([]);
	expect(() => beltRocks(record, { ...kiln, slot: 14 })).toThrow(
		"Unknown belt site",
	);
});
