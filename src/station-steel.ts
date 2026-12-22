import {
	type Material,
	Mesh,
	MeshStandardMaterial,
	type Object3D,
} from "three";
import { STATION_GEOMETRY } from "./station";
import { StationPlanetshine } from "./station-planetshine";

const patina = `
varying vec3 platePosition;
float fleck(vec3 p){
 p=fract(p*vec3(0.1031,0.1030,0.0973));
 p+=dot(p,p.yxz+33.33);
 return fract((p.x+p.y)*p.z);
}
float deposit(vec3 p){
 vec3 q=floor(p),f=fract(p);
 f=f*f*(3.0-2.0*f);
 vec3 d=vec3(1.,0.,0.);
 return mix(mix(mix(fleck(q),fleck(q+d.xyy),f.x),mix(fleck(q+d.yxy),fleck(q+d.xxy),f.x),f.y),
 mix(mix(fleck(q+d.yyx),fleck(q+d.xyx),f.x),mix(fleck(q+d.yxx),fleck(q+1.),f.x),f.y),f.z);
}
`;
function coat(m: MeshStandardMaterial, type: "shipyard" | "refinery") {
	const ore = type === "refinery";
	const coreMetres = STATION_GEOMETRY[type].coreRadiusKm * 1000;
	const dark = m.name === "dark-structure" || m.name.startsWith("blue-grey");
	m.color.multiplyScalar(dark ? 1.95 : 1.48);
	if (ore) {
		m.color.g *= 0.89;
		m.color.b *= 0.74;
	} else {
		m.color.r *= 0.84;
		m.color.b *= 1.12;
	}
	m.metalness = m.name === "machined-alloy" ? 0.63 : 0.31;
	m.roughness = dark ? 0.52 : 0.43;
	const previous = m.onBeforeCompile.bind(m);
	const key = m.customProgramCacheKey();
	m.customProgramCacheKey = () => key + "|steel-" + ore;
	m.onBeforeCompile = (shader, renderer) => {
		previous(shader, renderer);
		shader.vertexShader =
			"varying vec3 platePosition;\n" +
			shader.vertexShader.replace(
				"#include <begin_vertex>",
				`#include <begin_vertex>\nplatePosition=position / ${coreMetres.toFixed(1)};`,
			);
		shader.fragmentShader =
			patina +
			shader.fragmentShader.replace(
				"#include <roughnessmap_fragment>",
				`#include <roughnessmap_fragment>
 vec3 coord=platePosition*vec3(36.0,11.0,36.0);
 float wear=smoothstep(0.29,0.76,deposit(coord)*0.73+deposit(coord*3.7)*0.27);
 diffuseColor.rgb*=mix(vec3(1.08),${ore ? "vec3(0.65,0.44,0.32)" : "vec3(0.51,0.58,0.62)"},wear);
 roughnessFactor=mix(roughnessFactor,0.83,wear*0.84);`,
			);
	};
}

export function bindStationSteel(
	root: Object3D,
	type: "shipyard" | "refinery",
) {
	const planetshine =
		type === "shipyard" ? new StationPlanetshine() : undefined;
	const copies = new Map<MeshStandardMaterial, MeshStandardMaterial>();
	function finish(source: Material) {
		if (
			!(source instanceof MeshStandardMaterial) ||
			source.emissive.getHex() !== 0 ||
			source.emissiveMap ||
			!/^((pale-steel|blue-grey)-[0-9]+|dark-structure|machined-alloy)$/.test(
				source.name,
			)
		)
			return source;
		const existing = copies.get(source);
		if (existing) return existing;
		const own = source.clone();
		own.userData = {};
		coat(own, type);
		planetshine?.applyTo(own);
		copies.set(source, own);
		return own;
	}
	root.traverse((o) => {
		if (!(o instanceof Mesh)) return;
		o.material = Array.isArray(o.material)
			? o.material.map(finish)
			: finish(o.material);
	});
	return { planetshine, copies };
}
