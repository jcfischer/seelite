import {
	DRIFT_PERIOD_S,
	FIELD_PROFILE,
	fieldId,
	type FieldPlan,
	rareField,
	type Rock,
	rockSurveyRolls,
	SPIN_PERIOD_S,
	SPIN_SURFACE_CAP_KMS,
} from "./asteroid-field";
import { appearanceOf } from "./planet-appearance";
import { DOMAIN } from "./domains";
import { stream, type SystemRecord } from "./galaxy";
import { RING_OUTER } from "./ring-frame";
import { mix } from "./rng";
import { fieldGeology, rockGeology } from "./rock-geology";
import {
	MAX_ORBIT_AU,
	MIN_ORBIT_AU,
	orbitalPeriodS,
	positionOnOrbit,
	type SystemContents,
} from "./system";
import { AU_KM } from "./units";
import { v3, type Vec3 } from "./vec3";

const first = 40;
const count = 48;
export const DEBRIS_SECTOR_KM = 16;
export const DEBRIS_ATTEMPTS = 620;
const margin = FIELD_PROFILE.charted.marginKm;
const driftKm = 0.01;
const maxRadius = 0.915;
export function debrisSpacingKm(a: number, b: number) {
	return a + b + 2 * driftKm + margin;
}
const bucketKm = debrisSpacingKm(maxRadius, maxRadius);
const tau = 2 * Math.PI;
const layout = (seed: number) =>
	mix(seed, first) % 2 === 0 ? "Rift" : "Helix";

export function debrisOrbitClear(
	record: SystemRecord,
	contents: SystemContents,
	radiusKm: number,
) {
	const clear = 0.025 * AU_KM;
	if (
		contents.belt &&
		Math.abs(contents.belt.aAu * AU_KM - radiusKm) <
			contents.belt.halfWidthAu * AU_KM + clear
	)
		return false;
	for (const planet of contents.planets) {
		const gap = Math.abs(planet.orbit.radiusKm - radiusKm);
		if (
			gap < planet.radiusKm * 4 + clear ||
			planet.moons.some(
				(moon) => gap < moon.orbit.radiusKm + moon.radiusKm + clear,
			)
		)
			return false;
	}
	for (const station of contents.stations) {
		const host = contents.planets.find((p) => p.id === station.parentId);
		if (host) {
			if (
				Math.abs(host.orbit.radiusKm - radiusKm) <
				station.orbit.radiusKm + clear
			)
				return false;
		} else if (Math.abs(station.orbit.radiusKm - radiusKm) < clear)
			return false;
	}
	const rare = rareField(record, contents);
	return !rare || Math.abs(rare.orbit.radiusKm - radiusKm) > clear;
}

function satellite(contents: SystemContents) {
	const reach = count * DEBRIS_SECTOR_KM + 250;
	const planets = [...contents.planets].sort((a, b) => b.radiusKm - a.radiusKm);
	for (const host of planets) {
		if (appearanceOf({ kind: "planet", id: host.id }, contents)!.hasRings)
			continue;
		const start = positionOnOrbit(host.orbit, 0);
		for (const ratio of [3.1, 3.6, 4.2]) {
			const radiusKm = ratio * host.radiusKm;
			if (radiusKm <= host.radiusKm * RING_OUTER + reach) continue;
			if (
				host.moons.some(
					(m) => Math.abs(radiusKm - m.orbit.radiusKm) <= m.radiusKm + reach,
				)
			)
				continue;
			if (
				contents.stations.some(
					(s) =>
						s.parentId === host.id &&
						Math.abs(radiusKm - s.orbit.radiusKm) <= reach,
				)
			)
				continue;
			if (
				planets.some(
					(p) =>
						p !== host &&
						Math.abs(p.orbit.radiusKm - host.orbit.radiusKm) <=
							radiusKm +
								reach +
								Math.max(
									p.radiusKm * RING_OUTER,
									...p.moons.map((m) => m.orbit.radiusKm + m.radiusKm),
								),
				)
			)
				continue;
			return {
				hostId: host.id,
				orbit: host.orbit,
				satelliteOrbit: {
					radiusKm,
					periodS: 5 * 86400 * (ratio / 3.1) ** 1.5,
					node: Math.atan2(-start.y, -start.x),
					inclination: Math.PI / 2,
					theta0: Math.asin(1.18 / ratio) - Math.PI / 2,
				},
			};
		}
	}
	return null;
}

export function debrisFields(
	record: SystemRecord,
	contents: SystemContents,
): FieldPlan[] {
	const seed = mix(record.seed, first);
	// Stryker disable next-line EqualityOperator: a 32-bit draw divided by 2^32 cannot equal 0.15
	if (stream(seed, DOMAIN.ASTEROID_FIELD_ROLL)() >= 0.15) return [];
	const random = stream(seed, DOMAIN.ASTEROID_FIELD);
	const a =
		MIN_ORBIT_AU + 0.05 + random() * (MAX_ORBIT_AU - MIN_ORBIT_AU - 0.1);
	if (!debrisOrbitClear(record, contents, a * AU_KM)) return [];
	const orbit = {
		radiusKm: a * AU_KM,
		periodS: orbitalPeriodS(a, contents.star.massSolar),
		theta0: random() * tau,
		node: 0,
		inclination: 0,
	};
	const variant = layout(record.seed);
	const centre =
		variant === "Helix" ? satellite(contents) : { orbit, hostId: null };
	if (!centre) return [];
	const label = variant + " debris";
	return Array.from({ length: count }, (_, i) => ({
		id: fieldId(first + i),
		slot: first + i,
		profile: "charted",
		kind: "debris-sector",
		...centre,
		rotation: { x: 0, y: 0, z: 0, w: 1 },
		offPlaneKm: 0,
		hidden: i !== 0,
		label,
		offsetKm: v3(0, 0, i * DEBRIS_SECTOR_KM),
		extentKm: 32,
		...(i === 0 ? { arrivalOffsetKm: v3(0, 0, -62) } : {}),
	}));
}

export function debrisSeparated(
	nearby: readonly Pick<Rock, "anchor" | "radiusKm">[],
	anchor: Vec3,
	radiusKm: number,
) {
	for (const other of nearby) {
		const x = other.anchor.x - anchor.x,
			y = other.anchor.y - anchor.y,
			z = other.anchor.z - anchor.z;
		const gap = debrisSpacingKm(other.radiusKm, radiusKm);
		if (x * x + y * y + z * z < gap * gap) return false;
	}
	return true;
}

function makeRock(
	seed: number,
	fieldSlot: number,
	slot: number,
	anchor: Vec3,
	radiusKm: number,
): Rock {
	const random = stream(mix(mix(seed, fieldSlot), slot), DOMAIN.ASTEROID_ROCKS);
	const { familyU, gradeU } = rockSurveyRolls(seed, fieldSlot, slot);
	const z = 2 * random() - 1;
	const xy = Math.sqrt(1 - z * z);
	const theta = tau * random();
	const spinPeriod =
		SPIN_PERIOD_S[0] * (SPIN_PERIOD_S[1] / SPIN_PERIOD_S[0]) ** random();
	return {
		slot,
		anchor,
		radiusKm,
		shapeSeed: Math.floor(random() * 2 ** 32),
		geology: rockGeology(fieldGeology(seed, fieldSlot), familyU, gradeU),
		spinAxis: v3(xy * Math.cos(theta), xy * Math.sin(theta), z),
		spinPeriodS: Math.max(spinPeriod, (tau * radiusKm) / SPIN_SURFACE_CAP_KMS),
		spinPhase: tau * random(),
		driftKm,
		e1: v3(1, 0, 0),
		e2: v3(0, 1, 0),
		driftPhase: random() * tau,
		driftPeriodS:
			DRIFT_PERIOD_S[0] + random() * (DRIFT_PERIOD_S[1] - DRIFT_PERIOD_S[0]),
	};
}

export function debrisCluster(random: () => number) {
	return {
		lateral: random() * 19 - 9.5,
		side: random() < 0.5 ? 1 : -1,
		distance: 3 + random() * 13,
		z: random() * DEBRIS_SECTOR_KM,
	};
}

export function insideDebrisSector(anchor: Vec3, radiusKm: number) {
	const reach = radiusKm + driftKm;
	return (
		Math.abs(anchor.z) + reach + margin / 2 <= DEBRIS_SECTOR_KM / 2 &&
		Math.hypot(anchor.x, anchor.y) >= reach + 1.2
	);
}

const shards = [
	{ anchor: v3(-10, -2, -1), radiusKm: 5.7 },
	{ anchor: v3(-4, 2, 1), radiusKm: 1.45 },
	{ anchor: v3(-9, 5, 2), radiusKm: 1.65 },
	{ anchor: v3(-13, -5, 5.5), radiusKm: 1.34 },
];

function tidalProfile(seed: number, sector: number) {
	const region = Math.floor(sector / 7);
	const draw = stream(mix(seed, region), DOMAIN.ASTEROID_LOBES);
	return {
		gap: (region * 7 + 2 + draw() * 3) * DEBRIS_SECTOR_KM,
		width: 10 + draw() * 10,
		phase: (mix(seed, first) / 2 ** 32) * tau,
	};
}

export function tidalAnchor(
	profile: ReturnType<typeof tidalProfile>,
	distance: number,
	anchor: Vec3,
	roll: number,
) {
	const { gap, width, phase } = profile;
	const tail = Math.max(
		0,
		Math.min(1, (count * DEBRIS_SECTOR_KM - distance) / 96),
	);
	const density = 0.08 + 0.92 * Math.min(1, Math.abs(distance - gap) / width);
	if (roll >= tail * density) return null;
	const u = distance;
	const bend = Math.min(1, u / 120);
	const x = -11 * Math.cos(u * 0.022) + 4 * bend * Math.sin(u * 0.047 + phase);
	const y =
		-2 + 7 * Math.sin(u * 0.038) + 4 * bend * Math.cos(u * 0.015 + phase);
	const spread = 0.24 + 0.29 * (0.5 + 0.5 * Math.sin(u * 0.074 + phase));
	return v3(
		x + spread * anchor.x,
		y + (0.64 - spread * 0.65) * anchor.y,
		anchor.z,
	);
}

export function debrisRocks(record: SystemRecord, plan: FieldPlan): Rock[] {
	const seed = mix(record.seed, plan.slot);
	const sector = plan.slot - first;
	const tide = plan.satelliteOrbit ? tidalProfile(record.seed, sector) : null;
	const random = stream(seed, DOMAIN.ASTEROID_LOBES);
	const clusters = Array.from({ length: 8 }, () => debrisCluster(random));
	const source = tide && sector === 0 ? shards : [];
	const rocks: Rock[] = source.map((s, i) =>
		makeRock(record.seed, plan.slot, i, s.anchor, s.radiusKm),
	);
	const buckets = new Map<number, Rock[]>();
	for (let slot = source.length; slot < DEBRIS_ATTEMPTS; slot++) {
		const c = clusters[slot % clusters.length];
		const spread = slot % 3 === 0 ? 16 : 6;
		const draw = stream(mix(seed, slot), DOMAIN.ASTEROID_ANCHOR);
		const radiusKm = 0.055 + draw() ** 4 * (maxRadius - 0.055);
		const z =
			((c.z + (draw() - 0.5) * spread + DEBRIS_SECTOR_KM) % DEBRIS_SECTOR_KM) -
			DEBRIS_SECTOR_KM / 2;
		const d = c.side * (c.distance + (draw() - 0.5) * spread);
		const v = c.lateral + (draw() - 0.5) * spread;
		const raw = v3(d, v, z);
		const distance = (sector + 0.5) * DEBRIS_SECTOR_KM + z;
		const anchor = tide ? tidalAnchor(tide, distance, raw, draw()) : raw;
		if (
			!anchor ||
			!insideDebrisSector(anchor, radiusKm) ||
			!debrisSeparated(source, anchor, radiusKm)
		)
			continue;
		const key = Math.floor(anchor.x / bucketKm);
		let fits = true;
		for (let i = key - 1; i <= key + 1; i++) {
			const nearby = buckets.get(i);
			if (nearby && !debrisSeparated(nearby, anchor, radiusKm)) {
				fits = false;
				break;
			}
		}
		if (!fits) continue;
		const rock = makeRock(record.seed, plan.slot, slot, anchor, radiusKm);
		rocks.push(rock);
		const bucket = buckets.get(key);
		if (bucket) bucket.push(rock);
		else buckets.set(key, [rock]);
	}
	return rocks;
}
