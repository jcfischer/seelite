/**
 * The station proxy budget rows (collision.md §9.1.11).
 *
 * Two rows hold the proxy as a budget, the same way `stationSilhouetteKm`
 * holds `reachKm` (#28):
 *
 * 1. **No drawn vertex outside the proxy.** Every vertex of the built station
 *    lies inside the proxy, or within a stated tolerance of its boundary. The
 *    exemption is by **volume**, never by group: a vertex strictly inside the
 *    opening (§2.2) is not owed a primitive, and every other vertex is —
 *    including the berths and booms of a refinery or an outpost, which stand
 *    outside the corridor and are solid. The bay's walls lie on the opening's
 *    boundary and pass on the tolerance. On a station that spins, each vertex
 *    is held to the primitives of its own frame: a part drawn under the
 *    spinning member to `spinning`, the shipyard's keel to `static`.
 *
 * 2. **No proxy outside the reach.** Every primitive lies inside `reachKm`.
 *
 * And the row that makes the first two more than a container check:
 *
 * 3. **The opening is clear.** No primitive contains a point of the opening.
 *    On a trade station or a shipyard that is the bay over
 *    `interiorAxialSpanKm` and the prism the aperture rectangle sweeps outward
 *    from the plane; on a refinery or an outpost it is the corridor cylinder at
 *    `corridorRadiusKm`. A static primitive (the shipyard's keel) does not turn
 *    with the rectangle, so it must clear what the rectangle sweeps: the
 *    corridor cylinder, and the bay's own swept cylinder. Without this row a
 *    sphere over the whole reach passes rows 1 and 2.
 *
 * For a seeded form every row runs over `ASSEMBLY_SEEDS`. The vertex row builds
 * each plan with the berth on both sides, because the mesh reads the berth
 * seed; the rows that read only the proxy stay on berth seed 0, because the
 * proxy reads none, and a row asserts that. The berth seed is also swept on its
 * own, because a dependency on it is never isolated when both seeds move
 * together.
 *
 * The thinnest-primitive figure is declared and asserted.
 *
 * A form in any pool with no proxy is red (node #717): the budget rows run
 * over `FORMS_IN_PLAY`, so a form added to a pool is measured by them. They
 * also run over the outposts built ahead of any pool (node #1032).
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { apertureFrame } from "../src/docking";
import { v3 } from "../src/vec3";
import * as THREE from "three";
import {
	STATION_TYPES,
	type StationFormId,
	type StationType,
	formsInPlay,
} from "../src/station";
import {
	STATION_FORMS,
	buildStationForm,
	stationSilhouetteKm,
} from "../src/station-mesh";
import {
	PROXY_VERTEX_TOLERANCE_KM,
	type ProxyPrimitive,
	proxyContains,
	proxyDistanceKm,
	proxyListDistanceKm,
	proxyReachKm,
	stationMotions,
	shipyardProxyBoxes,
	stationProxy,
} from "../src/station-proxy";
import { gantryCollisionMembers } from "../src/gantry-members";
import {
	FORMS_IN_PLAY,
	FORMS_MEASURED,
	OUTPOST_FORMS_AHEAD,
	formLabel,
} from "./helpers/forms-in-play";
import { INDEXED_ABOVE } from "../src/sphere-grid";
import { modularPlacements } from "../src/station-modular";
import { assemblyInstances } from "../src/assembly-plan";
import { ASSEMBLY_SEEDS, isSeededForm } from "./helpers/solved-forms";
import {
	BERTH_SIDES,
	openingOf,
	sampleCylinder,
	spinningOpeningPoints,
	verticesOutsideProxy,
} from "./helpers/station-proxy-measure";
import { codeOf } from "./lib/source-scan";
import {
	installShippedTrades,
	uninstallTrades,
} from "../scripts/lib/shipped-trades";
import {
	installShippedOutposts,
	uninstallOutposts,
} from "../scripts/lib/shipped-outposts";
import {
	installShippedRefineries,
	uninstallRefineries,
} from "../scripts/lib/shipped-refineries";
import {
	installShippedShipyards,
	uninstallShipyards,
} from "../scripts/lib/shipped-shipyards";

const TYPES: StationType[] = STATION_TYPES;
const GREY = 0x9aa6b2;

/** `PROXY_VERTEX_TOLERANCE_KM`: budget slack, not float rounding — the
 *  declaration in `station-proxy.ts` says what it lets through. */
const VERTEX_TOLERANCE_KM = PROXY_VERTEX_TOLERANCE_KM;

/**
 * The rows that build a mesh per plan or sample the whole opening run for
 * seconds, so bun's 5 s default would fail them on a slower machine for
 * load rather than for a defect.
 */
const HEAVY_ROW_MS = 60_000;

const GRID_GUARD_SEEDS = [0, 1];

/** Berth seeds swept on their own, at assembly seed zero. */
const BERTH_SEEDS = [0, 1, 2, 7];

// The vertex row pairs every plan with `BERTH_SIDES`, one berth seed of each
// parity. The rows that read only the proxy pair each plan with berth seed 0:
// the proxy does not read the berth seed, and a row below says so.

/** `[berthSeed, assemblySeed]` pairs a form is measured at. */
/** The roles drawn from approved models once they install (nodes #818,
 *  #819, #1031): their mesh and their proxy read no assembly seed, so one
 *  plan is every plan. The Works' and the Salvage's procedural stand-ins are
 *  seeded; the authored models that replace them, and the proxies the sim
 *  collides with, are not. */
const AUTHORED_TYPES: ReadonlySet<StationType> = new Set([
	"shipyard",
	"refinery",
	"outpost",
]);

const assemblySeedsOf = (type: StationType, form: StationFormId) =>
	isSeededForm(type, form) && !AUTHORED_TYPES.has(type) ? ASSEMBLY_SEEDS : [0];

function seedPairs(
	type: StationType,
	form: StationFormId,
	sides: readonly number[] = [0],
): [number, number][] {
	const assembly = assemblySeedsOf(type, form);
	return [
		...assembly.flatMap((seed) =>
			sides.map((side): [number, number] => [side, seed]),
		),
		...BERTH_SEEDS.filter((seed) => !sides.includes(seed)).map(
			(seed): [number, number] => [seed, 0],
		),
	];
}

/** How many sample points a primitive list holds strictly inside it. */
function intrusions(
	primitives: readonly ProxyPrimitive[],
	points: readonly THREE.Vector3[],
): THREE.Vector3[] {
	const bounds = new THREE.Box3();
	for (const point of points) bounds.expandByPoint(point);
	const { min, max } = bounds;
	const nearby = primitives.filter(
		(p) =>
			p.kind !== "box" ||
			p.axes !== undefined ||
			(p.cx + p.hx >= min.x &&
				p.cx - p.hx <= max.x &&
				p.cy + p.hy >= min.y &&
				p.cy - p.hy <= max.y &&
				p.cz + p.hz >= min.z &&
				p.cz - p.hz <= max.z),
	);
	return points.filter((p) => proxyContains(nearby, p.x, p.y, p.z, -1e-9));
}

const fmt = (v: THREE.Vector3) =>
	`(${v.x.toFixed(3)}, ${v.y.toFixed(3)}, ${v.z.toFixed(3)})`;

function pointsAroundSurfaces(
	list: readonly ProxyPrimitive[],
): THREE.Vector3[] {
	const out: THREE.Vector3[] = [];
	const stride = Math.max(1, Math.floor(list.length / 120));
	const lo = new THREE.Vector3(Infinity, Infinity, Infinity);
	const hi = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
	list.forEach((p, n) => {
		const centre =
			p.kind === "capsule"
				? new THREE.Vector3(p.ax, p.ay, p.az)
				: new THREE.Vector3(p.cx, p.cy, p.cz);
		lo.min(centre);
		hi.max(centre);
		if (n % stride !== 0) return;
		for (const grow of [1 - 1e-6, 1 + 1e-6, 1.05]) {
			if (p.kind === "box") {
				const axes = p.axes ?? [
					{ x: 1, y: 0, z: 0 },
					{ x: 0, y: 1, z: 0 },
					{ x: 0, y: 0, z: 1 },
				];
				for (const s of [-1, 1])
					for (const t of [-1, 1])
						for (const u of [-1, 1]) {
							const v = centre.clone();
							v.x +=
								grow *
								(s * axes[0].x * p.hx +
									t * axes[1].x * p.hy +
									u * axes[2].x * p.hz);
							v.y +=
								grow *
								(s * axes[0].y * p.hx +
									t * axes[1].y * p.hy +
									u * axes[2].y * p.hz);
							v.z +=
								grow *
								(s * axes[0].z * p.hx +
									t * axes[1].z * p.hy +
									u * axes[2].z * p.hz);
							out.push(v);
						}
			} else {
				const r = grow * p.radiusKm;
				for (const d of [-1, 1]) {
					out.push(centre.clone().add(new THREE.Vector3(d * r, 0, 0)));
					out.push(centre.clone().add(new THREE.Vector3(0, d * r, 0)));
				}
			}
		}
		out.push(centre);
	});
	for (let i = 0; i < 300; i++)
		out.push(
			new THREE.Vector3(
				lo.x + (hi.x - lo.x) * ((i * 0.618034) % 1),
				lo.y + (hi.y - lo.y) * ((i * 0.414214) % 1),
				lo.z + (hi.z - lo.z) * ((i * 0.732051) % 1),
			),
		);
	return out;
}

test("Metropolis dock, spine and district collision limits in metres", () => {
	const proxy = stationProxy("trade", "f", 1, 47)!;
	const bounds = (p: ProxyPrimitive) => {
		if (p.kind !== "box") throw Error("expected box");
		return [
			p.cx - p.hx,
			p.cx + p.hx,
			p.cy - p.hy,
			p.cy + p.hy,
			p.cz - p.hz,
			p.cz + p.hz,
		].map((x) => Math.round(x * 10000) / 10 || 0);
	};
	const dock = proxy.spinning.map(bounds);
	expect(dock).toHaveLength(14);
	expect(dock).toContainEqual([-204, -140, -204, 204, -180, 428]);
	expect(dock).toContainEqual([-110, -60, -80, 80, 428, 452]);
	const fixed = proxy.static.map(bounds);
	expect(fixed).toHaveLength(109);
	for (const limit of [
		[-1360, 1360, -258, 258, -668, -152],
		[-1290, 1290, -300, 300, -570, -250],
		[-50, 50, -500, 550, -460, -360],
		[-2016, -1984, -16, 16, -360, -250],
		[-1713, -1327, -995, 995, -514, -486],
		[-1528, -1512, -1190, 1190, -508, -492],
		[-888, -832, 1000, 1120, -414, -406],
		[-2610, 2610, -175, 175, -675, -325],
		[-2665, -2245, -205, 205, -705, -295],
		[2095, 2515, -205, 205, -705, -295],
		[-384, 384, -392, -328, -794, -26],
		[-670, -570, -50, 50, -410, 240],
		[580, 660, -620, 0, -1100, -1020],
		[-930, -310, -642, -578, -70, 550],
		[385, 855, -642, -578, -1295, -825],
		[430, 810, 620, 980, -1240, -880],
		[-190, 190, 271, 529, -600, -220],
		[14, 178, 385, 625, -447, -283],
		[-598, -262, -168, 168, -939, -681],
		[-1318, -1262, -4, 4, 110, 230],
		[-1318, -1262, -4, 4, -1050, -930],
	])
		expect(fixed).toContainEqual(limit);
	expect(proxy.thinnestKm).toBeCloseTo(0.005, 9);
});

test("Metropolis rotating collision frames match their hubs and swept limits", () => {
	const proxy = stationProxy("trade", "f", 1, 47)!;
	const end = (gameTime: number) => ({
		frame: apertureFrame("trade", v3(0, 0, 1), 1.13, v3(1, 0, 0)),
		gameTime,
		origin: v3(3, 4, 5),
		vel: v3(0, 1, 0),
	});
	const ordinary = stationProxy("trade", "e", 0, 0)!;
	expect(stationMotions(ordinary, end(0), end(10))).toHaveLength(1);
	expect(Number.isFinite(proxyReachKm(ordinary))).toBe(true);
	const motions = stationMotions(proxy, end(0), end(10));
	expect(motions).toHaveLength(4);
	expect(proxyReachKm(proxy)).toBeCloseTo(3.47790842, 7);
	for (const [i, name, x, r, rate, reach] of [
		[0, "left", -2.61, 1.48, -0.025, 3.47790842],
		[1, "right", 2.46, 0.87, -0.035, 3.04124926],
	] as const) {
		const wheel = proxy.wheels![i];
		expect(wheel.name).toBe("outward-wheel-" + name);
		expect(wheel.reachKm).toBeCloseTo(reach, 7);
		const motion = motions[i + 2];
		expect(motion.start.origin).toEqual(v3(3 + x, 4, 4.5));
		expect(motion.start.y).toEqual(v3(0, 1, 0));
		expect(motion.end.y.z).toBeCloseTo(Math.sin(10 * rate), 8);
		expect(motion.end.z.y).toBeCloseTo(-Math.sin(10 * rate), 8);
		expect(motion.primitives).toHaveLength(48 + 12 + 12 + 8);
		let rimCount = 0;
		for (const [j, p] of motion.primitives.entries()) {
			if (p.kind !== "box") throw Error("expected wheel sector");
			const box = wheel.atRest[j];
			expect(p.centre.x + x).toBeCloseTo(box.cx, 9);
			expect(p.centre.z - 0.5).toBeCloseTo(box.cz, 9);
			const [a, b, c] = p.axes;
			expect(a).toEqual(v3(1, 0, 0));
			expect(b.y).toBeCloseTo(c.z, 9);
			expect(b.z).toBeCloseTo(-c.y, 9);
			const radial = Math.hypot(p.centre.y, p.centre.z);
			expect(p.centre.y).toBeCloseTo(b.y * radial, 9);
			expect(p.centre.z).toBeCloseTo(b.z * radial, 9);
			const [depth, height, width] = p.half;
			if (depth === 0.204) {
				const angle = (rimCount++ * Math.PI) / 24;
				expect(b.y).toBeCloseTo(Math.cos(angle), 8);
				expect(b.z).toBeCloseTo(Math.sin(angle), 8);
			}
			const profile = [
				p.centre.x * Math.sign(x),
				depth,
				radial - height,
				radial + height,
				width,
			].map((n) => Math.round(n * 1e6) / 1000 || 0);
			expect([
				[
					0,
					204,
					r * 1000 - 206,
					r * 1000 + 10,
					Math.round((r + 0.01) * Math.tan(Math.PI / 48) * 1e6) / 1000,
				],
				[237, 33, r * 1000 - 153, r * 1000 - 31, 46],
				[26.5, 158.5, 0, 250, 66.987],
				[4, 39, 210, r * 1000 - 185, 48],
			]).toContainEqual(profile);
		}
		expect(rimCount).toBe(48);
	}
});

// The shipyards', refineries' and outpost's proxies are the authored models'
// (nodes #818, #819, #1031), which the sim collides with whatever is drawn, so
// the rows here measure the meshes the game draws once their models install.
// Removed after, because bun runs every test file in one process and the next
// file may measure the stand-ins.
describe("station proxy budget (collision.md §9.1.11)", () => {
	beforeAll(async () => {
		await installShippedShipyards();
		await installShippedRefineries();
		await installShippedOutposts();
		await installShippedTrades();
	});
	afterAll(() => {
		uninstallShipyards();
		uninstallRefineries();
		uninstallOutposts();
		uninstallTrades();
	});

	test("the Wheel turns both rims and its spokes, leaving the gaps between them open", () => {
		const proxy = stationProxy("trade", "e", 0, 0)!;
		expect(proxy).not.toBeNull();
		expect(proxy.static).toEqual([]);
		for (const z of [0.135, 0.305]) {
			for (let i = 0; i < 4; i++) {
				const theta = (i * Math.PI) / 2;
				for (const r of [0.5])
					expect(
						proxyContains(
							proxy.spinning,
							r * Math.cos(theta),
							r * Math.sin(theta),
							z,
							0,
						),
					).toBe(true);
			}
			// Between spokes and well inside the rims: an envelope over the
			// whole disc would pass vertex containment but falsely close this.
			expect(proxyContains(proxy.spinning, 0.4, 0.4, z, 0)).toBe(false);
		}
		for (const [r, z] of [
			[0.775, 0.095],
			[0.81, 0.36],
		])
			for (let i = 0; i < 4; i++) {
				const theta = (i * Math.PI) / 2;
				expect(
					proxyContains(
						proxy.spinning,
						r * Math.cos(theta),
						r * Math.sin(theta),
						z,
						0,
					),
				).toBe(true);
			}
		expect(proxyContains(proxy.spinning, 0.81, 0, 0.225, 0)).toBe(false);
	});

	test("the trade Assembly's proxy reads the assembly seed, cell by cell", () => {
		const shapes = new Set<string>();
		for (const seed of ASSEMBLY_SEEDS) {
			const proxy = stationProxy("trade", "d", 0, seed)!;
			const cells = assemblyInstances(modularPlacements(seed).placements);
			expect(cells.length).toBeGreaterThan(9);
			expect(proxy.static.length).toBeGreaterThan(100);
			expect(proxyContains(proxy.static, 0.29, 0.09, 0.09, 0)).toBe(false);
			shapes.add(JSON.stringify(proxy.static));
			expect(proxy.spinning).toEqual(
				stationProxy("trade", "d", 0, 0)!.spinning,
			);
		}
		expect(shapes.size).toBeGreaterThan(1);
	});

	test("every form in every pool has a proxy, and so has each outpost built ahead", () => {
		// Node #717: a system picks each station's form from its role's pool,
		// so every member can be drawn and every member is solid. Growing a
		// pool without building the form's proxy is red here by name.
		for (const [type, formId] of [...FORMS_IN_PLAY, ...OUTPOST_FORMS_AHEAD])
			expect([
				formLabel(type, formId),
				stationProxy(type, formId, 0, 0) !== null,
			]).toEqual([formLabel(type, formId), true]);
	});

	test("the outposts built ahead are the outpost forms no pool holds", () => {
		expect(OUTPOST_FORMS_AHEAD.map(([, form]) => form)).toEqual(
			STATION_FORMS.outpost
				.map((f) => f.id)
				.filter((id) => !formsInPlay("outpost").includes(id)),
		);
	});

	test("only a form in a pool, or an outpost built ahead, has a proxy", () => {
		// An alternate's proxy would be a claim no row measures: every row below
		// runs over the forms in play. Pooling an alternate (node #717) makes the
		// first row red, which is the refusal §2.2 asks for.
		for (const type of TYPES) {
			const inPlay = formsInPlay(type);
			for (const { id } of STATION_FORMS[type]) {
				if (inPlay.includes(id)) continue;
				// Authored outposts are solid ahead of any pool (node #1032).
				if (OUTPOST_FORMS_AHEAD.some(([t, f]) => t === type && f === id))
					continue;
				expect([formLabel(type, id), stationProxy(type, id, 0, 0)]).toEqual([
					formLabel(type, id),
					null,
				]);
			}
		}
	});

	// One row per form: the authored shipyards draw ~200,000 vertices each,
	// and the whole set in one row ran within a second of its limit (#818).
	for (const [type, form] of FORMS_MEASURED)
		test(
			`no drawn vertex outside the proxy, within tolerance: ${formLabel(type, form)}`,
			() => {
				const opening = openingOf(type, form);
				for (const [berthSeed, assemblySeed] of seedPairs(
					type,
					form,
					BERTH_SIDES,
				)) {
					const proxy = stationProxy(type, form, berthSeed, assemblySeed);
					expect(proxy).not.toBeNull();
					const mesh = buildStationForm(
						type,
						form,
						GREY,
						berthSeed,
						assemblySeed,
					);
					const offenders = verticesOutsideProxy(
						mesh,
						type,
						proxy!,
						opening,
						VERTEX_TOLERANCE_KM,
					);
					if (offenders.length > 0) {
						const sample = offenders
							.slice(0, 6)
							.map(({ v, name }) => `${name} ${fmt(v)}`)
							.join("; ");
						console.log(
							`${type} form ${form} berth ${berthSeed} assembly ${assemblySeed}: ` +
								`${offenders.length} vertices outside the proxy — ${sample}`,
						);
					}
					expect(offenders.length).toBe(0);
				}
			},
			HEAVY_ROW_MS,
		);

	test("no primitive outside reachKm", () => {
		for (const [type, form] of FORMS_MEASURED) {
			for (const [berthSeed, assemblySeed] of seedPairs(type, form)) {
				const proxy = stationProxy(type, form, berthSeed, assemblySeed);
				expect(proxy).not.toBeNull();
				const reach = proxyReachKm(proxy!);
				const budget = stationSilhouetteKm(type, form);
				if (reach > budget * (1 + 1e-6)) {
					console.log(
						`${type} form ${form} assembly ${assemblySeed}: proxy reaches ` +
							`${reach.toFixed(3)} km, budget ${budget} km`,
					);
				}
				expect(reach).toBeLessThanOrEqual(budget * (1 + 1e-6));
			}
		}
	});

	// One row per form, as the vertex rows: the authored shipyards' openings
	// are sampled against thousands of boxes, and the whole set in one row ran
	// past its limit on CI (#818). A proxy that does not read the seeds (a
	// shipyard's, one object per form) is the same object at every pair, so
	// it is measured once.
	for (const [type, form] of FORMS_MEASURED)
		test(
			`the opening is clear: no primitive holds a point of it: ${formLabel(type, form)}`,
			() => {
				const measured = new Set<object>();
				const opening = openingOf(type, form);
				const spinningPoints = spinningOpeningPoints(opening);
				const staticPoints = opening.sweptCylinders.flatMap(sampleCylinder);
				for (const [berthSeed, assemblySeed] of seedPairs(type, form)) {
					const proxy = stationProxy(type, form, berthSeed, assemblySeed)!;
					if (measured.has(proxy)) continue;
					measured.add(proxy);
					const spun = intrusions(proxy.spinning, spinningPoints);
					const fixed = intrusions(proxy.static, staticPoints);
					if (spun.length + fixed.length > 0) {
						console.log(
							`${type} form ${form} assembly ${assemblySeed}: ` +
								`${spun.length} spinning and ${fixed.length} static intrusions — ` +
								[...spun, ...fixed].slice(0, 4).map(fmt).join("; "),
						);
					}
					expect(spun.length).toBe(0);
					expect(fixed.length).toBe(0);
				}
			},
			HEAVY_ROW_MS,
		);

	for (const [type, form] of FORMS_MEASURED)
		test(
			`the grid answers every containment and distance as a walk of the list would (node #1118): ${formLabel(type, form)}`,
			() => {
				const measured = new Set<object>();
				for (const [berthSeed, assemblySeed] of seedPairs(type, form).filter(
					([berth, seed]) => berth === 0 && GRID_GUARD_SEEDS.includes(seed),
				)) {
					const proxy = stationProxy(type, form, berthSeed, assemblySeed)!;
					for (const list of [proxy.spinning, proxy.static]) {
						if (list.length <= INDEXED_ABOVE || measured.has(list)) continue;
						measured.add(list);
						const points = pointsAroundSurfaces(list);
						const tally = { inside: 0, outside: 0, differ: [] as string[] };
						for (const v of points) {
							let least = Number.POSITIVE_INFINITY;
							for (const p of list)
								least = Math.min(least, proxyDistanceKm(p, v.x, v.y, v.z));
							if (least <= 0) tally.inside++;
							else tally.outside++;
							if (proxyListDistanceKm(list, v.x, v.y, v.z) !== least)
								tally.differ.push(`distance at ${fmt(v)}`);
							for (const tol of [-1e-9, 0, VERTEX_TOLERANCE_KM])
								if (proxyContains(list, v.x, v.y, v.z, tol) !== least <= tol)
									tally.differ.push(`contains ${tol} at ${fmt(v)}`);
						}
						expect(tally.differ.slice(0, 4)).toEqual([]);
						expect(tally.inside).toBeGreaterThan(points.length / 10);
						expect(tally.outside).toBeGreaterThan(points.length / 10);
					}
				}
			},
			HEAVY_ROW_MS,
		);

	test("the opening row goes red on a proxy that closes the opening", () => {
		// The row above must be able to fail: a sphere over the whole reach is
		// what this module shipped first, and it passed rows 1 and 2.
		for (const [type, form] of FORMS_MEASURED) {
			const points = spinningOpeningPoints(openingOf(type, form));
			const closed: ProxyPrimitive[] = [
				{
					kind: "sphere",
					cx: 0,
					cy: 0,
					cz: 0,
					radiusKm: stationSilhouetteKm(type, form),
				},
			];
			expect(intrusions(closed, points).length).toBeGreaterThan(0);
		}
	});

	test("the thinnest primitive is the declared figure, at every seed pair", () => {
		// §4.1's sub-step bound reads `thinnestKm`, so a rework that cuts a
		// 1 m sliver off a box changes how finely every tick is swept. Each
		// figure is pinned, and it is the thinnest full extent in the set:
		// - trade: the 32 m box in front of the +Z face that carries the collar;
		// - shipyard: a fitted plate of the authored model, 0.7 m: its 0.5 m
		//   minimum thickness and the packing's slack, the same on all three
		//   (node #818; the procedural drum's lip was 28 m);
		// - refinery: a fitted plate of the authored model, 0.8 m, the same on
		//   all four (node #819; the procedural forms' figures were 17-46 m);
		// - outpost: a fitted plate of the authored Salvage, 0.8 m, as the
		//   refineries' (node #1031; the procedural core section was 90 m), and
		//   the same on the four built ahead of any pool (node #1032).
		//
		// Keyed by form, not by role (node #717): two forms of one role are two
		// solids, and a pooled form with no figure here is red below.
		// These are measured extents, not minimum safe sizes: collision.ts
		// uses conservative advancement on each primitive's separation. The containment,
		// opening and no-tunnelling rows carry the separate safety obligations.
		const DECLARED: Partial<Record<string, number>> = {
			"trade/a": 0.032,
			"trade/b": 0.0008,
			"trade/c": 0.0008,
			"trade/d": 0.0008,
			"trade/e": 0.0008,
			"trade/f": 0.005,
			"shipyard/a": 0.0007,
			"shipyard/b": 0.0007,
			"shipyard/c": 0.0007,
			"refinery/a": 0.0008,
			"refinery/b": 0.0008,
			"refinery/c": 0.0008,
			"refinery/d": 0.0008,
			"outpost/a": 0.0008,
			"outpost/b": 0.0008,
			"outpost/c": 0.0008,
			"outpost/d": 0.0008,
			"outpost/e": 0.0008,
		};
		for (const [type, form] of FORMS_MEASURED) {
			for (const [berthSeed, assemblySeed] of seedPairs(type, form)) {
				const proxy = stationProxy(type, form, berthSeed, assemblySeed)!;
				let min = Infinity;
				for (const p of [...proxy.spinning, ...proxy.static]) {
					switch (p.kind) {
						case "box":
							min = Math.min(min, p.hx * 2, p.hy * 2, p.hz * 2);
							break;
						case "sphere":
						case "capsule":
							min = Math.min(min, p.radiusKm * 2);
							break;
					}
				}
				expect(proxy.thinnestKm).toBeCloseTo(min, 9);
				const declared = DECLARED[formLabel(type, form)];
				expect([formLabel(type, form), declared !== undefined]).toEqual([
					formLabel(type, form),
					true,
				]);
				expect(proxy.thinnestKm).toBeCloseTo(declared ?? Number.NaN, 6);
			}
		}
	});

	test("the proxy does not read the berth seed", () => {
		// §2.2 names `berthSeed` in the signature; no selected form's proxy
		// reads it, because a berth seed moves only which side an outpost's
		// seeded berth stands on, and both sides are inside the same primitives.
		// If a form starts reading it, this row says so.
		for (const [type, form] of FORMS_MEASURED) {
			for (const assemblySeed of assemblySeedsOf(type, form)) {
				const base = JSON.stringify(stationProxy(type, form, 0, assemblySeed));
				for (const berthSeed of BERTH_SEEDS) {
					expect(
						JSON.stringify(stationProxy(type, form, berthSeed, assemblySeed)),
					).toBe(base);
				}
			}
		}
	});

	test("the proxy's value imports never reach three", () => {
		// §2.2: the proxy is Three-free, so the sim can read it without dragging
		// a renderer in. Walk every local module it value-imports, transitively.
		const seen = new Set<string>();
		const reachesThree: string[] = [];
		const walk = (rel: string) => {
			if (seen.has(rel)) return;
			seen.add(rel);
			const code = codeOf(rel);
			const valueImports = code.matchAll(
				/^\s*import\s+(?!type\b)[^;]*?from\s*["']([^"']+)["']/gm,
			);
			for (const [, spec] of valueImports) {
				if (spec === "three" || spec.startsWith("three/"))
					reachesThree.push(rel);
				else if (spec.startsWith("./")) walk(`src/${spec.slice(2)}.ts`);
			}
		};
		walk("src/station-proxy.ts");
		expect(seen.size).toBeGreaterThan(1);
		expect(reachesThree).toEqual([]);
	});
});

test("only the Gantry yard collides with the crane truss", () => {
	const gantry = shipyardProxyBoxes("a").yard;
	const truss = gantry.slice(-gantryCollisionMembers().length);
	const key = (b: (typeof gantry)[number]) => JSON.stringify(b);
	const trussKeys = new Set(truss.map(key));
	expect(trussKeys.size).toBeGreaterThan(0);
	for (const form of ["b", "c"] as const) {
		const yard = shipyardProxyBoxes(form).yard;
		expect(yard.filter((b) => trussKeys.has(key(b)))).toHaveLength(0);
	}
});
