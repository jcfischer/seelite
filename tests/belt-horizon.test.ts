import { test, expect } from "bun:test";
import * as THREE from "three";
import { generateGalaxy } from "../src/galaxy";
import { generateContents } from "../src/system";
import { fieldCentre } from "../src/asteroid-field";
import { liveFields } from "../src/live-fields";
import { beltCluster } from "../src/belt-field";
import { beltGantrySolids, gantryParts } from "../src/belt-gantry";
import { BeltHorizon } from "../src/belt-horizon";
import { v3, sub } from "../src/vec3";

test("Kiln's ribbon stays on its co-moving frame through flyby, leaves giants clear and disposes on jump", () => {
	const r = generateGalaxy(6218014, 0).systems[37];
	const plans = liveFields(r, generateContents(r));
	const clusters = plans.filter(beltCluster);
	expect(clusters.map((p) => p.id)).toEqual([
		"field-02",
		"field-04",
		"field-05",
		"field-07",
		"field-08",
		"field-10",
		"field-11",
		"field-13",
	]);
	const [kiln, shoal] = clusters;
	const h = new BeltHorizon(r, clusters);
	const scene = new THREE.Scene();
	scene.add(h.root);
	expect(h.root.visible).toBe(false);
	const camera = sub(fieldCentre(kiln, 10), v3(3, 4, 5));
	h.update(camera, 10, 900);
	expect(h.root.visible).toBe(true);
	expect(h.root.position.toArray()).toEqual([3, 4, 5]);
	const points = h.points.geometry.getAttribute("position");
	const first = points.getX(0);
	const slice = h.points.geometry.drawRange.count;
	expect(slice).toBeGreaterThan(0);
	expect(slice).toBeLessThan(points.count);
	for (let i = 1; i < Math.ceil(points.count / slice); i++) {
		h.update(camera, 10, 900);
		expect(h.points.geometry.drawRange.count).toBe(
			Math.min(points.count, slice * (i + 1)),
		);
	}
	expect(points.getX(0)).toBe(first);
	let near = 0,
		left = 0,
		right = 0;
	for (let i = 0; i < points.count; i++) {
		if (Math.abs(points.getX(i)) < 20) near++;
		if (points.getX(i) < -1000) left++;
		if (points.getX(i) > 1000) right++;
	}
	expect(Math.min(left, right)).toBeGreaterThan(300);
	expect(near).toBeGreaterThan(3000);
	const radii = h.points.geometry.getAttribute("radius");
	let resolved = 0;
	for (let i = 0; i < points.count; i++) {
		if (Math.abs(points.getX(i)) < 50 && (radii.getX(i) * 2 * 900) / 50 >= 1)
			resolved++;
	}
	expect(resolved).toBeGreaterThan(3500);
	expect(h.points.material.uniforms.pixels.value).toBe(900);
	const anchor = h.root.getObjectByName("belt-gantry")!;
	const world = anchor.getWorldPosition(new THREE.Vector3());
	const solid = beltGantrySolids(clusters, camera, 10, 0)[0];
	const offset = sub(solid.motion.start.origin, camera);
	expect(
		world.distanceTo(new THREE.Vector3(offset.x, offset.y, offset.z)),
	).toBeLessThan(1e-6);
	expect(
		anchor.children.reduce((n, m) => n + (m as THREE.InstancedMesh).count, 0),
	).toBe(gantryParts.length);
	h.update(fieldCentre(plans.find((p) => p.id === "field-03")!, 11), 11, 700);
	expect(h.root.visible).toBe(false);
	h.update(fieldCentre(shoal, 12), 12, 700);
	expect(h.points.geometry.drawRange.count).toBe(slice);
	expect(points.getX(0)).not.toBe(first);
	h.update(fieldCentre(kiln, 13), 13, 700);
	expect(points.getX(0)).toBe(first);
	expect(h.points.material.uniforms.pixels.value).toBe(700);
	h.dispose();
	expect(scene.children).toHaveLength(0);
});
