import { expect, test } from "bun:test";
import * as THREE from "three";
import { tetherOffset } from "../src/derelict";
import {
	buildDerelictInSlices,
	disposeDerelict,
	disposeWreckContainer,
} from "../src/derelict-mesh";
import { alignRecovery, buildRecovery } from "../src/porter-recovery";

test("lost Porter keeps pale plating and an unbroken skin with the lights out", () => {
	const root = buildDerelictInSlices("freighter", "attack", true);
	expect(root.userData.torn).toBeNull();
	const plate = root.getObjectByName("pale-steel-0") as THREE.Mesh<
		THREE.BufferGeometry,
		THREE.MeshStandardMaterial
	>;
	expect(plate.material.color.r).toBeGreaterThan(0.52);
	root.traverse((o) => {
		if (o instanceof THREE.Mesh && o.material.emissive)
			expect(o.material.emissive.getHex()).toBe(0);
	});
	disposeDerelict(root);
});

test("fittings follow the tumbling Porter while distinct items keep their pickup centres", () => {
	const hull = buildDerelictInSlices("freighter", "none");
	hull.updateMatrixWorld(true);
	for (const [i, name] of ["pod", "cargo", "recorder"].entries()) {
		const offset = new THREE.Vector3().copy(tetherOffset("freighter", i));
		const item = buildRecovery(i);
		expect(item.name).toBe(name);
		expect(item.material.map?.isTexture).toBe(true);
		expect(item.material.roughnessMap?.isTexture).toBe(true);
		item.geometry.computeBoundingBox();
		const size = item.geometry.boundingBox!.getSize(new THREE.Vector3());
		expect(size.x * 1000).toBeCloseTo([8, 10, 6][i], 0);
		const ray = new THREE.Raycaster(
			offset.clone(),
			offset.clone().normalize().negate(),
		);
		const hit = ray.intersectObject(hull)[0].point;
		item.position.copy(offset);
		for (const angle of [0, 0.7, 1.9, 3.1]) {
			const rotation = new THREE.Quaternion().setFromAxisAngle(
				new THREE.Vector3(0, 1, 0),
				angle,
			);
			alignRecovery(item, rotation);
			const end = item
				.getObjectByName("anchor")!
				.getWorldPosition(new THREE.Vector3());
			expect(
				end.distanceTo(hit.clone().applyQuaternion(rotation)),
			).toBeLessThan(0.0004);
			const cable = item.getObjectByName("sleeved-cable")!;
			expect(cable.position.y).toBeGreaterThan(0.006);
			expect(
				cable.localToWorld(new THREE.Vector3(0, 1, 0)).distanceTo(end),
			).toBeLessThan(1e-7);
			expect(item.position.equals(offset)).toBe(true);
		}
		const disposed = new Set();
		item.traverse((o) => {
			if (o instanceof THREE.Mesh)
				o.geometry.addEventListener("dispose", () => disposed.add(o));
		});
		disposeWreckContainer(item);
		expect(disposed.size).toBe(3);
	}
	disposeDerelict(hull);
});
