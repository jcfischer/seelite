import {
	Box3,
	type Material,
	Matrix4,
	Mesh,
	MeshDepthMaterial,
	type Object3D,
	RGBADepthPacking,
	Vector3,
} from "three";
import { shared } from "./gpu-teardown";
import { makeSplicer } from "./shader-splice";

const cut = new Box3(
	new Vector3(36, 10.65, 47.97),
	new Vector3(57, 29.5, 76.03),
);
const coatings = new WeakMap<Material, Map<string, Material>>();
const depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });

function opened(source: Material, toStudy: Matrix4) {
	const key = toStudy.elements.join();
	let variants = coatings.get(source);
	if (!variants) {
		variants = new Map();
		coatings.set(source, variants);
	}
	const existing = variants.get(key);
	if (existing) return existing;
	const mat = shared(source.clone());
	mat.customProgramCacheKey = () => source.customProgramCacheKey() + "-refit";
	mat.onBeforeCompile = (shader, renderer) => {
		source.onBeforeCompile(shader, renderer);
		const { log, splice } = makeSplicer("Rampart refit");
		mat.userData.refitSplices = log;
		shader.uniforms.toRefit = { value: toStudy };
		shader.uniforms.refitLo = { value: cut.min };
		shader.uniforms.refitHi = { value: cut.max };
		shader.vertexShader =
			"uniform mat4 toRefit; varying vec3 refitPoint;\n" +
			splice(
				"vertex",
				shader.vertexShader,
				"#include <project_vertex>",
				"#include <project_vertex>\n refitPoint=(toRefit*vec4(transformed,1.0)).xyz;",
			);
		shader.fragmentShader =
			"uniform vec3 refitLo, refitHi; varying vec3 refitPoint;\n" +
			splice(
				"fragment",
				shader.fragmentShader,
				"void main() {",
				"void main() { if (all(greaterThan(refitPoint, refitLo)) && all(lessThan(refitPoint,refitHi))) discard;",
			);
	};
	variants.set(key, mat);
	return mat;
}

/** Remove the outer skin in colour and shadow on this berth's three levels.
 * Preserve the authored geometry and every other instance's materials. */
export function openRefit(frame: Object3D) {
	const visit = (node: Object3D, parent: Matrix4) => {
		if (node.matrixAutoUpdate) node.updateMatrix();
		const m = parent.clone().multiply(node.matrix);
		if (node instanceof Mesh) {
			const geometry = node.geometry;
			if (!geometry.boundingBox) geometry.computeBoundingBox();
			if (!geometry.boundingBox.clone().applyMatrix4(m).intersectsBox(cut))
				return;
			node.material = opened(node.material, m);
			if (node.castShadow) node.customDepthMaterial = opened(depth, m);
		}
		for (const child of node.children) visit(child, m);
	};
	for (const level of frame.children) visit(level, new Matrix4());
}
