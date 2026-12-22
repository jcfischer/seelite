import * as THREE from "three";
import type { parentDiskLight } from "./planetshine";
import { applyStationKeyLight } from "./station-light";

export const CORIOLIS_PLANETSHINE_GAIN = 5;

const INDIRECT_END = "#include <lights_fragment_end>";
const DECLARATIONS = `
	uniform vec3 parentRays[4];
	uniform vec3 parentTint;
`;
const PARENT_DIFFUSE = `
	if (dot(parentTint, parentTint) > 0.0) {
		vec3 parentNormal = (vec4(geometryNormal, 0.0) * viewMatrix).xyz;
		float parentFlux = 0.0;
		for (int ray = 0; ray < 4; ray++) {
			parentFlux += max(0.0, dot(parentNormal, parentRays[ray]));
		}
		reflectedLight.indirectDiffuse += material.diffuseColor *
			parentTint * parentFlux * RECIPROCAL_PI;
	}
`;

/** Per-exterior uniforms. Base and late meshes share this binding within one station. */
export class StationPlanetshine {
	private readonly rays = Array.from({ length: 4 }, () => new THREE.Vector3());
	private readonly tint = new THREE.Vector3();
	private readonly materials = new Map<
		THREE.MeshStandardMaterial,
		THREE.MeshStandardMaterial
	>();

	update(disk: ReturnType<typeof parentDiskLight>, gain: number) {
		for (const [i, ray] of this.rays.entries()) {
			const source = disk?.rays[i];
			if (source) ray.set(source.x, source.y, source.z);
			else ray.set(0, 0, 0);
		}
		if (disk)
			this.tint
				.set(disk.tint[0], disk.tint[1], disk.tint[2])
				.multiplyScalar(gain);
		else this.tint.set(0, 0, 0);
	}

	private materialFor(source: THREE.Material) {
		if (
			!(source instanceof THREE.MeshStandardMaterial) ||
			source.emissive.getHex() !== 0 ||
			source.emissiveMap
		)
			return source;
		const existing = this.materials.get(source);
		if (existing) return existing;
		const own = source.clone();
		own.userData = {};
		applyStationKeyLight(own);
		this.applyTo(own);
		this.materials.set(source, own);
		return own;
	}

	applyTo(own: THREE.MeshStandardMaterial) {
		const previous = own.onBeforeCompile.bind(own);
		const key = own.customProgramCacheKey();
		own.onBeforeCompile = (shader, renderer) => {
			previous(shader, renderer);
			if (shader.fragmentShader.split(INDIRECT_END).length !== 2)
				throw new Error("Station material lost three's indirect light splice");
			shader.uniforms.parentRays = { value: this.rays };
			shader.uniforms.parentTint = { value: this.tint };
			shader.fragmentShader =
				DECLARATIONS +
				shader.fragmentShader.replace(
					INDIRECT_END,
					`${INDIRECT_END}\n${PARENT_DIFFUSE}`,
				);
		};
		own.customProgramCacheKey = () => `${key}|coriolis-planetshine`;
	}

	bind(root: THREE.Object3D) {
		root.traverse((obj) => {
			if (!(obj instanceof THREE.Mesh)) return;
			obj.material = Array.isArray(obj.material)
				? obj.material.map((source) => this.materialFor(source))
				: this.materialFor(obj.material);
		});
	}
}
