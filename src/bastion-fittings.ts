import { Matrix4 } from "three";
import { boltHead, handhold, manifold, pressureLock } from "./eva-fittings";
import {
	FITTING_LAMP as LAMP,
	FITTING_PAINT as PAINT,
	FittingKit,
	fittingLevels,
} from "./fitting-kit";
import { seededRand } from "./rng";

/** Centre of pressure lock B03 in the carrier's study metres. */
export const BASTION_LOCK = { y: 14, z: 28.7 };
/** Centre of the occupied deck pad, in study metres. */
export const BASTION_PAD = { x: -17, z: 83 };
const BAYS = [
	{ z: 98, kind: "lock", lock: { y: 16, z: 100 } },
	{ z: 62, kind: "panel", panel: { y: 14.8, z: 59 } },
	{ z: 26, kind: "lock", lock: BASTION_LOCK },
	{ z: -10, kind: "panel", panel: { y: 18, z: -11 } },
	{ z: -46, kind: "lock", lock: { y: 14.2, z: -42 } },
] as const;
type Bay = (typeof BAYS)[number];
const FACE = { normal: [1, 0, 0], up: [0, 1, 0] } as const;
const PLATES = [0x898881, 0x696a69, 0x989891, 0x7e7e79];

function plates(kit: FittingKit, bay: Bay, index: number) {
	const { z } = bay;
	const random = seededRand(816 + index);
	kit.box(PAINT.seal, [56.51, 17, z], [0.32, 14.6, 23.9]);
	for (let j = 0; j < 8; j++)
		for (let k = 1; k <= 4; k++) {
			const a = z - 10.5 + j * 3,
				h = 11.23 + k * 2.89,
				x = 56.78 + random() * 0.08;
			kit.box(
				PLATES[Math.floor(random() * PLATES.length)],
				[x, h, a],
				[0.36, 2.85, 2.96],
				[0, 0, 0],
				0.055,
			);
			const windows = bay.kind === "lock" ? k === 4 : k === 3 && j < 3;
			if (windows) {
				kit.box(PAINT.seal, [57.01, h, a], [0.37, 0.82, 2.83]);
				for (let s = -1; s <= 1; s++) {
					const centre = a + s * 0.86;
					kit.at("fitting", () =>
						kit.box(PAINT.iron, [57.2, h, centre], [0.09, 0.61, 0.71]),
					);
					if (random() > 0.46)
						kit.lamp(
							random() < 0.5 ? LAMP.white : LAMP.ice,
							[57.26, h, centre],
							[0.04, 0.35, 0.48],
						);
				}
			}
			kit.at("fine", () => {
				for (const s of [-1, 1])
					for (const t of [-1, 1])
						boltHead(kit, [x + 0.18, h + 1.27 * s, a + t * 1.34], 0.043);
			});
		}
}

function pipes(kit: FittingKit, z: number) {
	const colours = [
		PAINT.iron,
		PAINT.alloy,
		PAINT.iron,
		PAINT.brass,
		PAINT.steel,
	];
	colours.forEach((colour, k) => {
		const h = 10.12 + k * 0.49,
			r = k === 1 ? 0.235 : 0.128;
		kit.rod(colour, r, [57, h, z - 11.8], [57, h, z + 11.8]);
		kit.at("fitting", () => {
			for (const t of [-8, 0, 8]) {
				const a = z + t + ((k % 3) - 1) * 0.65;
				kit.rod(PAINT.gun, r + 0.023, [57, h, a - 0.23], [57, h, a + 0.23]);
				for (const s of [-1, 1])
					kit.rod(
						PAINT.alloy,
						r + 0.043,
						[57, h, a + 0.24 * s - 0.04],
						[57, h, a + 0.24 * s + 0.04],
					);
			}
		});
	});
	for (let i = -10; i <= 10; i += 4) {
		kit.box(PAINT.iron, [57.27, 11.1, z + i], [0.23, 2.48, 0.34]);
		kit.at("fine", () => {
			for (let k = 0; k < 5; k++)
				boltHead(kit, [57.39, 10.12 + k * 0.49, z + i], 0.062);
		});
	}
}

function anchors(kit: FittingKit, z: number, s: number) {
	const p = z + 5.7 * s;
	kit.box(PAINT.gun, [57.19, 16.22, p], [0.49, 0.57, 1.04]);
	kit.box(PAINT.iron, [57.16, 12.1, z + s * 7.92], [0.72, 0.37, 0.88]);
	kit.box(PAINT.gun, [56.93, 11.11, z + s * 11.53], [0.95, 2.68, 0.71]);
	for (let j = 0; j < 3; j++) {
		const a = z + s * (7.7 + j * 0.22);
		kit.cable(PAINT.seal, 0.058, [
			[57.37, 12.17, a],
			[57.55, 12.48, a],
			[57.49, 12.93 + j * 0.16, z + s * 6.54],
			[57.29, 13.53 + j * 0.19, p + j * 0.17 * s],
			[57.22, 15, p + j * 0.17 * s],
			[57.22, 16.12, p + j * 0.17 * s],
		]);
	}
	for (const h of [14.21, 15.46]) {
		kit.box(PAINT.steel, [57.325, h, p + 0.16 * s], [0.12, 0.115, 0.82]);
		for (const u of [-1, 1])
			boltHead(kit, [57.39, h, p + 0.16 * s + u * 0.34], 0.031);
	}
	const a = z + s * 10.4;
	kit.box(PAINT.iron, [57, 16.4, a], [0.54, 7.5, 1.98]);
	for (let j = 0; j < 28; j++)
		kit.box(
			PAINT.steel,
			[57.32, 13 + j * 0.246, a],
			[0.23, 0.085, 1.73],
			[0, 0, 0.41],
		);
	for (let j = 0; j < 5; j++)
		handhold(kit, [57.08, 13 + j * 1.45, z + s * 8.8], Math.PI / 2);
}

function serviceBay(kit: FittingKit, bay: Bay, index: number) {
	const { z } = bay;
	const id = "0" + (index + 1);
	const a = z + (bay.kind === "panel" ? 4.5 : -4.5);
	kit.at("fitting", () => {
		kit.stencil("B" + id, [57.08, 17.24, a], FACE, 1.05);
		for (const s of [-1, 1]) anchors(kit, z, s);
		for (let j = -7; j <= 7; j += 1.45) handhold(kit, [57.08, 19.7, z + j], 0);
	});
	kit.at("fine", () =>
		kit.stencil(
			"EXT / 4" + index + "7 / ISOLATE",
			[57.09, 16.15, a],
			FACE,
			0.146,
		),
	);
	if (bay.kind === "lock") lockBay(kit, bay, id);
	else panelBay(kit, bay.panel);
}
function lockBay(
	kit: FittingKit,
	{ z, lock }: Extract<Bay, { kind: "lock" }>,
	id: string,
) {
	pressureLock(kit, lock.y, lock.z, id);
	manifold(kit, 14.05, z - 4.07);
	const x = z + 4.34;
	kit.box(PAINT.gun, [57.1, 17.26, x], [0.34, 1.96, 2.23]);
	kit.at("fitting", () => {
		for (let j = 0; j < 2; j++) {
			const y = 16.85 + j * 0.86;
			kit.box(PAINT.steel, [57.28, y, x], [0.2, 0.73, 2.08]);
			for (let n = -5; n <= 5; n++)
				kit.box(
					PAINT.iron,
					[57.41, y, x + n * 0.13],
					[0.1, 0.54, 0.064],
					[0, 0.48, 0],
				);
		}
	});
}
function panelBay(kit: FittingKit, { z, y: h }: { z: number; y: number }) {
	for (let j = -1; j <= 1; j++) {
		const panel = z + j * 2.75;
		kit.box(PAINT.iron, [57.11, h, panel], [0.54, 5, 2.67]);
		for (let k = -1; k <= 1; k++) {
			const y = h + k * 1.56;
			kit.box(
				PLATES[1 + k],
				[57.44, y, panel],
				[0.23, 1.43, 2.53],
				[0, 0, 0],
				0.05,
			);
			kit.at("fitting", () => handhold(kit, [57.6, y, panel], 0));
		}
	}
}

function deck(kit: FittingKit) {
	for (let z = -72; z < 144; z += 4) {
		kit.box(PAINT.edge, [-34, 44, z], [1, 0.07, 2]);
		kit.lamp(LAMP.ice, [-34, 44.16, z], [0.33, 0.2, 0.36]);
		kit.box(PAINT.brass, [0, 44, z], [0.48, 0.12, 2.7]);
	}
	const { x } = BASTION_PAD;
	for (const z of [-5, BASTION_PAD.z]) {
		for (const s of [-1, 1]) {
			for (let j = -30; j <= 30; j += 4)
				kit.box(PAINT.brass, [x + s * 15.3, 44.04, z + j], [0.27, 0.07, 2.9]);
			kit.box(PAINT.edge, [x, 44.05, z + 34 * s], [30, 0.06, 0.44]);
			for (let j = -12; j <= 12; j += 4)
				kit.lamp(LAMP.ice, [x + j, 44.1, z + 34 * s], [0.43, 0.1, 0.23]);
		}
		kit.at("fitting", () =>
			kit.stencil(
				z === BASTION_PAD.z ? "01" : "02",
				[x, 44.16, z + 39],
				{ normal: [0, 1, 0], up: [0, 0, -1] },
				5,
			),
		);
	}
}

/** The Bastion's fixed structure, in metres inside its authored frame. */
export function* bastionFittingSteps() {
	const kit = new FittingKit();
	for (const side of [1, -1]) {
		const placement = new Matrix4().makeScale(side, 1, 1);
		for (const [i, bay] of BAYS.entries()) {
			kit.within(placement, () => {
				plates(kit, bay, i);
				pipes(kit, bay.z);
			});
			yield;
			kit.within(placement, () => serviceBay(kit, bay, i));
			yield;
		}
	}
	deck(kit);
	return yield* fittingLevels(kit, "bastion-fittings", {
		fitting: 2.5,
		fine: 0.7,
	});
}
