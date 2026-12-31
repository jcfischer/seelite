import { finishHullWork } from "./hull-install-work";
import { Group, Matrix4, Vector3 } from "three";
import {
	boltHead,
	handhold,
	TETHER_ANCHOR,
	tetheredTechnician,
} from "./eva-fittings";
import {
	FITTING_PAINT as P,
	FITTING_LAMP as L,
	FittingKit,
} from "./fitting-kit";

const face = { normal: [1, 0, 0], up: [0, 1, 0] } as const;
const signs = [-1, 1];

/** Metres in the serviced dreadnought hull frame. Slide the centre along
 * -X to seat it. Pickup centres are relative to the moving panel. */
export const REFIT = {
	seat: [49, 20, 62],
	panelSize: [1.43, 17.3, 25.1],
	approach: [67, 20, 62],
	pickups: signs.flatMap((s) =>
		signs.map((t) => [1.97, s * 4.17, t * 7.57] as const),
	),
	seam: [
		[49.65, 13.2, 49.41],
		[49.65, 21, 49.41],
	],
} as const;

function shell(k: FittingKit) {
	k.box(P.seal, [36, 20, 62], [1.2, 20, 28]);
	for (const s of signs) {
		k.box(P.iron, [42, 20 + s * 9.45, 62], [13, 0.9, 28]);
		k.box(P.iron, [42, 20, 62 + s * 13.5], [13, 18, 1]);
		k.box(P.slate, [48.85, 20 + s * 9.5, 62], [1.35, 1, 28.2]);
		k.box(P.slate, [48.85, 20, 62 + s * 13.5], [1.35, 18, 1]);
		k.box(P.carbon, [47.98, 20 + s * 8.6, 62], [0.61, 0.8, 26]);
		k.box(P.carbon, [47.98, 20, 62 + s * 12.6], [0.61, 16.4, 0.8]);
		for (let i = -6; i <= 6; i++) {
			const z = 62 + i * 2.05;
			boltHead(k, [49.53, 20 + s * 9.5, z], 0.15);
			if (i % 2 === 0)
				k.lamp(L.warm, [47.06, 20 + s * 8.94, z], [1, 0.16, 1.55]);
		}
		for (let i = -4; i <= 4; i++) {
			const y = 20 + i * 2;
			boltHead(k, [49.53, y, 62 + s * 13.5], 0.105);
			k.box(
				P.brass,
				[49.54, y, 62 + s * 13.5],
				[0.05, 0.84, 0.29],
				[0.44, 0, 0],
			);
		}
	}
}

function plumbing(k: FittingKit) {
	for (let i = -3; i <= 3; i++) {
		const z = 62 + i * 3.51;
		k.rod(i % 2 ? P.copper : P.steel, 1.32, [39, 11, z], [39, 29, z], 16);
		for (const y of [13, 18, 22, 27]) {
			k.rod(P.iron, 1.47, [39, y - 0.32, z], [39, y + 0.32, z], 16);
			k.rod(P.alloy, 1.49, [39, y - 0.07, z], [39, y + 0.07, z], 16);
		}
	}
	for (let i = -4; i <= 4; i++) {
		const z = 62 + i * 3.06;
		k.box(P.steel, [42.6, 20, z], [1, 18, 0.39]);
		k.box(P.iron, [46, 20, z], [0.7, 18, 0.45]);
		for (let j = 0; j < 4; j++) {
			const y = 11 + j * 4.5;
			k.rod(j % 2 ? P.brass : P.iron, 0.18, [42, y, z], [46, y + 2.25, z]);
			k.rod(P.steel, 0.18, [46, y + 2.25, z], [42, y + 4.5, z]);
		}
		for (let y = 13; y < 29; y += 2) boltHead(k, [46.35, y, z], 0.1);
	}
	for (let j = 0; j < 5; j++) {
		const h = 17.48 + j * 0.63;
		const z = 49.7 + j * 0.59;
		k.cable(j === 2 ? P.brass : P.steel, 0.21, [
			[44, 11, z],
			[44, 16, z],
			[44, h, 55],
			[44, h, 56],
			[44, h, 69],
			[44, h, 70],
			[44, h + 2, 124 - z],
			[44, 29, 124 - z],
		]);
		for (const a of [57, 62, 67])
			k.rod(P.alloy, 0.29, [44, h, a], [44, h, a + 0.27]);
	}
	for (const s of signs)
		for (const z of [55, 62, 69]) {
			const y = 20 + s * 5.8;
			k.box(P.gun, [46.35, y, z], [0.8, 0.45, 7]);
			for (const t of signs)
				k.rod(P.steel, 0.16, [46, y, z + t * 3.4], [46, 20 + s * 9, z]);
			k.lamp(L.ice, [46.78, y, z], [0.19, 0.126, 2.4]);
		}
}

function cover() {
	const k = new FittingKit();
	k.box(P.gun, [0, 0, 0], REFIT.panelSize, [0, 0, 0], 0.23);
	const colours = [P.slate, P.steel, 0x545253, 0x605e59];
	for (let j = 0; j < 6; j++)
		for (let i = 0; i < 4; i++) {
			const z = -10.4 + j * 4.16,
				y = -6.42 + i * 4.28;
			k.box(
				colours[(j + i * 3) % 4],
				[0.74, y, z],
				[0.45, 4.21, 4.1],
				[0, 0, 0],
				0.085,
			);
			for (const s of signs)
				for (const t of signs)
					boltHead(k, [0.97, y + s * 1.82, z + t * 1.77], 0.092);
			if (i === 0 || i === 3) {
				k.box(P.gun, [1, y, z], [0.44, 0.94, 2.6]);
				for (let g = -2; g <= 2; g++)
					k.box(
						P.iron,
						[1.28, y, z + g * 0.44],
						[0.29, 0.75, 0.19],
						[0, 0.5, 0],
					);
			}
		}
	for (const s of signs)
		k.box(P.rust, [1.05, 0, s * 11.2], [0.21, 16.58, 1.15]);
	for (const [x, y, z] of REFIT.pickups) {
		k.box(P.iron, [1.26, y, z], [0.68, 2.34, 2.34]);
		k.rod(P.steel, 0.88, [1.44, y, z], [1.82, y, z], 12);
		k.rod(P.seal, 0.63, [1.8, y, z], [1.965, y, z], 12);
		k.ring(P.brass, [x, y, z], face.normal, 0.51, 0.067);
	}
	k.stencil("RAMPART", [1.02, 1.68, 0], face, 2.22);
	k.stencil("CITADEL  //  R 07  //  03", [1.02, -1.25, 0], face, 0.42);
	const panel = group("refit-panel", k);
	panel.position.set(...REFIT.seat);
	panel.visible = false;
	return panel;
}

function inspection() {
	const bodies: Group[] = [];
	const k = new FittingKit();
	k.box(P.carbon, [53.55, 20, 44], [0.68, 8, 4.75], [0, 0, 0], 0.14);
	for (const s of signs) {
		const mount = new Matrix4()
			.makeTranslation(53.89, 20 + s * 0.46, 44)
			.multiply(new Matrix4().makeRotationX((s * Math.PI) / 2))
			.multiply(new Matrix4().makeTranslation(-57, 0, 0));
		k.within(mount, () => {
			k.box(P.steel, [57.08, 0, -1.82], [0.19, 3.45, 2.46]);
			handhold(k, [57.17, 0.04, -1.78], Math.PI / 2);
			k.box(P.gun, [57.35, 0.8, -1.88], [0.42, 0.79, 0.87]);
			for (let i = 0; i < 3; i++)
				k.lamp(
					i ? L.ice : L.white,
					[57.57, 0.78, -1.7 - i * 0.18],
					[0.05, 0.38, 0.08],
				);
			k.rod(P.iron, 0.18, [57.14, -1.26, -1.26], [57.34, -1.26, -1.26]);
		});
		const suit = new FittingKit();
		const clip = new Vector3(...TETHER_ANCHOR).applyMatrix4(mount);
		suit.within(
			new Matrix4().makeTranslation(-clip.x, -clip.y, -clip.z).multiply(mount),
			() => tetheredTechnician(suit, 0, 0),
		);
		const body = group("worker-" + s, suit);
		body.position.copy(clip);
		bodies.push(body);
		k.box(P.iron, [54, 20 + s * 3.66, 44], [0.48, 0.42, 4]);
		k.lamp(L.white, [54.25, 20 + s * 3.66, 44], [0.08, 0.15, 2.68]);
		k.lamp(0xff6528, [54.25, 20 + s * 3.66, 45.7], [0.1, 0.2, 0.28]);
	}
	return group("refit-inspection", k).add(...bodies);
}

function group(name: string, k: FittingKit) {
	const root = new Group();
	root.name = name;
	root.add(...k.meshes("plate"));
	return root;
}

let assembly: { bay: Group; crew: Group } | undefined;

/** Prepare the service fittings during sliced hull installation, before the
 * first animation callback. Each service instance shares the merged buffers. */
export function* refitSteps() {
	if (assembly) return assembly;
	const k = new FittingKit();
	shell(k);
	yield;
	plumbing(k);
	const bay = group("refit-bay", k);
	yield;
	bay.add(cover());
	yield;
	assembly = { bay, crew: inspection() };
	return assembly;
}

/** One fixed opening and an inspection team for the nearby service level. */
export function refitBay() {
	assembly ??= finishHullWork(refitSteps());
	return { bay: assembly.bay.clone(), crew: assembly.crew.clone() };
}
