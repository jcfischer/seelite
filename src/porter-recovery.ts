import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { tetherOffset } from "./derelict";

import { hullMaps } from "./ship-surface";
type Triple = [number, number, number];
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
		g.computeBoundingBox();
		const extent = g.boundingBox!.getSize(new THREE.Vector3());
		const span = Math.min(1, Math.max(extent.x, extent.y, extent.z) / 15);
		const uv = g.attributes.uv;
		for (let i = 0; i < uv.count; i++)
			uv.setXY(i, 0.26 + uv.getX(i) * span, 0.11 + uv.getY(i) * span);
		this.parts.push(g);
	}
	box(size: Triple, at: Triple, paint: number) {
		this.add(new THREE.BoxGeometry(...size).translate(...at), paint);
	}
	serial(at: Triple, side: number) {
		const [x, y, z] = at;
		this.box([2.32, 0.95, 0.12], at, graphite);
		for (const [n, width] of [
			0.09, 0.18, 0.08, 0.13, 0.09, 0.09, 0.16, 0.07,
		].entries()) {
			this.box(
				[width, 0.52, 0.05],
				[x - 0.88 + n * 0.25, y, z + 0.07 * side],
				white,
			);
		}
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
	a.add(new THREE.CapsuleGeometry(3.9, 6, 5, 16), white);
	for (const s of [-1, 1]) {
		a.band(s * 2.5, 4, 1.65, orange);
		a.band(s * 3.47, 3.93, 0.16, graphite);
		a.band(s * 1.38, 3.92, 0.085, steel);
		a.band(s * 5.28, 3.21, 0.2, graphite);
		a.band(s * 5.47, 3.12, 0.16, steel);
		for (let i = 0; i < 12; i++) {
			const angle = (i * Math.PI) / 6;
			a.add(
				new THREE.BoxGeometry(0.38, 0.75, 0.23)
					.translate(0, s * 3.5, 3.89)
					.rotateY(angle),
				graphite,
			);
			a.add(
				new THREE.BoxGeometry(0.26, 0.46, 0.24)
					.translate(0, s * 3.48, 3.94)
					.rotateY(angle),
				steel,
			);
		}
		a.band(s * 6.65, 1.75, 0.55, steel);
		a.band(s * 7, 1.3, 0.3, graphite);
		a.box([2.8, 1.45, 0.46], [0, 0, s * 3.85], graphite);
		a.box([2.4, 1.08, 0.48], [0, 0, s * 3.86], 0x336278);
	}
	for (const side of [-1, 1]) {
		for (const x of [-0.98, 0.98]) {
			for (const y of [-0.62, 0.62])
				a.add(
					new THREE.CylinderGeometry(0.08, 0.08, 0.1, 8)
						.rotateX(Math.PI / 2)
						.translate(x, y, side * 4.1),
					steel,
				);
		}
		for (const y of [-0.27, 0.27])
			a.box([0.62, 0.17, 0.24], [2.34, y, 3.12 * side], graphite);
		a.box([0.18, 0.7, 0.28], [2.51, 0, 3.12 * side], orange);
		for (const x of [-1.62, 1.62])
			a.box([0.16, 1.28, 0.24], [x, 0, 3.56 * side], steel);
		for (const y of [-0.46, 0, 0.46])
			a.box([0.2, 0.18, 1.45], [3.8 * side, y, 0], graphite);
	}
	return 7;
}
function cargo(a: Assembly) {
	a.box([8.6, 9.6, 7.4], [0, 0, 0], 0x927046);
	for (const s of [-1, 1]) {
		for (const z of [-3.8, 3.8])
			a.box([1, 11.15, 1.1], [s * 4.5, 0, z], graphite);
		a.box([9.89, 1, 8.5], [0, 5 * s, 0], 0xe2ac42);
		for (const x of [-4.5, 4.5]) {
			a.box([0.63, 10.7, 0.32], [x, 0, s * 4.3], steel);
			for (const y of [-4.9, 4.9])
				a.box([0.39, 0.46, 0.2], [x, y, s * 4.45], graphite);
		}
		for (const x of [-3, -2, -1, 0, 1, 2, 3])
			a.box([0.18, 9.25, 0.18], [x, 0, s * 3.7], 0x655437);
		a.serial([-1.5, 1.5, 3.8 * s], s);
	}
	for (const y of [-3, 0, 3]) a.box([9.4, 0.67, 8.1], [0, y, 0], steel);
	return 5.5;
}
function recorder(a: Assembly) {
	a.band(0, 2.36, 5.35, orange);
	for (const s of [-1, 1]) {
		a.band(2.62 * s, 2.44, 0.32, graphite);
		a.band(2.84 * s, 2.09, 0.16, steel);
		a.band(2.96 * s, 1.75, 0.18, orange);
		a.band(2.28 * s, 2.4, 0.09, steel);
		a.box([0.6, 5.34, 0.72], [s * 2.65, 0, 0], steel);
		a.box([0.6, 0.92, 0.98], [s * 2.39, 0, 0], graphite);
		a.serial([0, -0.51, 2.39 * s], s);
		for (const y of [0.52, 0.83, 1.14])
			a.box([1.54, 0.13, 0.18], [0, y, s * 2.32], graphite);
		for (const y of [-2.6, 2.6]) {
			a.add(
				new THREE.CylinderGeometry(0.16, 0.16, 0.17, 8)
					.rotateX(Math.PI / 2)
					.translate(s * 2.63, y, 0.36),
				graphite,
			);
		}
		a.add(
			new THREE.TorusGeometry(2.65, 0.35, 8, 16, Math.PI)
				.rotateZ(s === 1 ? 0 : Math.PI)
				.translate(0, s * 2.62, 0),
			steel,
		);
	}
	return 5.55;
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
	const { albedo, wear } = hullMaps();
	const material = new THREE.MeshStandardMaterial({
		map: albedo,
		roughnessMap: wear,
		vertexColors: true,
		roughness: 0.94,
		metalness: 0.09,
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
	line.band(500, 0.16, 1000, steel);
	for (const y of [80, 920]) {
		line.band(y, 0.31, 48, orange);
		line.band(y - 27, 0.33, 6, graphite);
		line.band(y + 27, 0.33, 6, graphite);
	}
	const cable = new THREE.Mesh(line.finish(), material);
	cable.name = "sleeved-cable";
	cable.position.y = (top + 0.9) * 0.001;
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
	const distance = direction.length();
	cable.scale.y = distance - cable.position.y;
	item.quaternion.setFromUnitVectors(axis, direction.normalize());
	end.position.set(0, distance, 0);
}
