import { expect, test } from "bun:test";
import * as T from "three";
import { decodeShippedGlb } from "../scripts/lib/shipped-glb";
import { SHIPPED_SHIPYARD_FILES } from "../scripts/lib/shipped-shipyards";
import { isShared } from "../src/gpu-teardown";
import {
	createRefineryBuilder,
	REFINERY_FORMS,
	REFINERY_MODEL_NAMES,
} from "../src/refinery-flight";
import {
	applyShipyardLightmap,
	createShipyardBuilder,
	SHIPYARD_FORMS,
	setWorkLightGain,
	workLightTuning,
} from "../src/shipyard-flight";

function material(root: T.Object3D, name: string) {
	let found: T.MeshStandardMaterial | undefined;
	root.traverse((o) => {
		if (!(o instanceof T.Mesh)) return;
		for (const m of Array.isArray(o.material) ? o.material : [o.material])
			if (m.name === name) found = m;
	});
	if (!found) throw Error(name);
	return found;
}
function shader(m: T.MeshStandardMaterial) {
	const s = {
		...T.ShaderLib.standard,
		uniforms: { ...T.ShaderLib.standard.uniforms },
	};
	m.onBeforeCompile(
		s as Parameters<typeof m.onBeforeCompile>[0],
		{} as T.WebGLRenderer,
	);
	expect(s.vertexShader).toContain("platePosition=position");
	expect(s.fragmentShader).toContain("deposit(coord");
	expect(s.fragmentShader).toContain("#include <lights_fragment_begin>");
	expect(/\S[ \t]*#define STANDARD/.test(s.fragmentShader)).toBe(false);
	return s;
}
for (const form of SHIPYARD_FORMS)
	test("cool steel and local parent light on yard " + form, async () => {
		const template = await decodeShippedGlb(SHIPPED_SHIPYARD_FILES[form]);
		const map = new T.Texture();
		applyShipyardLightmap(template, map);
		const build = createShipyardBuilder(form, template);
		const a = build(7, 0),
			b = build(8, 0);
		const gain = workLightTuning.gain;
		try {
			expect(a.planetshine).toBeDefined();
			const m = material(a.root, "dark-structure");
			const other = material(b.root, m.name);
			expect(m).not.toBe(other);
			expect(isShared(m)).toBe(false);
			expect(m.lightMap).toBe(map);
			const before = m.lightMapIntensity;
			setWorkLightGain(gain * 2);
			expect(m.lightMapIntensity).toBeCloseTo(before * 2);
			const s = shader(m);
			expect(m.customProgramCacheKey()).toContain(
				"steel-shipyard|station-planetshine",
			);
			expect(s.fragmentShader).toContain("parentFlux");
			expect(s.uniforms.parentTint.value).not.toBe(
				shader(other).uniforms.parentTint.value,
			);
			expect(m.color.b).toBeCloseTo(
				material(template, m.name).color.b * 1.95 * 1.12,
			);
			for (const name of ["amber-lamp", "service-ochre", "work-flood"])
				expect(material(a.root, name)).toBe(material(template, name));
		} finally {
			a.dispose();
			b.dispose();
			setWorkLightGain(gain);
		}
	});
for (const form of REFINERY_FORMS)
	test("belt steel without planet light on refinery " + form, async () => {
		const template = await decodeShippedGlb(
			"src/models/refinery-" + REFINERY_MODEL_NAMES[form] + ".glb",
		);
		const station = createRefineryBuilder(form, template)(7, 0);
		try {
			expect(station.planetshine).toBeUndefined();
			const m = material(station.root, "pale-steel-0");
			expect(shader(m).fragmentShader).not.toContain("parentFlux");
			expect(m.color.b).toBeCloseTo(
				material(template, m.name).color.b * 1.48 * 0.74,
			);
			for (const name of [
				"mineral-bedrock",
				"amber-lamp",
				"service-ochre",
				"worklight",
			])
				expect(material(station.root, name)).toBe(material(template, name));
		} finally {
			station.dispose();
		}
	});
