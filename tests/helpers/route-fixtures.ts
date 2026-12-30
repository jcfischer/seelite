import type { StationObstacles } from "../../src/approach-route";
import type { Primitive } from "../../src/collision";
import type { ApertureFrame } from "../../src/docking";
import { type StationProxy, proxyPoses } from "../../src/station-proxy";
import { type Vec3, add, dot, scale, v3 } from "../../src/vec3";

/** A box square to the frame it is given in. */
export const box = (
	centre: Vec3,
	half: readonly [number, number, number],
): Primitive => ({
	kind: "box",
	centre,
	axes: [v3(1, 0, 0), v3(0, 1, 0), v3(0, 0, 1)],
	half,
});

/** A station with nothing solid to it. */
export const NOTHING = {
	spinning: [],
	static: [],
} as unknown as StationProxy;

/** What stands at a station that has nothing and does not move, but for `more`. */
export const obstaclesOf = (
	more: Partial<StationObstacles>,
): StationObstacles => ({
	proxy: NOTHING,
	staged: [],
	spinRpm: 0,
	swing: v3(),
	coreRadiusKm: 0.5,
	...more,
});

/** Points carried between the world and a station's static frame. */
export const carried = (frame: ApertureFrame) => {
	const { x, y, z } = proxyPoses(frame, v3()).static;
	return {
		world: (p: Vec3) => add(add(scale(x, p.x), scale(y, p.y)), scale(z, p.z)),
		local: (p: Vec3) => v3(dot(p, x), dot(p, y), dot(p, z)),
	};
};

/** Direction `i` of `of`, spread evenly all round. */
export const direction = (i: number, of: number): Vec3 => {
	const z = 1 - (2 * i + 1) / of;
	const r = Math.sqrt(1 - z * z);
	const turn = i * 2.399963;
	return v3(r * Math.cos(turn), r * Math.sin(turn), z);
};
