export function sunlight(phase: number) {
	const radians = (phase * Math.PI) / 180;
	return { x: Math.sin(radians), y: 0, z: -Math.cos(radians) };
}

export function diskLight(
	distance: number,
	phase: number,
	transmission?: (x: number, y: number, z: number) => number,
) {
	const sun = sunlight(phase);
	const rings = 16,
		sectors = 32;
	const rays = Array.from({ length: 4 }, () => ({ x: 0, y: 0, z: 0 }));
	for (let ring = 0; ring < rings; ring++) {
		const t = (ring + 0.5) / rings;
		const sin = Math.sqrt(t) / distance;
		const cos = Math.sqrt(1 - sin * sin);
		const chord = Math.sqrt(1 - t);
		const hit = distance * cos - chord;
		const normalZ = -(t / distance + cos * chord);
		const weight = 1 / (distance * distance * cos * rings * sectors);
		for (let sector = 0; sector < sectors; sector++) {
			const angle = (2 * Math.PI * (sector + 0.5)) / sectors;
			const x = sin * Math.cos(angle),
				y = sin * Math.sin(angle);
			const flux =
				Math.max(0, sun.x * x * hit + sun.z * normalZ) *
				weight *
				(transmission?.(x, y, cos) ?? 1);
			const ray = rays[Math.floor((4 * sector) / sectors)];
			ray.x += x * flux;
			ray.y += y * flux;
			ray.z += cos * flux;
		}
	}
	return rays;
}

export const palettes = [
	{ name: "Ocean", warmth: 1, tint: [0.13, 0.32, 0.55] },
	{ name: "Desert", warmth: 1.6, tint: [0.53, 0.27, 0.11] },
	{ name: "Ice", warmth: 3, tint: [0.58, 0.67, 0.73] },
];
