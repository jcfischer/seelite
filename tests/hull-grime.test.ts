import { applyHullQuality } from "../src/ship-surface";
import { lightShipsByWorkLights } from "../src/ship-work-light";
import { disposeSubtree } from "../src/gpu-teardown";
import { expect, test } from "bun:test";
import * as T from "three";
import { HULL_SPECS } from "../src/hull";
import { deposit, installGrime } from "../src/hull-grime";
import { buildShipMesh } from "../src/ship-mesh";
import { ventThroats } from "../src/vent-plumes";

for (const id of ["courier", "explorer"] as const)
	test(id + " deposits on metal and leaves remote plates clean", async () => {
		const root = buildShipMesh(id, HULL_SPECS[id].variant).root;
		const throats = ventThroats(root, id);
		const vent = throats.find((t) => t.slot === "strafe-fore-dorsal")!;
		const drive = throats.find((t) => t.placed === "bell")!;
		for (const source of [drive, vent]) {
			expect(deposit(source, 0, 0, 0)).toBeGreaterThan(0.5);
			expect(deposit(source, 0, 0, 0.2)).toBe(0);
			expect(deposit(source, 0.2, 0, 0)).toBe(0);
		}
		expect(deposit(vent, 0, 0, vent.reachKm / 2)).toBeGreaterThan(0);
		expect(deposit(vent, 0, 0, -vent.reachKm / 2)).toBe(0);
		expect(deposit(drive, 0, 0, -drive.reachKm / 3)).toBeGreaterThan(0);
		const grime = installGrime(root, throats)!;
		await grime.ready;
		let patched = 0;
		const { width, height, depth, data } = grime.texture.image;
		const dimensions = new T.Vector3(width, height, depth);
		const retro = throats.find((t) => t.slot === "retro-port")!;
		let clean = false,
			ventHit = false,
			driveHit = false;
		const field = new T.Vector3(),
			point = new T.Vector3();
		root.traverse((m) => {
			if (!(m instanceof T.Mesh)) return;
			for (const mat of [m.material].flat()) {
				if (/^(interior|pilot)-/.test(m.name))
					expect(mat.userData.grimeSplices).toBeUndefined();
				if (!mat.userData.grimeSplices) continue;
				const shader = { ...T.ShaderLib.standard, uniforms: {} };
				mat.onBeforeCompile(shader, {});
				expect(Object.values(mat.userData.grimeSplices)).toEqual([
					true,
					true,
					true,
					true,
				]);
				expect(shader.fragmentShader).toContain("texture(uSoot");
				expect(mat.userData.sharedAcrossSystems).toBeUndefined();
				expect(mat.roughness).toBeLessThanOrEqual(1);
				expect(mat.metalness).toBeLessThanOrEqual(1);
				const positions = m.geometry.attributes.position;
				const transform = (shader.uniforms as Record<string, T.IUniform>).uField
					.value;
				for (
					let i = 0;
					i < positions.count && !(clean && ventHit && driveHit);
					i++
				) {
					point.fromBufferAttribute(positions, i);
					field
						.copy(point)
						.applyMatrix4(transform)
						.multiply(dimensions)
						.floor();
					point.applyMatrix4(m.matrixWorld);
					const soot = data[field.x + width * (field.y + height * field.z)];
					if (soot === 0 && point.distanceTo(drive.at) > drive.reachKm)
						clean = true;
					if (soot > 60 && point.distanceTo(retro.at) < retro.reachKm / 2)
						ventHit = true;
					if (soot > 100 && point.distanceTo(drive.at) < drive.reachKm / 2)
						driveHit = true;
				}
				patched++;
			}
		});
		expect(patched).toBeGreaterThan(0);
		expect({ clean, driveHit, ventHit }).toEqual({
			clean: true,
			driveHit: true,
			ventHit: true,
		});
		disposeSubtree(root);
		grime.texture.dispose();
	});

test("plated copies keep live seams through yard lighting and leave the quality set on disposal", async () => {
	const root = buildShipMesh("explorer", HULL_SPECS.explorer.variant).root;
	const { texture: tex, ready } = installGrime(
		root,
		ventThroats(root, "explorer"),
	)!;
	await ready;
	tex.dispose();
	const dish = root.getObjectByName("explorer-dish") as T.Mesh<
		T.BufferGeometry,
		T.MeshStandardMaterial
	>;
	expect(dish.material.userData.grimeSplices).toBeUndefined();
	expect(tex.image.data.byteLength).toBeLessThan(10000);
	const plate = root.getObjectByName("explorer-fuselage") as T.Mesh<
		T.BufferGeometry,
		T.MeshStandardMaterial
	>;
	const m = plate.material;
	delete m.userData.grimeSplices;
	lightShipsByWorkLights(
		[
			{
				frame: new T.Group(),
				gain: () => 1,
				grid: {
					origin: new T.Vector3(),
					step: 1,
					size: [2, 2, 2],
					data: new Float32Array(96),
				},
			},
		],
		[root],
	);
	expect(plate.material === m).toBe(true);
	try {
		applyHullQuality("low");
		expect(m.normalMap === null).toBe(true);
		expect(m.customProgramCacheKey()).toContain("flat");
		expect(m.customProgramCacheKey()).toContain("work-light");
		applyHullQuality("high");
		expect(m.normalMap !== null).toBe(true);
		expect(m.customProgramCacheKey()).toContain("seams");
		disposeSubtree(root);
		applyHullQuality("low");
		expect(m.normalMap !== null).toBe(true);
	} finally {
		applyHullQuality("high");
	}
});

test("wear stays on a moving plate and clear of numbers and lights", async () => {
	const root = new T.Group();
	const material = new T.MeshStandardMaterial();
	const plate = new T.Mesh(new T.BoxGeometry(0.01, 0.01, 0.01), material);
	const engine = plate.clone();
	engine.position.z = 0.02;
	const number = plate.clone();
	number.name = "hull-number";
	const lamp = new T.Mesh(
		plate.geometry,
		new T.MeshStandardMaterial({ emissive: 0xff2200 }),
	);
	root.add(plate, engine, number, lamp);
	root.position.x = 400;
	const drive = ventThroats(
		buildShipMesh("courier", HULL_SPECS.courier.variant).root,
		"courier",
	).find((t) => t.family === "main")!;
	drive.at.copy(engine.position);
	const { texture: tex, ready } = installGrime(root, [drive])!;
	await ready;
	expect(number.material === material).toBe(true);
	expect(lamp.material.emissive.getHex()).toBe(0xff2200);
	expect(lamp.material.userData.grimeSplices).toBeUndefined();
	expect(plate.material !== engine.material).toBe(true);
	engine.rotateX(1);
	engine.position.z += 0.1;
	root.updateMatrixWorld();
	const shader = { ...T.ShaderLib.standard, uniforms: {} };
	const mat: T.Material = engine.material;
	mat.onBeforeCompile(
		shader as T.WebGLProgramParametersWithUniforms,
		{} as T.WebGLRenderer,
	);
	const { width, height, depth, data } = tex.image;
	const p = new T.Vector3()
		.applyMatrix4((shader.uniforms as Record<string, T.IUniform>).uField.value)
		.multiply(new T.Vector3(width, height, depth))
		.floor();
	expect(data[p.x + width * (p.y + height * p.z)]).toBeGreaterThan(120);
});

test("swapping away before a bake finishes prevents a late upload", async () => {
	const root = buildShipMesh("explorer", HULL_SPECS.explorer.variant).root;
	const { texture, ready } = installGrime(root, ventThroats(root, "explorer"))!;
	texture.dispose();
	disposeSubtree(root);
	await ready;
	expect(texture.version).toBe(0);
});
