import { parseDeposits } from "../src/deposit-state";
import { fieldInWindow } from "../src/live-fields";
import { RING_OUTER } from "../src/ring-frame";
import { fnv1a } from "../src/rng";
import { expect, test } from "bun:test";
import {
	FIELD_PROFILE,
	fieldCentre,
	fieldCentreVelocity,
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
	tidalAnchor,
} from "../src/debris-field";
import { appearanceOf } from "../src/planet-appearance";
import { DEFAULT_CRUISE } from "../src/cruise";
import { generateGalaxy } from "../src/galaxy";
import {
	positionOnOrbit,
	generateContents,
	MAX_ORBIT_AU,
	MIN_ORBIT_AU,
} from "../src/system";
import { AU_KM } from "../src/units";
import { add, length, sub, v3 } from "../src/vec3";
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
		if (!head.satelliteOrbit) {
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
		}
		for (const [i, p] of plans.entries()) {
			expect(p.satelliteOrbit).toEqual(head.satelliteOrbit);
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
				expect(rocks.length).toBeGreaterThan(0);
				if (variant === "Rift") expect(rocks.length).toBeGreaterThan(200);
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
						if (Math.abs(r.anchor.x - b.anchor.x) > r.radiusKm + b.radiusKm + 1)
							continue;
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
		[3, 2132127433],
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

test("Helix follows the planet with one velocity and clears all satellite shells through a full orbit", () => {
	const helix = fields.filter((f) => f.plans[0].label === "Helix debris");
	expect(helix.length).toBe(20);
	for (const { plans, contents } of helix) {
		const head = plans[0],
			orbit = head.satelliteOrbit!;
		const planet = contents.planets.find((p) => p.id === head.hostId)!;
		expect(planet).toBeDefined();
		expect(head.orbit).toEqual(planet.orbit);
		expect(orbit.radiusKm).toBeGreaterThan(planet.radiusKm * RING_OUTER + 1000);
		for (const m of planet.moons)
			expect(Math.abs(orbit.radiusKm - m.orbit.radiusKm)).toBeGreaterThan(
				m.radiusKm + 1000,
			);
		for (const s of contents.stations.filter((s) => s.parentId === planet.id))
			expect(Math.abs(orbit.radiusKm - s.orbit.radiusKm)).toBeGreaterThan(1000);
		for (let i = 0; i < 16; i++) {
			const t = (orbit.periodS * i) / 16,
				origin = fieldCentre(head, t);
			const rel = sub(origin, positionOnOrbit(planet.orbit, t));
			expect(length(rel)).toBeCloseTo(orbit.radiusKm, 5);
			if (i === 8)
				expect(length(add(rel, positionOnOrbit(orbit, 0)))).toBeLessThan(1e-5);
			const v = fieldCentreVelocity(head, t);
			expect(
				length(
					sub(v, sub(fieldCentre(head, t + 0.5), fieldCentre(head, t - 0.5))),
				),
			).toBeLessThan(1e-5);
			expect(fieldCentreVelocity(plans[47], t)).toEqual(v);
			expect(length(sub(fieldCentre(plans[47], t), origin))).toBeCloseTo(
				752,
				5,
			);
		}
	}
});

test("EDVESO at epoch zero shows a disrupted source and the limb on the +Z approach, with a broken arc and fading tail", () => {
	const { record, plans, contents } = fields.find(
		(f) => f.record.index === 37,
	)!;
	const head = plans[0],
		planet = contents.planets[2];
	expect(head.hostId).toBe(planet.id);
	const at = add(fieldCentre(head, 0), v3(0, 0, -112));
	expect(fieldInWindow(head, at, 0, false)).toBe(true);
	const d = sub(positionOnOrbit(planet.orbit, 0), at);
	expect(d.z).toBeGreaterThan(0);
	const limb =
		Math.acos(d.z / length(d)) - Math.asin(planet.radiusKm / length(d));
	expect(Math.abs(limb)).toBeLessThan(0.14);
	const clouds = plans.map((p) => debrisRocks(record, p));
	expect(clouds[0][0].radiusKm).toBeGreaterThan(5);
	expect(clouds[0].filter((r) => r.radiusKm > 1)).toHaveLength(4);
	const centres = clouds.map(
		(rs) => rs.reduce((s, r) => s + r.anchor.x, 0) / rs.length,
	);
	expect(Math.max(...centres) - Math.min(...centres)).toBeGreaterThan(20);
	expect(clouds[47].length).toBeLessThan(clouds[40].length * 0.3);
	const interior = clouds.slice(4, 40).map((c) => c.length);
	expect(Math.min(...interior)).toBeLessThan(0.5 * Math.max(...interior));
	for (const plan of plans)
		expect(
			plans.filter((p) => fieldInWindow(p, fieldCentre(plan, 0), 0, true))
				.length,
		).toBeLessThanOrEqual(11);
});

test("version two deposits keep Rift and refinery depletion and rebase moved Helix only", () => {
	const row = { surface: 1, at: 1 };
	const kept = {
		"2:field-40:0": row,
		"37:field-00:1": row,
		"37:field-24:7": row,
		"37:field-02:0": row,
	};
	expect(
		parseDeposits(
			{
				fieldGeneratorVersion: 2,
				fingerprints: {
					"2:field-40": 2526013657,
					"37:field-00": 2500933351,
					"37:field-24": 3689332611,
					"37:field-02": 557056928,
					"37:field-40": 2357574550,
				},
				rows: { ...kept, "37:field-40:0": row },
			},
			0x5ee11e,
			0,
			1,
		),
	).toEqual({ rows: kept });
});

test("occupied moon and station shells push Helix outward or veto the last host", () => {
	const record = systems[37],
		contents = generateContents(record);
	const host = { ...contents.planets[3], isGasGiant: false },
		moon = contents.planets[2].moons[0];
	contents.planets = [host];
	const station = contents.stations[0];
	station.parentId = host.id;
	station.orbit.radiusKm = 3.1 * host.radiusKm;
	const next = () =>
		debrisFields(record, contents)[0]?.satelliteOrbit?.radiusKm;
	expect(next()).toBe(3.6 * host.radiusKm);
	expect(debrisFields(record, contents)[0].satelliteOrbit!.periodS).toBeCloseTo(
		5 * 86400 * (3.6 / 3.1) ** 1.5,
		5,
	);
	host.moons.push({
		...moon,
		orbit: { ...moon.orbit, radiusKm: 3.6 * host.radiusKm },
	});
	expect(next()).toBe(4.2 * host.radiusKm);
	host.moons.push({
		...moon,
		orbit: { ...moon.orbit, radiusKm: 4.2 * host.radiusKm },
	});
	expect(debrisFields(record, contents)).toEqual([]);
});

test("a full lane plus 250 km of clearance must fit beyond the rings and between satellite shells", () => {
	const record = systems[37],
		contents = generateContents(record);
	const host = { ...contents.planets[3], isGasGiant: false },
		moon = contents.planets[2].moons[0];
	const reserved = 768 + 250;
	contents.planets = [host];
	contents.stations = [];
	const next = () =>
		debrisFields(record, contents)[0]?.satelliteOrbit?.radiusKm;
	host.radiusKm = 1272.5;
	expect(next()).toBe(3.6 * host.radiusKm);
	host.radiusKm += 0.01;
	expect(next()).toBe(3.1 * host.radiusKm);
	host.radiusKm = 10000;
	const radius = 31000;
	moon.radiusKm = 125;
	moon.orbit.radiusKm = radius + moon.radiusKm + reserved;
	host.moons = [moon];
	expect(next()).toBe(36000);
	moon.orbit.radiusKm++;
	expect(next()).toBe(radius);
	const station = generateContents(record).stations[0];
	station.parentId = host.id;
	station.orbit.radiusKm = radius - reserved;
	contents.stations = [station];
	expect(next()).toBe(36000);
	station.orbit.radiusKm--;
	expect(next()).toBe(radius);
	station.orbit.radiusKm = radius;
	station.parentId = "elsewhere";
	expect(next()).toBe(radius);
});

test("the neighbouring planet's rings and farthest moon both reserve space", () => {
	const record = systems[37],
		contents = generateContents(record);
	const host = { ...contents.planets[3], isGasGiant: false },
		other = contents.planets[2],
		moon = other.moons[0];
	contents.planets = [host, other];
	contents.stations = [];
	host.radiusKm = 10000;
	host.orbit.radiusKm = 100000000;
	other.radiusKm = 2000;
	other.moons = [];
	const at = (otherExtent: number) => {
		other.orbit.radiusKm = host.orbit.radiusKm + 31000 + 1018 + otherExtent;
		return debrisFields(record, contents)[0]?.hostId;
	};
	expect(at(4600)).not.toBe(host.id);
	expect(at(4601)).toBe(host.id);
	moon.radiusKm = 300;
	moon.orbit.radiusKm = 10000;
	other.moons = [moon];
	expect(at(10300)).not.toBe(host.id);
	expect(at(10301)).toBe(host.id);
});

test("tidal gaps thin the lane at the seeded locations and the fade uses a half-open draw", () => {
	const record = systems[3],
		plans = debrisFields(record, generateContents(record));
	const counts = plans.map((p) => debrisRocks(record, p).length);
	expect(counts.slice(3, 6)).toEqual([333, 201, 414]);
	expect(counts.slice(36, 39)).toEqual([392, 137, 377]);
	const profile = { gap: 600, width: 16, phase: 0 };
	expect(tidalAnchor(profile, 600, v3(), 0.08)).toBeNull();
	expect(tidalAnchor(profile, 600, v3(), 0.079)).not.toBeNull();
	expect(tidalAnchor(profile, 720, v3(), 0.5)).toBeNull();
	expect(tidalAnchor(profile, 720, v3(), 0.499)).not.toBeNull();
});

test("Helix skips ringed hosts, even when the only available planet has rings", () => {
	for (const { plans, contents } of fields) {
		const head = plans[0];
		if (head.satelliteOrbit)
			expect(
				appearanceOf({ kind: "planet", id: head.hostId! }, contents)?.hasRings,
			).toBeFalse();
	}
	const r = systems[37],
		c = generateContents(r);
	const giant = c.planets[3];
	expect(
		appearanceOf({ kind: "planet", id: giant.id }, c)?.hasRings,
	).toBeTrue();
	c.planets = [giant];
	expect(debrisFields(r, c)).toEqual([]);
});
