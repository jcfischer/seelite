import { useShippedSevenShips } from "./setup/seven-ships-hull";
import { expect, test } from "bun:test";
import * as THREE from "three";
import { buildDerelictMesh, disposeDerelict } from "../src/derelict-mesh";
import { drawnHullBox } from "../src/derelict-tear";
import { crushCorner } from "../src/hull-crush";
import { HULL_SPECS } from "../src/hull";
import { buildShipMesh } from "../src/ship-mesh";

await useShippedSevenShips();

const CORNER = new THREE.Vector3(0, 0, 0);
const RADIUS_KM = 0.019;

function panel(segments = 1) {
	const geometry = new THREE.PlaneGeometry(0.04, 0.04, segments, segments);
	geometry.rotateX(Math.PI / 2).translate(0, 0.003, 0);
	const root = new THREE.Group();
	const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial());
	root.add(mesh);
	return { root, mesh, geometry };
}

function triangles(mesh: THREE.Mesh) {
	const { position, normal } = mesh.geometry.attributes;
	const index = mesh.geometry.index!;
	return Array.from({ length: index.count / 3 }, (_, t) => {
		const at = [0, 1, 2].map((k) => index.getX(t * 3 + k));
		const p = at.map((i) =>
			new THREE.Vector3().fromBufferAttribute(position, i),
		);
		const n = at.map((i) => new THREE.Vector3().fromBufferAttribute(normal, i));
		return { at, p, n, face: new THREE.Triangle(p[0], p[1], p[2]) };
	});
}

test("a flat panel is split and folded, and its normals follow the folds", () => {
	const { root, mesh } = panel();
	crushCorner(root, CORNER, RADIUS_KM);
	const near = triangles(mesh).filter(
		({ p }) => Math.max(...p.map((v) => v.length())) < RADIUS_KM * 0.5,
	);
	expect(near.length).toBeGreaterThan(200);
	const flat = new THREE.Vector3(0, -1, 0);
	const faces = near.map(({ face }) => face.getNormal(new THREE.Vector3()));
	const bent = faces.filter((f) => f.angleTo(flat) > 0.2).length;
	expect(bent / near.length).toBeGreaterThan(0.4);
	const off = near.map(({ n }, i) =>
		Math.min(...n.map((v) => v.angleTo(faces[i]))),
	);
	off.sort((a, b) => a - b);
	expect(off[Math.floor(off.length * 0.75)]).toBeLessThan(0.15);
});

test("the split leaves no crack and the UVs stay on their metal", () => {
	const { root, mesh } = panel(3);
	crushCorner(root, CORNER, RADIUS_KM);
	const uses = new Map<string, number>();
	const key = (v: THREE.Vector3) =>
		[v.x, v.y, v.z].map((n) => Math.round(n * 1e8)).join();
	for (const { p } of triangles(mesh))
		for (let k = 0; k < 3; k++) {
			const edge = [key(p[k]), key(p[(k + 1) % 3])].sort().join("|");
			uses.set(edge, (uses.get(edge) ?? 0) + 1);
		}
	const { position, uv } = mesh.geometry.attributes;
	expect(uv.count).toBe(position.count);
	expect(Math.max(...uses.values())).toBe(2);
	const rim = [...uses].filter(([, n]) => n === 1).length;
	const interior = [...uses].filter(([, n]) => n === 2).length;
	expect(rim).toBeLessThan(interior / 4);
	const used = new Set(triangles(mesh).flatMap(({ at }) => at));
	expect(used.size).toBeGreaterThan(200);
	expect(Math.max(...uv.array)).toBeLessThanOrEqual(1);
});

test("nothing outside the dent moves, and the shared geometry is untouched", () => {
	const { root, mesh, geometry } = panel(8);
	const before = Float32Array.from(geometry.attributes.position.array);
	crushCorner(root, CORNER, RADIUS_KM);
	expect(geometry.attributes.position.array).toEqual(before);
	expect(mesh.geometry).not.toBe(geometry);
	const after = mesh.geometry.attributes.position;
	for (let i = 0; i < geometry.attributes.position.count; i++) {
		const was = new THREE.Vector3().fromArray(before, i * 3);
		if (was.length() > RADIUS_KM)
			expect(
				was.distanceTo(new THREE.Vector3().fromBufferAttribute(after, i)),
			).toBe(0);
	}
	const far = panel();
	crushCorner(far.root, new THREE.Vector3(1, 1, 1), RADIUS_KM);
	expect(far.mesh.geometry).toBe(far.geometry);
});

test("a crushed freighter stays inside the hull it was", () => {
	const whole = drawnHullBox(
		buildShipMesh("freighter", HULL_SPECS.freighter.variant).root,
	).expandByScalar(1e-6);
	const wreck = buildDerelictMesh("freighter", "collision");
	expect(whole.containsBox(drawnHullBox(wreck))).toBe(true);
	disposeDerelict(wreck);
});
