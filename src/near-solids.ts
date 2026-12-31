import {
	type Primitive,
	primitiveGrid,
	RESTING_KM,
	reachKm,
	solidReach,
	type SolidMotion,
} from "./collision";
import { queryBoxGrid } from "./sphere-grid";
import { add, dot, length, lengthSq, scale, sub, type Vec3, v3 } from "./vec3";

type Box = Primitive & { kind: "box" };

const SURE_KM = 1e-9;

/** How far a point is from a primitive's surface, both in the solid's frame,
 *  km; nothing or less inside it. */
export function gapToPointKm(p: Primitive, at: Vec3): number {
	if (p.kind === "sphere") return length(sub(at, p.centre)) - p.radiusKm;
	if (p.kind === "capsule") {
		const along = sub(p.b, p.a);
		const square = lengthSq(along);
		const t = square > 0 ? dot(sub(at, p.a), along) / square : 0;
		const nearest = add(p.a, scale(along, Math.max(0, Math.min(1, t))));
		return length(sub(at, nearest)) - p.radiusKm;
	}
	const x = at.x - p.centre.x;
	const y = at.y - p.centre.y;
	const z = at.z - p.centre.z;
	let square = 0;
	for (let i = 0; i < 3; i++) {
		const n = p.axes[i];
		const past = Math.abs(x * n.x + y * n.y + z * n.z) - p.half[i];
		if (past > 0) square += past * past;
	}
	return Math.sqrt(square);
}

function eachNear(
	primitives: readonly Primitive[],
	at: Vec3,
	withinKm: number,
	visit: (index: number, gapKm: number) => void,
): void {
	const look = (index: number) => {
		const gapKm = gapToPointKm(primitives[index], at);
		if (gapKm <= withinKm) visit(index, gapKm);
	};
	const grid = primitiveGrid(primitives);
	if (!grid) {
		for (let i = 0; i < primitives.length; i++) look(i);
		return;
	}
	queryBoxGrid(
		grid,
		at.x - withinKm,
		at.y - withinKm,
		at.z - withinKm,
		at.x + withinKm,
		at.y + withinKm,
		at.z + withinKm,
		look,
	);
}

const inFrameOf = ({ start: { origin, x, y, z } }: SolidMotion) => {
	const turned = (v: Vec3) => v3(dot(v, x), dot(v, y), dot(v, z));
	return { turned, placed: (p: Vec3) => turned(sub(p, origin)) };
};

/**
 * How two boxes in one frame stand to each other: `apart` by more than
 * `slackKm` along a face of either, `overlapping` with a point found in both,
 * or neither shown.
 */
export function boxesStand(
	a: Box,
	b: Box,
	slackKm: number,
): "apart" | "overlapping" | "unsure" {
	const x = b.centre.x - a.centre.x;
	const y = b.centre.y - a.centre.y;
	const z = b.centre.z - a.centre.z;
	const reach = [b.half[0], b.half[1], b.half[2]];
	let px = x;
	let py = y;
	let pz = z;
	for (let i = 0; i < 3; i++) {
		const n = a.axes[i];
		const along = x * n.x + y * n.y + z * n.z;
		let extent = a.half[i];
		for (let j = 0; j < 3; j++) {
			const m = b.axes[j];
			const c = Math.abs(n.x * m.x + n.y * m.y + n.z * m.z);
			extent += c * b.half[j];
			reach[j] += c * a.half[i];
		}
		if (Math.abs(along) - extent > slackKm) return "apart";
		const over = along - Math.max(-a.half[i], Math.min(a.half[i], along));
		px -= over * n.x;
		py -= over * n.y;
		pz -= over * n.z;
	}
	let inside = true;
	for (let j = 0; j < 3; j++) {
		const m = b.axes[j];
		if (Math.abs(x * m.x + y * m.y + z * m.z) - reach[j] > slackKm)
			return "apart";
		const off = (px - x) * m.x + (py - y) * m.y + (pz - z) * m.z;
		if (Math.abs(off) > b.half[j] - SURE_KM) inside = false;
	}
	return inside ? "overlapping" : "unsure";
}

/** One step's solids near a ship: what each has within reach of its hull, and
 *  how far a point of the ship moves against them in the step at most. */
export interface NearSolids {
	solids: { solid: SolidMotion; primitives: Primitive[] }[];
	movedKm: number;
	turnedRad: number;
}

/** How far past the hull's reach the free way round a ship is looked for, km. */
export const LOOK_AROUND_KM = 0.1;

/**
 * The solids near a ship from one step to the next (node #1765). Most of a
 * flight passes nothing: a step within the free way found round the ship
 * answers without asking where the solids are.
 *
 * In a solid's own frame a ship's centre moves by its own way and by the turn
 * of the solid under it, at `turnRate` about a hub at most `hubKm` from the
 * origin. What is further off than the hull's reach and that much is not met.
 */
export function nearSolids(
	between: (t0: number, t1: number) => SolidMotion[],
	turnRate: number,
	hubKm: number,
) {
	let freeKm = 0;
	return (
		[from, to]: readonly [Vec3, Vec3],
		[t0, t1]: readonly [number, number],
		hullKm: number,
	): NearSolids => {
		const turnedRad = turnRate * (t1 - t0);
		const armKm = Math.max(length(from), length(to)) + hubKm;
		const movedKm = length(sub(to, from)) + turnedRad * armKm;
		const reach = hullKm + movedKm + 2 * RESTING_KM;
		const near: NearSolids = { solids: [], movedKm, turnedRad };
		if (reach < freeKm) {
			freeKm -= movedKm;
			return near;
		}
		freeKm = 0;
		const around = between(t0, t1).map((solid) => ({
			solid,
			here: inFrameOf(solid).placed(from),
		}));
		for (const { solid, here } of around) {
			const found: number[] = [];
			eachNear(solid.primitives, here, reach, (i) => found.push(i));
			if (found.length === 0) continue;
			found.sort((a, b) => a - b);
			const primitives = found.map((i) => solid.primitives[i]);
			near.solids.push({ solid, primitives });
		}
		if (near.solids.length > 0) return near;
		let nearestKm = reach + LOOK_AROUND_KM;
		for (const { solid, here } of around)
			eachNear(solid.primitives, here, nearestKm, (_, gapKm) => {
				nearestKm = Math.min(nearestKm, gapKm);
			});
		freeKm = nearestKm - movedKm;
		return near;
	};
}

/**
 * What of the near solids a sweep of this hull still has to be asked about,
 * and whether the hull starts the step inside one of the others.
 *
 * Told by the boxes' faces alone, so a pair is left to the sweep unless it is
 * plainly apart for the whole step or plainly overlapping at its start. The
 * sweep itself leaves the first untouched and the second untested.
 */
export function toSweep(
	ship: SolidMotion,
	{ solids, movedKm, turnedRad }: NearSolids,
): { solids: SolidMotion[]; inside: boolean } {
	const { start, end } = ship;
	const chord = Math.sqrt(
		lengthSq(sub(end.z, start.z)) + lengthSq(sub(end.y, start.y)),
	);
	const slackKm =
		movedKm + (chord + turnedRad) * reachKm(ship.primitives) + 2 * RESTING_KM;
	const boxes = ship.primitives.filter((p): p is Box => p.kind === "box");
	let inside = false;
	const left: SolidMotion[] = [];
	for (const { solid, primitives } of solids) {
		const { turned, placed } = inFrameOf(solid);
		const [x, y, z] = [start.x, start.y, start.z].map(turned);
		const carried = (v: Vec3) =>
			add(add(scale(x, v.x), scale(y, v.y)), scale(z, v.z));
		const here = placed(start.origin);
		const hull = boxes.map(
			({ centre, axes: [a, b, c], half }): Box => ({
				kind: "box",
				centre: add(here, carried(centre)),
				axes: [carried(a), carried(b), carried(c)],
				half,
			}),
		);
		const unsure = primitives.filter((p) => {
			if (p.kind !== "box") return true;
			let ask = false;
			for (const part of hull) {
				const stand = boxesStand(part, p, slackKm);
				if (stand === "overlapping") inside = true;
				else if (stand === "unsure") ask = true;
			}
			return ask;
		});
		if (unsure.length > 0)
			left.push({ ...solid, primitives: unsure, reachKm: solidReach(solid) });
	}
	return { solids: left, inside };
}
