import { expect, test } from "bun:test";
import * as THREE from "three";
import { bakeHullAO, hullAOReady } from "../src/hull-ao";
import { buildShipMesh } from "../src/ship-mesh";

async function corner(wall: boolean) {
	const group = new THREE.Group();
	const floor = new THREE.Mesh(
		new THREE.BoxGeometry(2, 0.2, 2, 20, 1, 20),
		new THREE.MeshStandardMaterial(),
	);
	group.add(floor);
	if (wall) {
		const side = new THREE.Mesh(
			new THREE.BoxGeometry(0.2, 1, 2),
			floor.material,
		);
		side.position.set(-0.1, 0.6, 0);
		group.add(side);
	}
	await bakeHullAO(group, wall ? "corner" : "box");
	return floor.geometry.getAttribute("hullAO");
}
test("a wall shades the join but not the far edge of the deck", async () => {
	const ao = await corner(true);
	const pos = new THREE.BoxGeometry(2, 0.2, 2, 20, 1, 20).attributes;
	function sample(x: number) {
		for (let i = 0; i < ao.count; i++)
			if (
				Math.abs(pos.position.getX(i) - x) < 0.001 &&
				pos.position.getZ(i) === 0 &&
				pos.normal.getY(i) === 1
			)
				return ao.getX(i);
		throw new Error("missing floor sample");
	}
	expect(sample(0.1)).toBeGreaterThan(0.15);
	expect(sample(0.9)).toBeLessThan(0.03);
	expect((await corner(true)).array).toBe(ao.array);
});
test("a convex box does not occlude itself", async () => {
	const ao = await corner(false);
	expect(Math.max(...ao.array)).toBeLessThan(0.03);
});

for (const id of ["courier", "explorer"] as const) {
	test(
		id + " carries cached occlusion and shades only indirect light",
		async () => {
			async function sampleHull() {
				const { root } = buildShipMesh(id, "a");
				await hullAOReady();
				const meshes: THREE.Mesh[] = [];
				root.traverse((m) => {
					if (m instanceof THREE.Mesh && m.geometry.attributes.hullAO)
						meshes.push(m);
				});
				expect(meshes.length).toBeGreaterThan(0);
				let darkest = 0;
				for (const mesh of meshes) {
					const ao = mesh.geometry.attributes.hullAO;
					expect(ao.count).toBe(mesh.geometry.attributes.position.count);
					for (let i = 0; i < ao.count; i++)
						darkest = Math.max(darkest, ao.getX(i));
				}
				expect(darkest).toBeGreaterThan(0.25);
				const mesh = meshes[0];
				const material = [mesh.material].flat()[0];
				const shader = {
					...THREE.ShaderLib.standard,
					uniforms: {},
				} as THREE.WebGLProgramParametersWithUniforms;
				material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
				expect(shader.vertexShader).toContain("vHullAO=hullAO*hullFade");
				expect(shader.uniforms.hullFade.value).toBe(1);
				expect(shader.fragmentShader).toContain(
					"reflectedLight.indirectDiffuse *= 1.0-vHullAO",
				);
				expect(shader.fragmentShader).toContain(
					"reflectedLight.indirectSpecular *= 1.0-vHullAO",
				);
				return mesh.geometry.attributes.hullAO.array;
			}
			expect(await sampleHull()).toBe(await sampleHull());
		},
	);
}

test("publication precedes the bake and repeated placements keep their own result", async () => {
	const geometry = new THREE.BoxGeometry(1, 1, 1, 10, 10, 10);
	const material = new THREE.MeshStandardMaterial();
	const key = {};
	function build() {
		const root = new THREE.Group();
		const parts = [0, 1, 4].map((x) => {
			const mesh = new THREE.Mesh(geometry, material);
			mesh.position.x = x;
			root.add(mesh);
			return mesh;
		});
		const done = bakeHullAO(root, key);
		return { parts, done, root };
	}
	const a = build(),
		b = build();
	expect(a.parts[1].geometry).not.toBe(geometry);
	expect(a.parts[1].geometry).toBe(b.parts[1].geometry);
	expect((geometry.attributes.hullAO as THREE.BufferAttribute).version).toBe(0);
	a.root.position.setScalar(100);
	a.root.updateMatrixWorld();
	await a.done;
	expect((geometry.attributes.hullAO as THREE.BufferAttribute).version).toBe(1);
	expect(Math.max(...geometry.attributes.hullAO.array)).toBeGreaterThan(20);
	expect(Math.max(...a.parts[2].geometry.attributes.hullAO.array)).toBe(0);
});

test("a failed bake leaves the key available to a healthy build", async () => {
	const key = {};
	const mesh = new THREE.Mesh(
		new THREE.BoxGeometry(),
		new THREE.MeshStandardMaterial(),
	);
	const first = bakeHullAO(mesh, key);
	mesh.geometry.deleteAttribute("position");
	expect(await first.catch((error) => error)).toBeInstanceOf(TypeError);
	mesh.geometry = new THREE.BoxGeometry();
	await bakeHullAO(mesh, key);
	expect(
		(mesh.geometry.attributes.hullAO as THREE.BufferAttribute).version,
	).toBe(1);
});
