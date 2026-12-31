import type { Primitive as AnyPrimitive } from "./collision";
import { add, cross, scale, type Vec3, v3 } from "./vec3";

type Primitive = Extract<AnyPrimitive, { kind: "box" }>;
type Span = readonly [number, number];
type Block = readonly [x: Span, y: Span, z: Span];

const across = (half: number): Span => [-half, half];
const both = (x: Span, y: Span, [near, far]: Span): Block[] => [
	[x, y, [near, far]],
	[x, y, [-far, -near]],
];

const MIDSHIPS: Span = [-151.6, 177];
const RAMPART: readonly Block[] = [
	...both([-197.6, 0], [-32.5, 32.5], [16, 47]),
	[MIDSHIPS, across(33), across(51)],
	[MIDSHIPS, across(38), across(46)],
	[MIDSHIPS, across(43), across(41)],
	[[-105, 170], [-28, 2], across(55.3)],
	[[177, 189], across(20), across(47)],
	[[177, 194], across(35), across(42)],
	[[177, 204], across(39), across(35)],
	[[177, 213], across(30), across(35)],
	[[177, 214], across(14), across(40)],
	[[177, 206], across(28), across(42)],
	[[177, 220], across(32), across(28)],
	[[177, 226], across(26), across(32)],
	[[177, 234.4], across(20), across(14)],
	[[177, 234.4], across(12), across(21)],
	...both([-118, 146], [42, 54], [18, 36]),
	...[-104, -56, -8, 40, 88, 136].flatMap((x) =>
		both([x - 11, x + 11], [42, 52], [8, 43]),
	),
	...both([135, 162], [42, 52], [16, 32]),
	[[-42, -9], [42, 72], across(14)],
	[[-46, -9], [42, 60], across(18)],
	[[-46, -31], [72, 85], across(10)],
	[[-34, -30], [85, 92], across(10)],
	[[-11, 49], [42, 53], across(14)],
	[[3, 9], [42, 64], across(5)],
	[[81, 118], [39, 49], across(6)],
];

const DECK_TOP = 44.4;
const BASTION: readonly Block[] = [
	...both([-184.4, -141], [-27, 27], [15.7, 48.3]),
	...both([-184.4, -141], [-32.5, 32.5], [20, 44]),
	[[-142, 122], across(33), across(57)],
	[[-140, 122], across(40), across(49)],
	[[-116, 122], across(28), across(62)],
	[[-123, 189], [38, DECK_TOP], across(46)],
	...both([-106, 179], [DECK_TOP, 48.5], [38.5, 45.5]),
	...[-94, -50, -6, 38, 82, 126, 170].flatMap((x) =>
		both([x - 4, x + 4], [48, 52], [38.5, 45.5]),
	),
	...both([122, 222], [-33, 33], [42, 57]),
	...both([122, 190], [-28, 28], [42, 62]),
	[[122, 222], [23, 40], across(50)],
	[[122, 222], [-40, -27], across(50)],
	[[122, 132], [17, 24], across(28)],
	[[161, 172], [16, 24], across(36)],
	...both([122, 130], [-28, 24], [22, 43]),
	...both([130, 158], [-28, 24], [29, 43]),
	...both([158, 206], [-28, -10], [36, 43]),
	...both([158, 206], [10, 24], [36, 43]),
	...both([158, 212], [-11, 4.5], [30, 43]),
	...both([184.4, 196.6], [-26, -11], [28, 36]),
	...both([142, 148], [5.5, 9.6], [24, 29]),
	...both([190, 196], [5.5, 9.6], [24, 36]),
	[
		[165, 168.5],
		[4.8, 16],
		[-13.5, -10.5],
	],
	[
		[9, 80],
		[DECK_TOP, 51],
		[-35, -5],
	],
	[
		[80, 91],
		[DECK_TOP, 49],
		[-31, -9],
	],
	[
		[14, 72],
		[51, 57],
		[-32.5, -7.5],
	],
	[
		[20, 64],
		[57, 60.5],
		[-31, -9],
	],
	[
		[24, 34],
		[60, 66],
		[-28, -21],
	],
	...[-42, 110, 162].map(
		(x): Block => [
			[x - 5, x + 5],
			[DECK_TOP, 49],
			[-27.6, -20.4],
		],
	),
];

const PARKED_LANCE: readonly Block[] = [
	[
		[89.9, 115],
		[50, 62],
		[4.5, 29.5],
	],
	[
		[89.9, 115],
		[DECK_TOP, 50],
		[12, 22],
	],
	[
		[89.9, 112],
		[62, 69.4],
		[13, 21],
	],
	[
		[115, 152.2],
		[50, 62],
		[11, 23],
	],
	[
		[127, 133],
		[DECK_TOP, 50],
		[13, 21],
	],
];

const HABITAT = { x: [-82, -60], y: [79, 94.5] } as const;
const HOOP = { x: [-77, -65], y: [71, 80] } as const;
const SIDES = 24;
const STRUTS = [32, 148, 212, 328] as const;

const km = (m: number) => m / 1000;
const middle = ([from, to]: Span) => km(from + to) / 2;
const half = ([from, to]: Span) => km(to - from) / 2;

const block = ([x, y, z]: Block): Primitive => ({
	kind: "box",
	centre: v3(middle(x), middle(y), middle(z)),
	axes: [v3(1, 0, 0), v3(0, 1, 0), v3(0, 0, 1)],
	half: [half(x), half(y), half(z)],
});

function radial(angle: number, x: Span, y: Span, width: number): Primitive {
	const out = v3(0, Math.sin(angle), Math.cos(angle));
	return {
		kind: "box",
		centre: add(v3(middle(x), 0, 0), scale(out, middle(y))),
		axes: [v3(1, 0, 0), out, v3(0, -out.z, out.y)],
		half: [half(x), half(y), width / 2],
	};
}

const ring = ({ x, y }: { x: Span; y: Span }) =>
	Array.from({ length: SIDES }, (_, i) =>
		radial(
			(2 * Math.PI * i) / SIDES,
			x,
			y,
			2 * km(y[1]) * Math.tan(Math.PI / SIDES),
		),
	);

const HABITAT_RING = [
	...ring(HABITAT),
	...ring(HOOP),
	...STRUTS.map((deg) =>
		radial((deg * Math.PI) / 180, HOOP.x, [50, HOOP.y[0]], km(8)),
	),
];

const CARRIER = [...BASTION.map(block), ...HABITAT_RING];

/** The staged ships that are solid, each hull in its own frame: x to the bow, y to the crown, z to starboard. The trade carrier has a second shape for while the Lance on its deck is drawn. */
export const STAGED_HULLS = {
	yard: [...RAMPART.map(block), ...HABITAT_RING],
	carrier: CARRIER,
	carrierWithLance: [...CARRIER, ...PARKED_LANCE.map(block)],
} as const satisfies Record<string, readonly Primitive[]>;

/** Which solid shape a staged ship is drawn in. */
export type StagedHull = keyof typeof STAGED_HULLS;

/** A staged ship's place in the station's static frame. */
export interface StagedPose {
	pos: Vec3;
	bow: Vec3;
	crown: Vec3;
}

/** A staged hull carried onto its station's static frame. */
export function stagedHull(
	kind: StagedHull,
	{ pos, bow, crown }: StagedPose,
): readonly Primitive[] {
	const starboard = cross(bow, crown);
	const turn = (v: Vec3) =>
		add(add(scale(bow, v.x), scale(crown, v.y)), scale(starboard, v.z));
	return STAGED_HULLS[kind].map((p) => ({
		...p,
		centre: add(pos, turn(p.centre)),
		axes: [turn(p.axes[0]), turn(p.axes[1]), turn(p.axes[2])],
	}));
}
