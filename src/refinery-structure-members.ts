import { rotateBy, shortestArc } from "./quat";
import {
	add,
	cross,
	length,
	normalizeOr,
	scale,
	sub,
	type Vec3,
	v3,
} from "./vec3";

export type RefineryStructureForm = "a" | "b" | "c" | "d";
export const refineryStructureFinishes = [
	"pale-steel-1",
	"dark-structure",
	"service-ochre",
	"machined-alloy",
] as const;
export type RefineryMember = {
	from: Vec3;
	to: Vec3;
	width: number;
	finish: (typeof refineryStructureFinishes)[number];
	pipe: boolean;
};

type StructureBuilder = {
	link: (
		from: Vec3,
		to: Vec3,
		width: number,
		finish?: RefineryMember["finish"],
		pipe?: boolean,
	) => void;
	lattice: (
		a: Vec3,
		b: Vec3,
		up: Vec3,
		bays: number,
		thickness: number,
	) => void;
};

function warren({ link, lattice }: StructureBuilder) {
	for (const x of [-161, 0, 161, 356]) {
		link(v3(x, 326, 95), v3(x, 471, 95), 13, "dark-structure");
		link(v3(x, 374, 54), v3(x, 431, 95), 9, "service-ochre");
	}
	lattice(v3(-161, 428, 95), v3(356, 428, 95), v3(0, 42, 0), 10, 6);
	for (const x of [-161, 356]) {
		lattice(v3(x, 426, 96), v3(x, 528, -195), v3(0, 31, 0), 6, 4.6);
		link(v3(x, 466, -195), v3(x, 558, -195), 11, "dark-structure");
	}
}

function collar({ link, lattice }: StructureBuilder) {
	for (let i = 2; i <= 20; i += 2) {
		const a = (i * 2 * Math.PI) / 22;
		const at = (r: number, y: number) =>
			v3(12.2 * Math.sin(a) * r, y, 11.4 * Math.cos(a) * r - 230);
		for (const sign of [-1, 1]) {
			const base = at(56, sign * 85),
				end = at(34, sign * 335);
			const normal = scale(
				normalizeOr(v3(Math.sin(a), sign * 0.68, Math.cos(a)), v3()),
				41,
			);
			lattice(base, end, normal, 5, 6);
			link(add(end, normal), at(25, sign * 285), 15, "dark-structure");
			link(add(base, normal), at(54, sign * 62), 12, "service-ochre");
		}
	}
}

function spar({ link, lattice }: StructureBuilder) {
	for (const sign of [-1, 1]) {
		const x = sign * 378;
		for (const [start, end] of [
			[310, 100],
			[-150, -534],
		]) {
			lattice(
				v3(x, -60, start - 170),
				v3(x, -60, end - 170),
				v3(0, 130, 0),
				Math.round((start - end) / 70),
				9,
			);
			for (const z of [start, end])
				for (const h of [-60, 70]) {
					link(
						v3(x, h, z - 170),
						v3(sign * 265, h, z - 170),
						13,
						"service-ochre",
					);
				}
		}
		lattice(v3(x, -61, -704), v3(sign * 70, -61, -874), v3(0, 102, 0), 5, 8);
	}
}

function works({ link, lattice }: StructureBuilder) {
	for (const x of [-310, -125, 98, 310, 453]) {
		link(v3(x, 211, -69), v3(x, 376, -69), 12, "dark-structure");
		link(v3(x, 284, -69), v3(x - 30, 328, -69), 7, "service-ochre");
	}
	lattice(v3(-310, 328, -69), v3(453, 328, -69), v3(0, 46, 0), 14, 6);
	for (const z of [-86, -66, -46]) {
		link(
			v3(-310, 387, z),
			v3(453, 387, z),
			12,
			z === -66 ? "service-ochre" : "machined-alloy",
			true,
		);
		for (const x of [-310, 453])
			link(v3(x, 390, z), v3(x, 235, z), 12, "machined-alloy", true);
	}
	for (let i = 0; i <= 14; i++) {
		const x = -310 + (763 * i) / 14;
		link(v3(x, 377, -94), v3(x, 377, -38), 8, "dark-structure");
	}
}

const layouts: Record<
	RefineryStructureForm,
	(builder: StructureBuilder) => void
> = {
	a: warren,
	b: collar,
	c: spar,
	d: works,
};

/** Approved belt supports, in the shipped refinery station frame (metres). https://github.com/jcfischer/seelite/issues/1536 */
export function refineryStructureMembers(
	form: RefineryStructureForm,
): RefineryMember[] {
	const parts: RefineryMember[] = [];
	function link(
		from: Vec3,
		to: Vec3,
		width: number,
		finish: RefineryMember["finish"] = "pale-steel-1",
		pipe = false,
	) {
		parts.push({ from, to, width, finish, pipe });
	}
	function lattice(
		a: Vec3,
		b: Vec3,
		up: Vec3,
		bays: number,
		thickness: number,
	) {
		const side = normalizeOr(cross(sub(b, a), up), v3());
		const node = (i: number, h: number, s: number) =>
			add(
				add(add(a, scale(sub(b, a), i / bays)), scale(up, h)),
				scale(side, s * thickness * 1.6),
			);
		for (const s of [-1, 1]) {
			for (const h of [0, 1]) link(node(0, h, s), node(bays, h, s), thickness);
			for (let i = 0; i < bays; i++) {
				link(
					node(i, i % 2, s),
					node(i + 1, 1 - (i % 2), s),
					thickness * 0.69,
					"machined-alloy",
				);
				if (i % 2 === 0)
					link(
						node(i, 0, s),
						node(i, 1, s),
						thickness * 0.65,
						"dark-structure",
					);
			}
		}
		for (let i = 0; i <= bays; i++)
			for (const h of [0, 1])
				link(
					node(i, h, -2),
					node(i, h, 2),
					thickness * 1.42,
					i % 2 === 0 ? "service-ochre" : "dark-structure",
				);
		link(node(0, 0, 0), node(bays, 0, 0), thickness * 2.15, "dark-structure");
	}
	layouts[form]({ link, lattice });
	return parts;
}

/** A square member's rigid pose, shared by its rendered faces and collision box. */
export function refineryMemberPose(member: RefineryMember) {
	const direction = sub(member.to, member.from);
	const rotation = shortestArc(v3(0, 1, 0), direction)!;
	return {
		centre: scale(add(member.from, member.to), 0.5),
		length: length(direction),
		rotation,
		axes: [v3(1, 0, 0), v3(0, 1, 0), v3(0, 0, 1)].map((p) =>
			rotateBy(rotation, p),
		) as [Vec3, Vec3, Vec3],
	};
}
