import * as THREE from "three";
import { buildDerelictMesh, disposeDerelict } from "../derelict-mesh";
import { HULL_SPECS, type HullId } from "../hull";
import { buildShipMesh, isShipLight } from "../ship-mesh";
import { layerFor, scaleFor } from "../units";
import { type Vec3, length, sub } from "../vec3";
import type { SceneId } from "./run";

type Prop =
	| { hull: HullId; at: [number, number, number]; yaw: number; dark?: boolean }
	| { wreck: HullId; at: [number, number, number]; yaw: number }
	| { can: true; at: [number, number, number]; yaw: number }
	| { lamp: number; at: [number, number, number]; size: number };

const SCENES: Readonly<Record<SceneId, readonly Prop[]>> = {
	"long-spoon": [{ wreck: "freighter", at: [0, 0, 0], yaw: 0.7 }],
	"lind-4": [
		{ can: true, at: [-0.007, 0, 0], yaw: 0.1 },
		{ can: true, at: [0.007, 0.002, 0], yaw: -0.1 },
		{ lamp: 0xffc070, at: [0, 0.012, 0], size: 0.0012 },
	],
	tuesday: [
		{ hull: "explorer", at: [0, 0, 0], yaw: 2.1, dark: true },
		{ lamp: 0xffd9a0, at: [0.012, 0.004, 0.02], size: 0.0012 },
	],
	"dark-one": [
		{ can: true, at: [0, 0, 0], yaw: 0.4 },
		{ lamp: 0xffb060, at: [0, 0.011, 0], size: 0.0016 },
	],
	"dark-two": [
		{ can: true, at: [0, 0, 0], yaw: 1.3 },
		{ lamp: 0xffb060, at: [0, 0.011, 0], size: 0.0016 },
	],
	"second-opinion": [
		{ hull: "voyager", at: [0, 0, 0], yaw: 0.9, dark: true },
		{ lamp: 0xffd08a, at: [0, 0.045, 0], size: 0.004 },
	],
	apology: [
		{ hull: "interceptor", at: [0, 0, 0], yaw: 0.2, dark: true },
		{ hull: "courier", at: [0.11, 0.015, 0.04], yaw: 1.9 },
		{ hull: "tug", at: [-0.085, -0.02, 0.07], yaw: -0.9 },
		{ hull: "prospector", at: [-0.05, 0.035, -0.12], yaw: 3.0 },
	],
	band: [
		{ hull: "freighter", at: [0, 0, 0], yaw: 0.5 },
		{ lamp: 0xffe0a0, at: [0.02, 0.03, 0], size: 0.0014 },
	],
	rock: [
		{ wreck: "prospector", at: [0.09, 0.02, -0.06], yaw: 2.2 },
		{ can: true, at: [-0.02, 0, 0], yaw: 0.9 },
		{ lamp: 0xff6040, at: [-0.02, 0.01, 0], size: 0.0014 },
	],
	recording: [{ hull: "explorer", at: [0, 0, 0], yaw: 1.2 }],
	race: [
		{ hull: "courier", at: [-0.05, 0, 0], yaw: 0 },
		{ hull: "interceptor", at: [0.05, 0, 0.012], yaw: 0 },
	],
};

/** What stands in the scene now and is drawn, at one still place in the star's frame. */
export interface Tableau {
	pos: Vec3;
	readonly root: THREE.Group;
	layer: "near" | "far";
	readonly wrecks: readonly THREE.Group[];
	readonly darkened: readonly THREE.Object3D[];
	readonly owned: readonly THREE.Mesh[];
}

const can = (): THREE.Mesh => {
	const mesh = new THREE.Mesh(
		new THREE.CapsuleGeometry(0.0045, 0.013, 6, 18),
		new THREE.MeshStandardMaterial({
			color: 0x9a8560,
			roughness: 0.7,
			metalness: 0.2,
			emissive: 0x2a1c0c,
		}),
	);
	const band = new THREE.Mesh(
		new THREE.TorusGeometry(0.0046, 0.0004, 8, 24),
		new THREE.MeshStandardMaterial({ color: 0x5a4a34, roughness: 0.9 }),
	);
	band.rotation.x = Math.PI / 2;
	mesh.add(band);
	return mesh;
};

export function buildTableau(id: SceneId | "mule", pos: Vec3): Tableau {
	const root = new THREE.Group();
	root.name = `expedition-${id}`;
	const wrecks: THREE.Group[] = [];
	const darkened: THREE.Object3D[] = [];
	const owned: THREE.Mesh[] = [];
	const props: readonly Prop[] =
		id === "mule"
			? [
					{ hull: "tug", at: [0, 0, 0], yaw: 0.6 },
					{ lamp: 0x80ffb0, at: [0, 0.02, 0], size: 0.0014 },
				]
			: SCENES[id];
	for (const prop of props) {
		let node: THREE.Object3D;
		if ("hull" in prop) {
			node = buildShipMesh(prop.hull, HULL_SPECS[prop.hull].variant).root;
			if (prop.dark)
				node.traverse((o) => {
					if (isShipLight(o)) {
						o.visible = false;
						darkened.push(o);
					}
				});
		} else if ("wreck" in prop) {
			const wreck = buildDerelictMesh(prop.wreck);
			wrecks.push(wreck);
			node = wreck;
		} else if ("can" in prop) {
			const mesh = can();
			owned.push(mesh, mesh.children[0] as THREE.Mesh);
			node = mesh;
		} else {
			const bulb = new THREE.Mesh(
				new THREE.SphereGeometry(prop.size, 16, 12),
				new THREE.MeshBasicMaterial({
					color: new THREE.Color(prop.lamp).multiplyScalar(4),
				}),
			);
			const light = new THREE.PointLight(prop.lamp, 0.004, 0.4, 2);
			bulb.add(light);
			owned.push(bulb);
			node = bulb;
		}
		node.position.set(...prop.at);
		if ("yaw" in prop) node.rotation.set(0.15, prop.yaw, 0.08);
		root.add(node);
	}
	return { pos: { ...pos }, root, layer: "far", wrecks, darkened, owned };
}

export function presentTableau(
	t: Tableau,
	camPos: Vec3,
	near: THREE.Scene,
	far: THREE.Scene,
	timeS: number,
): void {
	const rel = sub(t.pos, camPos);
	t.layer = layerFor(t.layer, length(rel));
	const k = scaleFor(t.layer);
	const scene = t.layer === "near" ? near : far;
	if (t.root.parent !== scene) scene.add(t.root);
	t.root.position.set(rel.x * k, rel.y * k, rel.z * k);
	t.root.scale.setScalar(k);
	for (const wreck of t.wrecks) wreck.rotation.y = timeS * 0.05;
}

export function lightUp(t: Tableau): void {
	for (const o of t.darkened) o.visible = true;
}

export function disposeTableau(t: Tableau): void {
	t.root.removeFromParent();
	for (const wreck of t.wrecks) disposeDerelict(wreck);
	for (const mesh of t.owned) {
		mesh.geometry.dispose();
		(mesh.material as THREE.Material).dispose();
	}
}
