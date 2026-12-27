import { expect, test } from "bun:test";
import * as THREE from "three";
import { buildStationForm } from "../src/station-mesh";
import { castRaysByBlock } from "./helpers/block-rays";

test("a cast by block reports exactly the hits of a plain cast", () => {
	const { root } = buildStationForm("trade", "f", 0x9aa6b2, 0, 17);
	root.updateMatrixWorld(true);
	const casters: THREE.Raycaster[] = [];
	for (let i = 0; i < 90; i++) {
		const turn = i * 2.399963;
		const from = new THREE.Vector3(Math.cos(turn), Math.sin(turn), 0)
			.multiplyScalar(0.5 + (i % 7) * 0.5)
			.setZ(3 - i / 15);
		const to = new THREE.Vector3(
			Math.sin(i),
			Math.cos(i * 1.7),
			Math.sin(i * 2.3),
		);
		casters.push(
			new THREE.Raycaster(
				from,
				to.sub(from).normalize(),
				0,
				i % 3 === 0 ? 1.5 : undefined,
			),
		);
	}
	const hits = () =>
		casters.map((caster) =>
			caster
				.intersectObject(root, true)
				.map((h) => [h.object.uuid, h.distance, h.faceIndex, h.instanceId]),
		);
	const plain = hits();
	expect(plain.filter((h) => h.length).length).toBeGreaterThan(30);
	castRaysByBlock(root);
	const heavy: THREE.Object3D[] = [];
	root.traverse((o) => {
		if (Object.hasOwn(o, "raycast")) heavy.push(o);
	});
	expect(heavy.length).toBeGreaterThan(0);
	expect(hits()).toEqual(plain);
});
