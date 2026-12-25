import * as THREE from "three";

const EDGE_KM = 0.0009;
const PLANE_KM = -0.003;
const SQUEEZE = 0.25;
const FOLD_KM = 0.0042;
const FOLD_DEPTH_KM = 0.0021;
const BUCKLE_KM = 0.0016;
const BUCKLE_DEPTH_KM = 0.00045;
const PROBE_KM = 0.00005;
const IMPACT = new THREE.Vector3(0.68, 0.2, -0.7).normalize();
const ACROSS = new THREE.Vector3(0.7, 0, 0.68).normalize();
const UPWARD = new THREE.Vector3().crossVectors(IMPACT, ACROSS).normalize();

const smooth = (t: number) => t * t * (3 - 2 * t);

function hash(x: number, y: number, z: number) {
	let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263);
	h = Math.imul(h ^ Math.imul(z, 2147483647), 1274126177);
	return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

function noise(x: number, y: number, z: number) {
	const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)];
	const [u, v, w] = [smooth(x - i), smooth(y - j), smooth(z - k)];
	let sum = 0;
	for (let c = 0; c < 8; c++) {
		const [a, b, d] = [c & 1, (c >> 1) & 1, c >> 2];
		sum +=
			hash(i + a, j + b, k + d) *
			(a ? u : 1 - u) *
			(b ? v : 1 - v) *
			(d ? w : 1 - w);
	}
	return sum;
}

const ridge = (t: number) => Math.abs(2 * (t - Math.floor(t)) - 1);

interface Dent {
	readonly at: THREE.Vector3;
	readonly radiusKm: number;
}

function bendAndReturnWear(p: THREE.Vector3, { at, radiusKm }: Dent): number {
	const x = p.x - at.x;
	const y = p.y - at.y;
	const z = p.z - at.z;
	const reach = Math.hypot(x, y, z) / radiusKm;
	if (reach >= 1) return 0;
	const near = 1 - smooth(Math.max(0, (reach - 0.4) / 0.6));
	const deep = x * IMPACT.x + y * IMPACT.y + z * IMPACT.z;
	const side = x * ACROSS.x + y * ACROSS.y + z * ACROSS.z;
	const up = x * UPWARD.x + y * UPWARD.y + z * UPWARD.z;
	const wander = noise(side / 0.006 + 7, up / 0.006 + 7, deep / 0.006 + 7);
	const fold = ridge((side + deep * 0.4) / FOLD_KM + 1.6 * wander);
	const buckle = ridge(
		(up + side * 0.3) / BUCKLE_KM + noise(side / 0.003, up / 0.003, 3),
	);
	const squash = Math.max(0, deep - PLANE_KM) * (1 - SQUEEZE);
	const push =
		near *
		(squash + FOLD_DEPTH_KM * fold * (0.4 + wander) + BUCKLE_DEPTH_KM * buckle);
	p.addScaledVector(IMPACT, -push);
	return near * (1 - 0.75 * fold) * Math.min(1, 0.35 + squash / 0.004);
}

type Corners = [number, number, number];

function split(
	corners: Corners[],
	halfway: (a: number, b: number) => number | null,
): Corners[] {
	const done: Corners[] = [];
	const open = [...corners];
	while (open.length > 0) {
		const [a, b, c] = open.pop()!;
		const ab = halfway(a, b);
		const bc = halfway(b, c);
		const ca = halfway(c, a);
		if (ab !== null && bc !== null && ca !== null)
			open.push([a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]);
		else if (ab !== null && bc !== null)
			open.push([ab, b, bc], [a, ab, bc], [a, bc, c]);
		else if (bc !== null && ca !== null)
			open.push([bc, c, ca], [b, bc, ca], [b, ca, a]);
		else if (ca !== null && ab !== null)
			open.push([ca, a, ab], [c, ca, ab], [c, ab, b]);
		else if (ab !== null) open.push([a, ab, c], [ab, b, c]);
		else if (bc !== null) open.push([b, bc, a], [bc, c, a]);
		else if (ca !== null) open.push([c, ca, b], [ca, a, b]);
		else done.push([a, b, c]);
	}
	return done;
}

function crushed(
	source: THREE.BufferGeometry,
	toHull: THREE.Matrix4,
	dent: Dent,
): THREE.BufferGeometry | null {
	const { position } = source.attributes;
	const fromHull = toHull.clone().invert();
	const places: THREE.Vector3[] = [];
	for (let i = 0; i < position.count; i++)
		places.push(
			new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(toHull),
		);
	const total = source.index?.count ?? position.count;
	const corner = (i: number) => source.index?.getX(i) ?? i;
	const index: number[] = [];
	const struck: Corners[] = [];
	const nearest = new THREE.Vector3();
	const face = new THREE.Triangle();
	for (let i = 0; i < total; i += 3) {
		const tri: Corners = [corner(i), corner(i + 1), corner(i + 2)];
		face.set(places[tri[0]], places[tri[1]], places[tri[2]]);
		face.closestPointToPoint(dent.at, nearest);
		if (nearest.distanceTo(dent.at) < dent.radiusKm) struck.push(tri);
		else index.push(...tri);
	}
	if (struck.length === 0) return null;

	const names = Object.keys(source.attributes);
	const values = names.map((name) => {
		const from = source.attributes[name];
		const out: number[] = [];
		for (let i = 0; i < from.count; i++)
			for (let k = 0; k < from.itemSize; k++) out.push(from.getComponent(i, k));
		return out;
	});
	const sizes = names.map((name) => source.attributes[name].itemSize);
	const line = new THREE.Line3();
	const between = new Map<string, number | null>();
	const halfway = (a: number, b: number) => {
		const key = a < b ? `${a},${b}` : `${b},${a}`;
		const known = between.get(key);
		if (known !== undefined) return known;
		line.set(places[Math.min(a, b)], places[Math.max(a, b)]);
		line.closestPointToPoint(dent.at, true, nearest);
		let middle: number | null = null;
		if (
			line.distance() > EDGE_KM &&
			nearest.distanceTo(dent.at) < dent.radiusKm
		) {
			middle = places.length;
			places.push(line.getCenter(new THREE.Vector3()));
			for (const [n, out] of values.entries())
				for (let k = 0; k < sizes[n]; k++)
					out.push((out[a * sizes[n] + k] + out[b * sizes[n] + k]) / 2);
		}
		between.set(key, middle);
		return middle;
	};
	for (const tri of split(struck, halfway)) index.push(...tri);

	const placed = values[names.indexOf("position")];
	const normals = values[names.indexOf("normal")];
	const rubbed = new Float32Array(places.length);
	const turn = new THREE.Matrix3().getNormalMatrix(toHull);
	const back = new THREE.Matrix3().getNormalMatrix(fromHull);
	const [px, py, pz] = [0, 1, 2].map(() => new THREE.Vector3());
	const cross = new THREE.Vector3();
	const normal = new THREE.Vector3();
	for (const [i, was] of places.entries()) {
		if (was.distanceTo(dent.at) >= dent.radiusKm) continue;
		const now = was.clone();
		rubbed[i] = bendAndReturnWear(now, dent);
		for (const [axis, column] of [px, py, pz].entries()) {
			column.copy(was);
			column.setComponent(axis, column.getComponent(axis) + PROBE_KM);
			bendAndReturnWear(column, dent);
			column.sub(now).divideScalar(PROBE_KM);
		}
		cross.fromArray(normals, i * 3).applyMatrix3(turn);
		const { x, y, z } = cross;
		normal
			.set(0, 0, 0)
			.addScaledVector(cross.crossVectors(py, pz), x)
			.addScaledVector(cross.crossVectors(pz, px), y)
			.addScaledVector(cross.crossVectors(px, py), z)
			.applyMatrix3(back)
			.normalize()
			.toArray(normals, i * 3);
		now.applyMatrix4(fromHull).toArray(placed, i * 3);
	}
	const out = new THREE.BufferGeometry();
	for (const [n, name] of names.entries())
		out.setAttribute(
			name,
			new THREE.Float32BufferAttribute(values[n], sizes[n]),
		);
	out.setAttribute("rubbed", new THREE.BufferAttribute(rubbed, 1));
	out.setIndex(index);
	out.computeBoundingSphere();
	out.computeBoundingBox();
	out.userData.derelictOwned = true;
	return out;
}

/**
 * Crushes the part of a built hull around `at`, in the hull's own frame. The
 * panels are split until they can fold, and each normal turns with its metal,
 * so the light shows the dent. Every mesh that is struck gets a geometry of
 * its own, with a `rubbed` attribute that says where the paint is gone.
 */
export function crushCorner(
	root: THREE.Object3D,
	at: THREE.Vector3,
	radiusKm: number,
): void {
	root.updateMatrixWorld(true);
	const toRoot = root.matrixWorld.clone().invert();
	root.traverse((object) => {
		if (!(object instanceof THREE.Mesh)) return;
		const toHull = toRoot.clone().multiply(object.matrixWorld);
		const geometry = crushed(object.geometry, toHull, { at, radiusKm });
		if (geometry) object.geometry = geometry;
	});
}
