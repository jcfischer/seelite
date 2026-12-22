import * as T from "three";
import { ImprovedNoise } from "three/addons/math/ImprovedNoise.js";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";

const noise = new ImprovedNoise();
const { min, max, exp, sqrt, sin, cos, floor } = Math;
export const designs = [
	{
		name: "rubble",
		family: "carbonaceous",
		base: 0x606064,
		scale: [1, 0.86, 0.82],
	},
	{
		name: "twin",
		family: "carbonaceous",
		base: 0x58565b,
		scale: [1, 0.67, 0.63],
	},
	{ name: "blocks", family: "stony", base: 0xb8a38d, scale: [1, 0.74, 0.81] },
	{ name: "strata", family: "stony", base: 0x9f9889, scale: [0.82, 1, 0.65] },
	{ name: "iron", family: "metallic", base: 0x686977, scale: [1, 0.8, 0.76] },
	{
		name: "bronze",
		family: "metallic",
		base: 0x907462,
		scale: [0.78, 0.78, 1],
	},
];
function randomSeries(seed) {
	let k = seed;
	return () => {
		k = (Math.imul(1664525, k) + 1013904223) >>> 0;
		return k / 4294967296;
	};
}
function sphere(rand) {
	const u = 2 * rand() - 1,
		a = rand() * 6.2831853,
		r = sqrt(1 - u * u);
	return new T.Vector3(r * cos(a), r * sin(a), u);
}
function fractures(rand, count) {
	return Array.from({ length: count }, () => sphere(rand));
}
function cell(p, sites) {
	let best = -2,
		next = -2;
	for (const v of sites) {
		const d = p.dot(v);
		if (d > best) {
			next = best;
			best = d;
		} else if (d > next) next = d;
	}
	return (best - next) * sqrt(sites.length);
}
function tintCavities(g) {
	const { position, color, normal } = g.attributes;
	const a = new T.Vector3(),
		b = new T.Vector3(),
		n = new T.Vector3();
	const occlusion = new Float32Array(position.count);
	for (let i = 0; i < g.index.count; i++) {
		const j = g.index.array[i],
			k = g.index.array[i % 3 === 2 ? i - 2 : i + 1];
		a.fromBufferAttribute(position, j);
		b.fromBufferAttribute(position, k).sub(a).normalize();
		n.fromBufferAttribute(normal, j);
		occlusion[j] += b.dot(n);
	}
	for (let i = 0; i < position.count; i++) {
		const t = max(0.35, min(1.14, 1 - occlusion[i] * 0.48));
		color.setXYZ(i, color.getX(i) * t, color.getY(i) * t, color.getZ(i) * t);
	}
}
function carbonaceous({
	index,
	p,
	x,
	flank,
	large,
	med,
	fine,
	grit,
	rough,
	split,
	basin,
	rim,
}) {
	if (index === 1) {
		p.x *= 1.26;
		p.z *= 0.63 + 0.55 * Math.abs(x);
		p.y *= 0.64 + 0.6 * Math.abs(x);
	}
	const neck = index === 1 ? 0.14 * exp(-((x - 0.1) ** 2) / 0.059) : 0;
	const radius =
		0.13 +
		0.82 / flank +
		0.16 * large +
		rough * 1.05 -
		0.025 * split -
		0.53 * basin +
		0.19 * rim -
		neck;
	const shade =
		(1.03 + 0.52 * med + 0.42 * fine + 0.35 * grit) *
		(1 - 0.29 * split) *
		exp(-5 * basin);

	return { radius, shade };
}
function stony({
	index,
	p,
	tone,
	x,
	y,
	z,
	flank,
	large,
	med,
	fine,
	grit,
	rough,
	split,
}) {
	const bed =
		(y + 0.35 * x - 0.18 * z + 0.035 * med + 0.12 * large) *
		(index === 2 ? 2.1 : 5.1);
	const layer = bed - floor(bed);
	const strata =
		(index === 2 ? 0.24 : 1) *
		min(1, max(0.03, 0.57 + 1.1 * large + 0.36 * med));
	const seam = exp(-((layer - 0.1) ** 2) / 0.005);
	const radius =
		1 / flank +
		0.075 * large +
		rough * 0.77 -
		0.033 * split +
		strata * 0.048 * (layer - 0.5) -
		strata * 0.018 * seam;
	const shade =
		(0.85 +
			strata * 0.17 * sin(floor(bed) * 7) +
			0.24 * med +
			0.23 * fine +
			0.18 * grit) *
		(1 - 0.53 * split) *
		(1 - strata * 0.52 * seam);
	tone.lerp(new T.Color(0x795d49), max(0, 0.18 - 0.55 * large));
	if (index === 3) p.x += 0.22 * y;

	return { radius, shade };
}
function metallic({
	index,
	p,
	tone,
	z,
	flank,
	large,
	med,
	fine,
	grit,
	rough,
	split,
	basin,
	rim,
}) {
	const vein = exp(-((med + 0.22 * fine) ** 2) / 0.002);
	const radius =
		0.46 +
		0.44 / flank +
		0.19 * large +
		rough * 0.65 -
		0.47 * basin +
		0.09 * rim -
		0.026 * split;
	const shade =
		(0.85 + 0.34 * fine + 0.21 * grit + 0.28 * vein + 0.95 * rim) *
		exp(-4 * basin);
	tone.lerp(new T.Color(0x764329), max(0, large + 0.38 * med));
	if (index === 5) p.y += 0.19 * z * z;

	return { radius, shade };
}
export function form(index, resolution = 120, variant = 0) {
	const rand = randomSeries(708 + index * 153 + variant * 877);
	const {
		scale: [sx, sy, sz],
		base,
		family,
	} = designs[index];

	const scales = [
		[1, 1, 1],
		[0.79, 1.27, 0.88],
		[1.15, 0.84, 1.32],
	][variant];

	const recipe = { carbonaceous, stony, metallic }[family];
	const planes = fractures(rand, 22).map((v) =>
		v.multiplyScalar(0.92 + rand() * 0.46),
	);
	const blocks = fractures(rand, index % 2 ? 25 : 39);
	const pits = Array.from(
		{ length: family === "metallic" ? 220 : 110 },
		(_, j) => ({
			centre: sphere(rand),
			r: j < 7 ? 0.14 + rand() * 0.16 : 0.028 + rand() ** 2 * 0.088,
		}),
	);
	const geo = new T.IcosahedronGeometry(1, resolution);
	geo.deleteAttribute("normal");
	geo.deleteAttribute("uv");
	const g = mergeVertices(geo);
	geo.dispose();
	const p = new T.Vector3(),
		albedo = new T.Color(base),
		tone = new T.Color();
	const pos = g.attributes.position;
	const color = new T.BufferAttribute(new Float32Array(pos.count * 3), 3);
	g.setAttribute("color", color);
	let bound = 0;
	for (let i = 0; i < pos.count; i++) {
		p.fromBufferAttribute(pos, i);
		const { x, y, z } = p;
		const f = (k) =>
			noise.noise(x * k + index * 13.2, y * k + 8.71, z * k + 2.12);
		const large = f(2.2),
			med = f(5.6),
			fine = f(16),
			grit = f(43);
		const rough = med * 0.046 + fine * 0.019 + grit * 0.007;
		let flank = 0.86;
		for (const v of planes) flank = max(flank, p.dot(v));
		const gap = cell(p, blocks);
		const split = exp(-((gap + 0.07 * fine) ** 2) / 0.024);
		let basin = 0,
			rim = 0;
		if (family !== "stony")
			for (const { centre, r } of pits) {
				const q = (2 - 2 * p.dot(centre)) / (r * r);
				if (q > 1.65) continue;
				basin = max(basin, r * max(0, 1 - q) ** 1.35);
				rim = max(rim, r * exp(-((q - 0.93) ** 2) / 0.095));
			}
		tone.copy(albedo);
		const { radius, shade } = recipe({
			index,
			p,
			tone,
			x,
			y,
			z,
			flank,
			large,
			med,
			fine,
			grit,
			rough,
			split,
			basin,
			rim,
		});
		p.multiplyScalar(max(0.22, radius));
		p.set(p.x * sx * scales[0], p.y * sy * scales[1], p.z * sz * scales[2]);
		bound = max(bound, p.length());
		pos.setXYZ(i, p.x, p.y, p.z);
		tone.multiplyScalar(max(0.08, shade));
		color.setXYZ(i, tone.r, tone.g, tone.b);
	}
	g.scale(1 / bound, 1 / bound, 1 / bound);
	g.computeVertexNormals();
	tintCavities(g);
	return g;
}
