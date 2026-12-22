import { expect, test } from "bun:test";
import { NodeIO } from "@gltf-transform/core";
import * as THREE from "three";
import {
	buildStandInRocks,
	flattenAuthoredRocks,
	STANDIN_DETAIL,
	standInShape,
} from "../src/asteroid-model";
import { rockArchetype } from "../src/field-lod";

function sceneOf(archetypes: number, levels = 3) {
	const scene = new THREE.Group();
	const material = new THREE.MeshStandardMaterial({ map: new THREE.Texture() });
	for (let a = 0; a < archetypes; a++)
		for (let l = 0; l < levels; l++) {
			const g = new THREE.IcosahedronGeometry(1, 2 - l);
			g.setAttribute("color", g.getAttribute("position").clone());
			const mesh = new THREE.Mesh(g, material);
			mesh.name = `rock_${String(a).padStart(2, "0")}_basalt_L${l}`;
			mesh.position.set(a * 3, 0, 0);
			scene.add(mesh);
		}
	return scene;
}

test("the shipped GLB names sixteen archetypes of three levels the way the loader reads them", async () => {
	const doc = await new NodeIO().read("src/models/asteroids.glb");
	const names = doc
		.getRoot()
		.listNodes()
		.map((n) => n.getName())
		.filter((n) => n.startsWith("rock_"));
	expect(names).toHaveLength(48);
	for (const name of names) expect(name).toMatch(/^rock_(\d+)_.*_L([012])$/);
	const archetypes = new Set(names.map((n) => /^rock_(\d+)/.exec(n)![1]));
	expect(archetypes.size).toBe(16);
});

test("flattening keeps baked colour, position, normal and uv, in unit-bound space, with a Lambert material", () => {
	const shapes = flattenAuthoredRocks(sceneOf(16));
	expect(shapes.levels).toHaveLength(16);
	for (const row of shapes.levels) {
		expect(row).toHaveLength(3);
		for (const g of row) {
			expect(Object.keys(g.attributes).sort()).toEqual([
				"color",
				"normal",
				"position",
				"uv",
			]);
		}
	}
	expect(shapes.material.type).toBe("MeshLambertMaterial");
	// The node transform is baked in, so every level of an archetype shares a frame.
	expect(shapes.levels[3][0].boundingSphere!.center.x).toBeCloseTo(9, 6);
});

test("an incomplete asset is refused rather than drawn with holes", () => {
	expect(() => flattenAuthoredRocks(sceneOf(15))).toThrow(/Incomplete/);
	expect(() => flattenAuthoredRocks(sceneOf(16, 2))).toThrow(/Incomplete/);
	// A hole, not a short row: Array.some skips holes, so length checks alone pass.
	const without = (name: string) => {
		const scene = sceneOf(16);
		scene.remove(scene.getObjectByName(name)!);
		return scene;
	};
	for (const l of [0, 1, 2])
		expect(() => flattenAuthoredRocks(without(`rock_07_basalt_L${l}`))).toThrow(
			/Incomplete/,
		);
	const noSeven = sceneOf(16);
	for (const l of [0, 1, 2])
		noSeven.remove(noSeven.getObjectByName(`rock_07_basalt_L${l}`)!);
	expect(() => flattenAuthoredRocks(noSeven)).toThrow(/Incomplete/);
	const odd = sceneOf(16);
	odd.children[0].name = "something_else";
	expect(() => flattenAuthoredRocks(odd)).toThrow(/Unrecognised/);
});

test("the stand-in is plain fill: three levels per archetype, bounded by the unit sphere", () => {
	const levels = standInShape(5);
	expect(levels).toHaveLength(3);
	const triangles = levels.map((g) => g.index!.count / 3);
	// mergeVertices keeps every face; r170's detail d gives 20 (d+1)² faces.
	expect(triangles).toEqual(STANDIN_DETAIL.map((d) => 20 * (d + 1) ** 2));
	let max = 0;
	for (const g of levels) {
		const p = g.getAttribute("position");
		for (let i = 0; i < p.count; i++)
			max = Math.max(max, Math.hypot(p.getX(i), p.getY(i), p.getZ(i)));
	}
	expect(max).toBeGreaterThan(0.9999999);
	expect(max).toBeLessThanOrEqual(1.0000001);
});

test("the failed-load shapes are sixteen plain archetypes, with no rock-surface splice", () => {
	const work = buildStandInRocks();
	let slices = 0;
	let step = work.next();
	while (!step.done) {
		slices++;
		step = work.next();
	}
	expect(slices).toBe(16);
	const shapes = step.value;
	expect(shapes.levels).toHaveLength(16);
	expect(shapes.material.type).toBe("MeshStandardMaterial");
	// `applyRockSurface` replaces onBeforeCompile; a plain material keeps the default no-op.
	expect(shapes.material.onBeforeCompile.toString()).toBe(
		new THREE.MeshStandardMaterial().onBeforeCompile.toString(),
	);
	expect(shapes.textures).toEqual([]);
	// The result is memoised: a second field pays nothing.
	expect(buildStandInRocks().next().value).toBe(shapes);
});

test("all three levels keep the baked colour and metallic mask for each family", async () => {
	const doc = await new NodeIO().read("src/models/asteroids.glb");
	const seen = new Set<string>();
	for (const mesh of doc.getRoot().listMeshes()) {
		const match =
			/^rock_(\d+)_(rubble|twin|blocks|strata|iron|bronze)\d_L([012])$/.exec(
				mesh.getName(),
			)!;
		const index = Number(match[1]);
		const kind = match[2];
		seen.add(index + "-" + match[3]);
		let geology: "carbonaceous" | "metallic" | "stony" = "stony";
		if (["iron", "bronze"].includes(kind)) geology = "metallic";
		if (["twin", "rubble"].includes(kind)) geology = "carbonaceous";
		const range = new Set(
			Array.from({ length: 6 }, (_, shapeSeed) =>
				rockArchetype({ geology, shapeSeed }),
			),
		);
		expect(range.has(index)).toBe(true);
		const p = mesh.listPrimitives()[0];
		const count = p.getAttribute("POSITION")!.getCount();
		const colour = p.getAttribute("COLOR_0")!;
		expect(colour.getCount()).toBe(count);
		const red = colour.getArray()!;
		expect(red.every((v) => Number.isFinite(v) && v >= 0 && v <= 1)).toBe(true);
		expect(new Set(red).size).toBeGreaterThan(20);
		const uv = p.getAttribute("TEXCOORD_0")!;
		expect(uv.getCount()).toBe(count);
		const mask = index >= 11 ? 1 : 0;
		expect(uv.getArray()!.every((v, i) => v === (i % 2 === 0 ? mask : 0))).toBe(
			true,
		);
	}
	expect(seen.size).toBe(48);
});

test("the batched rock shader applies the tile, relief and glints on the real Lambert chunks", () => {
	const { material } = flattenAuthoredRocks(sceneOf(16));
	expect(material.vertexColors).toBe(true);
	const shader = { ...THREE.ShaderLib.lambert };
	material.onBeforeCompile(
		shader as Parameters<typeof material.onBeforeCompile>[0],
		{} as THREE.WebGLRenderer,
	);
	expect(Object.values(material.userData.rockSplices)).toEqual([
		true,
		true,
		true,
		true,
	]);
	expect(shader.fragmentShader).toContain("glint*vMapUv.x");
});
