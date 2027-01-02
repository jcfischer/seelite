import * as THREE from "three";
import { DecalGeometry } from "three/addons/geometries/DecalGeometry.js";
import { canvasTexture } from "./gpu-sources";
import type { HullId } from "./hull";

export const hullNumber = (seed: number) =>
	String(Math.abs(seed) % 1000).padStart(3, "0");

function placement(root: THREE.Group, id: HullId) {
	switch (id) {
		case "courier":
			return {
				centreM: [12.65, 2.76, 4.04],
				extentM: [4.7, 2.18, 0.45],
				panel: () =>
					root
						.getObjectByName("courier-hull-model")
						?.getObjectByName("pale-steel-1"),
			};
		case "explorer":
			return {
				centreM: [14.4, 4.1, 27],
				extentM: [6.6, 4.1, 1.3],
				panel: (side: string) =>
					root.getObjectByName(`explorer-${side}-nacelle`),
			};
		default:
			return undefined;
	}
}

export function paintPatches(root: THREE.Group, id: HullId) {
	const patches: THREE.BufferGeometry[] = [];
	const patch = placement(root, id);
	if (!patch) return patches;
	root.updateWorldMatrix(true, true);
	const local = root.matrixWorld.clone().invert();
	for (const sign of [-1, 1]) {
		const side = sign > 0 ? "starboard" : "port";
		const surface = patch.panel(side);
		if (!(surface instanceof THREE.Mesh)) continue;
		const receiver = new THREE.Mesh(surface.geometry, surface.material);
		receiver.matrixWorld.multiplyMatrices(local, surface.matrixWorld);
		const [x, y, z] = patch.centreM;
		const geometry = new DecalGeometry(
			receiver,
			new THREE.Vector3(sign * x, y, z).multiplyScalar(0.001),
			new THREE.Euler(-Math.PI / 2, 0, 0),
			new THREE.Vector3().fromArray(patch.extentM).multiplyScalar(0.001),
		);
		patches.push(geometry);
	}
	return patches;
}

function hullNumberMap(seed: number) {
	const canvas = document.createElement("canvas");
	canvas.width = 256;
	canvas.height = 156;
	const redraw = () => {
		const ink = canvas.getContext("2d")!;
		ink.setTransform(0.25, 0, 0, 0.25, 0, 0);
		ink.fillStyle = "#112634";
		ink.fillRect(0, 0, 1024, 624);
		ink.fillStyle = "#fff7d5";
		ink.font = "900 490px Arial";
		ink.textAlign = "center";
		ink.fillText(hullNumber(seed), 512, 422, 938);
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
	};
	redraw();
	const map = canvasTexture(canvas, redraw);
	map.colorSpace = THREE.SRGBColorSpace;
	map.anisotropy = 8;
	return map;
}

export function paintHullNumber(
	root: THREE.Group,
	id: HullId,
	seed: number,
	makeMap: (seed: number) => THREE.Texture = hullNumberMap,
) {
	if (root.getObjectByName("hull-number")) return;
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
		paint.name = "hull-number";
		root.add(paint);
	}
}
