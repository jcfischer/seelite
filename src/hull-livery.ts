import type { MeshStandardMaterial } from "three";
import { makeSplicer } from "./shader-splice";

const stripeFloor = 0.05;
const stripeStart = 0.38;
const stripeEnd = 0.48;
const stripeMean =
	stripeFloor + (1 - stripeFloor) * (1 - (stripeStart + stripeEnd) / 2);

const LIVERIES = {
	courier: {
		structure: 0x243948,
		panels: 0x42788d,
		steel: 0xd3e1e4,
		alloy: 0xa5c0c8,
		roughness: 0.42,
		enamel: "vec3(0.095,0.56,0.63)",
		marking: `float paint = smoothstep(0.18, 0.18 + fringe, abs(lane - 1.024));`,
	},
	miner: {
		structure: 0x463930,
		panels: 0xad7541,
		steel: 0xd2b184,
		alloy: 0xb9a285,
		roughness: 0.65,
		enamel: "vec3(0.95,0.39,0.036)",
		marking: `float phase = (abs(hullPoint.x) + hullPoint.y + hullPoint.z) * 0.41;
 float stripe = mix(${stripeFloor}, 1.0, smoothstep(${stripeStart}, ${stripeEnd}, fract(phase)));
 float paint = mix(stripe, ${stripeMean}, smoothstep(0.25, 0.75, fwidth(phase)));`,
	},
};
export const COURIER_PAINT_ROUGHNESS = LIVERIES.courier.roughness;

function finishFor(name: string) {
	if (name === "dark-structure") return "structure";
	if (name === "machined-alloy") return "alloy";
	if (/^blue-grey-\d$/.test(name)) return "panels";
	if (/^pale-steel-\d$/.test(name)) return "steel";
	return null;
}

export function applyHullLivery(
	material: MeshStandardMaterial,
	role: keyof typeof LIVERIES,
) {
	const finish = finishFor(material.name);
	if (!finish || material.emissive.getHex() || material.emissiveMap) return;
	const livery = LIVERIES[role];
	material.color.setHex(livery[finish]);
	material.metalness = finish === "alloy" ? 0.72 : 0.45;
	material.roughness = livery.roughness;
	material.customProgramCacheKey = () => `hull-livery-${role}`;
	const { log, splice } = makeSplicer(role + " hull livery");
	material.userData.liverySplices = log;
	material.onBeforeCompile = (shader) => {
		shader.vertexShader =
			"varying vec3 hullPoint;\n" +
			splice(
				"vertex",
				shader.vertexShader,
				"#include <begin_vertex>",
				"#include <begin_vertex>\nhullPoint = position;",
			);
		shader.fragmentShader =
			"varying vec3 hullPoint;\n" +
			splice(
				"fragment",
				shader.fragmentShader,
				"#include <roughnessmap_fragment>",
				`#include <roughnessmap_fragment>
float lane = abs(hullPoint.z - 8.0);
float fringe = max(fwidth(lane), 0.0001);
float serviceBand = 1.0 - smoothstep(1.6, 1.6 + fringe, lane);
${livery.marking}
float grain = clamp(dot(diffuseColor.rgb, vec3(0.27,0.55,0.18)) * 4.0, 0.18, 1.0);
diffuseColor.rgb = mix(diffuseColor.rgb, ${livery.enamel} * grain, serviceBand * paint * 0.87);
roughnessFactor += 0.12 * (1.0 - grain);`,
			);
	};
}
