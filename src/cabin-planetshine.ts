import * as THREE from "three";
import type { parentDiskLight } from "./planetshine";
import type { Body } from "./sim";
import { length, sub, type Vec3 } from "./vec3";

export const COURIER_PLANETSHINE_GAIN = 5;

export function largestApparentPlanet(bodies: readonly Body[], ship: Vec3) {
	let best: { body: Body; ratio: number } | null = null;
	for (const body of bodies) {
		if (!body.appearance || body.appearance.surface === "star") continue;
		const ratio = body.radiusKm / length(sub(body.pos, ship));
		if (ratio < 1 && ratio > (best?.ratio ?? 0)) best = { body, ratio };
	}
	return best;
}

/**
 * How much of a ray's light the Courier A canopy lets in, measured from the
 * deck's eye against the shipped model: the sill sits 9° below the nose across
 * the forward 65° either side, the side housings close the view out to 34° of
 * elevation, the glass above them is open, and the hull closes the rear.
 */
export function canopyTransmission(ray: Vec3, orientation: THREE.Quaternion) {
	if (!ray.x && !ray.y && !ray.z) return 0;
	const local = new THREE.Vector3(ray.x, ray.y, ray.z)
		.normalize()
		.applyQuaternion(orientation.clone().invert());
	const smooth = THREE.MathUtils.smoothstep;
	const forward = smooth(local.y, -0.2, -0.11) * smooth(-local.z, 0.3, 0.5);
	const overhead = smooth(local.y, 0.48, 0.64) * smooth(-local.z, -0.3, 0);
	return Math.max(forward, overhead);
}

const INDIRECT_END = "#include <lights_fragment_end>";
const DECLARATIONS = `
	uniform vec3 canopyRays[4];
	uniform vec3 canopyTint;
	uniform vec4 canopyLobe;
	uniform float canopyHighlight;
`;
const INDIRECT = `
	if (dot(canopyTint, canopyTint) > 0.0) {
		vec3 canopyNormal = inverseTransformDirection(geometryNormal, viewMatrix);
		float flux = 0.0;
		for (int ray = 0; ray < 4; ray++) {
			flux += max(0.0, dot(canopyNormal, canopyRays[ray]));
		}
		irradiance += canopyTint * flux;
		if (canopyHighlight > 0.0) {
			vec3 reflection = inverseTransformDirection(
				reflect(-geometryViewDir, geometryNormal), viewMatrix);
			float softness = 0.12 + 0.38 * material.roughness;
			float lobe = smoothstep(canopyLobe.w - softness, canopyLobe.w + softness,
				dot(reflection, canopyLobe.xyz));
			radiance += canopyTint * flux * lobe * canopyHighlight;
		}
	}
`;

/** Courier-only reflected light, bound to opaque non-emitting cabin finishes. */
export class CabinPlanetshine {
	private readonly rays = Array.from({ length: 4 }, () => new THREE.Vector3());
	private readonly tint = new THREE.Vector3();
	private readonly lobe = new THREE.Vector4();
	private readonly highlight = { value: 1 };

	update(
		disk: ReturnType<typeof parentDiskLight>,
		orientation: THREE.Quaternion,
		angularRatio: number,
		gain: number,
		options: { mask: boolean; highlight: boolean },
	) {
		this.tint.set(0, 0, 0);
		this.lobe.set(0, 0, 0, 0);
		this.highlight.value = Number(options.highlight);
		const mean = new THREE.Vector3();
		for (const [index, ray] of this.rays.entries()) {
			const source = disk?.rays[index];
			ray.set(0, 0, 0);
			if (!source || !gain) continue;
			const transmission = options.mask
				? canopyTransmission(source, orientation)
				: 1;
			ray.set(source.x, source.y, source.z).multiplyScalar(transmission);
			mean.add(ray);
		}
		if (!disk || !mean.lengthSq()) return;
		mean.normalize();
		this.lobe.set(mean.x, mean.y, mean.z, Math.sqrt(1 - angularRatio ** 2));
		this.tint.fromArray(disk.tint).multiplyScalar(gain);
	}

	reading() {
		return {
			rays: this.rays.map((ray) => ray.toArray()),
			tint: this.tint.toArray(),
			lobe: this.lobe.toArray(),
		};
	}

	bind(
		root: THREE.Object3D,
		finish: (material: THREE.MeshStandardMaterial) => boolean = (material) =>
			material.emissive.getHex() === 0 && !material.emissiveMap,
	) {
		const materials = new Map<THREE.Material, THREE.Material>();
		const materialFor = (source: THREE.Material) => {
			if (
				!(source instanceof THREE.MeshStandardMaterial) ||
				source.transparent ||
				!finish(source)
			)
				return source;
			const existing = materials.get(source);
			if (existing) return existing;
			const own = source.clone();
			const key = source.customProgramCacheKey();
			own.onBeforeCompile = (shader, renderer) => {
				source.onBeforeCompile.call(own, shader, renderer);
				if (shader.fragmentShader.split(INDIRECT_END).length !== 2)
					throw new Error(
						"Courier material lost three's indirect light splice",
					);
				shader.uniforms.canopyRays = { value: this.rays };
				shader.uniforms.canopyTint = { value: this.tint };
				shader.uniforms.canopyLobe = { value: this.lobe };
				shader.uniforms.canopyHighlight = this.highlight;
				shader.fragmentShader =
					DECLARATIONS +
					shader.fragmentShader.replace(
						INDIRECT_END,
						`${INDIRECT}\n${INDIRECT_END}`,
					);
			};
			own.customProgramCacheKey = () => `${key}|courier-planetshine`;
			materials.set(source, own);
			return own;
		};
		root.traverse((object) => {
			if (!(object instanceof THREE.Mesh)) return;
			const source: THREE.Material | THREE.Material[] =
				object.userData.planetshineSource ?? object.material;
			object.userData.planetshineSource = source;
			object.material = Array.isArray(source)
				? source.map(materialFor)
				: materialFor(source);
		});
	}
}
