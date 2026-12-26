import { type DerelictPose, wreckFramePose } from "./derelict";
import {
	type AttackedRow,
	attackedRest,
	coasted,
	cruisesAtS,
	freedVoyage,
	latest,
} from "./incident-attack-place";
import { anchorFor, resumedFlight } from "./incident-resume";
import { memoryIncidentId } from "./missing-shipment-rows";
import type { System } from "./sim";
import { placeBodies } from "./system";
import { add } from "./vec3";

const keptFlight = latest<ReturnType<typeof resumedFlight>>();

/** Whether a freighter that got away has cruised off again. */
export const freedCruising = (row: AttackedRow, at: number): boolean =>
	at > cruisesAtS(row);

/** An attacked freighter that no pilot is near. */
export function attackedPose(
	seed: number,
	system: System,
	row: AttackedRow,
	at: number,
): DerelictPose {
	const rest = attackedRest(seed, row);
	const frame = wreckFramePose(system, rest.bodyId, at);
	return {
		...rest,
		hull: "freighter",
		pos: add(frame.pos, rest.offset),
		vel: frame.vel,
	};
}

/** A freighter that got away: it coasts, then flies the rest of its route. */
export function freedPose(
	seed: number,
	system: System,
	row: AttackedRow,
	at: number,
): DerelictPose {
	const { endedAtS, scene } = row.attack!;
	if (!freedCruising(row, at)) {
		const { nose, up } = scene!.freighter;
		const frame = wreckFramePose(system, scene!.bodyId, at);
		const { offset, vel } = coasted(row, Math.max(0, at - endedAtS!));
		return {
			bodyId: scene!.bodyId,
			hull: "freighter",
			offset,
			pos: add(frame.pos, offset),
			vel: add(frame.vel, vel),
			nose,
			up,
		};
	}
	const flight = keptFlight(
		`${seed}:${memoryIncidentId(row)}:${endedAtS}:${JSON.stringify(scene)}`,
		() => resumedFlight(seed, freedVoyage(seed, row), cruisesAtS(row)),
	);
	const { pos, vel, nose, up } = flight(at);
	return {
		...anchorFor(
			placeBodies(system.contents, at),
			pos,
			system.contents.star.id,
		),
		hull: "freighter",
		pos,
		vel,
		nose: nose!,
		up: up!,
	};
}
