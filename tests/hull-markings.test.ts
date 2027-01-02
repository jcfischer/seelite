import { afterEach, expect, test } from "bun:test";
import * as THREE from "three";
import { disposeSubtree } from "../src/gpu-teardown";
import { HULL_SPECS } from "../src/hull";
import {
	hullNumber,
	paintHullNumber,
	paintPatches,
} from "../src/hull-markings";
import { buildShipMesh } from "../src/ship-mesh";
import {
	DEFAULT_HULL_FINISH,
	HULL_FINISH_IDS,
	setHullFinish,
} from "../src/ship-surface";

afterEach(() => setHullFinish(DEFAULT_HULL_FINISH));
test("hullNumber is a three-digit seed suffix", () => {
	expect(hullNumber(47)).toBe("047");
	expect(hullNumber(12345)).toBe("345");
	expect(hullNumber(-12345)).toBe("345");
});
for (const id of ["courier", "explorer"] as const)
	for (const finish of HULL_FINISH_IDS)
		test(
			id +
				" " +
				finish +
				" carries paint on both pods inside its original envelope",
			() => {
				setHullFinish(finish);
				const root = buildShipMesh(id, HULL_SPECS[id].variant).root;
				const box = new THREE.Box3().setFromObject(root, true);
				const patches = paintPatches(root, id);
				expect(patches.length).toBe(2);
				for (const geometry of patches) {
					geometry.computeBoundingBox();
					expect(
						geometry.boundingBox!.getSize(new THREE.Vector3()).x,
					).toBeGreaterThan(0.004);
					const uv = geometry.attributes.uv;
					const edges = Array.from({ length: uv.count }, (_, i) => uv.getY(i));
					expect(Math.min(...edges)).toBeLessThan(0.01);
					expect(Math.max(...edges)).toBeGreaterThan(0.99);
					root.add(new THREE.Mesh(geometry));
				}
				expect(new THREE.Box3().setFromObject(root, true)).toEqual(box);
			},
		);

test("refits reuse one hull-owned texture and material until trade-in", () => {
	const root = buildShipMesh("explorer", HULL_SPECS.explorer.variant).root;
	let allocations = 0;
	const makeMap = () => {
		allocations++;
		return new THREE.Texture();
	};
	for (let i = 0; i < 3; i++) paintHullNumber(root, "explorer", 47, makeMap);
	expect(allocations).toBe(1);
	const marks = root.getObjectsByProperty("name", "hull-number") as THREE.Mesh<
		THREE.BufferGeometry,
		THREE.MeshStandardMaterial
	>[];
	expect(marks).toHaveLength(2);
	const material = marks[0].material;
	expect(marks[1].material).toBe(material);
	const { freed } = disposeSubtree(root);
	for (const resource of [
		material,
		material.map!,
		...marks.map((m) => m.geometry),
	])
		expect(freed.has(resource)).toBe(true);
});
