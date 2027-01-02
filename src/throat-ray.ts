import * as THREE from "three";

const localPositions = new WeakMap<
	THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
	Float64Array
>();

const positionsOf = (
	attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
): Float64Array => {
	let known = localPositions.get(attribute);
	if (!known) {
		known = new Float64Array(attribute.count * 3);
		for (let i = 0; i < attribute.count; i++) {
			known[3 * i] = attribute.getX(i);
			known[3 * i + 1] = attribute.getY(i);
			known[3 * i + 2] = attribute.getZ(i);
		}
		localPositions.set(attribute, known);
	}
	return known;
};

const sides = (
	xyz: Float64Array,
	origin: THREE.Vector3,
	across: THREE.Vector3,
	slack: number,
): Int8Array => {
	const at = origin.dot(across);
	const out = new Int8Array(xyz.length / 3);
	for (let i = 0; i < out.length; i++) {
		const v =
			xyz[3 * i] * across.x +
			xyz[3 * i + 1] * across.y +
			xyz[3 * i + 2] * across.z -
			at;
		out[i] = Number(v > slack) - Number(v < -slack);
	}
	return out;
};

const reachable = (ray: THREE.Ray, mesh: THREE.Mesh): THREE.Mesh | null => {
	const geometry = mesh.geometry;
	const attribute = geometry.getAttribute("position");
	if (
		!attribute ||
		Array.isArray(mesh.material) ||
		(mesh as THREE.InstancedMesh).isInstancedMesh ||
		(mesh as THREE.SkinnedMesh).isSkinnedMesh ||
		geometry.morphAttributes.position
	)
		return mesh;
	if (!geometry.boundingSphere) geometry.computeBoundingSphere();
	const sphere = geometry.boundingSphere as THREE.Sphere;
	const local = ray
		.clone()
		.applyMatrix4(new THREE.Matrix4().copy(mesh.matrixWorld).invert());
	const slack = 1e-6 * (sphere.radius + sphere.center.length());
	if (local.distanceSqToPoint(sphere.center) > (sphere.radius + slack) ** 2)
		return null;
	const u = new THREE.Vector3(1, 0, 0);
	if (Math.abs(local.direction.x) > 0.9) u.set(0, 1, 0);
	u.cross(local.direction).normalize();
	const w = new THREE.Vector3().crossVectors(local.direction, u).normalize();
	const xyz = positionsOf(attribute);
	const su = sides(xyz, local.origin, u, slack);
	const sw = sides(xyz, local.origin, w, slack);
	const index = geometry.index;
	const count = index ? index.count : attribute.count;
	const first = Math.max(0, geometry.drawRange.start);
	const end = Math.min(count, first + geometry.drawRange.count);
	const kept: number[] = [];
	for (let i = first; i + 2 < end; i += 3) {
		const a = index ? index.getX(i) : i;
		const b = index ? index.getX(i + 1) : i + 1;
		const c = index ? index.getX(i + 2) : i + 2;
		if (Math.abs(su[a] + su[b] + su[c]) === 3) continue;
		if (Math.abs(sw[a] + sw[b] + sw[c]) === 3) continue;
		kept.push(a, b, c);
	}
	if (kept.length === 0) return null;
	const near = new THREE.BufferGeometry();
	near.setAttribute("position", attribute);
	near.setIndex(kept);
	near.boundingSphere = sphere;
	const stand = new THREE.Mesh(near, mesh.material);
	stand.matrixWorld.copy(mesh.matrixWorld);
	stand.layers.mask = mesh.layers.mask;
	return stand;
};

/**
 * The meshes a raycast along `ray` has to test: each one cut down to the
 * triangles the line can cross, so that three's own raycast answers as it would
 * on the whole mesh. An instanced or multi-material mesh is returned as it is.
 */
export function reachableSurface(
	ray: THREE.Ray,
	meshes: readonly THREE.Mesh[],
): THREE.Mesh[] {
	return meshes.flatMap((mesh) => reachable(ray, mesh) ?? []);
}
