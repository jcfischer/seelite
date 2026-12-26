import { hullLoft, type Ring } from "./loft";
export function wheelRimGeometry(
	innerKm: number,
	outerKm: number,
	z: number,
	widthKm: number,
) {
	const station = (radius: number, at: number): Ring => ({
		z: at,
		w: radius,
		h: radius,
		e: 2,
		hard: true,
	});
	const half = widthKm / 2;

	const geometry = hullLoft(
		[
			station(innerKm, z - half),
			station(outerKm, z - half),
			station(outerKm, z + half),
			station(innerKm, z + half),
			station(innerKm, z - half),
		],
		{ segments: 48, subdivisions: 1, open: true },
	);
	return geometry;
}
