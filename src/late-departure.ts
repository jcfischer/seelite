import { DOMAIN } from "./domains";
import type { SystemRecord } from "./galaxy";
import { INCIDENT_ATTACK_S } from "./incident-attack";
import { drawIncidentCause, voyageDraw } from "./incident-cause";
import {
	clearForLoss,
	type MissingShipment,
	type MissingShipmentInput,
	poseMatchesBinding,
	replayMissingShipment,
	selectMissingShipment,
} from "./missing-shipment";
import type { TrafficActor } from "./station-traffic";
import { generateContents, placeBodies } from "./system";
import type { Vec3 } from "./vec3";

/** The share of pirate attacks already over when the pilot arrives whose
 *  freighter left late instead, so that its attack still runs.
 *  https://github.com/jcfischer/seelite/issues/1719 */
export const LATE_SHARE = 2 / 3;

/** The least time an attack on a late freighter has left when the pilot arrives. */
export const LEAST_LEFT_S = 60;

type Voyage = Omit<MissingShipment, "lossPos">;

type LegTimes = Pick<
	Voyage,
	"scheduledDepartureAtS" | "departureAtS" | "arrivalAtS" | "completedAtS"
>;

/** The same leg flown `lateS` later. */
export const delayedLeg = <L extends LegTimes>(leg: L, lateS: number): L => ({
	...leg,
	scheduledDepartureAtS: leg.scheduledDepartureAtS + lateS,
	departureAtS: leg.departureAtS + lateS,
	arrivalAtS: leg.arrivalAtS + lateS,
	completedAtS: leg.completedAtS + lateS,
});

/** Where a late voyage is stopped, or null when it may not be lost there. */
export function lateLossPos(
	record: SystemRecord,
	actor: TrafficActor,
	late: Voyage,
): Vec3 | null {
	const pose = replayMissingShipment(record, actor, late, late.lossAtS);
	const bodies = placeBodies(generateContents(record), late.lossAtS);
	return poseMatchesBinding(pose, late) && clearForLoss(pose.pos, bodies)
		? pose.pos
		: null;
}

/** The age a late freighter's attack has when the pilot arrives. */
export const lateAttackAgeS = (seed: number, voyage: Voyage): number =>
	voyageDraw(seed, voyage, DOMAIN.SHIPMENT_LATE_AGE) *
	(INCIDENT_ATTACK_S - LEAST_LEFT_S);

/** Whether an attack that lasted from `lossAtS` is over at `now`. */
export const attackOver = (lossAtS: number, now: number): boolean =>
	lossAtS + INCIDENT_ATTACK_S <= now;

/** Whether the pilot last saw this freighter at or after its planned departure. */
export const seenSincePlanned = (
	{ scheduledDepartureAtS, lateS = 0 }: MissingShipment,
	seenAtS: number,
): boolean => seenAtS >= scheduledDepartureAtS - lateS;

function leftLate(
	{
		record,
		roster,
		bindingAtS: now = Number.NEGATIVE_INFINITY,
		late,
	}: MissingShipmentInput,
	found: MissingShipment,
): MissingShipment | null {
	if (!late || !attackOver(found.lossAtS, now)) return null;
	const { actor, notBeforeAtS = Number.NEGATIVE_INFINITY } = roster.find(
		(entry) => entry.actor.key === found.key,
	)!;
	const { seed, leftAtS = Number.NEGATIVE_INFINITY } = late;
	if (
		seenSincePlanned(found, Math.max(notBeforeAtS, leftAtS)) ||
		// Stryker disable next-line EqualityOperator: a draw of exactly the share is one value among all a draw can take
		voyageDraw(seed, found, DOMAIN.SHIPMENT_LATE) >= LATE_SHARE ||
		drawIncidentCause(seed, found, record.government) !== "piracy"
	)
		return null;
	const lateS = now - lateAttackAgeS(seed, found) - found.lossAtS;
	const lossAtS = found.lossAtS + lateS;
	const voyage = { ...delayedLeg(found, lateS), lossAtS, lateS };
	const lossPos = lateLossPos(record, actor, voyage);
	return lossPos && { ...voyage, lossPos };
}

/** The incident a pilot meets on arrival: the one the schedule holds, or the
 *  same voyage after a late departure. */
export function chooseShipment(
	input: MissingShipmentInput,
): MissingShipment | null {
	const found = selectMissingShipment(input);
	return found && (leftLate(input, found) ?? found);
}
