import * as THREE from "three";
import { crushWork, type HullPart, hullParts } from "./hull-crush";
import { makeSplicer } from "./shader-splice";

/** What marks a lost hull carries: shot holes along it, or one crushed corner. */
export type HullTraces = "attack" | "collision";

const HITS = 16;
const CHUNK_CORNERS = 3 * 1024;
const HIT_RADIUS_KM = 0.0013;
const CRUSH_RADIUS_KM = 0.019;
const NOWHERE = new THREE.Vector4(0, 0, 0, 0);

function placements({ mesh, toHull }: HullPart): THREE.Matrix4[] {
	if (!(mesh instanceof THREE.InstancedMesh)) return [toHull];
	return Array.from({ length: mesh.count }, (_, i) => {
		const own = new THREE.Matrix4();
		mesh.getMatrixAt(i, own);
		return toHull.clone().multiply(own);
	});
}

const HIT_BY_RAYS: readonly unknown[] = [
	THREE.Mesh.prototype.raycast,
	THREE.InstancedMesh.prototype.raycast,
];

function* chunksOf(part: HullPart): Generator<void, THREE.Mesh[]> {
	const { mesh } = part;
	if (!HIT_BY_RAYS.includes(mesh.raycast)) return [];
	const { position } = mesh.geometry.attributes;
	const index = mesh.geometry.getIndex();
	const total = index?.count ?? position.count;
	const v = new THREE.Vector3();
	const chunks: THREE.Mesh[] = [];
	for (let start = 0; start < total; start += CHUNK_CORNERS) {
		const view = new THREE.BufferGeometry();
		view.setAttribute("position", position);
		view.setIndex(index);
		view.setDrawRange(start, CHUNK_CORNERS);
		const box = new THREE.Box3();
		for (let i = start; i < Math.min(total, start + CHUNK_CORNERS); i++)
			box.expandByPoint(v.fromBufferAttribute(position, index?.getX(i) ?? i));
		view.boundingBox = box;
		view.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
		for (const place of placements(part)) {
			const skin = new THREE.Mesh(view, mesh.material);
			skin.matrixWorld.copy(place);
			chunks.push(skin);
		}
		yield;
	}
	return chunks;
}

function* skinAt(
	chunks: readonly THREE.Mesh[],
	box: THREE.Box3,
	along: number,
	angle: number,
	radiusKm: number,
): Generator<void, THREE.Vector4> {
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
	const hits: THREE.Intersection[] = [];
	for (const [n, skin] of chunks.entries()) {
		if (n % 16 === 15) yield;
		skin.raycast(ray, hits);
	}
	const hit = hits.sort((a, b) => a.distance - b.distance)[0];
	if (!hit) return NOWHERE;
	return new THREE.Vector4(hit.point.x, hit.point.y, hit.point.z, radiusKm);
}

function* marksOn(
	root: THREE.Object3D,
	parts: readonly HullPart[],
	traces: HullTraces,
): Generator<void, THREE.Vector4[]> {
	const box = yield* hullBoxWork(root, parts);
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
	const chunks: THREE.Mesh[] = [];
	for (const part of parts) chunks.push(...(yield* chunksOf(part)));
	const marks: THREE.Vector4[] = [];
	for (let i = 0; i < HITS; i++) {
		const burst = i % 2;
		const step = Math.floor(i / 2);
		marks.push(
			yield* skinAt(
				chunks,
				box,
				0.2 + 0.075 * step + 0.02 * burst,
				(burst ? 3.75 : 0.6) + 0.17 * ((step * 3) % 4),
				HIT_RADIUS_KM * (1 + 0.35 * ((i * 7) % 3)),
			),
		);
		yield;
	}
	return marks;
}

function drawnUnder(root: THREE.Object3D, mesh: THREE.Object3D): boolean {
	for (let o: THREE.Object3D | null = mesh; o && o !== root; o = o.parent)
		if (!o.visible) return false;
	return true;
}

function* hullBoxWork(
	root: THREE.Object3D,
	parts: readonly HullPart[],
): Generator<void, THREE.Box3> {
	const box = new THREE.Box3();
	const v = new THREE.Vector3();
	const at = new THREE.Vector3();
	for (const part of parts) {
		const { mesh } = part;
		if (!drawnUnder(root, mesh)) continue;
		const { position } = mesh.geometry.attributes;
		const index = mesh.geometry.getIndex();
		const total = index?.count ?? position.count;
		const places = placements(part);
		for (let i = 0; i < total; i++) {
			if (i % CHUNK_CORNERS === CHUNK_CORNERS - 1) yield;
			v.fromBufferAttribute(position, index?.getX(i) ?? i);
			for (const place of places)
				box.expandByPoint(at.copy(v).applyMatrix4(place));
		}
	}
	return box;
}

const COMMON = `#include <common>
varying vec3 vHullKm;
varying float vRubbed;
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
vHullKm = (uToHull * vec4(transformed, 1.0)).xyz;
vRubbed = 0.0;`;

const VERTEX = `attribute float rubbed;
uniform mat4 uToHull;`;

const RUBBED = `${PLACE}
vRubbed = rubbed;`;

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
	float scratch = traceNoise(vec3(vHullKm.xy * 9000.0, vHullKm.z * 900.0));
	float grain = traceNoise(vHullKm * 700.0);
	float worn = smoothstep(0.05, 0.4, vRubbed) * (0.75 + 0.25 * grain);
	vec3 bare = vec3(0.1, 0.097, 0.092) * (0.25 + 0.75 * smoothstep(0.2, 0.8, vRubbed)) * (0.7 + 0.35 * grain + 0.8 * smoothstep(0.62, 0.85, scratch));
	diffuseColor.rgb = mix(diffuseColor.rgb, bare, worn);
}`;

/**
 * Marks a built, darkened wreck with what destroyed it. The marks sit in the
 * hull's own frame, so they work on an authored model as on a lofted one, and
 * they only ever push the skin inward: the envelope does not grow. Every
 * material here must already belong to this wreck. The search and the crushing
 * yield as they go. Nothing on the hull changes before the last step, which
 * puts all of it on at once.
 */
export function* markWork(
	root: THREE.Group,
	traces: HullTraces,
): Generator<void, void> {
	const { userData } = root;
	const parts = hullParts(root);
	const marks = yield* marksOn(root, parts, traces);
	const [{ x, y, z, w }] = marks;
	const struck =
		traces === "collision"
			? yield* crushWork(parts, new THREE.Vector3(x, y, z), w)
			: null;
	yield;
	const { log, splice } = makeSplicer("hull traces");
	const plain = new Set<THREE.Material>();
	for (const { mesh, toHull: uToHull } of parts) {
		const marked = (source: THREE.Material) => {
			if (!(source instanceof THREE.MeshStandardMaterial)) return source;
			plain.add(source);
			const material = source.clone();
			material.userData = { ...source.userData, derelictOwned: true };
			material.onBeforeCompile = (shader, renderer) => {
				source.onBeforeCompile(shader, renderer);
				Object.assign(shader.uniforms, {
					uToHull: { value: uToHull },
					uMarks: { value: marks },
				});
				shader.vertexShader = splice(
					"vertex",
					splice(
						"vertex",
						shader.vertexShader,
						"#include <common>",
						`${COMMON}\n${VERTEX}`,
					),
					"#include <begin_vertex>",
					traces === "collision" ? RUBBED : PLACE,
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
		mesh.material = Array.isArray(mesh.material)
			? mesh.material.map(marked)
			: marked(mesh.material);
		const geometry = struck?.get(mesh);
		if (!geometry) continue;
		if (mesh.geometry.userData.derelictOwned) mesh.geometry.dispose();
		mesh.geometry = geometry;
	}
	for (const material of plain) material.dispose();
	userData.traces = { kind: traces, marks, splices: log };
}
