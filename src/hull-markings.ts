import * as THREE from "three";
import { DecalGeometry } from "three/addons/geometries/DecalGeometry.js";
import type { HullId } from "./hull";

export const registry = (seed: number) =>
	String(Math.abs(seed) % 1000).padStart(3, "0");

export function paintPatches(root: THREE.Group, id: HullId) {
	const patches: THREE.BufferGeometry[] = [];
	if (id !== "courier" && id !== "explorer") return patches;
	root.updateWorldMatrix(true, true);
	const local = root.matrixWorld.clone().invert();
	for (const sign of [-1, 1]) {
		const side = sign > 0 ? "starboard" : "port";
		const courier = id === "courier";
		const surface = courier
			? root
					.getObjectByName("courier-hull-model")
					?.getObjectByName("pale-steel-1")
			: root.getObjectByName("explorer-" + side + "-nacelle");
		if (!(surface instanceof THREE.Mesh)) continue;
		const receiver = new THREE.Mesh(surface.geometry, surface.material);
		receiver.matrixWorld.multiplyMatrices(local, surface.matrixWorld);
		const centre = courier
			? [12.65 * sign, 2.76, 4.04]
			: [14.4 * sign, 4.1, 27];
		const extent = courier ? [4.7, 2.18, 0.45] : [6.6, 4.1, 1.3];
		const geometry = new DecalGeometry(
			receiver,
			new THREE.Vector3().fromArray(centre).multiplyScalar(0.001),
			new THREE.Euler(-Math.PI / 2, 0, 0),
			new THREE.Vector3().fromArray(extent).multiplyScalar(0.001),
		);
		patches.push(geometry);
	}
	return patches;
}

function registryMap(seed: number) {
	const canvas = document.createElement("canvas");
	canvas.width = 256;
	canvas.height = 156;
	const ink = canvas.getContext("2d")!;
	ink.scale(0.25, 0.25);
	ink.fillStyle = "#112634";
	ink.fillRect(0, 0, 1024, 624);
	ink.fillStyle = "#fff7d5";
	ink.font = "900 490px Arial";
	ink.textAlign = "center";
	ink.fillText(registry(seed), 512, 422, 938);
	ink.fillStyle = "#ffad2f";
	for (let i = 0; i < 8; i++) {
		const x = 34 + i * 122;
		ink.beginPath();
		ink.moveTo(x, 578);
		ink.lineTo(x + 53, 477);
		ink.lineTo(x + 120, 477);
		ink.lineTo(x + 67, 578);
		ink.fill();
	}
	const map = new THREE.CanvasTexture(canvas);
	map.colorSpace = THREE.SRGBColorSpace;
	map.anisotropy = 8;
	return map;
}

export function paintRegistry(
	root: THREE.Group,
	id: HullId,
	seed: number,
	makeMap: (seed: number) => THREE.Texture = registryMap,
) {
	if (root.getObjectByName("registry")) return;
	const patches = paintPatches(root, id);
	if (!patches.length) return;
	const material = new THREE.MeshStandardMaterial({
		map: makeMap(seed),
		roughness: 0.68,
		polygonOffset: true,
		polygonOffsetFactor: -1,
		polygonOffsetUnits: -2,
	});
	for (const patch of patches) {
		const paint = new THREE.Mesh(patch, material);
		paint.name = "registry";
		root.add(paint);
	}
}
