import {
	type FieldPlan,
	fieldId,
	type Rock,
	rockSurveyRolls,
	rotateByQuat,
} from "./asteroid-field";
import { DOMAIN } from "./domains";
import { type SystemRecord, stream } from "./galaxy";
import { ringDensity } from "./ring-density";
import { fieldCameraLocal, conjugateQuat } from "./field-lod";
import { appearanceOf, planetSeedOffset } from "./planet-appearance";
import {
	GIANT_TILT,
	RING_TILT,
	RING_RADIUS,
	RING_INNER,
	RING_OUTER,
} from "./ring-frame";
import { mix } from "./rng";
import { fieldGeology, rockGeology } from "./rock-geology";
import { type SystemContents, positionOnOrbit } from "./system";
import { type Vec3, add, dot, normalizeOr, scale, sub, v3 } from "./vec3";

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
		if (!planet.isGasGiant) continue;
		const look = appearanceOf({ kind: "planet", id: planet.id }, contents);
		if (!look?.hasRings) continue;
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
			ring: {
				radiusKm: planet.radiusKm,
				seedOffset: planetSeedOffset(look.seed),
				radial: rotateByQuat(conjugateQuat(rotation), scale(radial, -radius)),
			},
			rotation,
			extentKm: 21,
			arrivalOffsetKm: scale(normal, 55),
		});
	}
	return plans;
}

export const RING_FADE_START_KM = 12;
export const RING_FADE_END_KM = 16;
export const RING_WAKE = [2.25, 1.1, 0.8] as const;
export const RING_CELL_KM = 0.55;
export const RING_THICKNESS_KM = 0.62;
const cell = RING_CELL_KM;
const iceRadiusMin = 0.012,
	iceRadiusSpan = 0.088;
const iceEnvelopeKm = iceRadiusMin + iceRadiusSpan + 0.01;
const side = 53,
	half = 26;
const stride = 2 ** 21,
	bias = stride / 2;
const originalSlots = side * side;

/** Star-centric km at an annulus fraction, longitude from the original
 * waypoint in radians and signed height above the plane in km. */
export function ringPoint(
	plan: FieldPlan,
	time: number,
	fraction = 0.45,
	longitude = 0,
	heightKm = 0,
) {
	const { radial } = plan.ring!;
	const k = (RING_INNER + fraction * (RING_OUTER - RING_INNER)) / RING_RADIUS;
	const c = k * Math.cos(longitude),
		s = k * Math.sin(longitude);
	return add(
		positionOnOrbit(plan.orbit, time),
		rotateByQuat(
			plan.rotation,
			v3(radial.x * c - radial.z * s, heightKm, radial.z * c + radial.x * s),
		),
	);
}

function radius(plan: FieldPlan, p: Vec3) {
	const r = plan.ring!.radial;
	return Math.hypot(p.x + r.x, p.z + r.z);
}
export function ringDistance(plan: FieldPlan, pos: Vec3, time: number) {
	const p = fieldCameraLocal(plan, time, pos);
	const d = radius(plan, p),
		r = plan.ring!.radiusKm;
	return Math.hypot(p.y, Math.max(0, RING_INNER * r - d, d - RING_OUTER * r));
}

function cellIndex(i: number, j: number) {
	return (i + bias) * stride + j + bias;
}

function slotOf(i: number, j: number) {
	if (Math.abs(i) <= half && Math.abs(j) <= half)
		return (i + half) * side + j + half;
	return originalSlots + cellIndex(i, j);
}

function generator(record: SystemRecord, plan: FieldPlan) {
	const seed = mix(record.seed, plan.slot);
	const dominant = fieldGeology(record.seed, plan.slot);
	return (i: number, j: number) => {
		const slot = slotOf(i, j);
		const legacy = Math.abs(i) <= half && Math.abs(j) <= half;
		const random = stream(
			legacy ? mix(seed, slot) : mix(mix(seed, i), j),
			DOMAIN.ASTEROID_ROCKS,
		);
		const x = (i + 0.2 + 0.6 * random()) * cell;
		const z = (j + 0.2 + 0.6 * random()) * cell;
		const wave = Math.sin(
			x * RING_WAKE[0] + z * RING_WAKE[1] + Math.sin(RING_WAKE[2] * z),
		);
		let fill = 1;
		if (!legacy) {
			const { radiusKm, seedOffset } = plan.ring!;
			const t =
				(radius(plan, v3(x, 0, z)) / radiusKm - RING_INNER) /
				(RING_OUTER - RING_INNER);
			fill = ringDensity(t, seedOffset);
		}
		if (random() >= (0.56 + 0.42 * wave) * fill) return;
		const radiusKm = iceRadiusMin + iceRadiusSpan * random() ** 3;
		const y = (random() - 0.5) * RING_THICKNESS_KM;
		const shapeSeed = Math.floor(random() * 0x100000000);
		const angle = 2 * Math.PI * random(),
			cos = 2 * random() - 1,
			sin = Math.sqrt(1 - cos * cos);
		const { familyU, gradeU } = rockSurveyRolls(record.seed, plan.slot, slot);
		return {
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
		};
	};
}
export function ringRockAt(
	record: SystemRecord,
	plan: FieldPlan,
	slot: number,
): Rock | undefined {
	if (
		!Number.isSafeInteger(slot) ||
		slot < 0 ||
		slot >= originalSlots + stride * stride
	)
		return;
	const generate = generator(record, plan);
	if (slot < originalSlots)
		return generate(Math.floor(slot / side) - half, (slot % side) - half);
	const key = slot - originalSlots;
	const i = Math.floor(key / stride) - bias,
		j = (key % stride) - bias;
	if (slotOf(i, j) !== slot) return;
	return generate(i, j);
}

export function ringRocks(record: SystemRecord, plan: FieldPlan) {
	const rocks: Rock[] = [],
		generate = generator(record, plan);
	for (let i = -half; i <= half; i++)
		for (let j = -half; j <= half; j++) {
			const r = generate(i, j);
			if (r) rocks.push(r);
		}
	return rocks;
}

export const RING_TILE_CELLS = 10;
const span = RING_TILE_CELLS;
export const ringCapacity = (span * 7) ** 2;
/** Sliding tiles share stable global anchors. Only entering tiles need draws. */
export class RingStream {
	private tiles = new Map<number, Rock[]>();
	private readonly generate: ReturnType<typeof generator>;
	private current?: { key: number; rocks: Rock[] };
	constructor(record: SystemRecord, plan: FieldPlan) {
		this.generate = generator(record, plan);
	}
	at(local: Vec3) {
		const x = Math.floor(local.x / (span * cell)),
			z = Math.floor(local.z / (span * cell));
		const key = cellIndex(x, z);
		if (this.current?.key === key) return this.current.rocks;
		const next = new Map<number, Rock[]>();
		const rocks: Rock[] = [];
		for (let i = x - 3; i <= x + 3; i++)
			for (let j = z - 3; j <= z + 3; j++) {
				const id = cellIndex(i, j);
				const tile = this.tiles.get(id) ?? this.tile(i, j);
				next.set(id, tile);
				rocks.push(...tile);
			}
		this.tiles = next;
		rocks.sort((a, b) => a.slot - b.slot);
		this.current = { key, rocks };
		return rocks;
	}
	private tile(x: number, z: number) {
		const rocks: Rock[] = [];
		for (let i = 0; i < span; i++)
			for (let j = 0; j < span; j++) {
				const rock = this.generate(x * span + i, z * span + j);
				if (rock) rocks.push(rock);
			}
		return rocks;
	}
}

/** Walk the swept segment in cell-length sections. The candidate set scales
 * with distance flown inside the ice layer, never the diagonal's bounding box. */
export function ringSweep(
	record: SystemRecord,
	plan: FieldPlan,
	start: Vec3,
	end: Vec3,
	grow: number,
) {
	const pad = grow + iceEnvelopeKm,
		slab = RING_THICKNESS_KM / 2 + pad;
	const low = Math.min(start.y, end.y),
		high = Math.max(start.y, end.y);
	if (low > slab || high < -slab) return [];
	const delta = sub(end, start);
	let from = 0,
		to = 1;
	if (delta.y) {
		const a = (-slab - start.y) / delta.y,
			b = (slab - start.y) / delta.y;
		from = Math.max(from, Math.min(a, b));
		to = Math.min(to, Math.max(a, b));
	}
	const p = add(start, scale(delta, from));
	const distance = Math.hypot(delta.x, delta.z) * (to - from);
	const d = radius(plan, p),
		r = plan.ring!.radiusKm;
	if (
		d > r * RING_OUTER + distance + pad ||
		d < r * RING_INNER - distance - pad
	)
		return [];
	const steps = Math.max(1, Math.ceil(distance / cell));
	const visited = new Set<number>();
	const rocks: Rock[] = [];
	const generate = generator(record, plan);
	let a = p;
	for (let n = 1; n <= steps; n++) {
		const b = add(p, scale(delta, ((to - from) * n) / steps));
		const x0 = Math.floor((Math.min(a.x, b.x) - pad) / cell),
			x1 = Math.floor((Math.max(a.x, b.x) + pad) / cell);
		const z0 = Math.floor((Math.min(a.z, b.z) - pad) / cell),
			z1 = Math.floor((Math.max(a.z, b.z) + pad) / cell);
		for (let i = x0; i <= x1; i++)
			for (let j = z0; j <= z1; j++) {
				const key = slotOf(i, j);
				if (visited.has(key)) continue;
				visited.add(key);
				const rock = generate(i, j);
				if (rock) rocks.push(rock);
			}
		a = b;
	}
	return rocks;
}
