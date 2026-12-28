import {
	BoxGeometry,
	BufferAttribute,
	type BufferGeometry,
	Color,
	MathUtils,
	Mesh,
	MeshStandardMaterial,
	PlaneGeometry,
	type Vector3Like,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export const FLOOD_AT_M = [0, 0.7] as const;
export const SWEEP_X_M = -9.6;

const LENGTH_M = 37;
const WIDTH_M = 12;
const DEPTH_M = 2;
const ROWS = [
	[-18.5, -6.1, 6.9, 18.5],
	[-18.5, -11.8, 0.6, 12.4, 18.5],
] as const;
const GAP_M = 0.07;
const LIP_M = 0.03;
const RIM_M = [0, 0.06, 0.24] as const;
const CELL_M = 0.9;

const STEEL = new Color(0x272a2b);
const BARE = new Color(0x5c5f5f);
const SCORCH = new Color(0x141414);
const GROOVE = new Color(0x060707);

const spot = (
	{ x, y }: Vector3Like,
	[atX, atY, reachX, reachY]: readonly [number, number, number, number],
) => Math.exp(-(((x - atX) / reachX) ** 2) - ((y - atY) / reachY) ** 2);

const mottle = ({ x, y }: Vector3Like) =>
	(Math.sin(x * 2.3 + y * 1.7) +
		Math.sin(y * 3.1 - x * 1.3) +
		Math.sin(x * 4.7 - y * 2.9)) /
	6;

function paintDeck(at: Vector3Like, rim: number, out: Color) {
	const patchy = 0.5 + mottle(at);
	out.copy(STEEL).multiplyScalar(0.9 + 0.2 * patchy);
	const worked = Math.max(
		spot(at, [...FLOOD_AT_M, 4, 2.8]),
		0.6 * spot(at, [SWEEP_X_M, 0, 5, 2.4]),
	);
	out.lerp(BARE, worked * patchy * 0.6);
	out.lerp(SCORCH, 0.55 * spot(at, [0, 1.6, 2.6, 0.8]));
	return out.lerp(BARE, rim * patchy * 0.55);
}

function colored(
	shape: BufferGeometry,
	paintAt: (i: number, out: Color) => Color,
) {
	const { count } = shape.attributes.position;
	const colors = new Float32Array(count * 3);
	const tint = new Color();
	for (let i = 0; i < count; i++) paintAt(i, tint).toArray(colors, i * 3);
	return shape.setAttribute("color", new BufferAttribute(colors, 3));
}

function stations(from: number, to: number) {
	const inner = RIM_M[2];
	const cells = Math.round((to - from - 2 * inner) / CELL_M);
	const middle = Array.from({ length: cells - 1 }, (_, i) =>
		MathUtils.lerp(from + inner, to - inner, (i + 1) / cells),
	);
	return [
		...RIM_M.map((m) => from + m),
		...middle,
		...RIM_M.map((m) => to - m).reverse(),
	];
}

function deckPlate(from: number, to: number, low: number, high: number) {
	const across = stations(from + GAP_M / 2, to - GAP_M / 2);
	const down = stations(low + GAP_M / 2, high - GAP_M / 2).reverse();
	const shape = new PlaneGeometry(1, 1, across.length - 1, down.length - 1);
	const at = shape.attributes.position;
	const rim: number[] = [];
	for (let i = 0; i < at.count; i++) {
		const column = i % across.length;
		const row = Math.floor(i / across.length);
		const ring = Math.min(
			column,
			row,
			across.length - 1 - column,
			down.length - 1 - row,
		);
		rim.push(ring < 2 ? 1 : 0);
		at.setXYZ(i, across[column], down[row], ring === 0 ? -LIP_M : 0);
	}
	return colored(shape, (i, out) =>
		paintDeck({ x: at.getX(i), y: at.getY(i), z: 0 }, rim[i], out),
	);
}

function frame(size: readonly [number, number, number], at: Vector3Like) {
	const shape = new BoxGeometry(...size).translate(at.x, at.y, at.z);
	const { normal } = shape.attributes;
	return colored(shape, (i, out) =>
		out.copy(normal.getZ(i) > 0.5 ? GROOVE : STEEL),
	);
}

export function buildDeck() {
	const parts = [
		frame([LENGTH_M, WIDTH_M, DEPTH_M - LIP_M], {
			x: 0,
			y: 0,
			z: -(DEPTH_M + LIP_M) / 2,
		}),
	];
	for (const x of [-16, 16])
		for (const y of [-5, 5]) parts.push(frame([2, 2, 8], { x, y, z: -6 }));
	ROWS.forEach((joints, row) => {
		const low = (row * WIDTH_M) / ROWS.length - WIDTH_M / 2;
		for (let i = 1; i < joints.length; i++)
			parts.push(
				deckPlate(joints[i - 1], joints[i], low, low + WIDTH_M / ROWS.length),
			);
	});
	const deck = new Mesh(
		mergeGeometries(parts),
		new MeshStandardMaterial({
			vertexColors: true,
			metalness: 0.35,
			roughness: 0.7,
		}),
	);
	deck.name = "Work deck";
	return deck;
}
