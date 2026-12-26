import type { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";

export function taperBloom(pass: UnrealBloomPass) {
	for (const material of pass.separableBlurMaterials) {
		const weights: number[] = material.uniforms.gaussianCoefficients.value;
		const sigma = (weights.length - 1) / 3;
		for (let i = 0; i < weights.length; i++)
			weights[i] = Math.exp(-0.5 * (i / sigma) ** 2);
	}
}
