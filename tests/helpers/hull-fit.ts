import { type Mesh, type Object3D, Vector3 } from "three";
import type { Primitive } from "../../src/collision";
import { add, dot, scale, sub, type Vec3 } from "../../src/vec3";

type Box = Extract<Primitive, { kind: "box" }>;

const SAMPLE_KM = 0.003;
const CELL_KM = 0.006;
const SEARCH_CELLS = 6;
const CREW = /Mite|Builder/;

const boxesOf = (primitives: readonly Primitive[]) =>
	primitives.filter((p): p is Box => p.kind === "box");

const crewed = (part: Object3D | null): boolean =>
	part !== null &&
	(CREW.test(part.name) ||
		(part.parent?.name === "Plating" && part.name !== "Work deck") ||
		crewed(part.parent));

function outsideKm({ centre, axes, half }: Box, p: Vec3) {
	const d = sub(p, centre);
	const over = axes.map((axis, i) => Math.abs(dot(d, axis)) - half[i]);
	const [x, y, z] = over.map((o) => Math.max(o, 0));
	return Math.hypot(x, y, z) + Math.min(Math.max(...over), 0);
}

function cloud() {
	const cells = new Map<string, Vec3[]>();
	const cell = (p: Vec3) =>
		[p.x, p.y, p.z].map((c) => Math.floor(c / CELL_KM)) as [
			number,
			number,
			number,
		];
	const seen = new Set<string>();
	const points: Vec3[] = [];
	const put = (p: Vec3) => {
		const key = [p.x, p.y, p.z].map((c) => Math.round(c / SAMPLE_KM)).join();
		if (seen.has(key)) return;
		seen.add(key);
		points.push(p);
		const at = cell(p).join();
		const held = cells.get(at);
		if (held) held.push(p);
		else cells.set(at, [p]);
	};
	const nearestKm = (p: Vec3) => {
		const [cx, cy, cz] = cell(p);
		let best = Number.POSITIVE_INFINITY;
		for (let r = 0; best > (r - 1) * CELL_KM && r <= SEARCH_CELLS; r++)
			for (let x = -r; x <= r; x++)
				for (let y = -r; y <= r; y++)
					for (let z = -r; z <= r; z++) {
						if (Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) !== r) continue;
						for (const q of cells.get([cx + x, cy + y, cz + z].join()) ?? [])
							best = Math.min(
								best,
								Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z),
							);
					}
		return best;
	};
	return { points, put, nearestKm };
}

function sampleTriangles(mesh: Mesh, put: (p: Vec3) => void) {
	const { position } = mesh.geometry.attributes;
	const { index } = mesh.geometry;
	const count = index?.count ?? position.count;
	const corner = (i: number) =>
		new Vector3()
			.fromBufferAttribute(position, index ? index.getX(i) : i)
			.applyMatrix4(mesh.matrixWorld);
	for (let i = 0; i < count; i += 3) {
		const [a, b, c] = [corner(i), corner(i + 1), corner(i + 2)];
		const longest = Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a));
		const n = Math.max(1, Math.ceil(longest / SAMPLE_KM));
		for (let u = 0; u <= n; u++)
			for (let v = 0; v <= n - u; v++)
				put(
					new Vector3()
						.addScaledVector(a, u / n)
						.addScaledVector(b, v / n)
						.addScaledVector(c, (n - u - v) / n),
				);
	}
}

function* faces({ centre, axes, half }: Box) {
	const steps = (h: number) =>
		Math.max(1, Math.ceil((2 * h) / (2 * SAMPLE_KM)));
	for (const i of [0, 1, 2]) {
		const [j, k] = [(i + 1) % 3, (i + 2) % 3];
		const [nj, nk] = [steps(half[j]), steps(half[k])];
		for (const side of [-1, 1])
			for (let a = 0; a <= nj; a++)
				for (let b = 0; b <= nk; b++)
					yield add(
						add(centre, scale(axes[i], side * half[i])),
						add(
							scale(axes[j], ((2 * a) / nj - 1) * half[j]),
							scale(axes[k], ((2 * b) / nk - 1) * half[k]),
						),
					);
	}
}

const NOTICEABLE_KM = 0.0025;
const largest = (values: readonly number[]) =>
	values.reduce((most, value) => Math.max(most, value), 0);
const share = (values: readonly number[]) =>
	values.filter((value) => value > NOTICEABLE_KM).length / values.length;

/** How far the drawn hull stands outside its solid shape, and how far that shape's surface stands from anything drawn. Both read the station's static frame. */
export function hullFit(drawn: Object3D, primitives: readonly Primitive[]) {
	const boxes = boxesOf(primitives);
	const surface = cloud();
	drawn.updateWorldMatrix(true, true);
	drawn.traverseVisible((part) => {
		const mesh = part as Mesh;
		if (mesh.isMesh && !crewed(mesh)) sampleTriangles(mesh, surface.put);
	});
	const drawnOutside = surface.points.map((p) =>
		Math.min(...boxes.map((box) => outsideKm(box, p))),
	);
	const empty: number[] = [];
	for (const box of boxes)
		for (const p of faces(box))
			if (!boxes.some((other) => other !== box && outsideKm(other, p) < 0))
				empty.push(surface.nearestKm(p));
	return {
		samples: surface.points.length,
		drawnOutsideKm: largest(drawnOutside),
		drawnOutsideShare: share(drawnOutside),
		emptyKm: largest(empty),
		emptyShare: share(empty),
	};
}

/** How deep the deepest of these points lies inside the solid shape; negative when all are outside. */
export const depthKm = (
	points: readonly Vec3[],
	primitives: readonly Primitive[],
) => {
	const boxes = boxesOf(primitives);
	return -Math.min(
		...points.flatMap((p) => boxes.map((box) => outsideKm(box, p))),
	);
};
