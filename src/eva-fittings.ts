import {
	FITTING_LAMP as LAMP,
	FITTING_PAINT as PAINT,
	type FittingKit,
	type Triple,
} from "./fitting-kit";

/** The outer radius of a human-scale circular pressure hatch, metres. */
export const HATCH_RADIUS_M = 1.94;

/** One handhold: two stand-offs and the bar between them, on a face whose
 *  outward normal is +X. */
export function handhold(
	kit: FittingKit,
	[x, y, z]: Triple,
	angle: number,
): void {
	const dy = Math.sin(angle) * 0.34;
	const dz = Math.cos(angle) * 0.34;
	for (const side of [-1, 1])
		kit.rod(
			PAINT.alloy,
			0.04,
			[x - 0.05, y + side * dy, z + side * dz],
			[x + 0.21, y + side * dy, z + side * dz],
			6,
		);
	kit.rod(
		PAINT.brass,
		0.034,
		[x + 0.21, y - dy, z - dz],
		[x + 0.21, y + dy, z + dz],
		6,
	);
}

/** A bolt head standing proud of a face whose outward normal is +X. */
export function boltHead(
	kit: FittingKit,
	[x, y, z]: Triple,
	radius = 0.06,
): void {
	kit.rod(PAINT.edge, radius, [x - 0.01, y, z], [x + 0.045, y, z], 6);
}

/**
 * A circular pressure hatch with its collar, hinge pins, locking hardware,
 * handholds and tether points, on a face at study `x` 57 whose outward normal
 * is +X. The capital hulls share it, so a lock reads the same size on each.
 */
export function pressureLock(
	kit: FittingKit,
	y: number,
	z: number,
	id: string,
): void {
	const face: Triple = [1, 0, 0];
	kit.at("plate", () => {
		for (const [colour, x, radius, depth] of [
			[PAINT.seal, 56.77, HATCH_RADIUS_M, 0.64],
			[PAINT.iron, 57, 1.79, 0.45],
			[PAINT.alloy, 57.16, 1.56, 0.29],
		] as const)
			kit.rod(colour, radius, [x - depth / 2, y, z], [x + depth / 2, y, z], 32);
	});
	kit.at("fitting", () => {
		for (const [colour, x, radius, depth] of [
			[PAINT.seal, 57.27, 1.32, 0.18],
			[PAINT.slate, 57.38, 1.13, 0.08],
			[PAINT.iron, 57.45, 0.92, 0.08],
			[PAINT.slate, 57.5, 0.84, 0.07],
			[PAINT.iron, 57.56, 0.28, 0.14],
			[PAINT.alloy, 57.7, 0.13, 0.08],
		] as const)
			kit.rod(colour, radius, [x - depth / 2, y, z], [x + depth / 2, y, z], 24);
		for (const [colour, x, radius, tube] of [
			[PAINT.iron, 57.28, 1.54, 0.12],
			[PAINT.alloy, 57.49, 1.36, 0.11],
			[PAINT.seal, 57.54, 1.18, 0.055],
			[PAINT.alloy, 57.56, 0.79, 0.025],
			[PAINT.brass, 57.64, 0.44, 0.028],
		] as const)
			kit.ring(colour, [x, y, z], face, radius, tube);
		for (let i = 0; i < 8; i++) {
			const a = (i * Math.PI) / 4;
			const h = Math.sin(a);
			const k = Math.cos(a);
			kit.box(
				i % 4 ? PAINT.iron : PAINT.brass,
				[57.5, y + h * 1.1, z + k * 1.1],
				[0.39, 0.22, 0.36],
				[-a, 0, 0],
			);
			handhold(kit, [57.12, y + 1.78 * h, z + 1.78 * k], a + Math.PI / 2);
			kit.rod(
				PAINT.iron,
				0.025,
				[57.62, y + h * 0.14, z + k * 0.14],
				[57.64, y + h * 0.44, z + k * 0.44],
				6,
			);
		}
		for (const side of [-1, 1]) {
			const yy = y + side * 0.54;
			kit.box(PAINT.gun, [57.36, yy, z + 1.69], [0.38, 0.45, 1.21]);
			kit.box(PAINT.iron, [57.59, yy, z + 1.72], [0.23, 0.33, 1.12]);
			for (const r of [1.39, 1.97])
				kit.box(PAINT.alloy, [57.74, yy, z + r], [0.11, 0.22, 0.3]);
			kit.rod(
				PAINT.seal,
				0.125,
				[57.74, yy - 0.29, z + 1.72],
				[57.74, yy + 0.29, z + 1.72],
			);
			for (const l of [-0.18, 0, 0.18])
				kit.rod(
					l ? PAINT.steel : PAINT.brass,
					0.14,
					[57.74, yy + l - 0.074, z + 1.72],
					[57.74, yy + l + 0.074, z + 1.72],
				);
			kit.box(
				PAINT.iron,
				[57.24, y + 0.95 * side, z + 1.97],
				[0.48, 0.32, 0.22],
			);
			kit.lamp(
				LAMP.white,
				[57.49, y + 0.95 * side, z + 1.97],
				[0.032, 0.18, 0.052],
			);
		}
	});
	kit.at("fine", () => {
		for (let i = 0; i < 32; i++) {
			const a = (i * Math.PI) / 16;
			boltHead(
				kit,
				[57.47, y + 1.48 * Math.sin(a), z + 1.48 * Math.cos(a)],
				0.05,
			);
		}
		kit.ring(PAINT.edge, [57.23, y, z], face, 1.69, 0.032);
		kit.stencil(
			`EVA / ${id}`,
			[57.66, y + 0.61, z],
			{ normal: face, up: [0, 1, 0] },
			0.11,
		);
	});
}

const CREW_AFT_M = 5.5;

/** The rim anchor a technician's tether is clipped to, relative to the hatch
 *  centre. */
export const TETHER_ANCHOR: Triple = [57.34, -1.26, -1.26];

/**
 * A suited technician holding the hatch rim in zero gravity, tethered to it,
 * on a lock whose face is at study `x` 57 and whose centre is (`y`, `z`).
 */
export function tetheredTechnician(
	kit: FittingKit,
	y: number,
	z: number,
): void {
	const p = (x: number, dy: number, dz: number): Triple => [
		x,
		y + dy,
		z - CREW_AFT_M + dz,
	];
	const limb = (a: Triple, b: Triple, radius: number, colour: number) => {
		kit.rod(colour, radius, a, b, 10);
		kit.ball(PAINT.trim, b, [radius * 0.95, radius * 0.95, radius * 0.95]);
	};
	kit.ball(PAINT.suit, p(58.26, 0.25, 3.36), [0.19, 0.36, 0.26], 0.98);
	kit.box(
		PAINT.suit,
		p(58.46, 0.31, 3.39),
		[0.26, 0.57, 0.395],
		[0.98, 0, 0],
		0.048,
	);
	kit.box(PAINT.brass, p(58.63, 0.31, 3.39), [0.02, 0.085, 0.18], [0.98, 0, 0]);
	kit.ball(PAINT.suit, p(58.14, 0.53, 3.7), [0.197, 0.19, 0.192]);
	kit.ball(PAINT.visor, p(58.015, 0.49, 3.8), [0.105, 0.14, 0.142]);
	kit.lamp(LAMP.white, p(58.05, 0.69, 3.74), [0.025, 0.044, 0.07]);
	for (const [a, b, c, leg] of [
		[p(58.11, 0.29, 3.66), p(57.76, 0.12, 3.58), p(57.38, 0.04, 3.72), false],
		[p(58.25, 0.58, 3.35), p(57.96, 0.72, 3.25), p(57.68, 0.63, 3.52), false],
		[p(58.22, 0.25, 3.01), p(58.1, 0.14, 2.59), p(58.3, 0.19, 2.19), true],
		[p(58.22, 0, 3.17), p(57.98, -0.28, 2.9), p(58.19, -0.48, 2.57), true],
	] as const) {
		const radius = leg ? 0.11 : 0.083;
		kit.ball(PAINT.suit, a, [radius * 1.21, radius * 1.21, radius * 1.21]);
		limb(a, b, radius, PAINT.suit);
		limb(b, c, radius * 0.92, PAINT.suit);
		kit.ball(leg ? PAINT.trim : PAINT.suit, c, [
			leg ? 0.15 : 0.092,
			radius,
			radius * 0.87,
		]);
	}
	const [ax, ay, az] = TETHER_ANCHOR;
	kit.cable(PAINT.brass, 0.022, [
		p(58.47, 0.24, 3.17),
		p(58.87, 0.1, 2.54),
		p(58.81, -0.68, 2.18),
		p(58.02, -1.14, 1),
		p(ax, ay, az + CREW_AFT_M),
	]);
	kit.ring(PAINT.alloy, p(ax, ay, az + CREW_AFT_M), [1, 0, 0], 0.09, 0.028);
}

/** A paired purge and return connection on the service flank. */
export function manifold(kit: FittingKit, y: number, z: number): void {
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
				{ normal: [1, 0, 0], up: [0, 1, 0] },
				0.08,
			);
		});
	}
}
