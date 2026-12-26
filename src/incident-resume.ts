import { UnfinishedVisitError } from "./freighter-voyages";
import { generateGalaxy, type SystemRecord } from "./galaxy";
import { JUMP_CHARGE_S } from "./hyperspace";
import { INCIDENT_REPAIR_S } from "./incident-time";
import { buildHaulerPlans } from "./inter-system-traffic";
import { replayMissingShipment } from "./missing-shipment";
import type { MissingShipmentRow } from "./missing-shipment-state";
import {
	resumeTrafficFlight,
	type SystemTrafficProjection,
	type TrafficCruiseCache,
} from "./station-route";
import type { TrafficActor } from "./station-traffic";
import { generateContents, placeBodies, type SystemContents } from "./system";
import { NEAR_FAR_KM } from "./units";
import { add, length, sub, type Vec3 } from "./vec3";

/** The body a loss at `pos` hangs from: the nearest inside flight's near
 *  range, else the star at the origin. */
export function anchorFor(
	bodies: readonly { id: string; pos: Vec3 }[],
	pos: Vec3,
	starId: string,
) {
	let anchor = { id: starId, pos: { x: 0, y: 0, z: 0 } };
	let best = NEAR_FAR_KM;
	for (const body of bodies) {
		const km = length(sub(body.pos, pos));
		if (km < best) {
			anchor = body;
			best = km;
		}
	}
	return { bodyId: anchor.id, offset: sub(pos, anchor.pos) };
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

/** A ship at rest against the body it hangs from. */
export interface Rest {
	bodyId: string;
	offset: Vec3;
	nose: Vec3;
	up: Vec3;
}

/** What a stop on the route is known by: the voyage, and where it ended. A
 *  ship that flew on under attack rests somewhere else. */
export interface StoppedVoyage {
	binding: MissingShipmentRow["binding"];
	loss?: { pos: Vec3 };
	rest?: Rest;
}

/** Where on its route a freighter stopped, against the body it hangs from, and
 *  how it was flying then. It lies there, and it flies on from there. */
export function stopOnRoute(
	record: SystemRecord,
	contents: SystemContents,
	actor: TrafficActor,
	{ binding: b, loss, rest }: StoppedVoyage,
) {
	const { pos, nose, up, chargeAu } = replayMissingShipment(
		record,
		actor,
		b,
		b.lossAtS,
	);
	if (rest) return { ...rest, chargeAu };
	return {
		...anchorFor(
			placeBodies(contents, b.lossAtS),
			loss?.pos ?? pos,
			contents.star.id,
		),
		nose: nose!,
		up: up!,
		chargeAu,
	};
}

/** The rest of a freighter's route once it is repaired, flown from rest where it stopped. */
export function resumedFlight(
	seed: number,
	row: StoppedVoyage,
	startAtS: number,
): (at: number) => SystemTrafficProjection {
	const { binding: b } = row;
	const record = generateGalaxy(seed, b.galaxy).systems[b.system];
	const actor = carrierActor(seed, b);
	const contents = generateContents(record);
	const { bodyId, offset, ...flying } = stopOnRoute(
		record,
		contents,
		actor,
		row,
	);
	const frame = placeBodies(contents, startAtS).find((p) => p.id === bodyId)!;
	const from = { ...flying, pos: add(frame.pos, offset), atS: startAtS };
	const cruiseCache: TrafficCruiseCache = new Map();
	return (gameTime) =>
		resumeTrafficFlight({
			record,
			actor,
			stationId: b.to,
			from,
			gameTime,
			cruiseCache,
		});
}

/** When a freighter helped at `aidAtS` cruises off: repaired, then its drive's
 *  spool, at rest with its lamps on. */
export const resumesAtS = (aidAtS: number) =>
	aidAtS + INCIDENT_REPAIR_S + JUMP_CHARGE_S;

const DAY_S = 86_400;

/** When a freighter lost on its cruise and helped at `aidAtS` reaches its destination. */
export const resumedArrivalS = (
	seed: number,
	row: StoppedVoyage,
	aidAtS: number,
): number => arrivalFromRestS(seed, row, resumesAtS(aidAtS));

/** When a freighter that cruises off from rest at `startAtS` reaches its destination. */
export function arrivalFromRestS(
	seed: number,
	row: StoppedVoyage,
	startAtS: number,
): number {
	const { arrivalStartedAtS } = resumedFlight(
		seed,
		row,
		startAtS,
	)(startAtS + DAY_S);
	// Stryker disable next-line ConditionalExpression: no measured flight takes a day
	if (arrivalStartedAtS === undefined)
		// Stryker disable next-line CallExpression: no measured flight takes a day
		throw new UnfinishedVisitError(row.binding.key);
	return arrivalStartedAtS;
}
