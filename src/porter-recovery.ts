import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { tetherOffset } from "./derelict";

const white = 0xf8f6e9;
const orange = 0xff6717;
const steel = 0xbac7c6;
const graphite = 0x273339;
const axis = new THREE.Vector3(0, 1, 0);

class Assembly {
	private parts: THREE.BufferGeometry[] = [];
	add(g: THREE.BufferGeometry, paint: number) {
		const color = new THREE.Color(paint);
		const colors = new THREE.BufferAttribute(
			new Float32Array(3 * g.attributes.position.count),
			3,
		);
		for (let i = 0; i < colors.count; i++)
			colors.setXYZ(i, color.r, color.g, color.b);
		g.setAttribute("color", colors);
		this.parts.push(g);
	}
	band(y: number, r: number, height: number, paint: number) {
		this.add(
			new THREE.CylinderGeometry(r, r, height, 16).translate(0, y, 0),
			paint,
		);
	}
	finish() {
		return mergeGeometries(this.parts).scale(0.001, 0.001, 0.001);
	}
}

function pod(a: Assembly) {
	a.add(new THREE.CapsuleGeometry(3.94, 6, 5, 20), white);
	for (const s of [-1, 1]) {
		a.band(s * 2.5, 4, 1.65, orange);
		a.band(s * 3.47, 3.95, 0.16, graphite);
		a.band(s * 6.65, 1.75, 0.55, steel);
		a.band(s * 7, 1.3, 0.3, graphite);
		a.add(
			new THREE.BoxGeometry(2.8, 1.45, 0.46).translate(0, 0, s * 3.85),
			graphite,
		);
		a.add(
			new THREE.BoxGeometry(2.4, 1.08, 0.48).translate(0, 0, s * 3.86),
			0x336278,
		);
	}
	return 7;
}
function cargo(a: Assembly) {
	a.add(new THREE.BoxGeometry(8.6, 9.6, 7.4), 0x927046);
	for (const s of [-1, 1]) {
		for (const z of [-3.8, 3.8])
			a.add(new THREE.BoxGeometry(1, 11, 1).translate(s * 4.5, 0, z), graphite);
		a.add(new THREE.BoxGeometry(10, 1, 8.6).translate(0, 5 * s, 0), 0xe2ac42);
	}
	for (const y of [-3, 0, 3])
		a.add(new THREE.BoxGeometry(9.4, 0.67, 8.1).translate(0, y, 0), steel);
	return 5.5;
}
function recorder(a: Assembly) {
	a.add(new THREE.BoxGeometry(4.4, 5.8, 3.4), orange);
	for (const s of [-1, 1]) {
		a.add(
			new THREE.BoxGeometry(4.6, 0.4, 3.6).translate(0, s * 2.67, 0),
			graphite,
		);
		a.add(
			new THREE.BoxGeometry(2.7, 0.9, 0.14).translate(0, -0.62, s * 1.7),
			white,
		);
		a.add(
			new THREE.BoxGeometry(0.6, 4.9, 0.72).translate(s * 2.65, 0, 0),
			steel,
		);
	}
	a.add(new THREE.TorusGeometry(2.65, 0.35, 6, 20).translate(0, 2.4, 0), steel);
	a.add(
		new THREE.TorusGeometry(2.65, 0.35, 6, 20).translate(0, -2.4, 0),
		steel,
	);
	return 5.35;
}

const fittings = [
	{ name: "pod", build: pod, radius: 21.51 },
	{ name: "cargo", build: cargo, radius: 7.23 },
	{ name: "recorder", build: recorder, radius: 16.79 },
];

export function buildRecovery(index: number) {
	const fitting = fittings[index];
	const body = new Assembly();
	const top = fitting.build(body);
	body.band(top, 0.94, 0.52, steel);
	body.band(top + 0.5, 0.6, 0.65, graphite);
	body.band(top + 0.9, 0.49, 0.28, orange);
	const material = new THREE.MeshStandardMaterial({
		vertexColors: true,
		roughness: 0.69,
		metalness: 0.12,
	});
	const item = new THREE.Mesh(body.finish(), material);
	item.name = fitting.name;
	const anchor = new Assembly();
	anchor.band(0, 1.48, 1.4, graphite);
	anchor.band(-0.74, 1.21, 0.38, orange);
	anchor.band(-1.2, 0.77, 0.66, steel);
	const end = new THREE.Mesh(anchor.finish(), material);
	end.name = "anchor";
	const line = new Assembly();
	line.band(500, 0.19, 1000, steel);
	for (const y of [150, 850]) {
		line.band(y, 0.37, 86, orange);
		line.band(y - 49, 0.39, 12, graphite);
		line.band(y + 49, 0.39, 12, graphite);
	}
	const cable = new THREE.Mesh(line.finish(), material);
	cable.name = "sleeved-cable";
	item.add(cable, end);
	item.userData.socket = index;
	return item;
}

export function alignRecovery(item: THREE.Mesh, rotation: THREE.Quaternion) {
	const i = item.userData.socket;
	const offset = tetherOffset("freighter", i);
	const [cable, end] = item.children;
	const direction = end.position
		.copy(offset)
		.setLength(fittings[i].radius * 0.001)
		.applyQuaternion(rotation)
		.sub(offset);
	cable.scale.y = direction.length();
	item.quaternion.setFromUnitVectors(axis, direction.normalize());
	end.position.set(0, cable.scale.y, 0);
}
