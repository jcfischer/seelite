import * as THREE from "three";

import { runInstallSlices } from "./install-slices";
import { makeSplicer } from "./shader-splice";
import { LEVEL_STAND_IN } from "./ship-detail";

export function isLampMaterial(material: THREE.Material): boolean {
	return (
		material instanceof THREE.MeshStandardMaterial &&
		material.emissive.getHex() !== 0 &&
		material.emissiveIntensity > 0
	);
}
type Source = object | string;
const procedural = new Map<string, Bake>();
const authored = new WeakMap<object, Bake>();
const placements = new WeakMap<THREE.BufferAttribute, THREE.BufferGeometry>();
const patched = new WeakSet<THREE.MeshStandardMaterial>();
function patch(
	material: THREE.MeshStandardMaterial,
	fade: THREE.Uniform<number>,
) {
	if (patched.has(material)) return;
	patched.add(material);
	const original = material.onBeforeCompile.bind(material);
	const key = material.customProgramCacheKey.bind(material);
	const defaultKey =
		material.customProgramCacheKey ===
		THREE.Material.prototype.customProgramCacheKey;
	const initial = key();
	material.customProgramCacheKey = () =>
		(defaultKey ? initial : key()) + "-hullAO";
	const { splice, log } = makeSplicer("hull AO");
	material.userData.hullAOSplices = log;
	material.onBeforeCompile = (shader, renderer) => {
		original(shader, renderer);
		shader.uniforms.hullFade = fade;
		shader.vertexShader =
			"uniform float hullFade; attribute float hullAO; varying float vHullAO;\n" +
			splice(
				"vertex",
				shader.vertexShader,
				"#include <begin_vertex>",
				"#include <begin_vertex>\nvHullAO=hullAO*hullFade;",
			);
		shader.fragmentShader =
			"varying float vHullAO;\n" +
			splice(
				"fragment",
				shader.fragmentShader,
				"#include <aomap_fragment>",
				"#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= 1.0-vHullAO;\nreflectedLight.indirectSpecular *= 1.0-vHullAO;",
			);
	};
	material.needsUpdate = true;
}

const clearance = 1.75,
	reach = 12,
	falloff = 16,
	maxShade = 0.92,
	strength = 1.4;
const side = 128;
const stride = side * side;
const directions: THREE.Vector3[] = [];
for (let x = -1; x <= 1; x++)
	for (let y = -1; y <= 1; y++)
		for (let z = -1; z <= 1; z++)
			if (x || y || z) directions.push(new THREE.Vector3(x, y, z));

function cell(p: THREE.Vector3) {
	return Math.round(p.x) + side * Math.round(p.y) + stride * Math.round(p.z);
}
function* raster(
	mesh: Pick<THREE.Mesh, "geometry">,
	transform: THREE.Matrix4,
	grid: Uint8Array,
) {
	const {
		index,
		attributes: { position },
	} = mesh.geometry;
	const a = new THREE.Vector3(),
		b = a.clone(),
		c = a.clone(),
		p = a.clone();
	function point(i: number, v: THREE.Vector3) {
		v.fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(
			transform,
		);
	}
	let cells = 0;
	for (let i = 0; i + 2 < (index?.count ?? position.count); i += 3) {
		if (i % 768 === 0) yield;
		point(i, a);
		point(i + 1, b);
		point(i + 2, c);
		const steps = Math.max(
			1,
			Math.ceil(
				Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) * 1.5,
			),
		);
		b.sub(a).divideScalar(steps);
		c.sub(a).divideScalar(steps);
		for (let j = 0; j <= steps; j++) {
			cells += steps - j + 1;
			if (cells >= 8192) {
				yield;
				cells = 0;
			}
			p.copy(a).addScaledVector(b, j);
			for (let k = 0; k <= steps - j; k++) {
				grid[cell(p)] = 1;
				p.add(c);
			}
		}
	}
}

function measure(origin: number, normal: THREE.Vector3, grid: Uint8Array) {
	let total = 0,
		blocked = 0;
	for (const d of directions) {
		const projection = d.dot(normal);
		if (projection < 0.2) continue;
		const weight = projection / d.length();
		total += weight;
		const delta = d.x + d.y * side + d.z * stride;
		for (let step = Math.ceil(clearance / projection); step <= reach; step++) {
			if (!grid[origin + step * delta]) continue;
			blocked += weight * (1 - step / falloff);
			break;
		}
	}
	return total
		? Math.round(255 * Math.min(maxShade, (strength * blocked) / total))
		: 0;
}

function* compute(
	meshes: Pick<THREE.Mesh, "geometry" | "matrixWorld" | "userData">[],
) {
	const box = new THREE.Box3();
	for (const m of meshes) {
		const geo = m.geometry;
		if (!geo.boundingBox || geo.boundingBox.isEmpty()) geo.computeBoundingBox();
		if (geo.boundingBox)
			box.union(geo.boundingBox.clone().applyMatrix4(m.matrixWorld));
	}
	const size = box.getSize(new THREE.Vector3());
	const scale = 100 / Math.max(size.x, size.y, size.z, 1e-12);
	const offset = box
		.getCenter(new THREE.Vector3())
		.multiplyScalar(-scale)
		.addScalar(side / 2);
	const world = new THREE.Matrix4()
		.makeScale(scale, scale, scale)
		.setPosition(offset);
	const transforms = meshes.map((m) => world.clone().multiply(m.matrixWorld));
	const grid = new Uint8Array(side * stride);
	for (const [i, m] of meshes.entries())
		if (!m.userData[LEVEL_STAND_IN]) yield* raster(m, transforms[i], grid);
	const buckets = Array.from({ length: 256 }, () => new Map<number, number>());
	const p = new THREE.Vector3(),
		n = p.clone();
	const arrays: Uint8Array[] = [];
	for (const [i, m] of meshes.entries()) {
		const { position, normal } = m.geometry.attributes;
		const output = new Uint8Array(position.count);
		const matrix = new THREE.Matrix3().getNormalMatrix(m.matrixWorld);
		for (let j = 0; j < output.length; j++) {
			if (j % 256 === 0) yield;
			const origin = cell(
				p.fromBufferAttribute(position, j).applyMatrix4(transforms[i]),
			);
			n.fromBufferAttribute(normal, j).applyNormalMatrix(matrix);
			const key =
				origin * 4096 +
				Math.round(n.x * 7) * 256 +
				Math.round(n.y * 7) * 16 +
				Math.round(n.z * 7);
			const memo = buckets[origin % 256];
			let value = memo.get(key);
			if (value === undefined) {
				value = measure(origin, n, grid);
				memo.set(key, value);
			}
			output[j] = value;
		}
		arrays.push(output);
	}
	return arrays;
}

type Bake = {
	fade: THREE.Uniform<number>;
	attributes: THREE.BufferAttribute[];
	done: Promise<void>;
};
let pending = Promise.resolve();
let latestFade = Promise.resolve();
export async function hullAOReady() {
	await pending;
	return latestFade;
}

function resume() {
	return new Promise<void>((resolve) => {
		const { port1, port2 } = new MessageChannel();
		port1.onmessage = () => {
			port1.close();
			port2.close();
			resolve();
		};
		port2.postMessage(null);
	});
}

function fadeIn(fade: THREE.Uniform<number>) {
	if (
		typeof Window === "undefined" ||
		typeof requestAnimationFrame === "undefined"
	) {
		fade.value = 1;
		return;
	}
	latestFade = new Promise<void>((resolve) => {
		const start = performance.now();
		function tick() {
			fade.value = Math.min(1, (performance.now() - start) / 350);
			if (fade.value < 1) requestAnimationFrame(tick);
			else resolve();
		}
		requestAnimationFrame(tick);
	});
}

function schedule(root: THREE.Object3D, meshes: THREE.Mesh[]): Bake {
	root.updateWorldMatrix(true, true);
	const snapshot = meshes.map((m) => ({
		geometry: m.geometry,
		matrixWorld: m.matrixWorld.clone(),
		userData: { [LEVEL_STAND_IN]: m.userData[LEVEL_STAND_IN] },
	}));
	const attributes = meshes.map(
		(m) =>
			new THREE.BufferAttribute(
				new Uint8Array(m.geometry.attributes.position.count),
				1,
				true,
			),
	);
	const fade = new THREE.Uniform(0);
	const done = pending.then(async () => {
		await resume();
		const result = await runInstallSlices(compute(snapshot), {
			budgetMs: 1,
			yieldFrame: resume,
		});
		attributes.forEach((a, i) => {
			a.array = result[i];
			a.needsUpdate = true;
		});
		fadeIn(fade);
	});
	pending = done.catch((error) => {
		fade.value = 1;
		console.error("Hull shading failed", error);
	});
	return { attributes, done, fade };
}

function bakeFor<K extends Source>(
	cache: {
		get(key: K): Bake | undefined;
		set(key: K, value: Bake): void;
		delete(key: K): boolean;
	},
	key: K,
	root: THREE.Object3D,
	meshes: THREE.Mesh[],
) {
	const prior = cache.get(key);
	if (prior) return prior;
	const bake = schedule(root, meshes);
	cache.set(key, bake);
	bake.done.catch(() => cache.delete(key));
	return bake;
}
export function bakeHullAO(root: THREE.Object3D, key: Source) {
	const receivers = new Set<THREE.MeshStandardMaterial>();
	const meshes: THREE.Mesh[] = [];
	root.traverse((m) => {
		if (
			m.name.endsWith("-exhaust") ||
			!(m instanceof THREE.Mesh) ||
			m instanceof THREE.InstancedMesh ||
			!m.geometry.attributes.normal
		)
			return;
		const materials = Array.isArray(m.material) ? m.material : [m.material];
		let include = false;
		for (const material of materials)
			if (
				material instanceof THREE.MeshStandardMaterial &&
				!isLampMaterial(material) &&
				!material.transparent
			) {
				receivers.add(material);
				include = true;
			}
		if (include) meshes.push(m);
	});
	const values =
		typeof key === "string"
			? bakeFor(procedural, key, root, meshes)
			: bakeFor(authored, key, root, meshes);
	for (const material of receivers) patch(material, values.fade);
	const seen = new Set<THREE.BufferGeometry>();
	meshes.forEach((m, i) => {
		if (seen.has(m.geometry)) {
			const placed = placements.get(values.attributes[i]) ?? m.geometry.clone();
			if (typeof key !== "string") placements.set(values.attributes[i], placed);
			m.geometry = placed;
		}
		seen.add(m.geometry);
		m.geometry.setAttribute("hullAO", values.attributes[i]);
	});
	return values.done;
}
