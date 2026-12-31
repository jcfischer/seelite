import { Group, Vector3, MathUtils } from "three";
import {
	FittingKit,
	FITTING_PAINT as P,
	FITTING_LAMP as L,
} from "./fitting-kit";
import { REFIT } from "./refit-bay";

export const REFIT_SECONDS = {
	beginDelivery: 6,
	clearScan: 8,
	scanEnd: 9,
	scanClear: 12,
	aligned: 12.5,
	hoisted: 14,
	seated: 20,
	retracted: 22,
	withdrawn: 23,
	weldStart: 24,
	weldEnd: 29,
	tugParked: 30,
	lifted: 30.5,
	cold: 31,
	complete: 32,
} as const;
const T = REFIT_SECONDS;
const smooth = MathUtils.smoothstep;
const yellow = 0xc38a32;
const signs = [-1, 1];
const [seat, y, z] = REFIT.seat;
const [approach] = REFIT.approach;
const top = y + REFIT.panelSize[1] / 2;
const reach = 6.5;
const extension = 2.6;

const templates = new Map<string, Group>();
function fitting(name: string, fill: (k: FittingKit) => void) {
	const known = templates.get(name);
	if (known) return known.clone();
	const kit = new FittingKit();
	fill(kit);
	const group = new Group();
	group.name = name;
	group.add(...kit.meshes("plate"));
	templates.set(name, group);
	return group.clone();
}

function crosshead() {
	const root = fitting("Spreader", (k) => {
		k.box(P.gun, [2.65, 0, 0], [0.54, 0.71, 16]);
		for (const s of signs) {
			const end = s * REFIT.pickups[1][2];
			k.box(yellow, [2.64, 0, end], [0.48, 9, 0.66]);
			k.box(P.iron, [2.64, s * 0.32, 0], [0.62, 0.11, 15.44]);
			k.box(P.steel, [2.87, 0, 1.75 * s], [0.41, 1.8, 1.58]);
			for (const t of signs)
				k.rod(P.steel, 0.14, [2.61, 0, s * 3], [2.61, t * 4, end]);
		}
		for (const [x, h, d] of REFIT.pickups) {
			k.rod(P.seal, 0.39, [x, h, d], [2.5, h, d], 12);
			k.rod(P.brass, 0.49, [x + 0.17, h, d], [x + 0.36, h, d], 12);
			k.box(P.iron, [2.66, h, d], [0.59, 0.88, 0.98], [0, 0, 0], 0.08);
			k.lamp(L.ice, [2.97, h, d], [0.07, 0.16, 0.48]);
		}
	});
	REFIT.pickups.forEach((socket, i) => {
		const grip = new Group();
		grip.name = "grip-" + i;
		grip.position.set(...socket);
		root.add(grip);
	});
	return root;
}

export function refitCrane() {
	const rails = fitting("Crane rails", (k) => {
		for (const s of signs) {
			const side = z + 4 * s;
			k.box(P.steel, [50.3, 32.1, side], [1.3, 5.8, 2.1]);
			k.box(P.gun, [49.91, 29.65, side], [1.1, 0.94, 3]);
			k.rod(P.iron, 0.31, [50.65, 30.3, side], [56, 35, side]);
			k.box(P.gun, [59, 35.6, side], [23, 1.32, 0.75]);
			for (const h of [35, 36.2])
				k.box(yellow, [59, h, side], [23, 0.18, 1.15]);
			for (let i = 0; i < 11; i++)
				k.box(
					P.steel,
					[49 + i * 2, 35.6, side],
					[0.21, 1.05, 0.91],
					[0, 0, 0.45],
				);
			k.lamp(L.warm, [70.5, 35.72, side], [0.16, 0.27, 0.63]);
		}
	});
	const bridge = fitting("Crane bridge", (k) => {
		k.box(yellow, [0, 0, 0], [2.2, 1.2, 9.7], [0, 0, 0], 0.14);
		for (const s of signs) {
			k.box(P.iron, [0, -0.65, s * 4], [3, 0.54, 1.65]);
			k.box(P.slate, [0, 0.74, s * 2.3], [1.72, 0.61, 2.7]);
			k.lamp(L.white, [0, -0.67, s * 2], [0.75, 0.14, 1.6]);
			k.rod(P.steel, 0.2, [s * 0.8, 0, 0], [s * 0.8, -2.28, 0]);
		}
		k.box(P.gun, [0, -1.34, 0], [1.36, 2.48, 1.49]);
		k.box(P.brass, [0, -2.45, 0], [1.53, 0.45, 1.65]);
	});
	const ram = fitting("Hoist ram", (k) => {
		for (const s of signs)
			k.rod(P.alloy, 0.2, [0, 0, s * 0.38], [0, 1, s * 0.38], 12);
		k.box(P.steel, [0, 0.5, 0], [0.62, 1, 0.45]);
	});
	const shoe = fitting("Hoist shoe", (k) => {
		k.box(P.seal, [0.52, 0.1, 0], [1.58, 0.2, 3.65]);
		k.box(yellow, [1.68, 0.39, 0], [1.26, 0.78, 3.9], [0, 0, 0], 0.11);
		k.box(P.iron, [1.68, 0.89, 0], [1.4, 0.33, 1.73]);
		for (const s of signs)
			k.lamp(L.warm, [2.33, 0.44, 1.38 * s], [0.07, 0.19, 0.61]);
	});
	const carriage = crosshead();
	const crane = new Group();
	crane.name = "Refit crane";
	crane.add(rails, bridge, ram, shoe, carriage);
	return {
		crane,
		carriage,
		move(t: number, p: Vector3) {
			const retreat = smooth(t, T.seated, T.withdrawn);
			carriage.position.copy(p);
			carriage.position.x += (approach - seat) * retreat;
			carriage.position.z += 29 * smooth(t, T.retracted, T.tugParked);
			const x = p.x;
			const height =
				top +
				4.75 *
					(1 -
						smooth(t, T.aligned, T.hoisted) +
						smooth(t, T.seated, T.retracted));
			bridge.position.set(x + 1.68, 36.99, z);
			shoe.position.set(x, height, z);
			ram.position.set(x + 1.68, height + 1, z);
			ram.scale.y = 34.8 - ram.position.y;
		},
	};
}

function link() {
	return fitting("Weld link", (k) => {
		k.box(yellow, [0, reach / 2, 0], [0.71, reach, 0.68], [0, 0, 0], 0.1);
		for (const s of signs) {
			k.box(P.gun, [s * 0.34, reach / 2, 0], [0.14, reach - 0.51, 0.48]);
			k.rod(
				P.copper,
				0.058,
				[s * 0.26, 0.5, 0.4],
				[s * 0.26, reach - 0.5, 0.4],
			);
		}
		k.rod(P.iron, 0.63, [-0.57, 0, 0], [0.57, 0, 0], 16);
		k.rod(P.brass, 0.37, [-0.62, 0, 0], [0.62, 0, 0], 12);
	});
}
const up = new Vector3(0, 1, 0);
export function seamArm() {
	const base = new Vector3(57, 12.4, 45.8);
	const arm = fitting("Seam arm", (k) => {
		k.box(P.iron, [54.75, 12.4, 45.8], [4.6, 2.5, 2.32], [0, 0, 0], 0.15);
		k.rod(P.steel, 0.86, [56, 12.4, 45.8], [57, 12.4, 45.8], 16);
	});
	const upper = link(),
		lower = upper.clone();
	const tip = fitting("Seam torch", (k) => {
		k.rod(P.gun, 0.47, [extension, 0, -0.56], [extension, 0, 0.56], 12);
		k.rod(P.steel, 0.27, [0.8, 0, 0], [extension, 0, 0], 12);
		k.rod(P.copper, 0.17, [0.14, 0, 0], [1.04, 0, 0], 12);
		k.rod(P.alloy, 0.046, [0, 0, 0], [0.21, 0, 0], 10);
		for (const x of [1.3, 1.55, 1.8])
			k.rod(P.iron, 0.36, [x, 0, 0], [x + 0.15, 0, 0], 12);
	});
	arm.add(upper, lower, tip);
	const wrist = new Vector3(),
		elbow = new Vector3(),
		dir = new Vector3(),
		bend = new Vector3();
	return {
		arm,
		tip,
		move(t: number) {
			const [start, end] = REFIT.seam;
			const parked =
				1 -
				smooth(t, T.withdrawn, T.weldStart) +
				smooth(t, T.weldEnd, T.lifted);
			const progress =
				smooth(t, T.weldStart, T.weldEnd) - smooth(t, T.lifted, T.complete);
			tip.position.set(
				start[0] + 7 * parked,
				start[1] + (end[1] - start[1]) * progress,
				start[2] - 1.8 * smooth(parked, 0.6, 1),
			);
			wrist.copy(tip.position);
			wrist.x += extension;
			dir.subVectors(wrist, base);
			bend.crossVectors(up, dir).normalize();
			elbow
				.copy(base)
				.lerp(wrist, 0.5)
				.addScaledVector(bend, Math.sqrt(reach ** 2 - dir.lengthSq() / 4));
			upper.position.copy(base);
			upper.quaternion.setFromUnitVectors(
				up,
				dir.subVectors(elbow, base).normalize(),
			);
			lower.position.copy(elbow);
			lower.quaternion.setFromUnitVectors(
				up,
				dir.subVectors(wrist, elbow).normalize(),
			);
		},
	};
}
