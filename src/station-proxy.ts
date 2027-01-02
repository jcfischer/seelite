/**
 * A station's collision proxy: a small set of convex primitives — spheres,
 * capsules and axis-aligned boxes — in the station's own frame, in kilometres.
 *
 * `docs/specs/collision.md` §2.2 is the contract. This module is Three-free
 * and imports nothing from the renderer, for the reason `station.ts`'s header
 * gives — the authoritative world is float64 kilometres outside the scene
 * graph. The renderer never reads it. The sim does (node #663): `stepWorld`
 * sweeps the flown hull against the proxy of every station in reach, in the
 * form its system picked for it (node #717), posed by `stationMotions` below,
 * and the docking harness and the collision rows pose it through the same
 * call.
 *
 * **Where it lives.** Beside `STATION_GEOMETRY` (`station.ts`) and the
 * interior catalogue (`station-interior.ts`). Each form's solid is written down
 * here first, as primitives a reader can check against the form's own
 * constants, and then measured by `tests/station-proxy.test.ts` against the
 * built mesh in both directions: every drawn vertex inside the proxy within a
 * stated tolerance, and no primitive inside the opening. It is never generated
 * from the mesh — a proxy generated from the mesh would pass any check against
 * that mesh by construction (§2.2).
 *
 * **What it is a function of.** §2.2 writes `(type, form, berthSeed,
 * assemblySeed)`, and the signature carries all four. **No selected form reads
 * `berthSeed`**: it decides only which side the outpost's seeded berth stands
 * on, and both sides lie inside the same primitives. A test row asserts the
 * proxy is identical across berth seeds, so a form that starts to read it is
 * a red row rather than a surprise. The shipyards', the refineries', the
 * trade b/c/e forms' and outposts' proxies are the exception to "never generated":
 * they are fitted to authored models (nodes #818, #819, #1031–1033), and their own
 * tests measure the boxes against the drawn triangles rather than against the
 * fit. The sim collides with the authored model whatever is drawn, so none of
 * them reads an assembly seed, though the procedural Salvage that stands in
 * while its model loads is grown from one.
 *
 * **What it turns with.** `spinning` primitives are in the spinning member's
 * frame. `static` primitives are in the static frame: the shipyard's yard
 * and the trade Assembly's cell structure stay still while their hubs spin.
 *
 * **The openings** (§2.2), read from the interior catalogue rather than
 * restated. On a trade station or a shipyard the proxy leaves the bay open over
 * `interiorAxialSpanKm`, and the prism the aperture rectangle sweeps outward
 * from the plane. On a refinery or an outpost it leaves the corridor cylinder
 * at `corridorRadiusKm` open, outward from the plane **and down into the
 * landing well below it** (`padWellDepthKm`, node #663). A static primitive must
 * clear what the rectangle sweeps as the station turns, so the shipyard's keel
 * clears the corridor cylinder and the bay's swept cylinder. The openings are
 * gaps — no primitive holds a point of them — not modelled holes, and a box
 * that would cross one is cut into the pieces around it (`cutAround`).
 */

import {
	MERIDIAN_CENTER_Z,
	MERIDIAN_LENGTH_KM,
	MERIDIAN_OFFSET_KM,
	MERIDIAN_RADIUS_KM,
	type MeridianSide,
} from "./meridian";
import type { Pose, Primitive, SolidMotion } from "./collision";
import { type ApertureFrame, frameAtPhase, slotBasis } from "./docking";
import type { StationFormId, StationPlan, StationType } from "./station";
import { STATION_GEOMETRY } from "./station";
import { TRADE_PROXIES } from "./trade-proxies";
import { TRADE_MOUTH_RECESS_KM } from "./trade-frame";
import { HULL_SPECS } from "./hull";
import {
	admittedHulls,
	corridorRadiusKm,
	interiorAxialSpanKm,
	stationInterior,
} from "./station-interior";
import {
	PAD_CUE_PROUD_KM,
	PAD_VENT_BANK_KM,
	PAD_VENT_BANK_X_KM,
	REFINERY_PAD_FRAME,
} from "./refinery-pad-frame";
import { OUTPOST_PROXIES, OUTPOST_PROXY_PACK } from "./outpost-proxies";
import { REFINERY_PROXIES, REFINERY_PROXY_PACK } from "./refinery-proxies";
import { GANTRY_APERTURE_M, gantryCollisionMembers } from "./gantry-members";
import {
	refineryMemberPose,
	refineryStructureMembers,
} from "./refinery-structure-members";
import {
	type YardStructureForm,
	yardMemberPose,
	yardStructureDirection,
	yardStructureMembers,
	yardStructurePoint,
} from "./yard-structure-members";
import { SHIPYARD_PROXIES, SHIPYARD_PROXY_PACK } from "./shipyard-proxies";
import {
	type Bounds as GridBounds,
	type BoxGrid,
	boundsOfBox,
	boundsOfSegment,
	buildBoxGrid,
	INDEX_CELL_KM,
	INDEXED_ABOVE,
	queryBoxGrid,
} from "./sphere-grid";
import { modularPlacements } from "./station-modular";
import {
	type AssemblyBlock,
	assemblyInstances,
	ASSEMBLY_CELL_KM,
} from "./assembly-plan";
import { ASSEMBLY_PROXIES } from "./assembly-proxies";
import { type Vec3, add, scale, cross, rotateAbout, v3 } from "./vec3";
import {
	towerRadius,
	annexOffset,
	createGrowthPlan,
	SPINE_OFFSET_M,
	WHEEL_Z_M,
	wheels,
} from "./metropolis-plan";

// ---------------------------------------------------------------------------
// Primitive types
// ---------------------------------------------------------------------------

/** A box centred at `centre` with half-extents: axis-aligned, or along
 *  `axes` where it has them (the authored shipyards, node #818). */
export interface ProxyBox {
	readonly kind: "box";
	/** Centre in km, in the relevant frame (spinning or static). */
	readonly cx: number;
	readonly cy: number;
	readonly cz: number;
	/** Half-extents in km, along `axes` when present. */
	readonly hx: number;
	readonly hy: number;
	readonly hz: number;
	/** The box's own axes, unit and orthogonal; absent is the frame's. */
	readonly axes?: readonly [Vec3, Vec3, Vec3];
}

/** A sphere centred at `centre` with `radiusKm`. */
export interface ProxySphere {
	readonly kind: "sphere";
	readonly cx: number;
	readonly cy: number;
	readonly cz: number;
	readonly radiusKm: number;
}

/** A capsule: a cylinder with hemispherical end-caps, along a segment. */
export interface ProxyCapsule {
	readonly kind: "capsule";
	/** Start point of the axis segment (centre of one hemisphere). */
	readonly ax: number;
	readonly ay: number;
	readonly az: number;
	/** End point of the axis segment (centre of the other hemisphere). */
	readonly bx: number;
	readonly by: number;
	readonly bz: number;
	/** Radius of the cylinder and hemispherical caps. */
	readonly radiusKm: number;
}

export type ProxyPrimitive = ProxyBox | ProxySphere | ProxyCapsule;

/**
 * A station's collision proxy.
 *
 * All primitive lists are in kilometres. `spinning` is in the spinning
 * member's frame (rotated by the phase from `slotPhaseRad`). `static` is
 * in the station's non-rotating frame; it is non-empty only for forms
 * with a static structure. The Metropolis also has two independent wheel frames.
 */
export interface StationProxy {
	readonly wheels?: readonly WheelProxy[];
	/** Primitives in the spinning member's frame. */
	readonly spinning: readonly ProxyPrimitive[];
	/** Primitives in the static frame (the shipyard's yard or Assembly's cells). */
	readonly static: readonly ProxyPrimitive[];
	/**
	 * The thinnest primitive in the proxy, kilometres — the figure §4.1's
	 * sub-step bound reads to cap motion per sub-step.
	 */
	readonly thinnestKm: number;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** A point in the station's frame, kilometres. */
interface Point {
	readonly x: number;
	readonly y: number;
	readonly z: number;
}

/** A box by its bounds rather than its centre — what the cuts work in. */
interface Bounds {
	readonly x0: number;
	readonly x1: number;
	readonly y0: number;
	readonly y1: number;
	readonly z0: number;
	readonly z1: number;
}

function boxOf(b: Bounds): ProxyBox {
	return {
		kind: "box",
		cx: (b.x0 + b.x1) / 2,
		cy: (b.y0 + b.y1) / 2,
		cz: (b.z0 + b.z1) / 2,
		hx: (b.x1 - b.x0) / 2,
		hy: (b.y1 - b.y0) / 2,
		hz: (b.z1 - b.z0) / 2,
	};
}

/** A box symmetric about the axis in x and y. */
const axial = (hx: number, hy: number, z0: number, z1: number): Bounds => ({
	x0: -hx,
	x1: hx,
	y0: -hy,
	y1: hy,
	z0,
	z1,
});

function sphere(c: Point, radiusKm: number): ProxySphere {
	return { kind: "sphere", cx: c.x, cy: c.y, cz: c.z, radiusKm };
}

/**
 * `box` minus `hole`, as at most six boxes that cover the rest and hold no
 * point of the hole. Slices off what lies beyond the hole in x, then in y,
 * then in z; a box the hole does not reach comes back whole.
 */
function cutBox(box: Bounds, hole: Bounds): Bounds[] {
	const misses =
		box.x1 <= hole.x0 ||
		box.x0 >= hole.x1 ||
		box.y1 <= hole.y0 ||
		box.y0 >= hole.y1 ||
		box.z1 <= hole.z0 ||
		box.z0 >= hole.z1;
	if (misses) return [box];
	const out: Bounds[] = [];
	if (box.x0 < hole.x0) out.push({ ...box, x1: hole.x0 });
	if (box.x1 > hole.x1) out.push({ ...box, x0: hole.x1 });
	const mx = {
		...box,
		x0: Math.max(box.x0, hole.x0),
		x1: Math.min(box.x1, hole.x1),
	};
	if (mx.y0 < hole.y0) out.push({ ...mx, y1: hole.y0 });
	if (mx.y1 > hole.y1) out.push({ ...mx, y0: hole.y1 });
	const my = {
		...mx,
		y0: Math.max(mx.y0, hole.y0),
		y1: Math.min(mx.y1, hole.y1),
	};
	if (my.z0 < hole.z0) out.push({ ...my, z1: hole.z0 });
	if (my.z1 > hole.z1) out.push({ ...my, z0: hole.z1 });
	return out;
}

/** Every box minus every hole, as primitives. */
function cutAround(
	boxes: readonly Bounds[],
	holes: readonly Bounds[],
): ProxyBox[] {
	let pieces = [...boxes];
	for (const hole of holes) pieces = pieces.flatMap((b) => cutBox(b, hole));
	return pieces.map(boxOf);
}

/**
 * The thinnest dimension across all primitives: the smallest full extent,
 * diameter or capsule diameter in the set.
 */
function computeThinnest(primitives: readonly ProxyPrimitive[]): number {
	let min = Infinity;
	for (const p of primitives) {
		switch (p.kind) {
			case "box":
				min = Math.min(min, p.hx, p.hy, p.hz);
				break;
			case "sphere":
			case "capsule":
				min = Math.min(min, p.radiusKm);
				break;
		}
	}
	return min * 2; // thinnest full extent, not half-extent
}

function proxyOf(
	spinning: readonly ProxyPrimitive[],
	staticPrims: readonly ProxyPrimitive[] = [],
	rotors?: readonly WheelProxy[],
): StationProxy {
	return {
		spinning,
		static: staticPrims,
		...(rotors ? { wheels: rotors } : {}),
		thinnestKm: computeThinnest([
			...spinning,
			...staticPrims,
			...(rotors ?? []).flatMap((w) => w.atRest),
		]),
	};
}

// ---------------------------------------------------------------------------
// The openings, read from the interior catalogue
// ---------------------------------------------------------------------------

/**
 * What a box may not cross on a trade station or a shipyard: the bay over
 * `interiorAxialSpanKm`, and the aperture rectangle swept outward from the
 * plane without end.
 */
function bayHoles(type: StationType): Bounds[] {
	const plane = STATION_GEOMETRY[type].aperturePlaneKm;
	const interior = stationInterior(type, plane);
	const [end, mouth] = interiorAxialSpanKm(interior);
	return [
		axial(interior.halfAcrossKm, interior.halfUpKm, end, mouth),
		axial(interior.laneHalfAcrossKm, interior.laneHalfUpKm, plane, Infinity),
	];
}

/**
 * How far a pad's opening runs **below** its plane: the landing well // glossary-ignore: pad
 * (node #663, `collision.md` §2.2 — derived, and the principal's to ratify).
 *
 * **Why a pad needs one and a slot does not.** A docking ship's nose is within // glossary-ignore: pad, slot
 * check 2's 35° of the inward axis, so when its centre reaches the plane the
 * front half of its hull box is already past it. Behind a slot's plane that is // glossary-ignore: slot
 * the open bay (`interiorAxialSpanKm`). Behind a pad's it was solid — the deck // glossary-ignore: pad
 * under its hole, the Works' head house, the Salvage's core and rock all reach
 * the plane on the axis — so with stations solid the nose met the pad before // glossary-ignore: pad
 * the centre could cross, an impact owned every tick (§4.2), and no hull could
 * dock at a pad at all. The docking-computer harness measured it: every hull at // glossary-ignore: pad
 * both pad roles stopped at the deck with no crossing. // glossary-ignore: pad
 *
 * **The depth is the deepest a docking hull can reach**, read off the hulls
 * rather than written down: the half-diagonal of each hull's box plus its
 * offset from the ship's origin (`HULL_SPECS[id].envCentre`), over every hull
 * a berth of this role admits — a hull no berth admits cannot be granted, so
 * it never crosses. That bounds axial reach below the plane at any attitude;
 * lateral fit against `corridorRadiusKm` is a separate question, measured by
 * the seeded physical-fit table and its gated centred-entry rows. An entry
 * off the axis is P1's physical fit: a wing past the corridor meets the deck,
 * as a slot's rim does. // glossary-ignore: slot
 *
 * Zero for a slot role: its bay is the opening behind its plane. // glossary-ignore: slot
 */
export function padWellDepthKm(type: StationType): number {
	if (STATION_GEOMETRY[type].aperture.kind !== "pad") return 0; // glossary-ignore: pad
	const cached = wellDepthCache.get(type);
	if (cached !== undefined) return cached;
	let depth = 0;
	for (const id of admittedHulls(type)) {
		const { env, envCentre } = HULL_SPECS[id];
		const reach =
			Math.hypot(env.lengthKm, env.beamKm, env.heightKm) / 2 +
			Math.hypot(envCentre.rightKm, envCentre.upKm, envCentre.foreKm);
		depth = Math.max(depth, reach);
	}
	wellDepthCache.set(type, depth);
	return depth;
}

const wellDepthCache = new Map<StationType, number>();

/** The floor of a pad's opening: its plane less the well (`padWellDepthKm`). */ // glossary-ignore: pad
export const padOpeningFloorKm = (type: StationType): number =>
	STATION_GEOMETRY[type].aperturePlaneKm - padWellDepthKm(type);

/**
 * What a box may not cross on a refinery or an outpost: the corridor
 * cylinder, as the square prism that circumscribes it, from the landing
 * well's floor outward. A box cut to the square clears the cylinder; the
 * corners it leaves open are open space outside the corridor, and the ring a
 * form carries round the axis covers them.
 */
function corridorHole(type: StationType): Bounds {
	const g = STATION_GEOMETRY[type];
	const r = corridorRadiusKm(g.aperture);
	return axial(r, r, padOpeningFloorKm(type), Infinity);
}

// ---------------------------------------------------------------------------
// Trade A — Coriolis
// ---------------------------------------------------------------------------

/**
 * The Coriolis's half-width: the cuboctahedron's square faces stand at
 * `CUBOCTAHEDRON_FACE × circumradius`, and its twelve vertices at
 * `(±face, ±face, 0)` and their permutations — 0.570 km out against a 0.62 km
 * reach.
 */
const CORIOLIS_FACE_KM = 0.403;

/**
 * A cuboctahedron is `max(|x|, |y|, |z|) ≤ f` and `|x| + |y| + |z| ≤ 2f`, so
 * it is covered by a jack — three boxes, each full length on one axis and
 * `JACK_HALF` on the other two — plus a small sphere at each of its twelve
 * vertices, which are the only points two coordinates past the jack reach.
 * `JACK_HALF` is the widest a box's corner allows inside the 0.62 km reach.
 *
 * A fourth, longer arm carries the dishes and strobes standing off the ±x
 * faces, and a shallow box in front of the +Z face carries the docking collar
 * and the face's windows. Every box is cut round the bay and the prism.
 */
function tradeCoriolisProxy(): StationProxy {
	const f = CORIOLIS_FACE_KM;
	const JACK_HALF = 0.333;
	const ARM_HALF = 0.25;
	const ARM_REACH = 0.5;
	const COLLAR_FRONT = 0.46;
	const COLLAR_HALF = 0.25;

	const solid: Bounds[] = [
		axial(f, JACK_HALF, -JACK_HALF, JACK_HALF),
		axial(JACK_HALF, f, -JACK_HALF, JACK_HALF),
		axial(JACK_HALF, JACK_HALF, -f, f),
		axial(ARM_REACH, ARM_HALF, -ARM_HALF, ARM_HALF),
		axial(COLLAR_HALF, COLLAR_HALF, f, COLLAR_FRONT),
		// Authored roof machinery and masts: the flight asset reaches 520.5 m
		// on +Y, outside the original jack. This arm turns with the hull.
		{ x0: -0.245, x1: 0.245, y0: f, y1: 0.523, z0: -0.065, z1: 0.065 },
	];

	const plant: ProxyBox[] = [];
	for (const x of [-1, 1])
		for (const y of [-1, 1]) {
			for (const z of [-1, 1]) {
				const frame = {
					kind: "box",
					cx: x * 0.342,
					cy: y * 0.356,
					cz: z * 0.14,
					hx: 0.017,
					hy: 0.033,
					hz: 0.017,
				} as const;
				plant.push(frame, {
					...frame,
					cx: x * 0.14,
					cz: z * 0.342,
					hx: frame.hz,
					hz: frame.hx,
				});
			}
		}
	const VERTEX_RADIUS = 0.05;
	const vertices: Point[] = [];
	for (const a of [-f, f])
		for (const b of [-f, f])
			vertices.push(
				{ x: a, y: b, z: 0 },
				{ x: a, y: 0, z: b },
				{ x: 0, y: a, z: b },
			);

	return proxyOf([
		...cutAround(solid, bayHoles("trade")),
		...plant,
		...vertices.map((v) => sphere(v, VERTEX_RADIUS)),
	]);
}

// ---------------------------------------------------------------------------
// Trade D — Assembly: the hub spins; the solved cell structure does not.
// ---------------------------------------------------------------------------

function tradeAssemblyProxy(assemblySeed: number): StationProxy {
	const cells = assemblyInstances(modularPlacements(assemblySeed).placements);
	const statics: ProxyBox[] = [];
	for (const p of cells) {
		if (p.block === "HUB") continue;
		const c = Math.cos(p.turn),
			s = Math.sin(p.turn);
		const rotate = (v: Vec3) => v3(c * v.x - s * v.y, s * v.x + c * v.y, v.z);
		for (const b of assemblyProxyBoxes(p.block))
			statics.push({
				...b,
				cx: p.dx * ASSEMBLY_CELL_KM + c * b.cx - s * b.cy,
				cy: p.dy * ASSEMBLY_CELL_KM + s * b.cx + c * b.cy,
				axes: b.axes?.map(rotate) as [Vec3, Vec3, Vec3],
			});
	}
	const bay = stationInterior("trade", STATION_GEOMETRY.trade.aperturePlaneKm);
	const swept = Math.hypot(bay.halfAcrossKm, bay.halfUpKm);
	const opening = axial(swept, swept, bay.endAxialKm, Infinity);
	return proxyOf(
		[
			...outsideTheBay(assemblyProxyBoxes("HUB"), "trade"),
			...bayWalls("trade", 0, false),
		],
		statics.flatMap((b) => cutAssemblyBay(b, opening)),
	);
}

function cutAssemblyBay(b: ProxyBox, hole: Bounds): ProxyBox[] {
	const axes = b.axes!;
	const half = [b.hx, b.hy, b.hz];
	const extent = ["x", "y", "z"].map((k) =>
		axes.reduce((sum, a, i) => sum + Math.abs(a[k as keyof Vec3]) * half[i], 0),
	);
	const bounds = {
		x0: b.cx - extent[0],
		x1: b.cx + extent[0],
		y0: b.cy - extent[1],
		y1: b.cy + extent[1],
		z0: b.cz - extent[2],
		z1: b.cz + extent[2],
	};
	if (
		bounds.x1 <= hole.x0 ||
		bounds.x0 >= hole.x1 ||
		bounds.y1 <= hole.y0 ||
		bounds.y0 >= hole.y1 ||
		bounds.z1 <= hole.z0 ||
		bounds.z0 >= hole.z1
	)
		return [b];
	if (
		bounds.x0 >= hole.x0 &&
		bounds.x1 <= hole.x1 &&
		bounds.y0 >= hole.y0 &&
		bounds.y1 <= hole.y1 &&
		bounds.z0 >= hole.z0 &&
		bounds.z1 <= hole.z1
	)
		return [];
	const index = half.indexOf(Math.max(...half));
	if (half[index] <= 0.001) return [];
	const axis = axes[index];
	const offset = half[index] / 2;
	const childHalf = [...half];
	childHalf[index] = offset;
	return [-1, 1].flatMap((sign) =>
		cutAssemblyBay(
			{
				...b,
				cx: b.cx + axis.x * offset * sign,
				cy: b.cy + axis.y * offset * sign,
				cz: b.cz + axis.z * offset * sign,
				hx: childHalf[0],
				hy: childHalf[1],
				hz: childHalf[2],
			},
			hole,
		),
	);
}

const assemblyBoxes = new Map<AssemblyBlock, ProxyBox[]>();
export function assemblyProxyBoxes(block: AssemblyBlock): ProxyBox[] {
	let boxes = assemblyBoxes.get(block);
	if (!boxes) {
		boxes = unpack(ASSEMBLY_PROXIES[block]);
		assemblyBoxes.set(block, boxes);
	}
	return boxes;
}

// ---------------------------------------------------------------------------
// Shipyards A–C — the authored yards (node #818)
// ---------------------------------------------------------------------------

/**
 * Gantry Works, Foundry Hangar and Crescent Slipway, as the game loads them. // glossary-ignore: Hangar
 *
 * **The sim always collides with the authored yard, whatever is drawn**
 * (principal, 2026-10-12): a station whose model is still loading, or failed
 * to, draws its procedural stand-in and is solid as the yard it stands in
 * for, so no player's world depends on a download. **And at most 10 m of
 * empty space may collide** (principal, 2026-10-12: 5 m, relaxed to 10 m the
 * same day), so the drum and the yard are oriented boxes fitted to the model's
 * own parts (`src/shipyard-proxies.ts`, generated): no point of a box's faces
 * stands more than 10 m off what is drawn (`tests/shipyard-flight.test.ts`).
 *
 * **Spinning.** The drum's hull, and the sim's bay walled in it: thin walls
 * outside the bay's sides and end, and the mouth wall in front of the plane
 * with the lane cut through it, where the hub face's plates stand. Nothing
 * stands in the bay or the lane.
 *
 * **Static.** The yard, its bearing and the enclosed spine.
 */
const BAY_WALL_KM = 0.005;
const MOUTH_WALL_KM = 0.002;
function bayWalls(
	type: StationType = "shipyard",
	recessKm = 0,
	closeMouth = true,
): ProxyBox[] {
	const plane = STATION_GEOMETRY[type].aperturePlaneKm;
	const bay = stationInterior(type, plane);
	const [end, planeMouth] = interiorAxialSpanKm(bay);
	const mouth = planeMouth - recessKm;
	const hx = bay.halfAcrossKm;
	const hy = bay.halfUpKm;
	const w = BAY_WALL_KM;
	const shell = cutAround(
		[axial(hx + w, hy + w, end - w, mouth)],
		[axial(hx, hy, end, mouth)],
	);
	const mouthWall = cutAround(
		[axial(hx + w, hy + w, mouth, mouth + MOUTH_WALL_KM)],
		[axial(bay.laneHalfAcrossKm, bay.laneHalfUpKm, mouth, Infinity)],
	);
	return closeMouth ? [...shell, ...mouthWall] : shell;
}

function unpack(
	packed: string,
	pack: typeof SHIPYARD_PROXY_PACK = SHIPYARD_PROXY_PACK,
): ProxyBox[] {
	const bytes = Uint8Array.from(atob(packed), (ch) => ch.charCodeAt(0));
	const n = new Int16Array(bytes.buffer);
	const { centreM, halfM, rot } = pack;
	const boxes: ProxyBox[] = [];
	for (let i = 0; i < n.length; i += 10) {
		const [qx, qy, qz, qw] = [n[i + 6], n[i + 7], n[i + 8], n[i + 9]].map(
			(v) => v / rot,
		);
		const norm = Math.hypot(qx, qy, qz, qw);
		const [x, y, z, w] = [qx / norm, qy / norm, qz / norm, qw / norm];
		// The quaternion's rotation matrix, column by column: the box's axes.
		const axes: [Vec3, Vec3, Vec3] = [
			v3(1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y)),
			v3(2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x)),
			v3(2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y)),
		];
		boxes.push({
			kind: "box",
			cx: (n[i] * centreM) / 1000,
			cy: (n[i + 1] * centreM) / 1000,
			cz: (n[i + 2] * centreM) / 1000,
			hx: (n[i + 3] * halfM) / 1000,
			hy: (n[i + 4] * halfM) / 1000,
			hz: (n[i + 5] * halfM) / 1000,
			axes,
		});
	}
	return boxes;
}

/**
 * The drum's boxes, with the axis-aligned ones cut exactly round the sim's bay
 * and lane, as every bay role's drum is. A plate on the hub face is fitted
 * with a minimum thickness either side of it, so its box reaches a little way
 * through the plane into the bay; the cut takes that off.
 */
function outsideTheBay(
	boxes: ProxyBox[],
	type: StationType = "shipyard",
): ProxyBox[] {
	const holes = bayHoles(type);
	return boxes.flatMap((b) => {
		const bounds = alignedBounds(b);
		return bounds ? cutAround([bounds], holes) : [b];
	});
}
/** A box whose axes are the frame's, in some order, as bounds; else null. */
function alignedBounds(b: ProxyBox): Bounds | null {
	const extent = [b.hx, b.hy, b.hz];
	if (b.axes) {
		const halves = [b.hx, b.hy, b.hz];
		for (let i = 0; i < 3; i++) {
			const a: Vec3 = b.axes[i];
			const c: number[] = [Math.abs(a.x), Math.abs(a.y), Math.abs(a.z)];
			const k = c.indexOf(Math.max(...c));
			if (c[k] < 0.9999) return null;
			extent[k] = halves[i];
		}
	}
	return {
		x0: b.cx - extent[0],
		x1: b.cx + extent[0],
		y0: b.cy - extent[1],
		y1: b.cy + extent[1],
		z0: b.cz - extent[2],
		z1: b.cz + extent[2],
	};
}

const authoredShipyards = new Map<string, StationProxy>();
const authoredTrades = new Map<string, StationProxy>();
function authoredTradeProxy(form: keyof typeof TRADE_PROXIES): StationProxy {
	let proxy = authoredTrades.get(form);
	if (!proxy) {
		proxy = proxyOf([
			...outsideTheBay(tradeProxyBoxes(form), "trade"),
			...bayWalls("trade", TRADE_MOUTH_RECESS_KM, false),
		]);
		authoredTrades.set(form, proxy);
	}
	return proxy;
}

/** Written authored trade hull boxes before cutting the sim-owned bay. */
export function tradeProxyBoxes(form: keyof typeof TRADE_PROXIES): ProxyBox[] {
	return unpack(TRADE_PROXIES[form].hull);
}

function gantryBoxes(): ProxyBox[] {
	const originZ =
		STATION_GEOMETRY.shipyard.aperturePlaneKm - GANTRY_APERTURE_M / 1000;
	return gantryCollisionMembers().map(
		({ at: [x, y, z], size: [dx, dy, dz], angle }) => {
			const c = Math.cos(angle),
				s = Math.sin(angle);
			return {
				kind: "box",
				cx: x / 1000,
				cy: y / 1000,
				cz: z / 1000 + originZ,
				hx: dx / 2000,
				hy: dy / 2000,
				hz: dz / 2000,
				axes: angle
					? [
							{ x: 1, y: 0, z: 0 },
							{ x: 0, y: c, z: s },
							{ x: 0, y: -s, z: c },
						]
					: undefined,
			};
		},
	);
}

function yardStructureBoxes(form: YardStructureForm): ProxyBox[] {
	return yardStructureMembers(form).map((member) => {
		const pose = yardMemberPose(member);
		const c = scale(yardStructurePoint(form, pose.centre), 0.001);
		return {
			kind: "box",
			cx: c.x,
			cy: c.y,
			cz: c.z,
			hx: member.width / 2000,
			hy: pose.length / 2000,
			hz: member.width / 2000,
			axes: pose.axes.map((a) => yardStructureDirection(form, a)) as [
				Vec3,
				Vec3,
				Vec3,
			],
		};
	});
}

function authoredShipyardProxy(
	form: keyof typeof SHIPYARD_PROXIES,
): StationProxy {
	let proxy = authoredShipyards.get(form);
	if (!proxy) {
		const { drum, yard } = shipyardProxyBoxes(form);
		proxy = proxyOf([...outsideTheBay(drum), ...bayWalls()], yard);
		authoredShipyards.set(form, proxy);
	}
	return proxy;
}

/** A shipyard's written boxes as decoded, before the bay is cut from them. */
export function shipyardProxyBoxes(form: keyof typeof SHIPYARD_PROXIES): {
	drum: ProxyBox[];
	yard: ProxyBox[];
} {
	const { drum, yard } = SHIPYARD_PROXIES[form];
	const fixed = unpack(yard);
	if (form === "a") fixed.push(...gantryBoxes());
	else fixed.push(...yardStructureBoxes(form));
	return { drum: unpack(drum), yard: fixed };
}

// ---------------------------------------------------------------------------
// The authored refineries (node #819)
// ---------------------------------------------------------------------------

/**
 * Warren, Collar, Spar and Works, as the game loads them (node #819).
 *
 * **The sim collides with the authored refinery, whatever is drawn**, as with
 * the shipyards (#818): a station whose model is still loading, or failed to,
 * draws its procedural stand-in and is solid as the refinery it stands in
 * for. Its plant and pad housing keep the shipyards' rule (at most 10 m of
 * empty space collides), fitted to the model's own parts; its rock is filled
 * with 20 m voxels and held within 20 m (principal, 2026-10-13), since a
 * faceted rock fitted part by part took one box a facet
 * (`src/refinery-proxies.ts`, generated; `tests/refinery-flight.test.ts`).
 *
 * **The deck is the sim's**, as a shipyard's bay walls are: the deck the game
 * draws (`stationInterior`), up to the procedural forms' figure above the
 * plane so its berths are solid (`collision.md` §9 obligation 8), cut round
 * the corridor and the landing well. The outpost Salvage's too (node #1031).
 */
const PAD_BERTHS_KM = 0.03;
function padDeck(type: "refinery" | "outpost"): ProxyBox[] {
	const plane = STATION_GEOMETRY[type].aperturePlaneKm;
	const pad = stationInterior(type, plane);
	const depth = pad.stagingAxialKm - pad.mouthAxialKm;
	return cutAround(
		[
			axial(
				pad.halfAcrossKm,
				pad.halfUpKm,
				plane - depth,
				plane + PAD_BERTHS_KM,
			),
		],
		[corridorHole(type)],
	);
}

/**
 * The two vent banks the game stands on an authored refinery's pad frame
 * (`buildRefineryPadCues`, principal 2026-10-13): their nozzles reach 64 m in
 * front of the frame, past the proxy's vertex slack, so they are solid. One
 * box a bank, from `buildVentBank`'s own proportions: the manifold runs
 * −0.34 to 0.38 of its length, is 0.17 of it across, and its nozzles lean
 * 0.35 rad up from the axis for 0.34 of it.
 */
function padVentBanks(): ProxyBox[] {
	const L = PAD_VENT_BANK_KM;
	const across = L * 0.17;
	const { innerKm, outerKm, frontKm } = REFINERY_PAD_FRAME;
	const y = (innerKm + outerKm) / 2;
	const z0 = frontKm + PAD_CUE_PROUD_KM;
	const reach = L * 0.34;
	return PAD_VENT_BANK_X_KM.map((x) =>
		boxOf({
			x0: x - L * 0.34,
			x1: x + L * 0.38,
			y0: y - across * 0.43,
			y1: y + across * 0.64 + reach * Math.sin(0.35),
			z0,
			z1: z0 + across * 1.2 + reach * Math.cos(0.35),
		}),
	);
}

const authoredRefineries = new Map<string, StationProxy>();
function authoredRefineryProxy(
	form: keyof typeof REFINERY_PROXIES,
): StationProxy {
	let proxy = authoredRefineries.get(form);
	if (!proxy) {
		const { rock, plant } = refineryProxyBoxes(form);
		// A refinery does not turn; its primitives are listed as the procedural
		// forms list theirs.
		proxy = proxyOf([
			...rock,
			...plant,
			...padDeck("refinery"),
			...padVentBanks(),
		]);
		authoredRefineries.set(form, proxy);
	}
	return proxy;
}

/** A refinery's written boxes as decoded, rock and plant apart. */
export function refineryProxyBoxes(form: keyof typeof REFINERY_PROXIES): {
	rock: ProxyBox[];
	plant: ProxyBox[];
} {
	const { rock, plant } = REFINERY_PROXIES[form];
	return {
		rock: unpack(rock, REFINERY_PROXY_PACK),
		plant: [
			...unpack(plant, REFINERY_PROXY_PACK),
			...refineryStructureMembers(form).map((member): ProxyBox => {
				const pose = refineryMemberPose(member);
				return {
					kind: "box",
					cx: pose.centre.x / 1000,
					cy: pose.centre.y / 1000,
					cz: pose.centre.z / 1000,
					hx: member.width / 2000,
					hy: pose.length / 2000,
					hz: member.width / 2000,
					axes: pose.axes,
				};
			}),
		],
	};
}

// ---------------------------------------------------------------------------
// The authored outposts (nodes #1031, #1032)
// ---------------------------------------------------------------------------

/**
 * An authored outpost, as the game loads it: the Salvage (node #1031), and the
 * Derrick, Buoy, Rig and Cluster, which have proxies though no pool holds them
 * yet (node #1032). **The sim collides with the authored outpost, whatever is
 * drawn**, as with the refineries (#819): while
 * its model is loading, or if it failed to, the procedural stand-in is drawn
 * and is solid as the Salvage it stands in for. Its hull keeps the shipyards'
 * rule (at most 10 m of empty space collides), fitted to the model's own parts
 * (`src/outpost-proxies.ts`, generated; `tests/outpost-flight.test.ts`); its
 * deck is the sim's (`padDeck`).
 */
const authoredOutposts = new Map<string, StationProxy>();
function authoredOutpostProxy(
	form: keyof typeof OUTPOST_PROXIES,
): StationProxy {
	let proxy = authoredOutposts.get(form);
	if (!proxy) {
		proxy = proxyOf([...outpostProxyBoxes(form), ...padDeck("outpost")]);
		authoredOutposts.set(form, proxy);
	}
	return proxy;
}

/** An outpost's written hull boxes as decoded. */
export function outpostProxyBoxes(
	form: keyof typeof OUTPOST_PROXIES,
): ProxyBox[] {
	return unpack(OUTPOST_PROXIES[form].hull, OUTPOST_PROXY_PACK);
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Build a station's collision proxy for a given form and seed.
 *
 * Returns `null` for a form that has no proxy. Only the forms in play
 * (`formsInPlay`: each role's pool, and the outpost's one form) have one,
 * because only they can be drawn by a running game (§2.2), and the test rows
 * measure only them — an alternate's proxy would be a claim nothing checks.
 * The exception is the four outposts built ahead of any pool (node #1032),
 * which `tests/helpers/forms-in-play.ts` lists beside the forms in play. A
 * form in play must never return `null`: the test asserts it for every member
 * of every pool, which is how pooling a form without building its proxy goes
 * red (node #717).
 */
export function stationProxy(
	type: StationType,
	form: StationFormId,
	_berthSeed: number,
	assemblySeed: number,
): StationProxy | null {
	switch (type) {
		case "trade":
			switch (form) {
				case "a":
					return tradeCoriolisProxy();
				case "b":
				case "c":
				case "e":
					return authoredTradeProxy(form);
				case "d":
					return tradeAssemblyProxy(assemblySeed);
				case "f":
					return metropolisProxy(assemblySeed);
				default:
					return null;
			}
		case "shipyard":
			switch (form) {
				case "a":
				case "b":
				case "c":
					return authoredShipyardProxy(form);
				default:
					return null;
			}
		case "refinery":
			switch (form) {
				case "a":
				case "b":
				case "c":
				case "d":
					return authoredRefineryProxy(form);
				default:
					return null;
			}
		case "outpost":
			switch (form) {
				case "a":
				case "b":
				case "c":
				case "d":
				case "e":
					return authoredOutpostProxy(form);
				default:
					return null;
			}
		default: {
			// Exhaustive at compile time: a station type added later is a type
			// error here, and at runtime it has no proxy.
			const unhandled: never = type;
			void unhandled;
			return null;
		}
	}
}

/**
 * The furthest extent of any primitive in the proxy, in kilometres from the
 * origin. Used by the budget test to check no primitive lies outside
 * `reachKm`, and by the avoidance every step for every station near the ship
 * — so read once per proxy: an authored shipyard's is thousands of boxes
 * (node #818), and measuring it each step made a refinery duel four times
 * slower.
 */
export function proxyReachKm(proxy: StationProxy): number {
	let reach = reachCache.get(proxy);
	if (reach === undefined) {
		reach = measureReachKm(proxy);
		reachCache.set(proxy, reach);
	}
	return reach;
}
const reachCache = new WeakMap<StationProxy, number>();

function measureReachKm(proxy: StationProxy): number {
	let max = 0;
	for (const wheel of proxy.wheels ?? []) max = Math.max(max, wheel.reachKm);
	for (const p of [...proxy.spinning, ...proxy.static]) {
		switch (p.kind) {
			case "box": {
				if (p.axes) {
					// The farthest of its eight corners.
					const [a, b, c] = p.axes;
					for (const i of [-1, 1])
						for (const j of [-1, 1])
							for (const k of [-1, 1])
								max = Math.max(
									max,
									Math.hypot(
										p.cx + i * p.hx * a.x + j * p.hy * b.x + k * p.hz * c.x,
										p.cy + i * p.hx * a.y + j * p.hy * b.y + k * p.hz * c.y,
										p.cz + i * p.hx * a.z + j * p.hy * b.z + k * p.hz * c.z,
									),
								);
					break;
				}
				// The box corner farthest from the origin
				const dx = Math.abs(p.cx) + p.hx;
				const dy = Math.abs(p.cy) + p.hy;
				const dz = Math.abs(p.cz) + p.hz;
				max = Math.max(max, Math.sqrt(dx * dx + dy * dy + dz * dz));
				break;
			}
			case "sphere":
				max = Math.max(
					max,
					Math.sqrt(p.cx * p.cx + p.cy * p.cy + p.cz * p.cz) + p.radiusKm,
				);
				break;
			case "capsule": {
				const da =
					Math.sqrt(p.ax * p.ax + p.ay * p.ay + p.az * p.az) + p.radiusKm;
				const db =
					Math.sqrt(p.bx * p.bx + p.by * p.by + p.bz * p.bz) + p.radiusKm;
				max = Math.max(max, da, db);
				break;
			}
		}
	}
	return max;
}

/**
 * How far outside a drawn vertex may stand from the proxy, kilometres — the
 * budget's slack (`collision.md` §9.1.11's "declared tolerance").
 *
 * Not float rounding: float32 at a kilometre is about a tenth of a metre. It is
 * what lets a lamp, a greeble or a bay wall sit on or just past a primitive's
 * face without a primitive of its own, and the figure a drawn part is held to:
 * anything further outside the proxy than this is a red row. The proxy is a
 * budget, not a shrinkwrap; §11 joint 5 says what the headless rows cannot
 * see — only flying it shows an invisible wall.
 */
export const PROXY_VERTEX_TOLERANCE_KM = 0.06;

/**
 * Signed distance from a point (in the primitive's frame, km) to one
 * primitive: positive outside, negative inside by the depth to its surface.
 * A box's is the true distance, so a point past two faces at once is further
 * away than either overshoot alone.
 */
export function proxyDistanceKm(
	p: ProxyPrimitive,
	x: number,
	y: number,
	z: number,
): number {
	switch (p.kind) {
		case "box": {
			let [ux, uy, uz] = [x - p.cx, y - p.cy, z - p.cz];
			if (p.axes) {
				const [a, b, c] = p.axes;
				[ux, uy, uz] = [
					ux * a.x + uy * a.y + uz * a.z,
					ux * b.x + uy * b.y + uz * b.z,
					ux * c.x + uy * c.y + uz * c.z,
				];
			}
			const dx = Math.abs(ux) - p.hx;
			const dy = Math.abs(uy) - p.hy;
			const dz = Math.abs(uz) - p.hz;
			return (
				Math.hypot(Math.max(dx, 0), Math.max(dy, 0), Math.max(dz, 0)) +
				Math.min(Math.max(dx, dy, dz), 0)
			);
		}
		case "sphere":
			return Math.hypot(x - p.cx, y - p.cy, z - p.cz) - p.radiusKm;
		case "capsule": {
			// Distance from the point to the segment (a, b), less the radius
			const abx = p.bx - p.ax;
			const aby = p.by - p.ay;
			const abz = p.bz - p.az;
			const apx = x - p.ax;
			const apy = y - p.ay;
			const apz = z - p.az;
			const ab2 = abx * abx + aby * aby + abz * abz;
			const t =
				ab2 > 0
					? Math.max(0, Math.min(1, (apx * abx + apy * aby + apz * abz) / ab2))
					: 0;
			return (
				Math.hypot(apx - t * abx, apy - t * aby, apz - t * abz) - p.radiusKm
			);
		}
	}
}

/**
 * Test whether a point (in the proxy's frame, in km) lies inside any
 * primitive of the proxy, within a tolerance. A negative tolerance asks
 * whether the point is strictly inside by at least that much.
 */
export function proxyContains(
	primitives: readonly ProxyPrimitive[],
	x: number,
	y: number,
	z: number,
	toleranceKm: number,
): boolean {
	if (primitives.length <= INDEXED_ABOVE)
		return primitives.some((p) => proxyDistanceKm(p, x, y, z) <= toleranceKm);
	// The authored shipyards' thousands of boxes (node #818): only the ones
	// whose bounds come within the tolerance can hold the point.
	const grid = indexOf(primitives);
	const reach = Math.max(toleranceKm, 0);
	let found = false;
	queryBoxGrid(
		grid,
		x - reach,
		y - reach,
		z - reach,
		x + reach,
		y + reach,
		z + reach,
		(n) => {
			found = proxyDistanceKm(primitives[n], x, y, z) <= toleranceKm;
			return found;
		},
	);
	return found;
}

/**
 * The least `proxyDistanceKm` from a point to any primitive of a list:
 * negative inside. Exact; a long list (node #818) is searched through its
 * grid, in a radius that doubles until a primitive is within it.
 */
export function proxyListDistanceKm(
	primitives: readonly ProxyPrimitive[],
	x: number,
	y: number,
	z: number,
): number {
	let best = Number.POSITIVE_INFINITY;
	if (primitives.length <= INDEXED_ABOVE) {
		for (const p of primitives)
			best = Math.min(best, proxyDistanceKm(p, x, y, z));
		return best;
	}
	const grid = indexOf(primitives);
	for (let r = INDEX_CELL_KM; ; r *= 2) {
		queryBoxGrid(grid, x - r, y - r, z - r, x + r, y + r, z + r, (n) => {
			best = Math.min(best, proxyDistanceKm(primitives[n], x, y, z));
		});
		// Every primitive with a surface point within `r` has its bounds
		// touching the box just searched.
		if (best <= r) return best;
		if (r > 64) break;
	}
	for (const p of primitives)
		best = Math.min(best, proxyDistanceKm(p, x, y, z));
	return best;
}

const indexes = new WeakMap<readonly ProxyPrimitive[], BoxGrid>();
function indexOf(primitives: readonly ProxyPrimitive[]): BoxGrid {
	let grid = indexes.get(primitives);
	if (!grid) {
		grid = buildBoxGrid(primitives.map(boundOf), INDEX_CELL_KM);
		indexes.set(primitives, grid);
	}
	return grid;
}
function boundOf(p: ProxyPrimitive): GridBounds {
	switch (p.kind) {
		case "box":
			return boundsOfBox(p.cx, p.cy, p.cz, p.axes, p.hx, p.hy, p.hz);
		case "sphere":
			return boundsOfSegment(p.cx, p.cy, p.cz, p.cx, p.cy, p.cz, p.radiusKm);
		case "capsule":
			return boundsOfSegment(p.ax, p.ay, p.az, p.bx, p.by, p.bz, p.radiusKm);
	}
}

// ---------------------------------------------------------------------------
// The proxy in the world (node #663)
// ---------------------------------------------------------------------------

/**
 * The proxy of the form a running game draws for this station: the form its
 * system picked for it (`Station.formId`, node #717), at the station's own
 * seeds. Memoised on the form and the seeds — the refinery's runs the
 * placement solve, and the sim asks every step a station is within reach — so
 * a jump to another system reads new keys rather than stale proxies, and
 * nothing has to be cleared. **The form is in the key**: two stations of one
 * type at one pair of seeds in two forms are two solids, and a key without it
 * would hand the second the first's.
 *
 * Throws on a form with no proxy: the budget row already refuses one in any
 * pool, and a station that silently collided as nothing would be the invisible
 * hole that row exists to prevent.
 */
export function stationProxyOf(station: StationPlan): StationProxy {
	const key = `${station.meridian ?? 0}/${station.type}/${station.formId}:${station.berthSeed}:${station.assemblySeed}`;
	const cached = placedCache.get(key);
	if (cached) return cached;
	const proxy = station.meridian
		? proxyOf([], meridianSolids(station.meridian))
		: stationProxy(
				station.type,
				station.formId,
				station.berthSeed,
				station.assemblySeed,
			);
	if (!proxy)
		throw new Error(`${station.type} form ${station.formId} has no proxy`);
	// A handful of stations per system; a long session of jumps is bounded by
	// dropping the lot rather than tracking recency.
	if (placedCache.size >= PLACED_CACHE_LIMIT) placedCache.clear();
	placedCache.set(key, proxy);
	return proxy;
}

const PLACED_CACHE_LIMIT = 64;
const placedCache = new Map<string, StationProxy>();

/**
 * Build and measure each station's proxy, one station per step, yielding its
 * reach, so the first flight step in their system finds both memoised
 * (https://github.com/jcfischer/seelite/issues/1663).
 */
export function* warmStationProxies(
	stations: readonly StationPlan[],
): Generator<number, void> {
	for (const station of stations) yield proxyReachKm(stationProxyOf(station));
}

/** One proxy primitive as the collision resolver's (`collision.ts`). */
export function resolverPrimitive(p: ProxyPrimitive): Primitive {
	switch (p.kind) {
		case "box":
			return {
				kind: "box",
				centre: v3(p.cx, p.cy, p.cz),
				axes: p.axes ?? [v3(1, 0, 0), v3(0, 1, 0), v3(0, 0, 1)],
				half: [p.hx, p.hy, p.hz],
			};
		case "sphere":
			return {
				kind: "sphere",
				centre: v3(p.cx, p.cy, p.cz),
				radiusKm: p.radiusKm,
			};
		case "capsule":
			return {
				kind: "capsule",
				a: v3(p.ax, p.ay, p.az),
				b: v3(p.bx, p.by, p.bz),
				radiusKm: p.radiusKm,
			};
	}
}

/**
 * The proxy's two frames as resolver primitives. `static` is empty except on
 * the shipyard and trade Assembly; a station that does not spin has one frame, and both lists
 * are posed on it.
 */
export function proxySolids(proxy: StationProxy): {
	spinning: Primitive[];
	static: Primitive[];
} {
	const cached = solidCache.get(proxy);
	if (cached) return cached;
	const out = {
		spinning: proxy.spinning.map(resolverPrimitive),
		static: proxy.static.map(resolverPrimitive),
	};
	solidCache.set(proxy, out);
	return out;
}

const solidCache = new WeakMap<
	StationProxy,
	{ spinning: Primitive[]; static: Primitive[] }
>();

/**
 * Where the proxy's two frames stand in the world, for one aperture frame and
 * the station's centre: **the one posing** the sim, the docking harness and
 * the rows all read (node #663).
 *
 * The proxy's local `z` is the aperture axis, out of the station, and its
 * `x` and `y` are `slotBasis`'s `across` and `up` — the contract the
 * renderer aims a station by (`main.ts`: local X on the phase-zero
 * `across`, local Y on its `up`, `spinner.rotation.z = phaseRad`). So the
 * spinning frame is the basis **at the frame's phase**, and the static frame —
 * the shipyard's keel, which does not turn — is the basis at phase zero.
 * `slotBasis` re-orthogonalises the reference, so `(across, up, axis)` is
 * right-handed by construction (`across × up = axis`).
 */
export function proxyPoses(
	frame: ApertureFrame,
	origin: Vec3,
): { spinning: Pose; static: Pose } {
	const pose = (f: ApertureFrame): Pose => {
		const { across, up } = slotBasis(f);
		return { origin, x: across, y: up, z: cross(across, up) };
	};
	return { spinning: pose(frame), static: pose(frameAtPhase(frame, 0)) };
}

/** One end of a station's step: its aperture frame, centre and velocity. */
export interface StationEnd {
	gameTime: number;
	frame: ApertureFrame;
	origin: Vec3;
	vel: Vec3;
}

/**
 * A station's proxy across one step, as the solids `sweepShip` meets: the
 * spinning member, any fixed structure and independent wheels. The first two carry the
 * station's centre and velocity at the step's two ends, and their axes from
 * `proxyPoses`, so the spinning one turns through the step's phase change and
 * a point on it moves at `ω × r` (`collision.md` §3, §4.1).
 */
export function stationMotions(
	proxy: StationProxy,
	start: StationEnd,
	end: StationEnd,
): SolidMotion[] {
	const solids = proxySolids(proxy);
	const from = proxyPoses(start.frame, start.origin);
	const to = proxyPoses(end.frame, end.origin);
	const motions: SolidMotion[] = [
		{
			primitives: solids.spinning,
			start: from.spinning,
			end: to.spinning,
			velStart: start.vel,
			velEnd: end.vel,
		},
	];
	if (solids.static.length > 0)
		motions.push({
			primitives: solids.static,
			start: from.static,
			end: to.static,
			velStart: start.vel,
			velEnd: end.vel,
		});
	for (const wheel of proxy.wheels ?? []) {
		motions.push({
			primitives: wheel.solids,
			start: wheelPose(wheel, from.static, start.gameTime),
			end: wheelPose(wheel, to.static, end.gameTime),
			velStart: start.vel,
			velEnd: end.vel,
		});
	}
	return motions;
}

/** The ships staged at a station across one step, on its static frame. A ship
 *  that starts a step overlapping one leaves all of it untested (node #1712). */
export function stagedMotion(
	primitives: readonly Primitive[],
	start: StationEnd,
	end: StationEnd,
): SolidMotion {
	return {
		primitives,
		start: proxyPoses(start.frame, start.origin).static,
		end: proxyPoses(end.frame, end.origin).static,
		velStart: start.vel,
		velEnd: end.vel,
		ghostsWhole: true,
	};
}

interface WheelProxy {
	name: string;
	x: number;
	z: number;
	rate: number;
	atRest: ProxyBox[];
	solids: Primitive[];
	reachKm: number;
}

function wheelPose(w: WheelProxy, base: Pose, time: number): Pose {
	const origin = add(base.origin, add(scale(base.x, w.x), scale(base.z, w.z)));
	const y = rotateAbout(base.y, base.x, w.rate * time);
	return { origin, x: base.x, y, z: cross(base.x, y) };
}

function wheelProxy({
	x,
	radius,
	rate,
	side,
}: (typeof wheels)[number]): WheelProxy {
	const sign = Math.sign(x);
	const z = WHEEL_Z_M + SPINE_OFFSET_M;
	const atRest: ProxyBox[] = [];
	let reachKm = 0;
	function sector(
		angle: number,
		inner: number,
		outer: number,
		halfWidth: number,
		[back, front]: [number, number],
	) {
		const c = Math.cos(angle),
			s = Math.sin(angle),
			mid = (inner + outer) / 2;
		const axial = x + (sign * (back + front)) / 2;
		const halfDepth = (front - back) / 2;
		atRest.push({
			kind: "box",
			cx: axial / 1000,
			cy: (c * mid) / 1000,
			cz: (z + s * mid) / 1000,
			hx: halfDepth / 1000,
			hy: (outer - inner) / 2000,
			hz: halfWidth / 1000,
			axes: [v3(1, 0, 0), v3(0, c, s), v3(0, -s, c)],
		});
		reachKm = Math.max(
			reachKm,
			Math.hypot(
				Math.abs(axial) + halfDepth,
				Math.abs(z) + Math.hypot(outer, halfWidth),
			) / 1000,
		);
	}
	for (let i = 0; i < 48; i++) {
		const a = (i * Math.PI) / 24;
		sector(
			a,
			radius - 206,
			radius + 10,
			(radius + 10) * Math.tan(Math.PI / 48),
			[-204, 204],
		);
		if (i % 4 === 0) {
			sector(a, radius - 153, radius - 31, 46, [204, 270]);
			sector(a, 0, 250, 250 * Math.tan(Math.PI / 12), [-132, 185]);
		}
		if (i % 6 === 0) sector(a, 210, radius - 185, 48, [-35, 43]);
	}
	const solids = atRest.map((p) =>
		resolverPrimitive({ ...p, cx: p.cx - x / 1000, cz: p.cz - z / 1000 }),
	);
	return {
		name: "outward-wheel-" + side,
		x: x / 1000,
		z: z / 1000,
		rate: sign * rate,
		atRest,
		solids,
		reachKm,
	};
}

function metropolisProxy(seed: number) {
	const fixed: ProxyBox[] = [];
	const solid = ([x, y, z]: number[], [w, h, d]: number[]) =>
		fixed.push({
			kind: "box",
			cx: x / 1000,
			cy: y / 1000,
			cz: (z + SPINE_OFFSET_M) / 1000,
			hx: w / 1000,
			hy: h / 1000,
			hz: d / 1000,
		});
	solid([0, 0, -260], [2610, 175, 175]);
	solid([0, 0, -170], [1360, 258, 258]);
	solid([0, 0, -170], [1290, 300, 160]);
	solid([0, 25, -170], [50, 525, 50]);
	for (const { x } of wheels)
		solid([x - Math.sign(x) * 155, 0, WHEEL_Z_M], [210, 205, 205]);
	for (const x of [-2000, 2020]) solid([x, 0, -65], [16, 16, 55]);
	for (const x of [-1520, 1500]) {
		solid([x, 0, -260], [193, 995, 14]);
		solid([x, 0, -260], [8, 1190, 8]);
	}
	for (const side of [-1, 1]) {
		solid([0, side * 360, -170], [384, 32, 384]);
		for (const [x, depth] of [
			[-620, 480],
			[620, -820],
		]) {
			solid([x, 0, -170 + (depth + 170) / 2], [50, 50, 325]);
			solid([x, side * 310, depth], [40, 310, 40]);
			const r = Math.sign(x) === side ? 310 : 235;
			solid([x, side * 610, depth], [r, 32, r]);
			solid([x, side * 800, depth], [190, 180, 180]);
		}
	}
	for (const m of createGrowthPlan(seed).modules) {
		const r = towerRadius(m);
		const width = r + (m.kind === "utilities" ? 58 : 30);
		const half = m.height / 2 + 9;
		solid(
			[m.x, m.y, m.z],
			m.angle === 0 ? [width, half, width] : [width, width, half],
		);
		if (m.terminal)
			solid(
				[
					m.x,
					m.y + m.side * 180 * Math.cos(m.angle),
					m.z + m.side * 180 * Math.sin(m.angle),
				],
				[28, m.angle === 0 ? 60 : 4, m.angle === 0 ? 4 : 60],
			);
		const offset = annexOffset(m);
		if (offset !== null) {
			const x = m.x + offset;
			solid([x, m.y + 105, m.z + 45], [82, 120, 82]);
		}
	}
	const { coreRadiusKm, aperturePlaneKm } = STATION_GEOMETRY.trade;
	const r = coreRadiusKm * 0.34;
	return proxyOf(
		[
			...cutAround(
				[
					axial(r, r, -coreRadiusKm * 0.3, aperturePlaneKm),
					axial(0.11, 0.08, aperturePlaneKm, aperturePlaneKm + 0.024),
				],
				bayHoles("trade"),
			),
			...bayWalls("trade", 0, false),
		],
		fixed,
		wheels.map(wheelProxy),
	);
}

function meridianSolids(side: MeridianSide) {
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
	for (const sign of [-1, 1]) {
		const z = MERIDIAN_CENTER_Z + sign * 15.59;
		cylinder(0.53, z, 0.43);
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
	cylinder(0.45, MERIDIAN_CENTER_Z - 16.33, 0.37);
	for (const sign of [-1, 1])
		cylinder(0.72, MERIDIAN_CENTER_Z + sign * 15.15, 0.12);
	const rim = STATION_GEOMETRY.trade.aperturePlaneKm + 0.025;
	const hub = Array.from({ length: 12 }, (_, i) => {
		const x0 = -0.444 + i * 0.074;
		const y = Math.sqrt(0.444 ** 2 - Math.min(x0 * x0, (x0 + 0.074) ** 2));
		return { x0, x1: x0 + 0.074, y0: -y, y1: y, z0: -0.45, z1: rim };
	});
	boxes.push(...cutAround(hub, bayHoles("trade")));
	return boxes;
}

const meridianApproaches = new Map<MeridianSide, StationProxy>();
export function approachProxy(station: StationPlan): StationProxy {
	const side = station.meridian;
	if (!side) return stationProxyOf(station);
	const cached = meridianApproaches.get(side);
	if (cached) return cached;
	const sibling = meridianSolids(side === 1 ? -1 : 1).map((box) => ({
		...box,
		cx: box.cx - 2 * side * MERIDIAN_OFFSET_KM,
	}));
	const proxy = proxyOf([], [...stationProxyOf(station).static, ...sibling]);
	meridianApproaches.set(side, proxy);
	return proxy;
}
