import * as THREE from "three";
import { boltHead, handhold, pressureLock } from "./eva-fittings";
import {
	FITTING_LAMP as LAMP,
	FITTING_PAINT as PAINT,
	FittingKit,
	type Triple,
} from "./fitting-kit";
import { seededRand } from "./rng";

/** The distances from the camera, kilometres, out to which each tier of the
 *  Rampart's fittings is drawn. The armour plates are drawn at every range. */
export const RAMPART_FITTING_KM = { fine: 0.7, fitting: 2.5 } as const;

/** Where the citadel pressure lock stands, study metres, on the +X flank. */
export const RAMPART_LOCK = { y: 14, z: 23.2 } as const;

/** How far a flank's authored coordinates stand outboard of the hull's own. */
export const FLANK_OFFSET_M = 8;

const CITADEL = { z: 20, w: 14, citadel: true } as const;
const SECTIONS = [
	{ z: 127, w: 13 },
	{ z: 107, w: 10 },
	{ z: 62, w: 28 },
	CITADEL,
	{ z: -4, w: 14 },
	{ z: -46, w: 28 },
];
const RIBS = [116, 80, 44, 8, -28, -64] as const;
const TRENCHES = [92, 36, -20, -76] as const;
const PLATE_TONES = [0x48494a, 0x555354, 0x42454a, 0x5b5957] as const;
const OUT: Triple = [1, 0, 0];
const UP: Triple = [0, 1, 0];
const SIDE = { normal: OUT, up: UP };

type Random = () => number;

function tone(random: Random): number {
	return PLATE_TONES[Math.floor(random() * PLATE_TONES.length)];
}

function conduit(kit: FittingKit, z: number): void {
	kit.box(PAINT.carbon, [46.65, 17, z], [5, 27, 6.8]);
	for (const side of [-1, 1]) {
		const a = z + side * 3.25;
		kit.box(PAINT.gun, [52, 18, a], [6.25, 26, 0.4]);
		for (let k = 0; k < 5; k++) {
			const h = 7 + k * 5;
			kit.box(PAINT.iron, [53, h, a - side * 0.27], [4.86, 4.55, 0.45]);
			kit.lamp(LAMP.warm, [55.6, h, a], [0.07, 0.77, 0.11]);
			kit.at("fitting", () => {
				for (let j = 0; j < 8; j++)
					kit.box(
						PAINT.steel,
						[53, h - 1.61 + j * 0.45, a - side * 0.56],
						[3.68, 0.14, 0.24],
					);
				kit.box(PAINT.brass, [55.5, h, a], [0.18, 1.8, 0.37]);
			});
		}
		kit.at("fitting", () => {
			for (let j = 0; j < 12; j++) handhold(kit, [55.21, 7 + j * 1.9, a], 1.57);
		});
	}
	for (const h of [8.5, 18, 27])
		kit.lamp(LAMP.trench, [49.2, h, z], [0.06, 3.4, 5.6]);
	const colours = [
		PAINT.gun,
		PAINT.alloy,
		PAINT.steel,
		PAINT.copper,
		PAINT.seal,
		PAINT.steel,
		PAINT.iron,
	];
	kit.at("fitting", () => {
		colours.forEach((colour, i) => {
			const a = z - 2.6 + i * 0.86;
			const radius = i === 3 ? 0.38 : 0.225;
			kit.rod(colour, radius, [50, 5, a], [50, 31, a]);
			for (let j = 6; j < 31; j += 3.8) {
				for (const s of [-1, 1])
					kit.rod(
						PAINT.iron,
						radius + 0.067,
						[50, j + s * 0.22, a],
						[50, j + s * 0.22 + 0.12, a],
					);
				kit.rod(
					PAINT.steel,
					radius + 0.025,
					[50, j - 0.18, a],
					[50, j + 0.19, a],
				);
			}
		});
		for (let j = 0; j < 4; j++) {
			const h = 6 + j * 7;
			for (const s of [-1, 1])
				kit.rod(
					PAINT.steel,
					0.13,
					[53, h + s * 1.48, z - 3],
					[53, h - s * 1.48, z + 3],
				);
			kit.box(PAINT.iron, [53, h, z], [0.49, 0.55, 6.5]);
		}
	});
	kit.at("fine", () => {
		for (let j = 0; j < 4; j++)
			for (const s of [-1, 1])
				boltHead(kit, [53.26, 6 + j * 7, z + s * 2.77], 0.104);
	});
}

function shutters(kit: FittingKit, z: number, y: number, x = 57): void {
	const dx = x - 57;
	kit.box(PAINT.seal, [57.14 + dx, y, z], [0.54, 2.35, 7.55]);
	for (const s of [-1, 1])
		kit.box(
			PAINT.slate,
			[57.5 + dx, y + s * 0.83, z],
			[1.18, 0.99, 7.83],
			[0, 0, s * 0.29],
			0.15,
		);
	for (let j = -3; j <= 3; j++) {
		const a = z + j * 0.97;
		if (j !== 0 && j !== -2)
			kit.lamp(LAMP.white, [57.455 + dx, y, a], [0.12, 0.35, 0.69]);
		kit.at("fitting", () =>
			kit.box(PAINT.iron, [57.58 + dx, y, a - 0.47], [0.53, 1.78, 0.16]),
		);
		kit.at("fine", () => {
			for (const s of [-1, 1])
				boltHead(kit, [58.08 + dx, y + s * 0.98, z + j * 1.1], 0.074);
		});
	}
}

function manifold(kit: FittingKit, y: number, z: number): void {
	kit.box(PAINT.seal, [57.05, y, z], [0.34, 1.65, 2.22]);
	kit.box(PAINT.steel, [57.21, y, z], [0.2, 1.53, 2.08], [0, 0, 0], 0.035);
	for (const s of [-1, 1]) {
		const a = z + s * 0.46;
		kit.at("fitting", () => {
			for (const [colour, x, radius, depth] of [
				[PAINT.gun, 57.35, 0.37, 0.16],
				[PAINT.alloy, 57.47, 0.302, 0.124],
				[PAINT.seal, 57.55, 0.249, 0.09],
				[s === 1 ? PAINT.brass : PAINT.iron, 57.62, 0.19, 0.11],
			] as const)
				kit.rod(
					colour,
					radius,
					[x - depth / 2, y + 0.14, a],
					[x + depth / 2, y + 0.14, a],
					12,
				);
			kit.cable(PAINT.seal, 0.019, [
				[57.67, y + 0.14, a + 0.17],
				[57.72, y - 0.24, a + 0.24],
				[57.46, y - 0.47, a + 0.09],
				[57.35, y - 0.39, a],
			]);
		});
		kit.at("fine", () => {
			for (const t of [-1, 1])
				boltHead(kit, [57.32, y + t * 0.64, z + s * 0.91]);
			kit.stencil(
				s === 1 ? "N2 / PURGE" : "RETURN",
				[57.34, y - 0.55, a],
				SIDE,
				0.08,
			);
		});
	}
}

function sensorBank(kit: FittingKit, z: number, h: number): void {
	kit.box(PAINT.seal, [57.24, h, z], [0.68, 4.37, 7.61]);
	for (const s of [-1, 1])
		kit.box(
			PAINT.iron,
			[57.67, h + s * 1.85, z],
			[1.52, 0.68, 7.62],
			[0, 0, 0],
			0.16,
		);
	for (let j = -2; j <= 2; j++) {
		const a = z + j * 1.42;
		kit.at("fitting", () => {
			kit.rod(PAINT.steel, 0.71, [57.48, h, a], [58.22, h, a], 12);
			kit.rod(PAINT.seal, 0.57, [58.18, h, a], [58.32, h, a], 16);
			kit.ring(PAINT.alloy, [58.38, h, a], OUT, 0.47, 0.038);
			kit.rod(PAINT.lens, 0.416, [58.34, h, a], [58.41, h, a], 24);
			kit.lamp(LAMP.ice, [58.43, h + 0.18, a], [0.032, 0.054, 0.45]);
		});
		kit.at("fine", () => {
			for (const s of [-1, 1]) boltHead(kit, [58.45, h + s * 1.85, a], 0.096);
		});
	}
}

function cassettes(
	kit: FittingKit,
	z: number,
	y: number,
	first: number,
	random: Random,
): void {
	kit.box(PAINT.gun, [57.42, y - 0.09, z], [1.62, 6.1, 9.55], [0, 0, 0], 0.26);
	for (let j = -1; j <= 1; j++) {
		const v = z + j * 3.04;
		kit.box(PAINT.slate, [58.32, y, v], [0.8, 5.53, 2.92], [0, 0, 0], 0.14);
		kit.box(PAINT.carbon, [58.76, y, v], [0.21, 4.26, 2.12]);
		kit.box(PAINT.rust, [59, y + 2.38, v], [0.06, 0.28, 2.19]);
		kit.at("fitting", () => {
			for (let k = 0; k < 5; k++)
				kit.box(
					random() < 0.2 ? PAINT.gun : PAINT.iron,
					[58.88, y - 1.48 + k * 0.736, v],
					[0.22, 0.68, 1.97],
				);
			kit.stencil(`0${first + j + 1}`, [59.04, y, v], SIDE, 0.5);
		});
		kit.at("fine", () => {
			for (let k = 0; k < 5; k++)
				for (const t of [-1, 1])
					boltHead(kit, [59, y - 1.48 + k * 0.736, v + t * 0.805], 0.046);
		});
	}
}

function section(
	kit: FittingKit,
	at: (typeof SECTIONS)[number],
	random: Random,
	index: number,
): void {
	const { z, w } = at;
	const columns = Math.round(w / 4.5);
	const width = w / columns;
	kit.box(PAINT.carbon, [56.43, 20.1, z], [0.41, 18.7, w]);
	for (let j = 0; j < columns; j++)
		for (let k = 0; k < 4; k++) {
			const a = z - w / 2 + (j + 0.5) * width;
			const h = 13.2 + k * 4.58;
			kit.box(
				tone(random),
				[56.8 + 0.03 * random(), h, a],
				[0.46, 4.51, width - 0.08],
				[0, 0, 0],
				0.084,
			);
			kit.at("fine", () => {
				for (const s of [-1, 1])
					for (const t of [-1, 1])
						boltHead(
							kit,
							[57.05, h + t * 1.94, a + s * (width / 2 - 0.34)],
							0.09,
						);
			});
			if (j % 2) continue;
			if (k === 3)
				kit.at("fitting", () => {
					for (let m = -2; m <= 2; m++)
						kit.box(
							PAINT.gun,
							[57.12, h + 0.38 * m, a],
							[0.28, 0.215, 2.66],
							[0, 0, 0.48],
						);
				});
			if (k === 0) {
				kit.at("fitting", () =>
					kit.box(PAINT.iron, [57.13, 11.79, a], [0.32, 0.63, 2.7]),
				);
				kit.lamp(LAMP.warm, [57.32, 11.81, a], [0.062, 0.099, 1.05]);
			}
		}
	if (w > 20) {
		shutters(kit, z + 7, 22.37);
		kit.at("fitting", () =>
			kit.stencil(
				z > 0 ? "RAMPART" : "R / 07",
				[57.11, 22.6, z - 5],
				SIDE,
				1.7,
			),
		);
		for (const s of [-1, 1])
			cassettes(kit, z + s * 7, 15, s < 0 ? 1 : 4, random);
	} else if (at !== CITADEL) {
		shutters(kit, z, 22.38);
		manifold(kit, 14.06, z);
		kit.at("fitting", () =>
			kit.stencil(`S / 0${index + 1}`, [57.12, 17.9, z], SIDE, 0.8),
		);
	}
	kit.at("fitting", () => {
		for (let j = 0; j < w - 1; j += 1.5)
			handhold(kit, [57.11, 10.96, z - w / 2 + 0.72 + j], 0);
	});
}

function lowerSection(
	kit: FittingKit,
	z: number,
	w: number,
	random: Random,
	index: number,
): void {
	const columns = Math.max(2, Math.round(w / 6));
	const width = w / columns;
	kit.box(PAINT.carbon, [56.43, -26, z], [0.41, 13.4, w]);
	for (let j = 0; j < columns; j++) {
		const a = z - w / 2 + (j + 0.5) * width;
		for (const h of [-22.7, -29.3]) {
			kit.box(
				tone(random),
				[56.8 + 0.03 * random(), h, a],
				[0.46, 6.5, width - 0.12],
				[0, 0, 0],
				0.084,
			);
			kit.at("fitting", () => {
				kit.box(PAINT.iron, [57.1, h, a], [0.18, 2.1, 2.3], [0, 0, 0], 0.05);
				kit.box(PAINT.seal, [57.2, h, a], [0.05, 1.7, 1.9]);
				handhold(kit, [57.1, h + 1.7, a], 0);
				handhold(kit, [57.1, h - 1.7, a], 0);
			});
			kit.at("fine", () => {
				for (const s of [-1, 1])
					for (const t of [-1, 1])
						boltHead(kit, [57.2, h + s * 0.9, a + t * 1.0]);
			});
		}
	}
	kit.at("fitting", () => {
		kit.rod(
			PAINT.brass,
			0.09,
			[57.35, -19.6, z - w / 2 + 0.4],
			[57.35, -19.6, z + w / 2 - 0.4],
		);
		for (let j = 0.4; j < w; j += 3.2)
			kit.rod(
				PAINT.iron,
				0.07,
				[56.9, -19.6, z - w / 2 + j],
				[57.35, -19.6, z - w / 2 + j],
			);
		kit.stencil(`L / 0${index + 1}`, [57.06, -26, z], SIDE, 0.7);
	});
}

function rib(kit: FittingKit, z: number, index: number): void {
	for (const h of [12, 26, -24]) {
		kit.box(PAINT.rust, [61.29, h, z], [0.25, 2.32, 4.45], [0, 0, 0], 0.095);
		kit.at("fitting", () =>
			kit.stencil(h === 26 ? "//" : `0${index + 1}`, [61.44, h, z], SIDE, 0.9),
		);
		kit.at("fine", () => {
			for (const s of [-1, 1])
				for (const t of [-1, 1])
					boltHead(kit, [61.42, h + t * 0.83, z + s * 1.83], 0.078);
		});
	}
	for (let j = -5; j <= 5; j++) {
		kit.box(PAINT.gun, [61.35, 19 + j * 0.85, z], [0.33, 0.65, 2.73]);
		kit.at("fine", () => {
			for (const s of [-1, 1])
				boltHead(kit, [61.5, 19 + j * 0.85, z + s * 0.98], 0.081);
		});
	}
	for (let j = -3; j <= 3; j++) {
		const a = z + j * 0.46;
		kit.at("fitting", () =>
			kit.box(PAINT.iron, [61.24, 9.35, a], [0.44, 1.77, 0.43]),
		);
		kit.lamp(
			j === 0 ? LAMP.white : 0x15191c,
			[61.48, 9.35, a],
			[0.06, 0.9, 0.24],
		);
	}
}

function citadelLock(kit: FittingKit, id: string): void {
	const { y, z } = RAMPART_LOCK;
	pressureLock(kit, y, z, id);
	kit.at("fitting", () => {
		kit.stencil(`C ${id}`, [57.14, 18, z + 1.28], SIDE, 1.1);
		for (const h of [12.52, 16.21, 18.48])
			for (let j = 0; j < 3; j++)
				handhold(kit, [57.08, h, 15.44 + j * 1.37], 0);
		for (let j = 0; j < 4; j++) {
			const h = 13.4 + j * 0.66;
			kit.rod(
				j === 2 ? PAINT.brass : PAINT.iron,
				0.142,
				[57.31, h, 13.5],
				[57.31, h, 18.55],
			);
			for (const a of [14.4, 16.65, 18.1])
				for (const [offset, length, radius, colour] of [
					[0, 0.46, 0.16, PAINT.gun],
					[-0.24, 0.08, 0.18, PAINT.alloy],
					[0.24, 0.08, 0.18, PAINT.alloy],
					[0.13, 0.045, 0.19, PAINT.brass],
				] as const)
					kit.rod(
						colour,
						radius,
						[57.31, h, a + offset - length / 2],
						[57.31, h, a + offset + length / 2],
					);
		}
		kit.box(PAINT.gun, [57.36, 14.42, 18.44], [0.64, 2.86, 0.47]);
		for (const s of [-1, 1])
			kit.box(PAINT.iron, [57.19, 14.41, 14 + s * 0.36], [0.66, 2.75, 0.32]);
	});
	kit.at("fine", () => {
		kit.stencil("CITADEL / PRESSURE LOCK", [57.13, 16.8, z + 1.28], SIDE, 0.16);
		for (let j = 0; j < 4; j++) boltHead(kit, [57.71, 13.4 + j * 0.66, 18.44]);
		for (const s of [-1, 1])
			for (const h of [13.4, 15.3]) boltHead(kit, [57.54, h, 14 + s * 0.36]);
	});
	shutters(kit, CITADEL.z, 22.37);
}

function louvrePacks(kit: FittingKit, z: number): void {
	for (const s of [-1, 1]) {
		const a = z + s * 11.9;
		for (const h of [25.58, 28.17]) {
			kit.box(PAINT.iron, [57.11, h, a], [0.4, 1.82, 2.28], [0, 0, 0], 0.15);
			kit.box(PAINT.seal, [57.34, h, a], [0.26, 1.37, 1.84]);
			kit.at("fitting", () => {
				for (let j = -3; j <= 3; j++)
					kit.box(
						PAINT.steel,
						[57.52, h + j * 0.18, a],
						[0.19, 0.081, 1.71],
						[0, 0, 0.56],
					);
			});
		}
	}
	for (let j = 0; j < 7; j++) {
		const a = z - 8 + j * 2.6;
		kit.box(PAINT.iron, [57.27, 27, a], [0.83, 3.39, 2.49], [0, 0, 0], 0.18);
		kit.box(
			j === 3 ? PAINT.rust : PAINT.slate,
			[57.75, 27, a],
			[0.31, 2.87, 2.13],
			[0, 0, 0],
			0.128,
		);
		kit.at("fine", () => {
			for (const s of [-1, 1]) boltHead(kit, [57.91, 27 + s * 1.06, a], 0.082);
		});
	}
}

function flank(kit: FittingKit, lockId: string, seed: number): (() => void)[] {
	const random = seededRand(seed);
	return [
		() => {
			for (const z of TRENCHES) conduit(kit, z);
		},
		...SECTIONS.map((at, i) => () => {
			const { z, w } = at;
			section(kit, at, random, i);
			lowerSection(kit, z, w, random, i);
		}),
		() => {
			RIBS.forEach((z, i) => rib(kit, z, i));
		},
		() => {
			citadelLock(kit, lockId);
			for (const z of [127, -4]) sensorBank(kit, z, 27);
			for (const z of [62, -46]) louvrePacks(kit, z);
		},
		() => {
			shutters(kit, 143, 14, 56.3);
			sensorBank(kit, -170, 22);
			cassettes(kit, -150, 15, 7, random);
			shutters(kit, -170, 14);
			kit.at("fitting", () =>
				kit.stencil("R / 07", [56.5, 21, -150], SIDE, 1.7),
			);
		},
	];
}

const DECKS = {
	dorsal: [
		[21, 13],
		[63, 26],
		[108, 10],
		[128, 13],
	],
	ventral: [
		[-45, 26],
		[-2, 13],
		[21, 13],
		[63, 26],
		[108, 10],
		[128, 13],
	],
} as const;
const DECK_Y_M = 42;

function deck(
	kit: FittingKit,
	t: 1 | -1,
	z: number,
	w: number,
	random: Random,
): void {
	const at = (x: number, h: number, a: number): Triple => [
		x,
		t * (DECK_Y_M + h),
		a,
	];
	const out: Triple = [0, t, 0];
	const bays = Math.max(2, Math.round(w / 6));
	const length = w / bays;
	for (let j = 0; j < bays; j++) {
		const a = z - w / 2 + (j + 0.5) * length;
		for (const x of [-4.6, 4.6]) {
			kit.box(
				tone(random),
				at(x, 0.05, a),
				[6.8, 0.3, length - 0.3],
				[0, 0, 0],
				0.08,
			);
			kit.at("fitting", () => {
				kit.box(PAINT.iron, at(x, 0.26, a), [2.2, 0.16, 2.2]);
				kit.box(PAINT.seal, at(x, 0.35, a), [1.6, 0.06, 1.6]);
				for (const s of [-1, 1])
					kit.rod(
						PAINT.brass,
						0.05,
						at(x + s * 1.5, 0.48, a - 0.5),
						at(x + s * 1.5, 0.48, a + 0.5),
					);
			});
			kit.at("fine", () => {
				for (const s of [-1, 1])
					for (const r of [-1, 1])
						kit.rod(
							PAINT.edge,
							0.07,
							at(x + s * 0.9, 0.3, a + r * 0.9),
							at(x + s * 0.9, 0.39, a + r * 0.9),
							6,
						);
			});
		}
	}
	kit.box(PAINT.seal, at(0, 0.02, z), [1.6, 0.16, w - 0.3]);
	kit.at("fitting", () => {
		for (const x of [-0.45, 0, 0.45])
			kit.rod(
				x ? PAINT.gun : PAINT.copper,
				0.14,
				at(x, 0.24, z - w / 2 + 0.3),
				at(x, 0.24, z + w / 2 - 0.3),
			);
		for (let a = z - w / 2 + 1; a < z + w / 2; a += 3)
			kit.box(PAINT.iron, at(0, 0.3, a), [1.5, 0.22, 0.35]);
		kit.stencil(
			`${t > 0 ? "D" : "K"} / ${Math.abs(z) % 10}`,
			at(-4.6, 0.22, z - w / 2 + 1.1),
			{ normal: out, up: [1, 0, 0] },
			0.9,
		);
	});
	if (t > 0) return;
	for (const x of [-12, 12]) {
		kit.box(PAINT.gun, at(x, 0.35, z), [5, 0.9, 6], [0, 0, 0], 0.2);
		kit.at("fitting", () => {
			for (const s of [-1, 1]) {
				kit.rod(
					PAINT.steel,
					1,
					at(x, 0.7, z + s * 1.4),
					at(x, 1.15, z + s * 1.4),
					16,
				);
				kit.rod(
					PAINT.lens,
					0.7,
					at(x, 1.1, z + s * 1.4),
					at(x, 1.22, z + s * 1.4),
					16,
				);
			}
			kit.lamp(LAMP.ice, at(x, 0.83, z), [0.6, 0.06, 0.12]);
		});
	}
}

function* authorRampart(kit: FittingKit): Generator<void, void> {
	for (const [side, lock, seed] of [
		[1, "04", 531],
		[-1, "03", 816],
	] as const) {
		const placed = new THREE.Matrix4()
			.makeScale(side, 1, 1)
			.multiply(new THREE.Matrix4().makeTranslation(-FLANK_OFFSET_M, 0, 0));
		for (const part of flank(kit, lock, seed)) {
			kit.within(placed, part);
			yield;
		}
	}
	const random = seededRand(97);
	for (const [z, w] of DECKS.dorsal) deck(kit, 1, z, w, random);
	for (const [z, w] of DECKS.ventral) deck(kit, -1, z, w, random);
}

/** The Rampart's fittings in study metres: `near` for the authored model,
 *  `far` for its reduced levels, which draw the armour plates alone. */
export interface RampartArmour {
	readonly near: THREE.Group;
	readonly far: THREE.Group;
}

function tierLod(
	name: string,
	rangeKm: number,
	meshes: THREE.Mesh[],
): THREE.LOD {
	const lod = new THREE.LOD();
	lod.name = name;
	const drawn = new THREE.Group();
	drawn.add(...meshes);
	lod.addLevel(drawn, 0);
	lod.addLevel(new THREE.Group(), rangeKm, 0.08);
	return lod;
}

/** Build the fittings, yielding between the merges so an install paints. */
export function* rampartArmourSteps(): Generator<void, RampartArmour> {
	const kit = new FittingKit();
	yield* authorRampart(kit);
	yield;
	const plates = kit.meshes("plate");
	yield;
	const fittings = kit.meshes("fitting");
	yield;
	const fine = kit.meshes("fine");
	for (const mesh of fine)
		if (!mesh.name.endsWith("-glow")) mesh.userData.greeble = true;
	const near = new THREE.Group();
	const far = new THREE.Group();
	near.name = far.name = "rampart-armour";
	near.add(
		...plates,
		tierLod("fitting-range", RAMPART_FITTING_KM.fitting, fittings),
		tierLod("fine-range", RAMPART_FITTING_KM.fine, fine),
	);
	far.add(...plates.map((mesh) => mesh.clone()));
	return { near, far };
}
