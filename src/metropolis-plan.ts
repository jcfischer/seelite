import { BIT, solvePlan, type WfcSpec } from "./wfc";

export const GROWTH_VERSION = 2;
export const CAPACITY = 42;
export type ModuleKind = "habitat" | "exchange" | "terrace" | "utilities";
export interface GrowthModule {
	id: string;
	parentId: string;
	kind: ModuleKind;
	x: number;
	y: number;
	z: number;
	radius: number;
	height: number;
	tier: number;
	side: number;
	angle: number;
	terminal: boolean;
}
export interface GrowthPlan {
	version: number;
	seed: number;
	modules: GrowthModule[];
	fallback: boolean;
}
const kinds: ModuleKind[] = ["habitat", "exchange", "terrace", "utilities"];

export function createGrowthPlan(seed: number): GrowthPlan {
	if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff)
		throw Error("seed must be uint32");
	const horizontal = new Uint32Array([31, 31, 31, 23, 31]);
	const vertical = new Uint32Array([31, 31, 31, 31, 15]);
	const allowed: WfcSpec["allowed"] = [
		horizontal,
		horizontal,
		vertical,
		vertical,
	];
	const top = [1, 3, 5, 6, 5, 3, 1],
		bottom = [1, 3, 3, 4, 3, 3, 1];
	const spec: WfcSpec = {
		nModules: 5,
		allowed,
		gw: 7,
		gd: 13,
		freeMask: (i) => {
			const row = Math.floor(i / 7) - 6;
			const col = i % 7;
			return row > top[col] || row < -bottom[col] ? BIT(0) : 30;
		},
		plants: Array.from({ length: 7 }, (_, x) => ({ i: 42 + x, m: 1 })),
		weights: new Uint32Array([0, 4, 5, 3, 2]),
		isMass: Boolean,
		orphanTo: 0,
		fallbackFill: 1,
	};
	const result = solvePlan(seed, spec);
	const modules: GrowthModule[] = [];

	for (const tier of [0, 1, 2, 3, 4, 5])
		for (const col of [0, -1, 1, -2, 2, -3, 3])
			for (const side of [1, -1]) {
				const height = (side === 1 ? top : bottom)[col + 3];
				if (tier >= height) continue;
				const m = result.plan[(6 + side * (tier + 1)) * 7 + 3 + col];

				const angle = col % 2 === 0 ? 0 : Math.PI / 2;
				const reach = side * (400 + tier * 240);
				modules.push({
					id: `district-${col}-${side}-${tier}`,
					parentId:
						tier === 0 ? "spine" : `district-${col}-${side}-${tier - 1}`,
					kind: kinds[m - 1],
					x: col * DISTRICT_PITCH_M,
					y: Math.cos(angle) * reach,
					z: -170 + Math.sin(angle) * reach,
					radius: districtRadius(m, col),
					height: 240,
					tier,
					side,
					angle,
					terminal: tier === height - 1,
				});
			}
	return { version: GROWTH_VERSION, seed, modules, fallback: result.fallback };
}
export function towerRadius(m: GrowthModule) {
	return m.radius * [1, 0.83, 1.08, 0.91][m.tier % 4];
}
export function annexOffset(m: GrowthModule) {
	if (m.kind === "utilities" || (!m.terminal && m.tier % 2 !== 0)) return null;
	return (m.tier % 2 === 0 ? 1 : -1) * towerRadius(m) * 0.6;
}
function districtRadius(kind: number, col: number) {
	if (kind === 3) return 175;
	return 110 + (kind === 2 ? 25 : 0) + (col === 0 ? 25 : 0);
}
export const DISTRICT_PITCH_M = 430;
export const SPINE_OFFSET_M = -240;
export const WHEEL_Z_M = -260;
export const wheels = [
	{ x: -2610, radius: 1480, rate: 0.025, side: "left" },
	{ x: 2460, radius: 870, rate: -0.035, side: "right" },
] as const;
