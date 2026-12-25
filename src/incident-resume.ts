import { UnfinishedVisitError } from "./freighter-voyages";
import { generateGalaxy } from "./galaxy";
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
import { generateContents, placeBodies } from "./system";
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

/** The rest of a freighter's route once it is repaired, flown from rest where it stopped. */
export function resumedFlight(
	seed: number,
	{ binding: b, loss }: Pick<MissingShipmentRow, "binding" | "loss">,
	startAtS: number,
): (at: number) => SystemTrafficProjection {
	const record = generateGalaxy(seed, b.galaxy).systems[b.system];
	const actor = carrierActor(seed, b);
	const contents = generateContents(record);
	const { bodyId, offset } = anchorFor(
		placeBodies(contents, b.lossAtS),
		loss!.pos,
		contents.star.id,
	);
	const frame = placeBodies(contents, startAtS).find((p) => p.id === bodyId)!;
	const { nose, up, chargeAu } = replayMissingShipment(
		record,
		actor,
		b,
		b.lossAtS,
	);
	const from = {
		pos: add(frame.pos, offset),
		nose: nose!,
		up: up!,
		chargeAu,
		atS: startAtS,
	};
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
export function resumedArrivalS(
	seed: number,
	row: Pick<MissingShipmentRow, "binding" | "loss">,
	aidAtS: number,
): number {
	const startAtS = resumesAtS(aidAtS);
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
