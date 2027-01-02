import { afterEach, describe, expect, test } from "bun:test";
import * as THREE from "three";
import { resourcesOf } from "../src/gpu-teardown";
import {
	createShipyardBuilder,
	darkenShipyard,
	SHIPYARD_FORMS,
} from "../src/shipyard-flight";
import type { ShipyardForm, StationMesh } from "../src/station-mesh";
import { yardLightmaps } from "../src/yard-lightmaps";
import { decodeShippedGlb } from "../scripts/lib/shipped-glb";
import { SHIPPED_SHIPYARD_FILES } from "../scripts/lib/shipped-shipyards";

const turns = async () => {
	for (let i = 0; i < 12; i++) await Promise.resolve();
};

const loads = yardLightmaps as unknown as {
	load: (form: ShipyardForm) => Promise<THREE.Texture>;
};
const { load } = loads;
const live = new Map<ShipyardForm, THREE.Texture>();
const fake = () => {
	loads.load = async (form) => {
		const texture = new THREE.Texture();
		texture.channel = 1;
		live.set(form, texture);
		texture.addEventListener("dispose", () => live.delete(form));
		return texture;
	};
};
afterEach(() => {
	loads.load = load;
});

const lightmapsOf = (yard: StationMesh) => {
	const found = new Set<THREE.Texture>();
	yard.root.traverse((o) => {
		if (!(o instanceof THREE.Mesh)) return;
		for (const m of [o.material].flat())
			if (m instanceof THREE.MeshStandardMaterial && m.lightMap)
				found.add(m.lightMap);
	});
	return [...found];
};

const builderOf = async (form: ShipyardForm) => {
	const template = await decodeShippedGlb(SHIPPED_SHIPYARD_FILES[form]);
	darkenShipyard(form, template);
	return createShipyardBuilder(form, template);
};

describe("a yard's lightmap is on the GPU only while a yard draws it", () => {
	for (const form of SHIPYARD_FORMS)
		test(`yard ${form}: dark, lit, and freed with its last yard`, async () => {
			fake();
			const build = await builderOf(form);
			await turns();
			expect([...live.keys()]).toEqual([]);
			const yard = build(7, 0);
			const [dark, ...others] = lightmapsOf(yard);
			expect(others).toEqual([]);
			expect(dark.image.width).toBe(1);
			expect(dark.channel).toBe(1);
			await yard.light?.ready;
			expect([...live.keys()]).toEqual([form]);
			expect(lightmapsOf(yard)).toEqual([live.get(form) as THREE.Texture]);

			const second = build(8, 0);
			expect(lightmapsOf(second)).toEqual([live.get(form) as THREE.Texture]);
			yard.dispose();
			await turns();
			expect(live.size).toBe(1);

			second.light?.release();
			await turns();
			expect(live.size).toBe(0);
			expect(lightmapsOf(second)).toEqual([dark]);
			second.dispose();
			await turns();
			expect(yardLightmaps.idle).toBe(true);
		});

	test("the stand-in and the lightmap are never freed by a yard's own teardown", async () => {
		fake();
		const build = await builderOf("a");
		const one = build(7, 0);
		const two = build(8, 0);
		await one.light?.ready;
		one.dispose();
		await turns();
		const kept = live.get("a") as THREE.Texture;
		expect(resourcesOf(two.root).has(kept)).toBe(true);
		two.dispose();
		await turns();
	});
});
