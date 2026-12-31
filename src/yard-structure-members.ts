import { rotateBy, shortestArc } from "./quat";
import { STATION_GEOMETRY } from "./station";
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

export type YardStructureForm = "b" | "c";
export const yardStructureFinishes = [
	"pale-steel-1",
	"dark-structure",
	"service-ochre",
	"machined-alloy",
] as const;
export type YardMember = {
	from: Vec3;
	to: Vec3;
	width: number;
	finish: (typeof yardStructureFinishes)[number];
};

/** Approved roof bridges and outer curve, in the study's export frame (metres). https://github.com/jcfischer/seelite/issues/1536 */
export function yardStructureMembers(form: YardStructureForm): YardMember[] {
	const parts: YardMember[] = [];
	function link(
		from: Vec3,
		to: Vec3,
		width: number,
		finish: YardMember["finish"] = "pale-steel-1",
	) {
		parts.push({ from, to, width, finish });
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
	if (form === "b") {
		for (const side of [-1, 1]) {
			for (const z of [302, 18, -260]) {
				const end = side * 465;
				for (const x of [side * 12, end])
					link(v3(x, 265, z), v3(x, 419, z), 15, "dark-structure");
				lattice(v3(side * 12, 359, z), v3(end, 359, z), v3(0, 61, 0), 8, 8);
			}
			lattice(
				v3(side * 465, 336, -260),
				v3(side * 465, 336, 302),
				v3(0, 32, 0),
				10,
				5,
			);
		}
	} else {
		const point = (i: number, r: number, y: number) => {
			const a = ((42 + (276 * i) / 18) * Math.PI) / 180;
			return v3(Math.sin(a) * r, y, Math.cos(a) * r);
		};
		const runs = [
			[0, 7],
			[11, 18],
		];
		for (const [start, end] of runs)
			for (let i = start; i < end; i++) {
				lattice(point(i, 732, -68), point(i + 1, 732, -68), v3(0, 83, 0), 3, 6);
				for (const j of i + 1 === end ? [i, end] : [i]) {
					link(point(j, 674, 46), point(j, 732, 15), 10, "service-ochre");
					link(point(j, 674, -49), point(j, 732, -68), 10, "dark-structure");
					link(point(j, 674, -49), point(j, 732, 15), 6);
				}
			}
	}
	return parts;
}

/** A square member's rigid pose, shared by its rendered faces and collision box. */
export function yardMemberPose(member: YardMember) {
	const direction = sub(member.to, member.from);
	const rotation = shortestArc(v3(0, 1, 0), direction)!;
	return {
		centre: scale(add(member.from, member.to), 0.5),
		length: length(direction),
		rotation,
		axes: [v3(1, 0, 0), v3(0, 1, 0), v3(0, 0, 1)].map((p) =>
			rotateBy(rotation, p),
		),
	};
}

/** The shipped exports' docking frames; loader-backed tests hold these to their marks within 1 mm. */
export function yardStructurePoint(form: YardStructureForm, p: Vec3): Vec3 {
	const plane = STATION_GEOMETRY.shipyard.aperturePlaneKm * 1000;
	const offset =
		form === "b" ? v3(0, 370, plane - 715) : v3(0, -620, plane - 645);
	return add(yardStructureDirection(form, p), offset);
}

/** A direction in the export frame carried onto the station's static frame. */
export function yardStructureDirection(form: YardStructureForm, p: Vec3): Vec3 {
	if (form === "b") return p;
	return v3(p.x, -p.z, p.y);
}
