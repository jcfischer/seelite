import { expect, test } from "bun:test";
import * as THREE from "three";
import { HULL_SPECS } from "../src/hull";
import { HABITAT_ROTOR_NAME, isLevelStandIn } from "../src/ship-detail";
import {
	authoredHullBuilder,
	buildShipMesh,
	installAuthoredHull,
} from "../src/ship-mesh";
import {
	sevenShipFrameName,
	sevenShipLevelNames,
} from "../src/seven-ships-hulls";
import { activityModel } from "../src/station-crews";
import { useShippedSevenShips } from "./setup/seven-ships-hull";
import { useShippedInterceptorHull } from "./setup/interceptor-hull";
await useShippedSevenShips();
await useShippedInterceptorHull();

function get(root: THREE.Object3D, name: string) {
	const found = root.getObjectByName(name);
	if (!found) throw Error("Missing " + name);
	return found;
}
const carrier = () => buildShipMesh("carrier", HULL_SPECS.carrier.variant).root;
const names = sevenShipLevelNames("carrier");
test("the Bastion's fixed fittings stay clear of the swept habitat on every level", () => {
	const root = carrier();
	expect(root.getObjectByName("carrier-service")).toBeUndefined();
	for (const name of Object.values(names)) {
		const model = get(root, name);
		model.removeFromParent().updateMatrixWorld(true);
		const fittings = get(model, "bastion-fittings");
		expect(fittings.parent).toBe(model);
		const rotor = get(model, HABITAT_ROTOR_NAME);
		expect(rotor.userData.rotationRPM).toBe(2.5);
		const ring = new THREE.Box3().setFromObject(rotor, true);
		const plates = get(fittings, "fitting-plate-metal");
		expect(isLevelStandIn(plates)).toBe(true);
		const box = new THREE.Box3().setFromObject(fittings, true);
		expect(box.min.z).toBeGreaterThan(ring.max.z);
		expect(box.max.z).toBeLessThan(184.36);
		expect(box.min.x).toBeLessThan(-56);
		expect(box.max.x).toBeGreaterThan(56);
	}
});
test("trade activity honours station detail overrides, low quality and the shared habitat clock", () => {
	const model = activityModel("carrier");
	const camera = new THREE.PerspectiveCamera();
	const shown = (km: number, quality: "high" | "low" = "high") => {
		model.animate(km * 3, km, quality);
		camera.position.set(km, 0, 0);
		camera.updateMatrixWorld(true);
		model.root.updateMatrixWorld(true);
		model.root.traverse((o) => {
			if (o instanceof THREE.LOD) o.update(camera);
		});
		const visible = new Set<string>();
		model.root.traverseVisible((o) => {
			visible.add(o.name);
		});
		return visible;
	};
	expect(shown(9).has(names.outline)).toBe(true);
	expect(shown(2).has(names.reduced)).toBe(true);
	expect(shown(0.84).has(names.full)).toBe(true);
	expect(shown(1.4).has("interceptor-hull-outline")).toBe(true);
	expect(shown(0.48).has("interceptor-hull-reduced")).toBe(true);
	expect(shown(0.08).has("interceptor-hull-model")).toBe(true);
	expect(shown(0.3).has("fitting-fine-metal")).toBe(true);
	expect(shown(0.3, "low").has("fitting-fine-metal")).toBe(false);
	expect(shown(0.3, "low").has("fitting-plate-glow")).toBe(true);
	for (const t of [0, 6, 12, 18, 24]) {
		model.animate(t, t === 12 ? 9 : 0.2, "high");
		for (const name of Object.values(names)) {
			const level = get(model.root, name);
			const phase = get(level, HABITAT_ROTOR_NAME).rotation.z;
			expect(Math.cos(phase - (t * Math.PI) / 12)).toBeCloseTo(1, 8);
			expect(get(level, "bastion-fittings").rotation.z).toBeCloseTo(0);
		}
	}
});
test("parked Lance and service crew follow independent model installs on the parked carrier", () => {
	const bastion = authoredHullBuilder("carrier"),
		lance = authoredHullBuilder("interceptor");
	try {
		installAuthoredHull("carrier", undefined);
		installAuthoredHull("interceptor", undefined);
		const model = activityModel("carrier");
		model.animate(0, 0.3, "high");
		expect(model.root.getObjectByName("carrier-service")).toBeUndefined();
		installAuthoredHull("carrier", bastion);
		model.animate(0, 0.3, "high");
		const frame = get(model.root, sevenShipFrameName("carrier"));
		const crew = get(frame, "carrier-service");
		expect(crew.getObjectByName("parked-lance")).toBeUndefined();
		expect(get(crew, "carrier-technician").visible).toBe(true);
		const mite = get(crew, "carrier-inspection"),
			start = mite.position.clone();
		installAuthoredHull("interceptor", lance);
		model.animate(5, 0.3, "high");
		expect(mite.position.distanceTo(start)).toBeGreaterThan(5);
		const secured = get(crew, "parked-lance");
		crew.removeFromParent().updateMatrixWorld(true);
		const box = new THREE.Box3().setFromObject(secured, true);
		const mounts = get(crew, "lance-cradles");
		const full = get(secured, "interceptor-hull-model");
		for (const z of [65, 92]) {
			const ray = new THREE.Raycaster(
				new THREE.Vector3(-17, 40, z),
				new THREE.Vector3(0, 1, 0),
			);
			const underside = ray.intersectObject(full)[0].point.y;
			const down = new THREE.Raycaster(
				new THREE.Vector3(-17, 56, z),
				new THREE.Vector3(0, -1, 0),
			);
			const hits: THREE.Intersection[] = [];
			THREE.Mesh.prototype.raycast.call(mounts as THREE.Mesh, down, hits);
			const top = Math.max(...hits.map((hit) => hit.point.y));
			expect(top).toBeGreaterThanOrEqual(underside);
			expect(top - underside).toBeLessThan(0.22);
		}
		expect(box.getSize(new THREE.Vector3()).z).toBeCloseTo(62.4, 0);
		expect(box.min.y).toBeGreaterThan(43.9);
		expect(box.max.x).toBeLessThan(0);
		expect(box.min.z).toBeGreaterThan(48);
		expect(box.max.z).toBeLessThan(118);
		model.animate(9, 5, "high");
		expect(crew.visible).toBe(false);
		model.animate(20, 0.2, "low");
		expect(crew.visible).toBe(true);
		expect(get(crew, "parked-lance")).toBe(secured);
	} finally {
		installAuthoredHull("carrier", bastion);
		installAuthoredHull("interceptor", lance);
	}
});

test("the Mite passes outside the ribs and tether throughout one turn", () => {
	const model = activityModel("carrier");
	model.animate(0, 0.2, "high");
	const frame = get(model.root, sevenShipFrameName("carrier"));
	const tech = get(frame, "carrier-technician"),
		mite = get(frame, "carrier-inspection");
	const local = new THREE.Matrix4();
	const cage = new THREE.Box3();
	let min = Infinity,
		max = -Infinity;
	for (let tick = 0; tick <= 96; tick++) {
		model.animate(tick / 4, 0.2, "high");
		model.root.updateMatrixWorld(true);
		local.copy(frame.matrixWorld).invert();
		cage.makeEmpty();
		mite.traverse((o) => {
			if (!(o instanceof THREE.Mesh)) return;
			if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
			cage.union(
				o.geometry.boundingBox
					.clone()
					.applyMatrix4(local.clone().multiply(o.matrixWorld)),
			);
		});
		expect(cage.min.x).toBeGreaterThan(61.3);
		expect(cage.min.z).toBeGreaterThan(0);
		expect(
			new THREE.Box3()
				.setFromObject(tech, true)
				.intersectsBox(new THREE.Box3().setFromObject(mite, true)),
		).toBe(false);
		min = Math.min(min, mite.position.z);
		max = Math.max(max, mite.position.z);
	}
	expect(max - min).toBeGreaterThan(26);
});
