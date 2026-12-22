import { expect, test } from "bun:test";
import * as THREE from "three";
import { createIndustrialCoriolisBuilder } from "../src/coriolis-flight";

function compile(mesh: THREE.Mesh) {
	const material = mesh.material as THREE.MeshStandardMaterial;
	const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
	material.onBeforeCompile(
		shader as THREE.WebGLProgramParametersWithUniforms,
		{} as THREE.WebGLRenderer,
	);
	return { material, shader, key: material.customProgramCacheKey() };
}

function fixture() {
	const template = new THREE.Group();
	const map = new THREE.Texture();
	const geometry = new THREE.BoxGeometry(800, 800, 800);
	for (const name of [
		"structural-graphite",
		"worn-alloy",
		"ochre-safety-paint",
		"recess-and-radiator",
		"navigation-red",
	]) {
		const material = new THREE.MeshStandardMaterial({ name, map });
		const mesh = new THREE.Mesh(geometry, material);
		mesh.name = name;
		template.add(mesh);
	}
	const sharedGraphite = template.children[0] as THREE.Mesh<
		THREE.BoxGeometry,
		THREE.MeshStandardMaterial
	>;
	const copy = sharedGraphite.clone();
	copy.name = "second-graphite-mesh";
	template.add(copy);
	const unmapped = new THREE.Mesh(
		geometry,
		new THREE.MeshStandardMaterial({ name: "worn-alloy" }),
	);
	unmapped.name = "unmapped";
	const lamp = new THREE.Mesh(
		geometry,
		new THREE.MeshStandardMaterial({
			name: "structural-graphite",
			map,
			emissive: 0x550000,
		}),
	);
	lamp.name = "emissive-graphite";
	const build = createIndustrialCoriolisBuilder(template);
	template.add(unmapped, lamp);
	const detail = new THREE.Group();
	const detailFace = new THREE.Mesh(geometry, sharedGraphite.material.clone());
	detailFace.name = "late-graphite";
	detail.add(detailFace);
	const first = build(1, 0);
	build.addDetail(detail);
	const second = build(2, 0);
	const get = (station: typeof first, name: string) =>
		compile(station.root.getObjectByName(name) as THREE.Mesh);
	return { first, second, get, map, sharedGraphite };
}

test("Coriolis weathering composes with planetshine and the mapped finishes", () => {
	const { first, get, map } = fixture();
	const graphite = get(first, "structural-graphite");
	const alloy = get(first, "worn-alloy");
	for (const patched of [graphite, alloy]) {
		const { shader, material, key } = patched;
		expect(shader.fragmentShader).toContain("parentTint");
		expect(shader.fragmentShader).toContain("diffuseColor.rgb / max(diffuse");
		expect(shader.fragmentShader).toContain("if (lipInfluence > 0.0)");
		expect(shader.fragmentShader).toContain("smoothstep(442.0, 444.0");
		expect(shader.fragmentShader.match(/float cleanMetal/g)).toHaveLength(1);
		expect(shader.vertexShader).toContain("coriolisLipFacing = abs(normal.z)");
		expect(material.map).toBe(map);
		expect(material.bumpMap).toBe(map);
		expect(key).toContain("|coriolis-weathered-steel|");
	}
	expect(graphite.shader.fragmentShader).toContain("vec3(1.94, 1.98, 2.06)");
	expect(alloy.shader.fragmentShader).toContain("vec3(1.48, 1.56, 1.63)");
	expect(graphite.key).not.toBe(alloy.key);
});

test("Coriolis weathering leaves other surfaces and guidance materials alone", () => {
	const { first, get } = fixture();
	for (const name of [
		"ochre-safety-paint",
		"recess-and-radiator",
		"navigation-red",
	]) {
		expect(get(first, name).shader.fragmentShader).not.toContain(
			"float cleanMetal",
		);
	}
	for (const name of ["unmapped", "emissive-graphite"]) {
		expect(get(first, name).shader.fragmentShader).not.toContain(
			"float cleanMetal",
		);
	}
});

test("Coriolis weathering reuses local materials and isolates each station", () => {
	const { first, second, get, sharedGraphite } = fixture();
	const graphite = get(first, "structural-graphite");
	expect(get(first, "second-graphite-mesh").material).toBe(graphite.material);
	expect(get(first, "late-graphite").material).toBe(graphite.material);
	const secondGraphite = get(second, "structural-graphite");
	expect(secondGraphite.key).toBe(graphite.key);
	expect(secondGraphite.material).not.toBe(graphite.material);
	expect(secondGraphite.shader.uniforms).not.toBe(graphite.shader.uniforms);
	expect(compile(sharedGraphite).shader.fragmentShader).not.toContain(
		"float cleanMetal",
	);
});
