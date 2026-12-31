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
import { REFIT } from "../src/refit-bay";
import { lightShipsByWorkLights } from "../src/ship-work-light";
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

const triangles = (mesh: THREE.Mesh, to: THREE.Matrix4) => {
	const at = mesh.geometry.getAttribute("position");
	const index = mesh.geometry.getIndex();
	const count = index ? index.count : at.count;
	const out: THREE.Triangle[] = [];
	for (let i = 0; i < count; i += 3) {
		const [a, b, c] = [0, 1, 2].map((k) =>
			new THREE.Vector3()
				.fromBufferAttribute(at, index ? index.getX(i + k) : i + k)
				.applyMatrix4(to),
		);
		out.push(new THREE.Triangle(a, b, c));
	}
	return out;
};

const clipZ = (points: THREE.Vector3[], keep: 1 | -1, z: number) =>
	points.flatMap((a, i) => {
		const b = points[(i + 1) % points.length];
		const da = keep * (a.z - z);
		const db = keep * (b.z - z);
		const kept = da >= 0 ? [a] : [];
		if (da * db < 0) kept.push(a.clone().lerp(b, da / (da - db)));
		return kept;
	});

const axisDistance = (points: THREE.Vector3[]) => {
	const turns = points.map((a, i) => {
		const b = points[(i + 1) % points.length];
		return Math.sign(a.x * b.y - a.y * b.x);
	});
	if (turns.every((s) => s > 0) || turns.every((s) => s < 0)) return 0;
	return Math.min(
		...points.map((a, i) => {
			const b = points[(i + 1) % points.length];
			const dx = b.x - a.x;
			const dy = b.y - a.y;
			const length = dx * dx + dy * dy;
			const t = length
				? THREE.MathUtils.clamp(-(a.x * dx + a.y * dy) / length, 0, 1)
				: 0;
			return Math.hypot(a.x + t * dx, a.y + t * dy);
		}),
	);
};

const ringOf = (points: THREE.Vector3[]) => ({
	rMin: axisDistance(points),
	rMax: Math.max(...points.map((p) => Math.hypot(p.x, p.y))),
	zMin: Math.min(...points.map((p) => p.z)),
	zMax: Math.max(...points.map((p) => p.z)),
});

type Ring = ReturnType<typeof ringOf>;

const entersRing = (face: THREE.Triangle, ring: Ring) => {
	const slab = clipZ(
		clipZ([face.a, face.b, face.c], 1, ring.zMin),
		-1,
		ring.zMax,
	);
	if (!slab.length) return false;
	const { rMin, rMax } = ringOf(slab);
	return rMin <= ring.rMax && rMax >= ring.rMin;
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
			const half = new THREE.Vector3(
				env.beamKm,
				env.heightKm,
				env.lengthKm,
			).multiplyScalar(0.5);
			expect(new THREE.Box3(half.clone().negate(), half).containsBox(box)).toBe(
				true,
			);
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
		const swept: Ring[] = [];
		level(root, "full")
			.getObjectByName(HABITAT_ROTOR_NAME)
			?.traverse((o) => {
				if (!(o instanceof THREE.Mesh)) return;
				for (const t of triangles(o, toStudy.clone().multiply(o.matrixWorld)))
					swept.push(ringOf([t.a, t.b, t.c]));
			});
		expect(swept.length).toBeGreaterThan(0);
		const hub = {
			rMin: Math.min(...swept.map((s) => s.rMin)),
			rMax: Math.max(...swept.map((s) => s.rMax)),
			zMin: Math.min(...swept.map((s) => s.zMin)),
			zMax: Math.max(...swept.map((s) => s.zMax)),
		};
		for (const mesh of fittings(level(root, "full"))) {
			const m = toStudy.clone().multiply(mesh.matrixWorld);
			for (const face of triangles(mesh, m))
				if (entersRing(face, hub) && swept.some((s) => entersRing(face, s)))
					throw Error(`${mesh.name} at ${face.a.toArray()}`);
		}
	});

	test("a face crossing the swept ring counts with every vertex outside it", () => {
		const ring = { rMin: 4, rMax: 6, zMin: -1, zMax: 1 };
		const face = (x: number, z: number) =>
			new THREE.Triangle(
				new THREE.Vector3(x, -20, z),
				new THREE.Vector3(x, 20, z),
				new THREE.Vector3(x + 20, 0, z),
			);
		expect(entersRing(face(5, 0), ring)).toBe(true);
		expect(entersRing(face(7, 0), ring)).toBe(false);
		expect(entersRing(face(5, 2), ring)).toBe(false);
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

	test("a Mite sweeps the bay clear of the armour and the technician", () => {
		const model = yard();
		const mite = () =>
			model.root.getObjectByName("yard-inspection") as THREE.Object3D;
		const armour = fittings(level(model.root, "full")).map((mesh) => ({
			name: mesh.name,
			box: new THREE.Box3().setFromObject(mesh, true),
			faces: triangles(mesh, mesh.matrixWorld),
		}));
		const reach = new THREE.Box3();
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
			reach.copy(at).expandByScalar(0.0001);
			for (const { name, box, faces } of armour)
				if (
					reach.intersectsBox(box) &&
					faces.some((face) => reach.intersectsTriangle(face))
				)
					throw Error(`${name} at ${time}`);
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
			expect(standIn.root.getObjectByName("refit-bay")).toBeUndefined();
			installAuthoredHull("dreadnought", builder);
			standIn.animate(0, 0.3, "high");
			expect(standIn.root.getObjectByName("yard-service")).toBeDefined();
			expect(standIn.root.getObjectByName("refit-bay")).toBeDefined();
		} finally {
			installAuthoredHull("dreadnought", builder);
		}
	});
});

describe("the refit berth", () => {
	const fixture = () => {
		const model = activityModel("yard");
		model.animate(0, 0.2, "high");
		model.animate(20, 0.2, "high");
		const bay = model.root.getObjectByName("refit-bay")!;
		const panel = bay.getObjectByName("refit-panel")!;
		const frame = bay.parent!;
		frame.updateWorldMatrix(true, true);
		const study = frame.matrixWorld.clone().invert();
		const bounds = (part: THREE.Object3D) => {
			const box = new THREE.Box3();
			part.traverse((o) => {
				if (!(o instanceof THREE.Mesh)) return;
				o.geometry.computeBoundingBox();
				box.union(
					o.geometry.boundingBox
						.clone()
						.applyMatrix4(study.clone().multiply(o.matrixWorld)),
				);
			});
			return box;
		};

		const swept = bounds(panel);
		swept.max.x += REFIT.approach[0] - REFIT.seat[0];
		return { model, bay, panel, frame, study, bounds, swept };
	};
	test.each(["high", "low"] as const)(
		"only the serviced hull carries the working bay through its level changes at %s quality",
		(quality) => {
			expect(hull().getObjectByName("refit-bay")).toBeUndefined();
			const { model, bay, panel, frame } = fixture();
			for (const range of [0.2, 4, 12, 0.4]) {
				model.animate(1, range, quality);
				expect(shown(bay)).toBe(true);
				expect(
					model.root.getObjectsByProperty("name", "refit-bay"),
				).toHaveLength(1);
				expect(panel.visible).toBe(true);
				expect(shown(frame.getObjectByName("refit-inspection")!)).toBe(
					range < 3,
				);
			}
		},
	);
	test("the replacement cover fits the opening throughout its stroke", () => {
		const { bay, panel, study, bounds, swept } = fixture();
		expect(panel.position.toArray()).toEqual([49, 20, 62]);
		const size = bounds(panel).getSize(new THREE.Vector3());
		expect(size.y).toBeCloseTo(17.3, 1);
		expect(size.z).toBeCloseTo(25.1, 1);
		expect(swept.min.x).toBeCloseTo(48.285, 3);
		swept.min.x += 0.001;
		for (const part of bay.children) {
			if (!(part instanceof THREE.Mesh)) continue;
			for (const triangle of triangles(
				part,
				study.clone().multiply(part.matrixWorld),
			))
				if (swept.intersectsTriangle(triangle))
					throw Error("obstructed panel: " + triangle.a.toArray());
		}
	});
	test("the inspection crew stays clear of the panel and weld seam", () => {
		const { frame, bounds, swept } = fixture();
		const crew = bounds(frame.getObjectByName("refit-inspection")!);
		const seam = new THREE.Box3()
			.setFromPoints(REFIT.seam.map((p) => new THREE.Vector3(...p)))
			.expandByScalar(1);
		expect(crew.intersectsBox(swept)).toBe(false);
		expect(crew.intersectsBox(seam)).toBe(false);
	});
	test("the rotating habitat stays aft of the complete bay", () => {
		const { bay, model, bounds } = fixture();
		const rotor = level(model.root, "full").getObjectByName(
			HABITAT_ROTOR_NAME,
		)!;
		expect(bounds(rotor).max.z).toBeLessThan(bounds(bay).min.z);
	});
});

test("the yard's baked work light keeps the cut through each armour level and its shadow", () => {
	const model = activityModel("yard");
	model.animate(0, 0.2, "high");
	const grid = {
		origin: new THREE.Vector3(-1, -1, -1),
		step: 2,
		size: [2, 2, 2] as [number, number, number],
		data: new Float32Array(96),
	};
	lightShipsByWorkLights(
		[{ frame: new THREE.Group(), grid, gain: () => 1 }],
		[model.root],
	);
	const compile = (mat: THREE.Material, kind: "standard" | "depth") => {
		const shader = { ...THREE.ShaderLib[kind], uniforms: {} } as Parameters<
			THREE.Material["onBeforeCompile"]
		>[0];
		mat.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
		return shader;
	};
	for (const id of ["full", "reduced", "outline"] as const) {
		const armour = level(model.root, id).getObjectByName(
			"fitting-plate-metal",
		) as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
		const lit = compile(armour.material, "standard");
		expect(lit.uniforms.workLight).toBeDefined();
		expect(lit.uniforms.toRefit).toBeDefined();
		expect(lit.fragmentShader).toContain("lessThan(refitPoint");
		const depth = compile(armour.customDepthMaterial!, "depth");
		expect(depth.uniforms.toRefit.value).toEqual(lit.uniforms.toRefit.value);
		expect(depth.fragmentShader).toContain("lessThan(refitPoint");
		const ordinary = level(hull(), id).getObjectByName(
			"fitting-plate-metal",
		) as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
		expect(
			compile(ordinary.material, "standard").uniforms.toRefit,
		).toBeUndefined();
	}
});
