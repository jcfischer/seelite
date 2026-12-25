import { planetHash } from "./airless-features";
import { clamp } from "./vec3";

function smooth(a: number, b: number, x: number) {
	const u = clamp((x - a) / (b - a), 0, 1);
	return u * u * (3 - 2 * u);
}
function blend(a: number, b: number, x: number) {
	return a + (b - a) * x;
}

function radialNoise(y: number, z: number, count: number) {
	const layers = Array.from({ length: count }, () => {
		const j = Math.floor(y),
			k = Math.floor(z),
			v = smooth(j, j + 1, y),
			w = smooth(k, k + 1, z);
		y = y * 2.03 + 17.1;
		z = z * 2.03 + 17.1;
		const samples: number[] = [];
		function at(i: number) {
			return (samples[i] ??= blend(
				blend(planetHash([i, j, k]), planetHash([i, j + 1, k]), v),
				blend(planetHash([i, j, k + 1]), planetHash([i, j + 1, k + 1]), v),
				w,
			));
		}
		return (x: number) => {
			const i = Math.floor(x);
			return blend(at(i), at(i + 1), smooth(i, i + 1, x));
		};
	});
	return (x: number) => {
		let weight = 0.5,
			value = 0;
		for (const sample of layers) {
			value += weight * sample(x);
			weight *= 0.5;
			x = x * 2.03 + 17.1;
		}
		return value / (1 - 2 ** -count);
	};
}
const grainNoise = radialNoise(2.3, 7.1, 4),
	gapNoise = radialNoise(5, 1, 3);

/** CPU counterpart of RING_GLSL.ringSample, including its empty division. */
export function ringDensity(t: number, seedOffset: number) {
	if (t <= 0 || t >= 1) return 0;
	const raw = grainNoise(t * 34 + seedOffset);
	const gap = smooth(0.02, 0, Math.abs(gapNoise(t * 7 + seedOffset) - 0.5));
	const braid = 0.87 + 0.13 * Math.cos(174 * t + raw * 4);
	const core = smooth(0.12, 0.27, t) * (1 - smooth(0.58, 0.64, t));
	const grain = clamp(raw * 0.9 + 0.3 * core, 0, 1);
	return (
		Math.min(1, grain * 1.55 * braid) *
		smooth(0.012, 0.024, Math.abs(t - 0.67)) *
		(1 - gap * 0.82) *
		smooth(0, 0.1, t) *
		smooth(1, 0.86, t)
	);
}
