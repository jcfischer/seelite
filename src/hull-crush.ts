import * as THREE from "three";
import { finishHullWork } from "./hull-install-work";

const STRIDE = 4096;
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

function* split(
	corners: Corners[],
	halfway: (a: number, b: number) => number | null,
): Generator<void, Corners[]> {
	const done: Corners[] = [];
	const open = [...corners];
	for (let n = 1; open.length > 0; n++) {
		if (n % STRIDE === 0) yield;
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

class Grown {
	private readonly added: number[] = [];
	readonly size: number;
	constructor(
		private readonly first: Float32Array | Float64Array,
		size: number,
	) {
		this.size = size;
	}
	get count() {
		return (this.first.length + this.added.length) / this.size;
	}
	get(i: number): number {
		const { length } = this.first;
		return i < length ? this.first[i] : this.added[i - length];
	}
	set(i: number, value: number) {
		const { length } = this.first;
		if (i < length) this.first[i] = value;
		else this.added[i - length] = value;
	}
	push(value: number) {
		this.added.push(value);
	}
	read(i: number, out: THREE.Vector3) {
		const k = i * 3;
		return out.set(this.get(k), this.get(k + 1), this.get(k + 2));
	}
	write(i: number, { x, y, z }: THREE.Vector3) {
		this.set(i * 3, x);
		this.set(i * 3 + 1, y);
		this.set(i * 3 + 2, z);
	}
	attribute() {
		const array = new Float32Array(this.first.length + this.added.length);
		array.set(this.first);
		array.set(this.added, this.first.length);
		return new THREE.BufferAttribute(array, this.size);
	}
}

type Attribute = THREE.BufferGeometry["attributes"][string];

function copied(from: Attribute): Grown {
	if (
		from instanceof THREE.BufferAttribute &&
		from.array instanceof Float32Array
	)
		return new Grown(from.array.slice(), from.itemSize);
	const array = new Float32Array(from.count * from.itemSize);
	for (let i = 0; i < array.length; i++)
		array[i] = from.getComponent(
			Math.floor(i / from.itemSize),
			i % from.itemSize,
		);
	return new Grown(array, from.itemSize);
}

function* placed(
	position: Attribute,
	toHull: THREE.Matrix4,
): Generator<void, Grown> {
	const xyz = new Float64Array(position.count * 3);
	const v = new THREE.Vector3();
	for (let i = 0; i < position.count; i++) {
		if (i % STRIDE === STRIDE - 1) yield;
		v.fromBufferAttribute(position, i)
			.applyMatrix4(toHull)
			.toArray(xyz, i * 3);
	}
	return new Grown(xyz, 3);
}

function* crushed(
	source: THREE.BufferGeometry,
	toHull: THREE.Matrix4,
	dent: Dent,
): Generator<void, THREE.BufferGeometry | null> {
	const { position } = source.attributes;
	const fromHull = toHull.clone().invert();
	const places = yield* placed(position, toHull);
	const total = source.index?.count ?? position.count;
	const corner = (i: number) => source.index?.getX(i) ?? i;
	const index: number[] = [];
	const struck: Corners[] = [];
	const nearest = new THREE.Vector3();
	const face = new THREE.Triangle();
	const ball = new THREE.Sphere(dent.at, dent.radiusKm);
	const around = new THREE.Box3();
	for (let i = 0; i < total; i += 3) {
		if (i % (3 * STRIDE) === 0) yield;
		const tri: Corners = [corner(i), corner(i + 1), corner(i + 2)];
		places.read(tri[0], face.a);
		places.read(tri[1], face.b);
		places.read(tri[2], face.c);
		around
			.makeEmpty()
			.expandByPoint(face.a)
			.expandByPoint(face.b)
			.expandByPoint(face.c);
		if (
			ball.intersectsBox(around) &&
			face.closestPointToPoint(dent.at, nearest).distanceTo(dent.at) <
				dent.radiusKm
		)
			struck.push(tri);
		else index.push(...tri);
	}
	if (struck.length === 0) return null;

	const names = Object.keys(source.attributes);
	const values: Grown[] = [];
	for (const name of names) {
		values.push(copied(source.attributes[name]));
		yield;
	}
	const line = new THREE.Line3();
	const between = new Map<string, number | null>();
	const halfway = (a: number, b: number) => {
		const key = a < b ? `${a},${b}` : `${b},${a}`;
		const known = between.get(key);
		if (known !== undefined) return known;
		places.read(Math.min(a, b), line.start);
		places.read(Math.max(a, b), line.end);
		line.closestPointToPoint(dent.at, true, nearest);
		let middle: number | null = null;
		if (
			line.distance() > EDGE_KM &&
			nearest.distanceTo(dent.at) < dent.radiusKm
		) {
			middle = places.count;
			for (const v of [places, ...values])
				for (let k = 0; k < v.size; k++)
					v.push((v.get(a * v.size + k) + v.get(b * v.size + k)) / 2);
		}
		between.set(key, middle);
		return middle;
	};
	for (const tri of yield* split(struck, halfway)) index.push(...tri);
	yield;

	const moved = values[names.indexOf("position")];
	const normals = values[names.indexOf("normal")];
	const rubbed = new Float32Array(places.count);
	const turn = new THREE.Matrix3().getNormalMatrix(toHull);
	const back = new THREE.Matrix3().getNormalMatrix(fromHull);
	const [was, now, px, py, pz, cross, normal] = Array.from(
		{ length: 7 },
		() => new THREE.Vector3(),
	);
	for (let i = 0, bent = 0; i < places.count; i++) {
		if (i % STRIDE === STRIDE - 1) yield;
		if (places.read(i, was).distanceTo(dent.at) >= dent.radiusKm) continue;
		if (++bent % 512 === 0) yield;
		rubbed[i] = bendAndReturnWear(now.copy(was), dent);
		for (const [axis, column] of [px, py, pz].entries()) {
			column.copy(was);
			column.setComponent(axis, column.getComponent(axis) + PROBE_KM);
			bendAndReturnWear(column, dent);
			column.sub(now).divideScalar(PROBE_KM);
		}
		const { x, y, z } = normals.read(i, cross).applyMatrix3(turn).clone();
		normal
			.set(0, 0, 0)
			.addScaledVector(cross.crossVectors(py, pz), x)
			.addScaledVector(cross.crossVectors(pz, px), y)
			.addScaledVector(cross.crossVectors(px, py), z)
			.applyMatrix3(back)
			.normalize();
		normals.write(i, normal);
		moved.write(i, now.applyMatrix4(fromHull));
	}
	yield;
	const out = new THREE.BufferGeometry();
	for (const [n, name] of names.entries()) {
		out.setAttribute(name, values[n].attribute());
		yield;
	}
	out.setAttribute("rubbed", new THREE.BufferAttribute(rubbed, 1));
	out.setIndex(new THREE.BufferAttribute(Uint32Array.from(index), 1));
	yield;
	out.computeBoundingSphere();
	yield;
	out.computeBoundingBox();
	out.userData.derelictOwned = true;
	return out;
}

/** One mesh of a hull, and the way from its frame to the hull's. */
export interface HullPart {
	readonly mesh: THREE.Mesh;
	readonly toHull: THREE.Matrix4;
}

/** Every mesh of a hull, wherever the hull is drawn and however far it is
 *  scaled down there. */
export function hullParts(root: THREE.Object3D): HullPart[] {
	const parts: HullPart[] = [];
	const into = (object: THREE.Object3D, toHull: THREE.Matrix4) => {
		if (object instanceof THREE.Mesh) parts.push({ mesh: object, toHull });
		for (const child of object.children) {
			child.updateMatrix();
			into(child, toHull.clone().multiply(child.matrix));
		}
	};
	into(root, new THREE.Matrix4());
	return parts;
}

/**
 * Crushes the part of a built hull around `at`, in the hull's own frame. The
 * panels are split until they can fold, and each normal turns with its metal,
 * so the light shows the dent. The result holds a new geometry for every mesh
 * that is struck, with a `rubbed` attribute that says where the paint is gone.
 * It is not on the hull yet, so the work can be spread over frames.
 */
export function* crushWork(
	parts: readonly HullPart[],
	at: THREE.Vector3,
	radiusKm: number,
): Generator<void, Map<THREE.Mesh, THREE.BufferGeometry>> {
	const struck = new Map<THREE.Mesh, THREE.BufferGeometry>();
	for (const { mesh, toHull } of parts) {
		if (mesh instanceof THREE.InstancedMesh) continue;
		const geometry = yield* crushed(mesh.geometry, toHull, { at, radiusKm });
		if (geometry) struck.set(mesh, geometry);
	}
	return struck;
}

/** `crushWork` in one go, applied to the hull. */
export function crushCorner(
	root: THREE.Object3D,
	at: THREE.Vector3,
	radiusKm: number,
): void {
	const struck = finishHullWork(crushWork(hullParts(root), at, radiusKm));
	for (const [mesh, geometry] of struck) mesh.geometry = geometry;
}
