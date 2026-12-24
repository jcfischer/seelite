import { fnv1a } from "../src/rng";
import { expect, test } from "bun:test";
import {
	FIELD_PROFILE,
	fieldFingerprintRow,
	fieldId,
	rockDriftSpeedKms,
	rockSpinSpeedKms,
	DRIFT_CAP_KMS,
	SPIN_SURFACE_CAP_KMS,
	systemFields,
	rockSurveyRolls,
} from "../src/asteroid-field";
import {
	debrisFields,
	debrisRocks,
	debrisOrbitClear,
	debrisSeparated,
	debrisSpacingKm,
	insideDebrisSector,
	debrisCluster,
} from "../src/debris-field";
import { DEFAULT_CRUISE } from "../src/cruise";
import { generateGalaxy } from "../src/galaxy";
import { generateContents, MAX_ORBIT_AU, MIN_ORBIT_AU } from "../src/system";
import { AU_KM } from "../src/units";
import { length, sub, v3 } from "../src/vec3";
import { fieldGeology, rockGeology } from "../src/rock-geology";
const systems = generateGalaxy(0x5ee11e, 0).systems;
const fields = systems.flatMap((record) => {
	const contents = generateContents(record);
	const plans = debrisFields(record, contents);
	return plans.length ? [{ record, contents, plans }] : [];
});
test("the 48 sector plans share an isolated orbit with one charted arrival", () => {
	expect(fields.length).toBeGreaterThan(0);
	expect(fields.length).toBeLessThan(systems.length);
	for (const { record, contents, plans } of fields) {
		expect(debrisFields(record, contents)).toEqual(plans);
		expect(plans.length).toBe(48);
		const head = plans[0];
		expect(head.arrivalOffsetKm).toEqual(v3(0, 0, -62));
		expect(head.arrivalOffsetKm!.z + DEFAULT_CRUISE.dropRadiusKm).toBeLessThan(
			-8,
		);
		const a = head.orbit.radiusKm;
		expect(a / AU_KM).toBeGreaterThan(MIN_ORBIT_AU);
		expect(a / AU_KM).toBeLessThan(MAX_ORBIT_AU);
		for (const p of contents.planets) {
			const gap = Math.abs(p.orbit.radiusKm - a);
			expect(gap).toBeGreaterThan(4 * p.radiusKm + 1000);
			for (const m of p.moons)
				expect(gap).toBeGreaterThan(m.orbit.radiusKm + m.radiusKm + 1000);
		}
		if (contents.belt)
			expect(Math.abs(contents.belt.aAu * AU_KM - a)).toBeGreaterThan(
				contents.belt.halfWidthAu * AU_KM + 1000,
			);
		for (const plan of systemFields(record, contents))
			expect(Math.abs(plan.orbit.radiusKm - a)).toBeGreaterThan(10000);
		for (const [i, p] of plans.entries()) {
			expect(p.slot).toBe(40 + i);
			expect(p.id).toBe(fieldId(p.slot));
			expect(p.hidden).toBe(i !== 0);
			expect(p.kind).toBe("debris-sector");
			expect(p.profile).toBe("charted");
			expect(p.orbit).toEqual(head.orbit);
			expect(p.offsetKm).toEqual(v3(0, 0, 16 * i));
			expect(p.extentKm!).toBeLessThan(44);
			if (i) expect(p.arrivalOffsetKm).toBeUndefined();
		}
	}
});
for (const variant of ["Rift", "Helix"]) {
	test(
		variant +
			" keeps mobile envelopes clear within and across sectors and along the 768 km lane",
		() => {
			const { record, plans } = fields.find((f) =>
				f.plans[0].label?.includes(variant),
			)!;
			const margin = FIELD_PROFILE.charted.marginKm;
			let minLane = Infinity,
				minFace = Infinity,
				minGap = Infinity,
				maxOver = -Infinity,
				total = 0,
				maxSpeed = 0;
			for (const p of plans) {
				const rocks = debrisRocks(record, p);
				total += rocks.length;
				expect(rocks.length).toBeGreaterThan(200);
				expect(rocks.length).toBeLessThanOrEqual(620);
				let previous = -1;
				for (const [i, r] of rocks.entries()) {
					if (r.slot <= previous) throw Error("rock slot order");
					previous = r.slot;
					const envelope = r.radiusKm + r.driftKm;
					minLane = Math.min(
						minLane,
						Math.hypot(r.anchor.x, r.anchor.y) - envelope,
					);
					minFace = Math.min(minFace, 8 - Math.abs(r.anchor.z) - envelope);
					maxOver = Math.max(
						maxOver,
						length(r.anchor) + envelope - p.extentKm!,
					);
					maxSpeed = Math.max(
						maxSpeed,
						rockSpinSpeedKms(r) / SPIN_SURFACE_CAP_KMS,
						rockDriftSpeedKms(r) / DRIFT_CAP_KMS,
					);
					for (let j = 0; j < i; j++) {
						const b = rocks[j];
						if (Math.abs(r.anchor.x - b.anchor.x) > 3) continue;
						minGap = Math.min(
							minGap,
							length(sub(r.anchor, b.anchor)) -
								envelope -
								b.radiusKm -
								b.driftKm,
						);
					}
				}
			}
			expect(total).toBeGreaterThan(15000);
			expect(minLane).toBeGreaterThanOrEqual(1.2);
			expect(minFace).toBeGreaterThanOrEqual(margin / 2);
			expect(minGap).toBeGreaterThanOrEqual(margin);
			expect(maxOver).toBeLessThanOrEqual(0);
			expect(maxSpeed).toBeLessThanOrEqual(1 + 1e-12);
		},
	);
	test(
		variant + " recovers the same physical slots and geology on revisit",
		() => {
			const { record, plans } = fields.find((f) =>
				f.plans[0].label?.includes(variant),
			)!;
			const rocks = debrisRocks(record, plans[7]);
			debrisRocks(record, plans[27]);
			expect(debrisRocks(record, plans[7])).toEqual(rocks);
			for (const rock of rocks) {
				const { familyU, gradeU } = rockSurveyRolls(
					record.seed,
					plans[7].slot,
					rock.slot,
				);
				expect(rock.geology).toBe(
					rockGeology(
						fieldGeology(record.seed, plans[7].slot),
						familyU,
						gradeU,
					),
				);
			}
		},
	);
}

test("the first Rift and Helix keep rock identities at entrance, interior and exit", () => {
	for (const [index, pin] of [
		[2, 434126782],
		[3, 2204779482],
	]) {
		const { record, plans } = fields.find((f) => f.record.index === index)!;
		const rows = [plans[0], plans[7], plans[47]].flatMap((p) =>
			debrisRocks(record, p).map((r) =>
				fieldFingerprintRow(record.index, p, r),
			),
		);
		expect(fnv1a(rows.join("\n"))).toBe(pin);
	}
});

test("debris formation respects belt, planet, moon and station clearance including exact contact", () => {
	const r = systems[2],
		contents = generateContents(r);
	const clear = 0.025 * AU_KM;
	const planet = contents.planets[0],
		moon = planet.moons[0],
		station = contents.stations[0];
	contents.stations = [];
	contents.planets = [];
	const fits = () => debrisOrbitClear(r, contents, clear);
	contents.belt = { aAu: 0.1, halfWidthAu: 0.05 };
	expect(fits()).toBe(true);
	contents.belt.aAu -= 1 / AU_KM;
	expect(fits()).toBe(false);
	contents.belt = null;
	contents.planets = [planet];
	planet.moons = [];
	planet.radiusKm = 2500;
	planet.orbit.radiusKm = 2 * clear + 10000;
	expect(fits()).toBe(true);
	planet.orbit.radiusKm--;
	expect(fits()).toBe(false);
	planet.moons = [moon];
	moon.orbit.radiusKm = 49000;
	moon.radiusKm = 1000;
	planet.orbit.radiusKm = 2 * clear + 50000;
	expect(fits()).toBe(true);
	planet.orbit.radiusKm--;
	expect(fits()).toBe(false);
	contents.stations = [station];
	station.parentId = planet.id;
	station.orbit.radiusKm = 100000;
	planet.orbit.radiusKm = 2 * clear + 100000;
	expect(fits()).toBe(true);
	planet.orbit.radiusKm--;
	expect(fits()).toBe(false);
	station.parentId = null;
	station.orbit.radiusKm = 2 * clear;
	expect(fits()).toBe(true);
	station.orbit.radiusKm--;
	expect(fits()).toBe(false);
});

test("a rare site on the refinery orbit reserves even the exact clearance boundary", () => {
	const r = systems[100],
		contents = generateContents(r);
	const clear = 0.025 * AU_KM;
	contents.planets = [];
	contents.belt = { aAu: 2, halfWidthAu: 0.1 };
	const station = contents.stations.find((s) => s.type === "refinery")!;
	contents.stations = [station];
	station.orbit.radiusKm = 2 * clear;
	expect(debrisOrbitClear(r, contents, clear)).toBe(false);
	station.orbit.radiusKm++;
	expect(debrisOrbitClear(r, contents, clear)).toBe(true);
});

test("the field roll skips empty systems and an occupied orbit vetoes a selected lane", () => {
	expect(debrisFields(systems[0], generateContents(systems[0]))).toEqual([]);
	const { record, plans, contents } = fields[0];
	const occupied = structuredClone(contents);
	occupied.planets[0].orbit.radiusKm = plans[0].orbit.radiusKm;
	expect(debrisFields(record, occupied)).toEqual([]);
	expect(plans[0].label).toMatch(/^(Rift|Helix) debris$/);
});

test("cluster centre tie, rock spacing, sector walls and safe lane boundaries", () => {
	expect(debrisCluster(() => 0.5)).toEqual({
		lateral: 0,
		side: -1,
		distance: 9.5,
		z: 8,
	});
	const other = { anchor: v3(), radiusKm: 0.5 };
	expect(debrisSpacingKm(0.5, 0.25)).toBe(0.97);
	expect(debrisSeparated([other], v3(0.97), 0.25)).toBe(true);
	expect(debrisSeparated([other], v3(0.969), 0.25)).toBe(false);
	expect(insideDebrisSector(v3(1.7, 0, -7.4), 0.49)).toBe(true);
	expect(insideDebrisSector(v3(1.699, 0, -7.4), 0.49)).toBe(false);
	expect(insideDebrisSector(v3(1.7, 0, 7.401), 0.49)).toBe(false);
});
