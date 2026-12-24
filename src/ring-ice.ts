import {
	type RockHeightfield,
	ROCK_HEIGHTFIELD_RES,
	dirOf,
	type V3,
} from "./rock-heightfields";
import { dot, v3 } from "./vec3";

const axes = [
	[1, 0.51, 0.73],
	[0.92, 0.8, 0.95],
	[0.65, 1, 0.47],
	[0.58, 0.87, 0.98],
	[1, 0.83, 0.61],
];
export const iceFamilies = axes.length;
export const iceFamily = (rock: { shapeSeed: number }) =>
	rock.shapeSeed % iceFamilies;

function planeHeight(k: number, j: number) {
	let h =
		Math.imul(k, 0x1f123bb5) ^
		Math.imul(j, 0x5f356495) ^
		Math.imul(8, 0x7feb352d);
	h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
	h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
	return 0.56 + (0.27 * ((h ^ (h >>> 16)) >>> 0)) / 4294967296;
}

const cuts = axes.map((_, k) =>
	Array.from({ length: 15 }, (_, j) => {
		const y = 1 - (2 * j + 1) / 15;
		const a = j * 2.399 + k * 3.1;
		const s = Math.sqrt(1 - y * y);
		return {
			normal: v3(s * Math.sin(a), y, s * Math.cos(a)),
			height: planeHeight(k, j),
		};
	}),
);

export function iceSurface(k: number, [a, b, c]: V3) {
	const [sx, sy, sz] = axes[k];
	const d = v3(a, b, c);
	const l = Math.hypot(a / sx, b / sy, c / sz);
	const x = a / sx / l,
		y = b / sy / l,
		z = c / sz / l;
	let radius = 0.96 / l;
	for (const cut of cuts[k]) {
		const p = dot(d, cut.normal);
		if (p > 0) radius = Math.min(radius, cut.height / p);
	}
	const shift = k * 2.4;
	const warp = 0.06 * Math.sin(y * 5 + shift) * Math.sin(z * 6 - x * 2);
	const fault = z * 0.78 - y * 0.5 + 0.1 * Math.sin(x * 7 + shift) - 0.17;
	const chip = Math.abs(x + 0.23 * y + warp + 0.24);
	const cleft =
		0.135 * Math.exp(-28 * Math.abs(fault)) + 0.09 * Math.exp(-35 * chip);
	const relief =
		warp +
		0.026 * Math.sin(x * 17 + shift) * Math.sin(z * 11 + y * 9) +
		0.012 * Math.sin(33 * z - x * 15) * Math.sin(43 * y + shift);
	return { radius: Math.min(0.995, radius * (1 + relief - cleft)), fault };
}
const cache: RockHeightfield[] = [];
export function ringHeightfield(rock: { shapeSeed: number }): RockHeightfield {
	const k = iceFamily(rock);
	if (cache[k]) return cache[k];
	const res = ROCK_HEIGHTFIELD_RES;
	const r = new Float32Array(6 * res * res);
	let index = 0;
	for (let f = 0; f < 6; f++)
		for (let j = 0; j < res; j++)
			for (let i = 0; i < res; i++) {
				r[index++] = iceSurface(
					k,
					dirOf(f, (2 * i + 1) / res - 1, (2 * j + 1) / res - 1),
				).radius;
			}
	return (cache[k] = { res, r });
}
