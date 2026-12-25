import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { SHIP_EMISSIVE_INTENSITIES } from "./ship-mesh";
import { plate } from "./ship-surface";

const steel = 0x46535b;
const gold = 0xdc922d;
const ivory = 0xddd8c9;
const seal = 0x182533;

export function utilityShuttle(passenger = false) {
	const hull: THREE.BufferGeometry[] = [];
	const lamps: THREE.BufferGeometry[] = [];
	const beacon: THREE.BufferGeometry[] = [];
	function part(shape: THREE.BufferGeometry, paint: number, batch = hull) {
		const tint = new THREE.Color(paint);
		const colors = new Float32Array(shape.attributes.position.count * 3);
		for (let i = 0; i < colors.length; i += 3) tint.toArray(colors, i);
		shape.setAttribute("color", new THREE.BufferAttribute(colors, 3));
		batch.push(shape);
	}
	function drum(
		x: number,
		length: number,
		radius: number,
		paint: number,
		nose = radius,
	) {
		part(
			new THREE.CylinderGeometry(nose, radius, length, 12)
				.rotateZ(-Math.PI / 2)
				.translate(x, 0, 0),
			paint,
		);
	}
	drum(0, 19, 3.1, steel);
	drum(6.1, 2.9, 3.52, ivory);
	drum(7.8, 0.7, 3.6, gold);
	drum(9.8, 3.3, 3.44, seal, 2.57);
	drum(12.33, 1.78, 2.61, ivory, 1.96);
	drum(13.5, 0.6, 2.06, steel);
	drum(14, 0.4, 1.86, ivory);
	drum(14.36, 0.32, 1.45, seal);
	function cabinModule(x: number, k: number) {
		drum(x, 4.08, 3.58, steel);
		for (let i = 0; i < 12; i++) {
			const paint = k === 1 || passenger ? ivory : gold;
			part(
				new THREE.BoxGeometry(3.83, 1.81, 0.33)
					.translate(x, 0, 3.53)
					.rotateX((i * Math.PI) / 6),
				k === 0 && i === 3 ? 0x934f37 : paint,
			);
		}
		if (passenger)
			for (let i = 0; i < 12; i++)
				for (const dx of [-1, 0, 1]) {
					const angle = (i * Math.PI) / 6;
					part(
						new THREE.BoxGeometry(0.94, 1, 0.19)
							.translate(x + dx, 0, 3.74)
							.rotateX(angle),
						seal,
					);
					part(
						new THREE.BoxGeometry(0.69, 0.59, 0.2)
							.translate(x + dx, 0, 3.79)
							.rotateX(angle),
						i % 4 === k ? 0x604330 : 0xffbf60,
						lamps,
					);
				}
		for (const side of [-1, 1]) drum(x + side * 1.88, 0.17, 3.89, steel);
	}
	function enginePod(angle: number) {
		part(
			new THREE.BoxGeometry(12.92, 0.37, 0.36)
				.translate(-1.7, 0, 3.917)
				.rotateX(angle + Math.PI / 6),
			steel,
		);
		part(
			new THREE.BoxGeometry(4.06, 1.42, 2)
				.translate(-7.36, 0, 3.96)
				.rotateX(angle),
			steel,
		);
		function pod(
			x: number,
			length: number,
			radius: number,
			paint: number,
			batch = hull,
		) {
			part(
				new THREE.CylinderGeometry(radius, radius, length, 8)
					.rotateZ(-Math.PI / 2)
					.translate(x - 6.91, 0, 5.8)
					.rotateX(angle),
				paint,
				batch,
			);
		}
		pod(-0.5, 10.5, 1.19, steel);
		pod(-2.06, 2.51, 1.46, gold);
		pod(0.44, 2.31, 1.46, ivory);
		pod(2.21, 1.07, 1.46, gold);
		pod(-5.85, 0.08, 0.91, 0x5ddaff, lamps);
		pod(4.8, 0.18, 0.38, 0xb3efff, lamps);
		part(
			new THREE.BoxGeometry(0.52, 0.52, 0.52)
				.translate(-10.7, 0, 7.08)
				.rotateX(angle),
			0xff750c,
			beacon,
		);
	}
	for (let k = 0; k < 3; k++) {
		const x = 2.42 - 4.19 * k;
		cabinModule(x, k);
		enginePod((k * 2 * Math.PI) / 3);
	}
	for (let i = 0; i < 6; i++) {
		const angle = (i * Math.PI) / 3;
		part(
			new THREE.BoxGeometry(0.86, 0.48, 0.29)
				.translate(14.25, 0, 1.72)
				.rotateX(angle),
			gold,
		);
		part(
			new THREE.BoxGeometry(0.1, 0.35, 0.1)
				.translate(14.18, 0, 1.7)
				.rotateX(angle + Math.PI / 6),
			0x8affb9,
			lamps,
		);
	}
	const root = new THREE.Group();
	root.name = passenger ? "Orbital 07" : "Utility 04";
	if (passenger) root.scale.x = 29.53 / 27.48;
	const metal = plate(
		new THREE.MeshStandardMaterial({
			vertexColors: true,
			metalness: 0.39,
			roughness: 0.56,
		}),
	);
	const light = new THREE.MeshBasicMaterial({ vertexColors: true });
	light.color.multiplyScalar(SHIP_EMISSIVE_INTENSITIES.exhaust);
	const pulse = light.clone();
	for (const [batch, material] of [
		[hull, metal],
		[lamps, light],
		[beacon, pulse],
	] as const) {
		const geometry = mergeGeometries(batch);
		geometry.scale(0.001, 0.001, 0.001);
		root.add(new THREE.Mesh(geometry, material));
	}
	return { root, pulse };
}
