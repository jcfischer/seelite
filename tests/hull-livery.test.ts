import { expect, test } from "bun:test";
import * as THREE from "three";
import { COURIER_LEVEL_NAMES } from "../src/courier-hull";
import { HULL_SPECS } from "../src/hull";
import { applyHullLivery } from "../src/hull-livery";
import { buildShipMesh, LONGWALL_LEVEL_NAMES } from "../src/ship-mesh";

for (const [role, names, structure, panels] of [
	["courier", COURIER_LEVEL_NAMES, 0x243948, 0x42788d],
	["miner", LONGWALL_LEVEL_NAMES, 0x463930, 0xad7541],
] as const) {
	test(`${role} shares its painted panels across detail levels in one marking frame`, () => {
		const { root } = buildShipMesh(role, HULL_SPECS[role].variant);
		root.updateMatrixWorld(true);
		const paints = new Map<string, THREE.MeshStandardMaterial>();
		const untouched = new Set<string>();
		for (const name of Object.values(names)) {
			const level = root.getObjectByName(name)!;
			const toLevel = level.matrixWorld.clone().invert();
			const fixed = new Set<string>();
			level.traverse((mesh) => {
				if (!(mesh instanceof THREE.Mesh)) return;
				const m = mesh.material as THREE.MeshStandardMaterial;
				if (
					!/^(blue-grey-\d|pale-steel-\d|dark-structure|machined-alloy)$/.test(
						m.name,
					)
				) {
					expect(m.userData.liverySplices).toBeUndefined();
					if (
						m instanceof THREE.MeshStandardMaterial &&
						!m.transparent &&
						!(m.emissive.getHex() && m.emissiveIntensity > 0)
					) {
						expect(m.customProgramCacheKey()).toBe(
							THREE.Material.prototype.onBeforeCompile.toString() + "-hullAO",
						);
						expect(m.transparent).toBe(false);
						expect(mesh.geometry.attributes.hullAO).toBeDefined();
					} else {
						expect(m.onBeforeCompile).toBe(
							THREE.Material.prototype.onBeforeCompile,
						);
					}
					untouched.add(m.name);
					return;
				}
				expect(m.customProgramCacheKey()).toBe(`hull-livery-${role}-hullAO`);
				if (!paints.has(m.name)) paints.set(m.name, m);
				expect(m).toBe(paints.get(m.name)!);
				if (m.name === "dark-structure")
					expect(m.color.getHex()).toBe(structure);
				if (m.name.startsWith("blue-grey"))
					expect(m.color.getHex()).toBe(panels);
				const frame = toLevel.clone().multiply(mesh.matrixWorld);
				if (frame.elements[14] > 1) {
					mesh.geometry.computeBoundingBox();
					expect(mesh.geometry.boundingBox.max.z).toBeLessThan(6.4);
					return;
				}
				frame.elements.forEach((value, i) =>
					expect(value).toBeCloseTo(new THREE.Matrix4().elements[i], 5),
				);
				fixed.add(m.name);
			});
			expect(fixed.has("dark-structure")).toBe(true);
		}
		expect(paints.has("blue-grey-1")).toBe(true);
		expect(untouched.has("canopy-glass")).toBe(true);
		expect(untouched.has("amber-lamp")).toBe(true);
	});
}

test("paint keeps the grime, wear and normal maps and leaves powered surfaces alone", () => {
	const material = new THREE.MeshStandardMaterial({
		name: "blue-grey-1",
		map: new THREE.Texture(),
		roughnessMap: new THREE.Texture(),
		normalMap: new THREE.Texture(),
	});
	const original = material.clone();
	applyHullLivery(material, "courier");
	expect(material.map).toBe(original.map);
	expect(material.roughnessMap).toBe(original.roughnessMap);
	expect(material.normalMap).toBe(original.normalMap);
	for (const lamp of [
		new THREE.MeshStandardMaterial({ emissive: 0xff8000 }),
		new THREE.MeshStandardMaterial({ emissiveMap: new THREE.Texture() }),
	]) {
		lamp.name = "blue-grey-1";
		applyHullLivery(lamp, "miner");
		expect(lamp.color.getHex()).toBe(0xffffff);
		expect(lamp.onBeforeCompile).toBe(THREE.Material.prototype.onBeforeCompile);
	}
});

for (const role of ["courier", "miner"] as const) {
	test(`${role} markings land in both stages of the shipped standard shader`, () => {
		const material = new THREE.MeshStandardMaterial({ name: "dark-structure" });
		applyHullLivery(material, role);
		const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
		material.onBeforeCompile(
			shader as THREE.WebGLProgramParametersWithUniforms,
			{} as THREE.WebGLRenderer,
		);
		expect(material.userData.liverySplices).toEqual({
			"vertex #include <begin_vertex>": true,
			"fragment #include <roughnessmap_fragment>": true,
		});
		expect(shader.vertexShader).toContain("hullPoint = position;");
		expect(shader.fragmentShader).toContain("serviceBand * paint");
		expect(shader.fragmentShader.includes("fract(phase)")).toBe(
			role === "miner",
		);
	});
}
