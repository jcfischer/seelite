import {
	MERIDIAN_HUB_RADIUS_KM,
	MERIDIAN_BRIDGE_Z,
	MERIDIAN_CENTER_Z,
	MERIDIAN_LENGTH_KM,
	MERIDIAN_OFFSET_KM,
	MERIDIAN_RADIUS_KM,
	type MeridianSide,
} from "./meridian";
import type { ProxyBox } from "./station-proxy";
export function meridianEnvelope(side: MeridianSide, plane: number) {
	const boxes: ProxyBox[] = [];
	function cylinder(radius: number, z: number, halfLength: number) {
		for (let i = 0; i < 12; i++) {
			const a = (i * Math.PI) / 12;
			const x = Math.cos(a),
				y = Math.sin(a);
			boxes.push({
				kind: "box",
				cx: 0,
				cy: 0,
				cz: z,
				hx: radius,
				hy: radius * Math.tan(Math.PI / 24),
				hz: halfLength,
				axes: [
					{ x, y, z: 0 },
					{ x: -y, y: x, z: 0 },
					{ x: 0, y: 0, z: 1 },
				],
			});
		}
	}
	cylinder(
		MERIDIAN_RADIUS_KM + 0.05,
		MERIDIAN_CENTER_Z,
		MERIDIAN_LENGTH_KM / 2 + 0.08,
	);
	const aft = MERIDIAN_CENTER_Z - MERIDIAN_LENGTH_KM / 2;
	const fore = MERIDIAN_CENTER_Z + MERIDIAN_LENGTH_KM / 2;
	for (const z of [
		MERIDIAN_CENTER_Z - MERIDIAN_BRIDGE_Z,
		MERIDIAN_CENTER_Z + MERIDIAN_BRIDGE_Z,
	]) {
		cylinder(MERIDIAN_HUB_RADIUS_KM + 0.01, z, 0.43);
		boxes.push({
			kind: "box",
			cx: (-side * MERIDIAN_OFFSET_KM) / 2,
			cy: 0,
			cz: z,
			hx: MERIDIAN_OFFSET_KM / 2,
			hy: 0.31,
			hz: 0.16,
		});
	}
	cylinder(0.45, aft - 1.33, 0.37);
	for (const z of [aft - 0.15, fore + 0.15]) cylinder(0.72, z, 0.12);
	const rim = plane + 0.025;
	const hub = Array.from({ length: 12 }, (_, i) => {
		const x0 = -0.444 + i * 0.074;
		const y = Math.sqrt(0.444 ** 2 - Math.min(x0 * x0, (x0 + 0.074) ** 2));
		return { x0, x1: x0 + 0.074, y0: -y, y1: y, z0: -0.45, z1: rim };
	});
	return { boxes, hub };
}

function meridianAvoidance(side: MeridianSide) {
	const drum = Array.from({ length: 11 }, (_, index) => ({
		offset: {
			x: 0,
			y: 0,
			z: MERIDIAN_CENTER_Z + (index - 5) * (MERIDIAN_LENGTH_KM / 10),
		},
		radiusKm: 3.6,
	}));
	for (const z of [
		MERIDIAN_CENTER_Z - MERIDIAN_BRIDGE_Z,
		MERIDIAN_CENTER_Z + MERIDIAN_BRIDGE_Z,
	]) {
		drum.push({
			offset: { x: (-side * MERIDIAN_OFFSET_KM) / 2, y: 0, z },
			radiusKm: 2.55,
		});
	}
	return drum;
}

export const MERIDIAN_AVOIDANCE = {
	[-1]: meridianAvoidance(-1),
	1: meridianAvoidance(1),
} as const;
