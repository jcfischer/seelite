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
import { debrisFields, debrisRocks } from "../src/debris-field";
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
