import { Mesh, MeshStandardMaterial, type Object3D } from "three";
import { makeSplicer } from "./shader-splice";

const coordinates =
	"varying vec3 coriolisLipPosition;\nvarying float coriolisLipFacing;";

const finishes = new Map([
	[
		"structural-graphite",
		{
			roughness: "0.54",
			metalness: "0.32",
			lift: "vec3(1.94, 1.98, 2.06)",
			exposure:
				"max(smoothstep(429.0, 433.0, lip.z), smoothstep(89.0, 104.0, lip.x)) * front",
		},
	],
	[
		"worn-alloy",
		{
			roughness: "0.37",
			metalness: "0.71",
			lift: "vec3(1.48, 1.56, 1.63)",
			exposure: "0.56 + 0.44 * front",
		},
	],
]);

export function bindCoriolisWeatheredSteel(exterior: Object3D) {
	const bound = new Set<MeshStandardMaterial>();
	exterior.traverse((part) => {
		if (
			!(part instanceof Mesh) ||
			!(part.material instanceof MeshStandardMaterial)
		)
			return;
		const material = part.material;
		const finish = finishes.get(material.name);
		if (
			!finish ||
			!material.map ||
			material.emissive.getHex() !== 0 ||
			material.emissiveMap ||
			bound.has(material)
		)
			return;
		bound.add(material);
		const previous = material.onBeforeCompile.bind(material);
		const key = material.customProgramCacheKey();
		const { splice, log } = makeSplicer("Coriolis weathered steel");
		material.userData.weatheredSteelSplices = log;
		material.onBeforeCompile = (shader, renderer) => {
			previous(shader, renderer);
			shader.vertexShader = splice(
				"vertex",
				shader.vertexShader,
				"#include <common>",
				`#include <common>\n${coordinates}`,
			);
			shader.vertexShader = splice(
				"vertex",
				shader.vertexShader,
				"#include <begin_vertex>",
				"#include <begin_vertex>\ncoriolisLipPosition = position;\ncoriolisLipFacing = abs(normal.z);",
			);
			shader.fragmentShader = splice(
				"fragment",
				shader.fragmentShader,
				"#include <common>",
				`#include <common>\n${coordinates}`,
			);
			shader.fragmentShader = splice(
				"fragment",
				shader.fragmentShader,
				"#include <metalnessmap_fragment>",
				`#include <metalnessmap_fragment>
				vec3 lip = vec3(abs(coriolisLipPosition.x), coriolisLipPosition.yz);
				float lipInfluence = (1.0 - smoothstep(140.0, 152.0, lip.x))
					* (1.0 - smoothstep(95.0, 102.0, abs(lip.y)))
					* smoothstep(400.0, 405.0, lip.z) * (1.0 - smoothstep(442.0, 444.0, lip.z));
				if (lipInfluence > 0.0) {
					vec3 surfaceMap = diffuseColor.rgb / max(diffuse, vec3(0.001));
					float cleanMetal = smoothstep(0.08, 0.48, dot(surfaceMap, vec3(0.2126, 0.7152, 0.0722)));
					float front = smoothstep(0.74, 0.98, coriolisLipFacing);
					float response = lipInfluence * (${finish.exposure});
					diffuseColor.rgb *= mix(vec3(1.0), ${finish.lift}, response * cleanMetal);
					roughnessFactor = mix(roughnessFactor, mix(0.89, ${finish.roughness}, cleanMetal), response);
					metalnessFactor = mix(metalnessFactor, mix(0.18, ${finish.metalness}, cleanMetal), response);
				}`,
			);
		};
		material.customProgramCacheKey = () =>
			`${key}|coriolis-weathered-steel|${material.name}`;
	});
}
