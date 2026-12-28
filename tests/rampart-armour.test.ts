import { describe, expect, test } from "bun:test";
import * as THREE from "three";
import { HULL_SPECS } from "../src/hull";
import {
	FLANK_OFFSET_M,
	RAMPART_FITTING_KM,
	RAMPART_LOCK,
} from "../src/rampart-armour";
import { HABITAT_ROTOR_NAME, isLevelStandIn } from "../src/ship-detail";
import {
	HULL_REACH_KM,
	advanceAuthoredHabitat,
	authoredHullBuilder,
	buildShipMesh,
	installAuthoredHull,
	updateShipVisuals,
} from "../src/ship-mesh";
import {
	sevenShipFrameName,
	sevenShipLevelNames,
} from "../src/seven-ships-hulls";
import { activityModel } from "../src/station-crews";
import { useShippedSevenShips } from "./setup/seven-ships-hull";

await useShippedSevenShips();

const hull = () => {
	const root = buildShipMesh(
		"dreadnought",
		HULL_SPECS.dreadnought.variant,
	).root;
	root.updateMatrixWorld(true);
	return root;
};

const level = (root: THREE.Object3D, name: "full" | "reduced" | "outline") =>
	root.getObjectByName(
		sevenShipLevelNames("dreadnought")[name],
	) as THREE.Object3D;

const fittings = (under: THREE.Object3D) => {
	const out: THREE.Mesh[] = [];
	under.traverse((o) => {
		if (o instanceof THREE.Mesh && o.name.startsWith("fitting-")) out.push(o);
	});
	return out;
};

const shown = (object: THREE.Object3D) => {
	for (let at: THREE.Object3D | null = object; at; at = at.parent)
		if (!at.visible) return false;
	return true;
};

const seenFrom = (root: THREE.Object3D, km: number) => {
	const camera = new THREE.PerspectiveCamera();
	camera.position.set(km, 0, 0);
	camera.updateMatrixWorld(true);
	updateShipVisuals(root, km, "high");
	root.traverse((o) => {
		if (o instanceof THREE.LOD) o.update(camera);
	});
	return new Set(
		fittings(root)
			.filter(shown)
			.map((mesh) => mesh.name.split("-")[1]),
	);
};

describe("the Rampart's fittings (node #1688)", () => {
	test("every level carries the armour plates, so a detail change keeps them", () => {
		const root = hull();
		for (const name of ["full", "reduced", "outline"] as const)
			expect(
				fittings(level(root, name)).some((m) =>
					m.name.startsWith("fitting-plate-"),
				),
			).toBe(true);
	});

	test("finer fittings leave as the camera draws away", () => {
		const root = hull();
		expect(seenFrom(root, RAMPART_FITTING_KM.fine * 0.8)).toEqual(
			new Set(["plate", "fitting", "fine"]),
		);
		expect(seenFrom(root, RAMPART_FITTING_KM.fine * 1.5)).toEqual(
			new Set(["plate", "fitting"]),
		);
		expect(seenFrom(root, RAMPART_FITTING_KM.fitting * 1.5)).toEqual(
			new Set(["plate"]),
		);
		expect(seenFrom(root, 60 * HULL_REACH_KM.dreadnought)).toEqual(
			new Set(["plate"]),
		);
	});

	test("low quality drops the small hardware and keeps every lamp", () => {
		const root = hull();
		seenFrom(root, 0.3);
		updateShipVisuals(root, 0.3, "low");
		const names = fittings(level(root, "full"))
			.filter(shown)
			.map((m) => m.name);
		expect(names).not.toContain("fitting-fine-metal");
		expect(names).not.toContain("fitting-fine-text");
		expect(names).toContain("fitting-plate-glow");
	});

	test("fittings are drawn and never measured, and stay in the hull's own box", () => {
		const root = hull();
		const env = HULL_SPECS.dreadnought.env;
		for (const mesh of fittings(root)) {
			expect(isLevelStandIn(mesh)).toBe(true);
			const box = new THREE.Box3().setFromObject(mesh);
			const size = box.getSize(new THREE.Vector3());
			expect(size.x).toBeLessThan(env.beamKm);
			expect(size.y).toBeLessThan(env.heightKm);
			expect(size.z).toBeLessThan(env.lengthKm);
			const ray = new THREE.Raycaster(
				new THREE.Vector3(1, box.getCenter(new THREE.Vector3()).y, 0),
				new THREE.Vector3(-1, 0, 0),
			);
			expect(ray.intersectObject(mesh)).toEqual([]);
		}
	});

	test("the armour stays still while the habitat turns", () => {
		const root = hull();
		const before = fittings(root).map((m) => m.matrixWorld.toArray());
		advanceAuthoredHabitat(root, 6);
		root.updateMatrixWorld(true);
		expect(fittings(root).map((m) => m.matrixWorld.toArray())).toEqual(before);
		for (const mesh of fittings(root))
			for (let at = mesh.parent; at; at = at.parent)
				expect(at.name).not.toBe(HABITAT_ROTOR_NAME);
	});

	test("no fitting reaches into the volume the habitat sweeps", () => {
		const root = hull();
		const frame = root.getObjectByName(
			sevenShipFrameName("dreadnought"),
		) as THREE.Object3D;
		const toStudy = frame.matrixWorld.clone().invert();
		const v = new THREE.Vector3();
		const swept: { rMin: number; rMax: number; zMin: number; zMax: number }[] =
			[];
		level(root, "full")
			.getObjectByName(HABITAT_ROTOR_NAME)
			?.traverse((o) => {
				if (!(o instanceof THREE.Mesh)) return;
				const m = toStudy.clone().multiply(o.matrixWorld);
				const at = o.geometry.getAttribute("position");
				const index = o.geometry.getIndex();
				const count = index ? index.count : at.count;
				for (let i = 0; i < count; i += 3) {
					const radii: number[] = [];
					const zs: number[] = [];
					for (let k = 0; k < 3; k++) {
						v.fromBufferAttribute(
							at,
							index ? index.getX(i + k) : i + k,
						).applyMatrix4(m);
						radii.push(Math.hypot(v.x, v.y));
						zs.push(v.z);
					}
					swept.push({
						rMin: Math.min(...radii),
						rMax: Math.max(...radii),
						zMin: Math.min(...zs),
						zMax: Math.max(...zs),
					});
				}
			});
		expect(swept.length).toBeGreaterThan(0);
		const zMin = Math.min(...swept.map((s) => s.zMin));
		const zMax = Math.max(...swept.map((s) => s.zMax));
		for (const mesh of fittings(level(root, "full"))) {
			const m = toStudy.clone().multiply(mesh.matrixWorld);
			const at = mesh.geometry.getAttribute("position");
			for (let i = 0; i < at.count; i++) {
				v.fromBufferAttribute(at, i).applyMatrix4(m);
				if (v.z < zMin || v.z > zMax) continue;
				const r = Math.hypot(v.x, v.y);
				const inside = swept.some(
					(s) => v.z >= s.zMin && v.z <= s.zMax && r >= s.rMin && r <= s.rMax,
				);
				if (inside) throw Error(`${mesh.name} at ${v.toArray()}`);
			}
		}
	});
});

describe("the Rampart in the yard (node #1688)", () => {
	const yard = () => {
		const model = activityModel("yard");
		model.animate(0, 0.3, "high");
		model.root.updateMatrixWorld(true);
		return model;
	};

	const centreOf = (object: THREE.Object3D) =>
		new THREE.Box3().setFromObject(object, true).getCenter(new THREE.Vector3());

	const lockAt = (root: THREE.Object3D) =>
		new THREE.Vector3(
			57 - FLANK_OFFSET_M,
			RAMPART_LOCK.y,
			RAMPART_LOCK.z,
		).applyMatrix4(
			(
				root.getObjectByName(
					sevenShipFrameName("dreadnought"),
				) as THREE.Object3D
			).matrixWorld,
		);

	test("a technician holds the lock's rim, only on the serviced ship", () => {
		const { root } = yard();
		const technician = root.getObjectByName(
			"yard-technician",
		) as THREE.Object3D;
		expect(technician).toBeDefined();
		expect(shown(technician)).toBe(true);
		expect(centreOf(technician).distanceTo(lockAt(root))).toBeLessThan(0.004);
		expect(hull().getObjectByName("yard-technician")).toBeUndefined();
	});

	test("a Mite passes the lock clear of the armour and the technician", () => {
		const model = yard();
		const mite = () =>
			model.root.getObjectByName("yard-inspection") as THREE.Object3D;
		const armour = new THREE.Box3();
		const technician = new THREE.Box3();
		const at = new THREE.Box3();
		const path = new Set<string>();
		for (let time = 0; time < 120; time += 0.7) {
			model.animate(time, 0.3, "high");
			model.root.updateMatrixWorld(true);
			technician.setFromObject(
				model.root.getObjectByName("yard-technician") as THREE.Object3D,
				true,
			);
			at.setFromObject(mite(), true);
			expect(at.intersectsBox(technician)).toBe(false);
			for (const mesh of fittings(model.root)) {
				const positions = mesh.geometry.getAttribute("position");
				const v = new THREE.Vector3();
				armour.copy(at).expandByScalar(0.0001);
				mesh.geometry.computeBoundingBox();
				if (
					!armour.intersectsBox(
						(mesh.geometry.boundingBox as THREE.Box3)
							.clone()
							.applyMatrix4(mesh.matrixWorld),
					)
				)
					continue;
				for (let i = 0; i < positions.count; i++) {
					v.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld);
					if (armour.containsPoint(v)) throw Error(`${mesh.name} at ${time}`);
				}
			}
			path.add(
				centreOf(mite())
					.toArray()
					.map((c) => c.toFixed(3))
					.join(),
			);
		}
		expect(path.size).toBeGreaterThan(5);
	});

	test("the service crew leaves with distance and returns after the model swaps in", () => {
		const model = yard();
		const crew = () =>
			model.root.getObjectByName("yard-service") as THREE.Object3D;
		model.animate(1, 5, "high");
		expect(crew().visible).toBe(false);
		model.animate(1, 0.5, "low");
		expect(crew().visible).toBe(true);
		const builder = authoredHullBuilder("dreadnought");
		try {
			installAuthoredHull("dreadnought", undefined);
			const standIn = activityModel("yard");
			standIn.animate(0, 0.3, "high");
			expect(standIn.root.getObjectByName("yard-service")).toBeUndefined();
			installAuthoredHull("dreadnought", builder);
			standIn.animate(0, 0.3, "high");
			expect(standIn.root.getObjectByName("yard-service")).toBeDefined();
		} finally {
			installAuthoredHull("dreadnought", builder);
		}
	});
});
