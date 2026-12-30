import { Group } from "three";
import {
	FittingKit,
	FITTING_PAINT as P,
	FITTING_LAMP as L,
} from "./fitting-kit";
import type { ShipyardForm } from "./station-mesh";

const mount = {
	a: [26, -26, -723, Math.PI / 2],
	b: [36, 455, -589, 0],
	c: [369, -690, -263, Math.PI],
} as const;

function build() {
	const k = new FittingKit();
	k.box(P.gun, [0, 0, 0], [1.2, 8, 21]);
	for (const i of [-1, 0, 1]) {
		const z = i * 5;
		k.box(
			i === 0 ? P.rust : P.steel,
			[2, 0, z],
			[3.3, 5.2, 4.62],
			[0, 0, 0],
			0.28,
		);
		for (const s of [-1, 1]) {
			k.box(P.carbon, [2, 1.69 * s, z], [3.46, 0.27, 4.81]);
			k.box(P.iron, [2, 3.2 * s, z], [3.5, 1.1, 4.7]);
			k.lamp(s === 1 ? L.white : L.ice, [3.79, 3.2 * s, z], [0.16, 0.42, 3.7]);
		}
		k.stencil(
			"R / 0" + (i + 2),
			[3.68, 0, z],
			{ normal: [1, 0, 0], up: [0, 1, 0] },
			0.78,
		);
	}
	for (const s of [-1, 1]) {
		k.box(P.brass, [1.9, 0, 8.78 * s], [3.3, 7.85, 2.1], [0, 0, 0], 0.22);
		k.box(P.iron, [3.55, 0, 8.78 * s], [0.5, 6.2, 1.85]);
		for (const y of [-2, 2])
			k.lamp(0xff6929, [3.89, y, 8.78 * s], [0.2, 0.51, 1.35]);
	}
	const rack = new Group();
	rack.name = "yard-refit-supplies";
	rack.userData.minDetail = "full";
	rack.scale.setScalar(0.001);
	rack.add(...k.meshes("plate"));
	return rack;
}
let supplies: Group | undefined;

/** Station-facing coordinates in metres on the fixed cladding of each berth. */
export function refitSupplies(form: ShipyardForm) {
	supplies ??= build();
	const rack = supplies.clone();
	const [x, y, z, turn] = mount[form];
	rack.position.set(x, y, z).multiplyScalar(0.001);
	rack.rotation.z = turn;
	return rack;
}
