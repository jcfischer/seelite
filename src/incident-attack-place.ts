import { generateGalaxy } from "./galaxy";
import { JUMP_CHARGE_S } from "./hyperspace";
import {
	arrivalFromRestS,
	carrierActor,
	type Rest,
	stopOnRoute,
} from "./incident-resume";
import { memoryIncidentId } from "./missing-shipment-rows";
import type { MissingShipmentRow } from "./missing-shipment-state";
import { generateContents, placeBodies } from "./system";
import { add, scale, type Vec3 } from "./vec3";

export type AttackedRow = Pick<MissingShipmentRow, "binding" | "attack">;

/** The last value of `make`, kept while `key` stays the same. */
export function latest<T>() {
	let held: { key: string; value: T } | null = null;
	return (key: string, make: () => T): T => {
		// Stryker disable next-line ConditionalExpression: a value made again is the same value
		if (held?.key !== key) held = { key, value: make() };
		return held.value;
	};
}

const keptStop = latest<Rest>();

/** Where an attacked freighter is while no pilot is near: where it was stopped
 *  on its route, or where local flight left it. */
export function attackedRest(
	seed: number,
	{ binding, attack }: AttackedRow,
): Rest {
	const { scene } = attack!;
	if (scene) {
		const { offset, nose, up } = scene.freighter;
		return { bodyId: scene.bodyId, offset, nose, up };
	}
	const voyage = `${memoryIncidentId({ binding })}:${binding.lossAtS}`;
	return keptStop(`${seed}:${voyage}`, () => {
		const record = generateGalaxy(seed, binding.galaxy).systems[binding.system];
		const { bodyId, offset, nose, up } = stopOnRoute(
			record,
			generateContents(record),
			carrierActor(seed, binding),
			{ binding },
		);
		return { bodyId, offset, nose, up };
	});
}

/** The same place in the system's own coordinates. */
export function attackedPos(seed: number, row: AttackedRow, at: number): Vec3 {
	const { galaxy, system } = row.binding;
	const record = generateGalaxy(seed, galaxy).systems[system];
	const { bodyId, offset } = attackedRest(seed, row);
	const body = placeBodies(generateContents(record), at).find(
		(b) => b.id === bodyId,
	)!;
	return add(body.pos, offset);
}

/** When a freighter that got away has its drive ready. */
export const cruisesAtS = (row: AttackedRow) =>
	row.attack!.endedAtS! + JUMP_CHARGE_S;

/** It loses its speed while its drive spools, so it cruises off from rest. */
export function coasted(row: AttackedRow, forS: number) {
	const { offset, vel } = row.attack!.scene!.freighter;
	const left = 1 - forS / JUMP_CHARGE_S;
	return {
		offset: add(offset, scale(vel, (forS * (1 + left)) / 2)),
		vel: scale(vel, left),
	};
}

/** Its voyage from where it came to rest. */
export const freedVoyage = (seed: number, row: AttackedRow) => ({
	binding: row.binding,
	rest: {
		...attackedRest(seed, row),
		offset: coasted(row, JUMP_CHARGE_S).offset,
	},
});

/** When a freighter that got away reaches its destination. */
export const freedArrivalS = (seed: number, row: AttackedRow): number =>
	arrivalFromRestS(seed, freedVoyage(seed, row), cruisesAtS(row));
