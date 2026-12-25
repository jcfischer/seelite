import * as THREE from "three";
import { drawnHullBox } from "./derelict-tear";
import { makeSplicer } from "./shader-splice";

/** What marks a lost hull carries: shot holes along it, or one crushed corner. */
export type HullTraces = "attack" | "collision";

const HITS = 16;
const HIT_RADIUS_KM = 0.0013;
const CRUSH_RADIUS_KM = 0.019;
const CRUSH_DEPTH_KM = 0.0045;
const NOWHERE = new THREE.Vector4(0, 0, 0, 0);

function skinAt(
	root: THREE.Object3D,
	box: THREE.Box3,
	along: number,
	angle: number,
	radiusKm: number,
): THREE.Vector4 {
	const centre = box.getCenter(new THREE.Vector3());
	const size = box.getSize(new THREE.Vector3());
	const aim = new THREE.Vector3(
		centre.x,
		centre.y,
		centre.z + (along - 0.5) * size.z,
	);
	const out = new THREE.Vector3(Math.cos(angle), Math.sin(angle), 0);
	const ray = new THREE.Raycaster(
		aim.clone().addScaledVector(out, size.length()),
		out.clone().negate(),
	);
	const hit = ray
		.intersectObject(root, true)
		.find(({ object }) => object instanceof THREE.Mesh);
	if (!hit) return NOWHERE;
	return new THREE.Vector4(hit.point.x, hit.point.y, hit.point.z, radiusKm);
}

function marksOn(root: THREE.Object3D, traces: HullTraces): THREE.Vector4[] {
	const box = drawnHullBox(root);
	if (traces === "collision") {
		const { min, max } = box;
		const corner = new THREE.Vector4(
			max.x * 0.8,
			(min.y + max.y) / 2,
			min.z * 0.85,
			CRUSH_RADIUS_KM,
		);
		return Array.from({ length: HITS }, (_, i) => (i ? NOWHERE : corner));
	}
	return Array.from({ length: HITS }, (_, i) => {
		const burst = i % 2;
		const step = Math.floor(i / 2);
		return skinAt(
			root,
			box,
			0.2 + 0.075 * step + 0.02 * burst,
			(burst ? 3.75 : 0.6) + 0.17 * ((step * 3) % 4),
			HIT_RADIUS_KM * (1 + 0.35 * ((i * 7) % 3)),
		);
	});
}

const COMMON = `#include <common>
varying vec3 vHullKm;
uniform vec4 uMarks[${HITS}];
float traceNoise(vec3 p) {
	vec3 i = floor(p);
	vec3 f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	#define TRACE_H(o) fract(sin(dot(i + o, vec3(127.1, 311.7, 74.7))) * 43758.5453)
	return mix(
		mix(mix(TRACE_H(vec3(0,0,0)), TRACE_H(vec3(1,0,0)), f.x), mix(TRACE_H(vec3(0,1,0)), TRACE_H(vec3(1,1,0)), f.x), f.y),
		mix(mix(TRACE_H(vec3(0,0,1)), TRACE_H(vec3(1,0,1)), f.x), mix(TRACE_H(vec3(0,1,1)), TRACE_H(vec3(1,1,1)), f.x), f.y), f.z);
}`;

const PLACE = `#include <begin_vertex>
vHullKm = (uToHull * vec4(transformed, 1.0)).xyz;`;

const CRUSH = `${PLACE}
{
	vec4 mark = uMarks[0];
	float near = 1.0 - smoothstep(0.35, 1.0, distance(vHullKm, mark.xyz) / mark.w);
	float bent = near * (0.45 + 0.9 * traceNoise(vHullKm * 420.0));
	vec3 inward = -normalize(vec3(mark.x, mark.y * 0.3, mark.z));
	transformed += (uFromHull * vec4(inward * bent * ${CRUSH_DEPTH_KM.toFixed(4)}, 0.0)).xyz;
}`;

const SHOT = `#include <color_fragment>
for (int i = 0; i < ${HITS}; i++) {
	vec4 mark = uMarks[i];
	if (mark.w <= 0.0) continue;
	float d = distance(vHullKm, mark.xyz) / mark.w;
	if (d > 6.5) continue;
	d *= 0.75 + 0.5 * traceNoise(vHullKm * 1700.0);
	diffuseColor.rgb *= mix(0.1, 1.0, smoothstep(1.0, 5.0, d));
	diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.36, 0.3), smoothstep(0.78, 0.84, d) * (1.0 - smoothstep(1.0, 1.12, d)));
	diffuseColor.rgb = mix(vec3(0.0), diffuseColor.rgb, smoothstep(0.72, 0.8, d));
}`;

const SCRAPE = `#include <color_fragment>
{
	vec4 mark = uMarks[0];
	vec3 from = vHullKm - mark.xyz;
	float d = length(vec3(from.xy, from.z > 0.0 ? from.z * 0.45 : from.z)) / mark.w;
	float inside = 1.0 - smoothstep(0.55, 1.05, d);
	float grooves = traceNoise(vec3(vHullKm.xy * 2600.0, vHullKm.z * 130.0));
	float bare = smoothstep(0.5, 0.72, grooves) * inside;
	diffuseColor.rgb *= 1.0 - 0.45 * inside * traceNoise(vHullKm * 420.0);
	diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.58, 0.57, 0.55), bare);
}`;

/**
 * Marks a built, darkened wreck with what destroyed it. The marks sit in the
 * hull's own frame, so they work on an authored model as on a lofted one, and
 * they only ever push the skin inward: the envelope does not grow. Every
 * material here must already belong to this wreck.
 */
export function markHull(root: THREE.Group, traces: HullTraces): void {
	root.updateMatrixWorld(true);
	const toRoot = root.matrixWorld.clone().invert();
	const marks = marksOn(root, traces);
	const { log, splice } = makeSplicer("hull traces");
	root.traverse((object) => {
		if (!(object instanceof THREE.Mesh)) return;
		const uToHull = toRoot.clone().multiply(object.matrixWorld);
		const uFromHull = uToHull.clone().invert();
		const marked = (source: THREE.Material) => {
			if (!(source instanceof THREE.MeshStandardMaterial)) return source;
			const material = source.clone();
			material.userData = { ...source.userData, derelictOwned: true };
			material.onBeforeCompile = (shader, renderer) => {
				source.onBeforeCompile(shader, renderer);
				Object.assign(shader.uniforms, {
					uToHull: { value: uToHull },
					uFromHull: { value: uFromHull },
					uMarks: { value: marks },
				});
				shader.vertexShader = splice(
					"vertex",
					splice(
						"vertex",
						shader.vertexShader,
						"#include <common>",
						`${COMMON}\nuniform mat4 uToHull;\nuniform mat4 uFromHull;`,
					),
					"#include <begin_vertex>",
					traces === "collision" ? CRUSH : PLACE,
				);
				shader.fragmentShader = splice(
					"fragment",
					splice(
						"fragment",
						shader.fragmentShader,
						"#include <common>",
						COMMON,
					),
					"#include <color_fragment>",
					traces === "collision" ? SCRAPE : SHOT,
				);
			};
			material.customProgramCacheKey = () =>
				`${source.customProgramCacheKey()}|traces-${traces}`;
			return material;
		};
		object.material = Array.isArray(object.material)
			? object.material.map(marked)
			: marked(object.material);
	});
	root.userData.traces = { kind: traces, marks, splices: log };
}
