import {
	GALAXY_COUNT,
	GALAXY_FLATTENING_Q,
	GALAXY_RADIUS_LY,
	generateGalaxy,
	JUMP_RANGE_LY,
	layoutGalaxy,
	positionForShape,
	SYSTEMS_PER_GALAXY,
	systemFromPosition,
	systemSeedFor,
} from "../src/galaxy";
import { planRoute, type Route } from "../src/galaxy-route";
import { mix } from "../src/rng";

const STARS = 65_536;
const INHABITED = GALAXY_COUNT * SYSTEMS_PER_GALAXY;
const RADIUS = GALAXY_RADIUS_LY * Math.cbrt(STARS / SYSTEMS_PER_GALAXY);
const Q = GALAXY_FLATTENING_Q;
const NINTH = GALAXY_COUNT;
const SITES = [
	[77, -16],
	[46, 46],
	[-32, 45],
	[-69, -34],
	[-8, -110],
	[99, -86],
	[127, 33],
	[21, 120],
	[-119, 55],
].map(([x, z]) => ({ x, z }));
const SEEDS = [1, 47, 1234, 7, 99, 2024, 31337, 5];

function build(seed: number, marginLy: number) {
	const xs = new Float64Array(STARS);
	const ys = new Float64Array(STARS);
	const zs = new Float64Array(STARS);
	for (let g = 0; g < GALAXY_COUNT; g++)
		layoutGalaxy(seed, g).positions.forEach((p, i) => {
			const a = g * SYSTEMS_PER_GALAXY + i;
			xs[a] = p.x + SITES[g].x;
			ys[a] = p.y;
			zs[a] = p.z + SITES[g].z;
		});
	const clear = GALAXY_RADIUS_LY + marginLy;
	const inIsland = (p: { x: number; y: number; z: number }) =>
		SITES.slice(0, GALAXY_COUNT).some(
			(c) => Math.hypot(p.x - c.x, p.y / Q, p.z - c.z) < clear,
		);
	for (let a = INHABITED; a < STARS; a++) {
		const own = systemSeedFor(seed, GALAXY_COUNT, 0, a - INHABITED);
		let p = positionForShape(own, Q, RADIUS);
		for (let redraw = 1; inIsland(p); redraw++)
			p = positionForShape(mix(own, redraw), Q, RADIUS);
		xs[a] = p.x;
		ys[a] = p.y;
		zs[a] = p.z;
	}
	return { xs, ys, zs };
}

type Stars = ReturnType<typeof build>;
type Near = (i: number, visit: (j: number, d: number) => void) => void;

function neighboursOf({ xs, ys, zs }: Stars, reach: number): Near {
	const side = Math.ceil((2 * RADIUS) / reach) + 1;
	const cell = (v: number) => Math.floor((v + RADIUS) / reach);
	const head = new Int32Array(side ** 3).fill(-1);
	const next = new Int32Array(STARS);
	for (let i = 0; i < STARS; i++) {
		const c = (cell(xs[i]) * side + cell(ys[i])) * side + cell(zs[i]);
		next[i] = head[c];
		head[c] = i;
	}
	const around = (v: number) => [
		Math.max(0, cell(v) - 1),
		Math.min(side - 1, cell(v) + 1),
	];
	return (i, visit) => {
		const [x0, x1] = around(xs[i]);
		const [y0, y1] = around(ys[i]);
		const [z0, z1] = around(zs[i]);
		for (let x = x0; x <= x1; x++)
			for (let y = y0; y <= y1; y++)
				for (let z = z0; z <= z1; z++)
					for (let j = head[(x * side + y) * side + z]; j >= 0; j = next[j]) {
						if (j === i) continue;
						const dx = xs[i] - xs[j];
						const dy = ys[i] - ys[j];
						const dz = zs[i] - zs[j];
						const d2 = dx * dx + dy * dy + dz * dz;
						if (d2 <= reach * reach) visit(j, Math.sqrt(d2));
					}
	};
}

function layered(near: Near, from: number[], allowed = (_: number) => true) {
	const jumps = new Int32Array(STARS).fill(-1);
	const ly = new Float64Array(STARS).fill(Number.POSITIVE_INFINITY);
	let layer = from;
	for (const f of from) {
		jumps[f] = 0;
		ly[f] = 0;
	}
	let reached = from.length;
	for (let depth = 1; layer.length; depth++) {
		const next: number[] = [];
		for (const u of layer)
			near(u, (v, d) => {
				if (!allowed(v)) return;
				if (jumps[v] === -1) {
					jumps[v] = depth;
					next.push(v);
				}
				if (jumps[v] === depth) ly[v] = Math.min(ly[v], ly[u] + d);
			});
		reached += next.length;
		layer = next;
	}
	return { jumps, ly, reached };
}

const island = (g: number) =>
	Array.from(
		{ length: SYSTEMS_PER_GALAXY },
		(_, i) => g * SYSTEMS_PER_GALAXY + i,
	);
const least = (jumps: Int32Array, at: number[]) => {
	const found = at.map((i) => jumps[i]).filter((j) => j >= 0);
	return found.length ? Math.min(...found) : Number.NaN;
};
const timed = <T>(f: () => T): [T, number] => {
	const t = performance.now();
	const value = f();
	return [value, Math.round(performance.now() - t)];
};

function touchesWild(near: Near, i: number): boolean {
	let wild = false;
	near(i, (j) => {
		if (j >= INHABITED) wild = true;
	});
	return wild;
}

function compareHomeRoutes(
	seed: number,
	near: Near,
	allowed: (i: number) => boolean,
	visit: (today: Route, found: { jumps: number; ly: number }) => void,
) {
	const home = generateGalaxy(seed, 0).systems;
	for (let a = 0; a < SYSTEMS_PER_GALAXY; a += 32) {
		const run = layered(near, [a], allowed);
		for (let b = 0; b < SYSTEMS_PER_GALAXY; b += 7) {
			if (a === b) continue;
			const today = planRoute(home, home[a], home[b], JUMP_RANGE_LY);
			if (!today) throw new Error(`seed ${seed}: no route ${a} to ${b}`);
			visit(today, { jumps: run.jumps[b], ly: run.ly[b] });
		}
	}
}

function margins() {
	for (const margin of [0, 3, 4, 5, 7]) {
		let cut = 0;
		let shorter = 0;
		let pairs = 0;
		const doors: number[] = [];
		for (const seed of SEEDS) {
			const near = neighboursOf(build(seed, margin), JUMP_RANGE_LY);
			for (let g = 0; g < GALAXY_COUNT; g++) {
				doors.push(island(g).filter((i) => touchesWild(near, i)).length);
				if (layered(near, island(g)).reached < STARS * 0.9) cut++;
			}
			compareHomeRoutes(
				seed,
				near,
				() => true,
				(today, found) => {
					pairs++;
					if (found.jumps < today.jumps) shorter++;
				},
			);
		}
		doors.sort((a, b) => a - b);
		console.log(
			`margin ${margin} LY: islands cut off ${cut}/${doors.length}; edge systems per island ${doors[0]} to ${doors.at(-1)}; home routes shortened ${shorter}/${pairs}`,
		);
	}
}

function crossings(marginLy: number) {
	for (const reach of [JUMP_RANGE_LY, 16])
		for (const seed of SEEDS) {
			const stars = build(seed, marginLy);
			const near = neighboursOf(stars, reach);
			const ninth: number[] = [];
			for (let i = INHABITED; i < STARS; i++) {
				const { x, z } = SITES[NINTH];
				if (
					Math.hypot(stars.xs[i] - x, stars.ys[i], stars.zs[i] - z) <
					JUMP_RANGE_LY
				)
					ninth.push(i);
			}
			const at = (k: number) => (k === NINTH ? ninth : island(k));
			const runs = SITES.slice(0, NINTH).map((_, k) => layered(near, at(k)));
			const order = runs.map((r, k) => least(r.jumps, at(k + 1)));
			const home = SITES.slice(1).map((_, k) =>
				least(runs[0].jumps, at(k + 1)),
			);
			console.log(
				`reach ${reach} LY, seed ${seed}: in order ${order.join(" ")}; from home ${home.join(" ")}; stars out of reach ${STARS - runs[0].reached}; farthest ${runs[0].jumps.reduce((a, b) => Math.max(a, b))}`,
			);
		}
}

function costs(marginLy: number) {
	const [stars, placed] = timed(() => build(3, marginLy));
	for (const reach of [JUMP_RANGE_LY, 16]) {
		const [near, indexed] = timed(() => neighboursOf(stars, reach));
		const [, walked] = timed(() => layered(near, [0]));
		console.log(
			`reach ${reach} LY: placed ${placed} ms, grid ${indexed} ms, every star labelled ${walked} ms`,
		);
	}
	const [records, made] = timed(() =>
		Array.from({ length: STARS - INHABITED }, (_, n) => {
			const i = INHABITED + n;
			const pos = { x: stars.xs[i], y: stars.ys[i], z: stars.zs[i] };
			return systemFromPosition(3, GALAXY_COUNT, 0, n, pos);
		}),
	);
	console.log(`${records.length} wild records ${made} ms`);
}

function parity(marginLy: number) {
	let same = 0;
	let compared = 0;
	for (const seed of SEEDS) {
		const near = neighboursOf(build(seed, marginLy), JUMP_RANGE_LY);
		compareHomeRoutes(
			seed,
			near,
			(i) => i < SYSTEMS_PER_GALAXY,
			(today, found) => {
				compared++;
				if (
					today.jumps === found.jumps &&
					Math.abs(today.totalLy - found.ly) < 1e-6
				)
					same++;
			},
		);
	}
	console.log(
		`inside the home island, ${same}/${compared} routes match today's planner in jumps and distance`,
	);
}

const [mode, given = "4"] = process.argv.slice(2);
const margin = Number(given);
const modes: Record<string, () => void> = {
	margins,
	crossings: () => crossings(margin),
	costs: () => costs(margin),
	parity: () => parity(margin),
};
if (!Number.isFinite(margin) || !Object.hasOwn(modes, mode))
	throw new Error(
		"usage: measure-large-galaxy.ts margins | crossings [margin] | costs [margin] | parity [margin]",
	);
modes[mode]();
