import { taperBloom } from "../src/bloom";
import { test, expect } from "bun:test";
import { Vector2 } from "three";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
test("a bright point has a rounded halo with no bright cutoff at any bloom scale", () => {
	const pass = new UnrealBloomPass(new Vector2(512, 512), 1, 0, 1);
	taperBloom(pass);
	for (const blur of pass.separableBlurMaterials) {
		const weights: number[] = blur.uniforms.gaussianCoefficients.value;
		const edge = weights.at(-1)! / weights[0];
		expect(edge).toBeLessThan(0.02);
		expect(edge * edge).toBeLessThan(0.0004);
		expect(weights[1]).toBeGreaterThan(0);
		for (let i = 1; i < weights.length; i++)
			expect(weights[i]).toBeLessThan(weights[i - 1]);
	}
	pass.dispose();
});
