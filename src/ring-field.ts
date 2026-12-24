import {
	type FieldPlan,
	fieldId,
	type Rock,
	rockSurveyRolls,
	rotateByQuat,
} from "./asteroid-field";
import { DOMAIN } from "./domains";
import { type SystemRecord, stream } from "./galaxy";
import { appearanceOf } from "./planet-appearance";
import { GIANT_TILT, RING_TILT, RING_RADIUS } from "./ring-frame";
import { mix } from "./rng";
import { fieldGeology, rockGeology } from "./rock-geology";
import { type SystemContents, positionOnOrbit } from "./system";
import { dot, normalizeOr, scale, sub, v3 } from "./vec3";

const x = -RING_TILT / 2,
	z = GIANT_TILT / 2;
const rotation = {
	x: Math.sin(x) * Math.cos(z),
	y: Math.sin(x) * Math.sin(z),
	z: Math.cos(x) * Math.sin(z),
	w: Math.cos(x) * Math.cos(z),
};
const normal = rotateByQuat(rotation, v3(0, 1, 0));

export function ringFields(
	_record: SystemRecord,
	contents: SystemContents,
): FieldPlan[] {
	const plans: FieldPlan[] = [];
	for (const planet of contents.planets) {
		if (
			!planet.isGasGiant ||
			!appearanceOf({ kind: "planet", id: planet.id }, contents)?.hasRings
		)
			continue;
		const slot = 20 + Number(planet.id.slice("planet-".length));
		if (!Number.isInteger(slot) || slot < 20 || slot >= 40)
			throw new Error("Invalid ring host " + planet.id);
		const start = positionOnOrbit(planet.orbit, 0);
		const radial = normalizeOr(
			sub(start, scale(normal, dot(start, normal))),
			rotateByQuat(rotation, v3(1)),
		);
		const radius = planet.radiusKm * RING_RADIUS;
		plans.push({
			id: fieldId(slot),
			slot,
			kind: "ring-ice",
			profile: "charted",
			hostId: planet.id,
			label: planet.name + " · Ring ice",
			orbit: planet.orbit,
			offPlaneKm: 0,
			offsetKm: scale(radial, -radius),
			rotation,
			extentKm: 21,
		});
	}
	return plans;
}
export function ringRocks(record: SystemRecord, plan: FieldPlan): Rock[] {
	const rocks: Rock[] = [];
	const seed = mix(record.seed, plan.slot);
	const dominant = fieldGeology(record.seed, plan.slot);
	const side = 53;
	for (let slot = 0; slot < side * side; slot++) {
		const random = stream(mix(seed, slot), DOMAIN.ASTEROID_ROCKS);
		const x = (Math.floor(slot / side) - 26 + 0.2 + 0.6 * random()) * 0.55;
		const z = ((slot % side) - 26 + 0.2 + 0.6 * random()) * 0.55;
		const wave = Math.sin(x * 2.25 + z * 1.1 + Math.sin(0.8 * z));
		if (random() >= 0.56 + 0.42 * wave) continue;
		const radiusKm = 0.012 + 0.088 * random() ** 3;
		const y = (random() - 0.5) * 0.62;
		const shapeSeed = Math.floor(random() * 0x100000000);
		const angle = 2 * Math.PI * random(),
			cos = 2 * random() - 1,
			sin = Math.sqrt(1 - cos * cos);
		const { familyU, gradeU } = rockSurveyRolls(record.seed, plan.slot, slot);
		rocks.push({
			slot,
			radiusKm,
			shapeSeed,
			geology: rockGeology(dominant, familyU, gradeU),
			anchor: v3(x, y, z),
			driftKm: 0,
			e1: v3(1),
			e2: v3(0, 0, 1),
			driftPeriodS: 1,
			driftPhase: 0,
			spinAxis: v3(sin * Math.cos(angle), cos, sin * Math.sin(angle)),
			spinPhase: 2 * Math.PI * random(),
			spinPeriodS: 240 + 2160 * random(),
		});
	}
	return rocks;
}
