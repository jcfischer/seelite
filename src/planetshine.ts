import type { SurfaceClass } from "./planet-appearance";
import {
	add,
	clamp,
	cross,
	dot,
	frameAcross,
	length,
	normalizeOr,
	scale,
	sub,
	type Vec3,
	v3,
} from "./vec3";

const TINT = {
	star: [0, 0, 0],
	lava: [0.52, 0.16, 0.06],
	venusian: [0.59, 0.45, 0.23],
	terran: [0.13, 0.32, 0.55],
	desert: [0.53, 0.27, 0.11],
	ice: [0.58, 0.67, 0.73],
	airless: [0.32, 0.3, 0.28],
	jovian: [0.49, 0.37, 0.26],
	iceGiant: [0.25, 0.5, 0.61],
} as const satisfies Record<SurfaceClass, readonly [number, number, number]>;

const RINGS = 16;
const SECTORS = 32;
const ringSamples = Array.from({ length: RINGS }, (_, ring) => {
	const area = (ring + 0.5) / RINGS;
	return { area, radial: Math.sqrt(area), chord: Math.sqrt(1 - area) };
});
const sectorSamples = Array.from({ length: SECTORS }, (_, i) => {
	const angle = (2 * Math.PI * (i + 0.5)) / SECTORS;
	return {
		x: Math.cos(angle),
		y: Math.sin(angle),
		quadrant: Math.floor((4 * i) / SECTORS),
	};
});

interface ParentDisk {
	pos: Vec3;
	radiusKm: number;
	surface: SurfaceClass;
}

/** Four world-frame moment vectors of the visible, sunlit disk (length carries flux).
 * https://github.com/jcfischer/seelite/issues/1498 */
export function parentDiskLight(
	receiver: Vec3,
	parent: ParentDisk | null,
	star: Vec3,
) {
	if (!parent || parent.radiusKm <= 0 || parent.surface === "star") return null;
	const toParent = sub(parent.pos, receiver);
	const distance = length(toParent);
	if (distance <= parent.radiusKm) return null;
	const starOffset = sub(star, parent.pos);
	const starDistance = length(starOffset);
	if (!starDistance) return null;
	const toward = scale(toParent, 1 / distance);
	const sun = scale(starOffset, 1 / starDistance);
	const sunZ = clamp(dot(sun, toward), -1, 1);
	const radius = parent.radiusKm / distance;
	const sunX = Math.sqrt(1 - sunZ * sunZ);
	if (sunZ >= Math.sqrt(1 - radius * radius)) return null;
	const across = normalizeOr(
		sub(sun, scale(toward, sunZ)),
		frameAcross(toward),
	);
	const up = cross(toward, across);
	const moments = [v3(), v3(), v3(), v3()];
	for (const { area, radial, chord } of ringSamples) {
		const sin = radial * radius;
		const cos = Math.sqrt(1 - sin * sin);
		const hit = cos / radius - chord;
		const normalZ = -(area * radius + cos * chord);
		const weight = (radius * radius) / (cos * RINGS * SECTORS);
		for (const sector of sectorSamples) {
			const x = sin * sector.x;
			const y = sin * sector.y;
			const flux = Math.max(0, sunX * x * hit + sunZ * normalZ) * weight;
			const moment = moments[sector.quadrant];
			moment.x += x * flux;
			moment.y += y * flux;
			moment.z += cos * flux;
		}
	}
	return {
		rays: moments.map(({ x, y, z }) =>
			add(add(scale(across, x), scale(up, y)), scale(toward, z)),
		),
		tint: TINT[parent.surface],
	};
}
