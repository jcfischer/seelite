import * as THREE from "three";

const BLOCK_INDICES = 64 * 3;
const HEAVY_BLOCKS = 16;

type Blocks = { boxes: THREE.Box3[]; count: number };

const inverse = new THREE.Matrix4();
const ray = new THREE.Ray();
const vertex = new THREE.Vector3();
const scale = new THREE.Vector3();

function blocksOf(geometry: THREE.BufferGeometry): Blocks {
	const { index } = geometry;
	const position = geometry.getAttribute("position");
	const count = index ? index.count : position.count;
	const boxes: THREE.Box3[] = [];
	for (let start = 0; start < count; start += BLOCK_INDICES) {
		const box = new THREE.Box3();
		for (let i = start; i < Math.min(count, start + BLOCK_INDICES); i++)
			box.expandByPoint(
				vertex.fromBufferAttribute(position, index ? index.getX(i) : i),
			);
		const slack = box.getSize(vertex).length() * 1e-5;
		boxes.push(box.expandByScalar(slack));
	}
	return { boxes, count };
}

function castThroughBlocks(
	mesh: THREE.Mesh,
	{ boxes, count }: Blocks,
	raycaster: THREE.Raycaster,
	hits: THREE.Intersection[],
) {
	const { geometry, matrixWorld } = mesh;
	ray.copy(raycaster.ray).applyMatrix4(inverse.copy(matrixWorld).invert());
	scale.setFromMatrixScale(matrixWorld);
	const reach =
		(raycaster.far / Math.min(scale.x, scale.y, scale.z)) * (1 + 1e-5);
	const met = boxes.map(
		(box) => box.distanceToPoint(ray.origin) <= reach && ray.intersectsBox(box),
	);
	const { start, count: drawn } = geometry.drawRange;
	for (let first = 0; first < met.length; first++) {
		if (!met[first]) continue;
		let end = first + 1;
		while (met[end]) end++;
		geometry.setDrawRange(
			first * BLOCK_INDICES,
			Math.min(count, end * BLOCK_INDICES) - first * BLOCK_INDICES,
		);
		THREE.Mesh.prototype.raycast.call(mesh, raycaster, hits);
		first = end;
	}
	geometry.setDrawRange(start, drawn);
}

/**
 * Let rays skip the parts of a station's heavy meshes they cannot meet. Every
 * triangle in a block the ray reaches is still tested by three's own raycast,
 * so the hits are the ones a plain cast reports.
 */
export function castRaysByBlock<T extends THREE.Object3D>(root: T): T {
	root.traverse((object) => {
		const mesh = object as THREE.Mesh;
		if (!mesh.isMesh || (mesh as THREE.InstancedMesh).isInstancedMesh) return;
		if (mesh.raycast !== THREE.Mesh.prototype.raycast) return;
		if (Array.isArray(mesh.material)) return;
		if (Number.isFinite(mesh.geometry.drawRange.count)) return;
		const blocks = blocksOf(mesh.geometry);
		if (blocks.boxes.length < HEAVY_BLOCKS) return;
		mesh.raycast = (raycaster, hits) =>
			castThroughBlocks(mesh, blocks, raycaster, hits);
	});
	return root;
}
