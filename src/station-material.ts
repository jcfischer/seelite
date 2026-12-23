import type { MeshStandardMaterial } from "three";

export function stationMaterial(
	cache: Map<MeshStandardMaterial, MeshStandardMaterial>,
	source: MeshStandardMaterial,
	decorate: (own: MeshStandardMaterial) => void,
) {
	const existing = cache.get(source);
	if (existing) return existing;
	const own = source.clone();
	own.userData = {};
	decorate(own);
	cache.set(source, own);
	return own;
}

export function chainStationPatch(
	material: MeshStandardMaterial,
	tag: string,
	patch: (
		shader: Parameters<MeshStandardMaterial["onBeforeCompile"]>[0],
	) => void,
) {
	const previous = material.onBeforeCompile.bind(material);
	const key = material.customProgramCacheKey();
	material.onBeforeCompile = (shader, renderer) => {
		previous(shader, renderer);
		patch(shader);
	};
	material.customProgramCacheKey = () => key + "|" + tag;
}
