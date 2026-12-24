import {
	fieldCentre,
	fieldCentreVelocity,
	rotateByQuat,
	type FieldPlan,
} from "./asteroid-field";
import { IDENTITY_AXES, type Primitive } from "./collision";
import { add, length, sub, v3, type Vec3 } from "./vec3";

export const gantryOffset = v3(-42, 4, -1);

type Block = Extract<Primitive, { kind: "box" }> & {
	finish: "steel" | "cargo" | "hazard" | "lamp";
};

function mill(): Block[] {
	const parts: Block[] = [];
	function box(
		finish: Block["finish"],
		radius: number,
		h: number,
		half: Block["half"],
		a = 0,
	) {
		const x = Math.cos(a),
			z = Math.sin(a);
		parts.push({
			kind: "box",
			finish,
			centre: v3(x * radius, h, z * radius),
			half,
			axes: [v3(x, 0, z), v3(0, 1, 0), v3(-z, 0, x)],
		});
	}
	box("steel", 0, 0, [0.18, 1.28, 0.18]);
	for (const sign of [-1, 1]) {
		box("cargo", 0, sign * 0.92, [0.36, 0.19, 0.36]);
		box("hazard", 0, sign * 0.92, [0.37, 0.035, 0.37]);
		box("lamp", 0, sign * 1.3, [0.14, 0.02, 0.14]);
	}
	for (let i = 0; i < 24; i++) {
		const a = (i * Math.PI) / 12;
		const spoke = i % 4 === 0;
		if (spoke) box("steel", 0.68, 0, [0.68, 0.07, 0.08], a);
		box(spoke ? "hazard" : "cargo", 1.4, 0, [0.13, 0.2, 0.12], a);
		for (const sign of [-1, 1]) {
			box("steel", 1.4, sign * 0.23, [0.08, 0.04, 0.19], a);
			box("lamp", 1.48, sign * 0.23, [0.01, 0.018, 0.16], a);
		}
	}
	return parts;
}

export const gantryParts: readonly Block[] = mill();

export const nearbyCluster = (
	clusters: readonly FieldPlan[],
	pos: Vec3,
	time: number,
) => clusters.find((p) => length(sub(fieldCentre(p, time), pos)) <= 2500);

export function beltGantrySolids(
	clusters: readonly FieldPlan[],
	pos: Vec3,
	time: number,
	dt: number,
) {
	const plan = nearbyCluster(clusters, pos, time);
	if (!plan) return [];
	const offset = rotateByQuat(plan.rotation, gantryOffset);
	const pose = (t: number) => ({
		origin: add(fieldCentre(plan, t), offset),
		x: rotateByQuat(plan.rotation, IDENTITY_AXES.x),
		y: rotateByQuat(plan.rotation, IDENTITY_AXES.y),
		z: rotateByQuat(plan.rotation, IDENTITY_AXES.z),
	});
	const end = time + dt;
	return [
		{
			id: "gantry:" + plan.id,
			motion: {
				primitives: gantryParts,
				start: pose(time),
				end: pose(end),
				velStart: fieldCentreVelocity(plan, time),
				velEnd: fieldCentreVelocity(plan, end),
			},
		},
	];
}
