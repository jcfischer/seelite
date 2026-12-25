import { type DerelictPose, wreckFramePose } from "./derelict";
import { generateGalaxy } from "./galaxy";
import { INCIDENT_APPROACH_S, underWayAtS } from "./incident-time";
import { buildHaulerPlans } from "./inter-system-traffic";
import { replayMissingShipment } from "./missing-shipment";
import { memoryIncidentId } from "./missing-shipment-rows";
import type { MissingShipmentRow } from "./missing-shipment-state";
import type { System } from "./sim";
import { generateContents, placeBodies } from "./system";
import {
	add,
	cross,
	dot,
	frameAcross,
	length,
	normalizeOr,
	rotateAbout,
	scale,
	sub,
	type Vec3,
} from "./vec3";

interface Course {
	from: Vec3;
	mouth: Vec3;
	axis: Vec3;
	turn: number;
	nose: Vec3;
	up: Vec3;
}

/** The generated carrier that flies `key` in `system`. */
export function carrierActor(
	seed: number,
	{
		galaxy,
		system,
		key,
	}: Pick<MissingShipmentRow["binding"], "galaxy" | "system" | "key">,
) {
	const generated = generateGalaxy(seed, galaxy);
	return buildHaulerPlans(generated, system, (i) =>
		generateContents(generated.systems[i]),
	).find((p) => p.actor.key === key)!.actor;
}

function plotCourse(
	seed: number,
	system: System,
	{ binding: b, loss }: MissingShipmentRow,
): Course {
	const actor = carrierActor(seed, b);
	const stationAt = (at: number) =>
		placeBodies(system.contents, at).find((s) => s.id === b.to)!.pos;
	const flownTo = (at: number) =>
		replayMissingShipment(system.record, actor, b, at);
	const from = sub(loss!.pos, stationAt(b.lossAtS));
	const mouth = sub(flownTo(b.arrivalAtS).pos, stationAt(b.arrivalAtS));
	const { nose, up } = flownTo(b.lossAtS);
	return {
		from,
		mouth,
		axis: normalizeOr(
			cross(from, mouth),
			frameAcross(normalizeOr(from, mouth)),
		),
		turn: Math.atan2(length(cross(from, mouth)), dot(from, mouth)),
		nose: nose!,
		up: up!,
	};
}

let latest: { id: string; course: Course } | null = null;

function courseOf(seed: number, system: System, row: MissingShipmentRow) {
	const id = `${seed}:${memoryIncidentId(row)}`;
	// Stryker disable next-line ConditionalExpression: a course plotted again is the same course
	if (latest?.id !== id) latest = { id, course: plotCourse(seed, system, row) };
	return latest.course;
}

const between = (a: Vec3, b: Vec3, t: number) => add(a, scale(sub(b, a), t));

/** Whether a helped freighter has started to move again. */
export const isUnderWay = (row: MissingShipmentRow, at: number): boolean =>
	// Stryker disable next-line EqualityOperator: at that instant the resting and the moving ship are in one place
	at > (underWayAtS(row) ?? Number.POSITIVE_INFINITY);

/**
 * A freighter whose drive failed: still beside its destination where it
 * stopped, then from rest to the mouth of the corridor once it is repaired.
 */
export function adriftPose(
	seed: number,
	system: System,
	row: MissingShipmentRow,
	at: number,
): DerelictPose {
	const { to } = row.binding;
	const frame = wreckFramePose(system, to, at);
	const { from, mouth, axis, turn, nose, up } = courseOf(seed, system, row);
	const lies = { bodyId: to, hull: "freighter" as const, up };
	if (!isUnderWay(row, at))
		return {
			...lies,
			offset: from,
			pos: add(frame.pos, from),
			vel: frame.vel,
			nose,
		};
	const share = Math.min(1, (at - underWayAtS(row)!) / INCIDENT_APPROACH_S);
	const gone = share * share * (3 - 2 * share);
	const out = length(from);
	const nearer = length(mouth) - out;
	const away = scale(rotateAbout(from, axis, turn * gone), 1 / out);
	const range = out + nearer * gone;
	const offset = scale(away, range);
	const along = add(
		scale(away, nearer),
		scale(cross(axis, away), range * turn),
	);
	const heading = normalizeOr(along, nose);
	const perS = (6 * share * (1 - share)) / INCIDENT_APPROACH_S;
	return {
		...lies,
		offset,
		pos: add(frame.pos, offset),
		vel: add(frame.vel, scale(along, perS)),
		nose: normalizeOr(between(nose, heading, Math.min(1, 4 * share)), heading),
	};
}
