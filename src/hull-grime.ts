import { runInstallSlices } from "./install-slices";
import { inheritHullQuality } from "./ship-surface";
import * as T from "three";
import { makeSplicer } from "./shader-splice";
import { PLUME_REACH, type Throat } from "./vent-plumes";

const DRIVE = { radius: 1.48, fore: 2.8, aft: 2.8 };
const VENT = { radius: 0.62, fore: 0.22, aft: 2.25 };
function extent(t: Throat) {
	return t.family === "main" ? DRIVE : VENT;
}

function diameter(t: Throat) {
	return t.reachKm / PLUME_REACH[t.family];
}

export function deposit(t: Throat, dx: number, dy: number, dz: number) {
	const scale = diameter(t);
	const x = dx / scale,
		y = dy / scale,
		z = dz / scale;
	const drive = t.family === "main";
	const limits = extent(t);
	const length = limits.aft;
	if (z < -limits.fore || z > length) return 0;
	const radial = Math.sqrt(x * x + y * y);
	const across = Math.abs(t.exhaust.x) > 0.5 ? y : x;
	const depth = Math.abs(t.exhaust.x) > 0.5 ? x : y;
	const radius = drive
		? radial / limits.radius
		: Math.hypot(across / (0.29 + 0.045 * z), depth / limits.radius);
	if (radius >= 1) return 0;
	const falloff = 1 - T.MathUtils.smoothstep(radius, 0.18, 1);
	const axial = 1 - T.MathUtils.smoothstep(Math.abs(z), 0.12, length);
	const flow = drive ? Math.atan2(y, x) * 18 : across * 40;
	const streak =
		0.78 + 0.14 * Math.cos(flow + z * 0.8) + 0.08 * Math.cos(flow * 2.5 - z);
	return falloff * axial * streak;
}

function* bake(
	texture: T.Data3DTexture,
	throats: readonly Throat[],
	origin: T.Vector3,
	step: number,
) {
	const { width: w, height: h, depth: d, data: bytes } = texture.image;
	for (const t of throats) {
		const centre = t.at.clone().sub(origin).divideScalar(step).subScalar(0.5);
		const span = diameter(t) / step;
		const limits = extent(t);
		const width = span * limits.radius;
		const start = centre
			.clone()
			.sub(new T.Vector3(width, width, span * limits.fore))
			.ceil()
			.max(new T.Vector3());
		const end = centre
			.clone()
			.add(new T.Vector3(width, width, span * limits.aft))
			.floor()
			.min(new T.Vector3(w - 1, h - 1, d - 1));
		for (let z = start.z; z <= end.z; z++) {
			for (let y = start.y; y <= end.y; y++)
				for (let x = start.x; x <= end.x; x++) {
					const i = x + w * (y + h * z);
					const density = deposit(
						t,
						(x - centre.x) * step,
						(y - centre.y) * step,
						(z - centre.z) * step,
					);
					bytes[i] = Math.max(bytes[i], Math.round(density * 255));
				}
			yield;
		}
	}

	return true;
}

function receiver(m: T.Object3D): m is T.Mesh {
	return (
		m instanceof T.Mesh &&
		!(m instanceof T.InstancedMesh) &&
		m.name !== "hull-number" &&
		!m.name.includes("-dish") &&
		!/^(interior|pilot)-/.test(m.name) &&
		!m.name.endsWith("-exhaust")
	);
}

const EXPLORER_STUDY_STEP_KM = 1 / 224;

function fieldFor(root: T.Group) {
	root.updateWorldMatrix(true, true);
	const inverse = root.matrixWorld.clone().invert();
	const box = new T.Box3();
	root.traverse((m) => {
		if (!receiver(m)) return;
		if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
		box.union(
			m.geometry
				.boundingBox!.clone()
				.applyMatrix4(inverse.clone().multiply(m.matrixWorld)),
		);
	});
	if (box.isEmpty()) return;
	const size = box.getSize(new T.Vector3());
	const resolution = Math.max(size.x, size.y, size.z) / 160;
	// Preserve the approved low-contrast Explorer streaks https://github.com/jcfischer/seelite/issues/1835
	const studyGrid = root.userData.hullId === "explorer";
	const step = studyGrid
		? Math.max(resolution, EXPLORER_STUDY_STEP_KM)
		: resolution;
	if (!step) return;
	box.expandByScalar(step * 2);
	if (studyGrid) box.min.divideScalar(step).floor().multiplyScalar(step);
	const [w, h, d] = box.getSize(size).divideScalar(step).ceil().toArray();
	const bytes = new Uint8Array(w * h * d);
	const texture = new T.Data3DTexture(bytes, w, h, d);
	texture.format = T.RedFormat;
	texture.magFilter = texture.minFilter = T.LinearFilter;
	return { texture, step, origin: box.min, inverse, w, h, d };
}

function grimeMaterial(
	source: T.Material,
	texture: T.Data3DTexture,
	toField: T.Matrix4,
	amount: T.IUniform<number>,
) {
	if (
		!(source instanceof T.MeshStandardMaterial) ||
		source.transparent ||
		source.emissive.getHex() !== 0
	)
		return source;
	const mat = source.clone();
	mat.userData = { ...source.userData };
	delete mat.userData.sharedAcrossSystems;
	inheritHullQuality(source, mat);
	const { log, splice } = makeSplicer("hull grime");
	mat.userData.grimeSplices = log;
	mat.userData.ownedByHull = true;
	mat.customProgramCacheKey = () => source.customProgramCacheKey() + ":grime";
	mat.onBeforeCompile = (shader, renderer) => {
		source.onBeforeCompile(shader, renderer);
		shader.uniforms.uSoot = { value: texture };
		shader.uniforms.uField = { value: toField };
		shader.uniforms.uGrime = amount;
		shader.vertexShader = splice(
			"vertex",
			shader.vertexShader,
			"#include <common>",
			`#include <common>
uniform mat4 uField;
varying vec3 vField;`,
		);
		shader.vertexShader = splice(
			"vertex",
			shader.vertexShader,
			"#include <begin_vertex>",
			`#include <begin_vertex>
vField=(uField*vec4(position,1.)).xyz;`,
		);
		shader.fragmentShader = splice(
			"fragment",
			shader.fragmentShader,
			"#include <common>",
			`#include <common>
uniform highp sampler3D uSoot;
uniform float uGrime;
varying vec3 vField;`,
		);
		shader.fragmentShader = splice(
			"fragment",
			shader.fragmentShader,
			"#include <metalnessmap_fragment>",
			`#include <metalnessmap_fragment>
float soot=texture(uSoot,vField).r*uGrime;
diffuseColor.rgb*=mix(vec3(1.),vec3(.12,.075,.045),soot);
roughnessFactor=mix(roughnessFactor,1.,soot*.82);
metalnessFactor*=1.-soot*.8;`,
		);
	};
	return mat;
}

export function installGrime(root: T.Group, throats: readonly Throat[]) {
	if (!throats.length) return;
	const field = fieldFor(root);
	if (!field) return;
	const { texture, step, origin, inverse, w, h, d } = field;
	let live = true;
	texture.addEventListener("dispose", () => {
		live = false;
	});
	const amount = { value: 0 };
	const ready = runInstallSlices(bake(texture, throats, origin, step), {
		budgetMs: 2,
		live: () => live,
		yieldFrame: typeof document === "undefined" ? async () => {} : undefined,
	}).then((done) => {
		if (done && live) {
			texture.needsUpdate = true;
			amount.value = 1;
		}
	});

	const frame = new T.Matrix4()
		.makeScale(1 / (w * step), 1 / (h * step), 1 / (d * step))
		.multiply(new T.Matrix4().makeTranslation(origin.clone().negate()))
		.multiply(inverse);

	root.traverse((m) => {
		if (!receiver(m)) return;
		const toField = frame.clone().multiply(m.matrixWorld);
		const patch = (source: T.Material) =>
			grimeMaterial(source, texture, toField, amount);
		m.material = Array.isArray(m.material)
			? m.material.map(patch)
			: patch(m.material);
	});
	return { texture, ready };
}
