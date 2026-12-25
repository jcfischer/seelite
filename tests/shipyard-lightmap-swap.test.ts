import { describe, expect, test } from "bun:test";
import * as THREE from "three";
import {
	applyShipyardLightmap,
	replaceShipyardLightmap,
} from "../src/shipyard-flight";

function lightmappedTemplate() {
	const geometry = new THREE.BufferGeometry();
	geometry.setAttribute(
		"uv1",
		new THREE.BufferAttribute(new Float32Array(2), 2),
	);
	const material = new THREE.MeshStandardMaterial();
	const root = new THREE.Group();
	root.add(new THREE.Mesh(geometry, material));
	return { root, material };
}

describe("a shipyard lightmap swapped for its streamed copy", () => {
	test("a yard applied after the swap reads the streamed copy, not the closed original", () => {
		const whole = new THREE.Texture();
		const copy = new THREE.Texture();
		replaceShipyardLightmap(whole, copy);
		const { root, material } = lightmappedTemplate();
		applyShipyardLightmap(root, whole);
		expect(material.lightMap).toBe(copy);
	});

	test("a yard applied before the swap moves to the copy at the swap", () => {
		const whole = new THREE.Texture();
		const copy = new THREE.Texture();
		const { root, material } = lightmappedTemplate();
		applyShipyardLightmap(root, whole);
		replaceShipyardLightmap(whole, copy);
		expect(material.lightMap).toBe(copy);
	});
});
