import { carrierActor, resumedArrivalS } from "./incident-resume";
import { HULL_SPECS } from "./hull";
import type { CarrierKey } from "./carrier-key";
import { deliveryDueS } from "./incident-time";
import { findShipment } from "./missing-shipment-rows";
import type { MissingShipmentRow } from "./missing-shipment-state";
import { missingShipmentWreck } from "./missing-shipment-wreck";
import type { ScoopGear } from "./raider-wreck";
import type { System } from "./sim";
import { nextTrafficDepartureAtS } from "./station-traffic";
import { length, sub, type Vec3 } from "./vec3";
import type { TransitionEvent, WorldState } from "./world-state";

/** `nobody` means that no disabled freighter is here to help. */
export type AidAnswer = "accepted" | "under-way" | "out-of-reach" | "nobody";

interface Helper {
	readonly pos: Vec3;
	readonly vel: Vec3;
}

function inScoopRange(
	hull: { pos: Vec3; vel: Vec3 },
	ship: Helper,
	gear: ScoopGear,
): boolean {
	const { beamKm, heightKm, lengthKm } = HULL_SPECS.freighter.env;
	const radiusKm = Math.hypot(beamKm, heightKm, lengthKm) / 2;
	return (
		gear.scoopRadiusKm > 0 &&
		length(sub(hull.pos, ship.pos)) - radiusKm <= gear.scoopRadiusKm &&
		length(sub(hull.vel, ship.vel)) <= gear.scoopSpeedKms
	);
}

/** The freighter lying disabled here, once the pilot has found it, and its row. */
export function disabledFreighter(
	world: WorldState,
	system: System,
	at: number,
): {
	hull: NonNullable<ReturnType<typeof missingShipmentWreck>>;
	row: MissingShipmentRow;
} | null {
	const hull = missingShipmentWreck(world, system, at);
	if (!hull?.identified) return null;
	const { galaxy } = system.record;
	const row = findShipment(world.galaxies[galaxy], hull.incidentId)!;
	return row.cause === "failure" ? { hull, row } : null;
}

/** What the disabled freighter here says to an offer of help now. */
export function aidAnswer(
	world: WorldState,
	system: System,
	ship: Helper,
	gear: ScoopGear,
	at: number,
): AidAnswer {
	const found = disabledFreighter(world, system, at);
	if (!found) return "nobody";
	if (found.row.timeline!.aidAtS !== undefined) return "under-way";
	return inScoopRange(found.hull.pose, ship, gear)
		? "accepted"
		: "out-of-reach";
}

/** What accepted help writes: the incident's row, and its carrier's repair. */
export interface AidPlan {
	readonly row: MissingShipmentRow;
	readonly key: CarrierKey;
	readonly repair: TransitionEvent;
}

/**
 * What help to the disabled freighter here changes, or null when it is not
 * accepted. The repair replaces the ride home: the ship arrives late, and flies
 * its route again from the first departure after it could be home.
 */
export function planIncidentAid(
	world: WorldState,
	system: System,
	ship: Helper,
	gear: ScoopGear,
	at: number,
): { answer: AidAnswer; plan: AidPlan | null } {
	const answer = aidAnswer(world, system, ship, gear, at);
	if (answer !== "accepted") return { answer, plan: null };
	const found = disabledFreighter(world, system, at)!.row;
	const row = {
		...found,
		timeline: {
			intervention: "aid" as const,
			aidAtS: at,
			...(found.binding.enRoute
				? { arrivesAtS: resumedArrivalS(world.seed, found, at) }
				: {}),
		},
	};
	const { key, arrivalAtS, completedAtS } = row.binding;
	const repair: TransitionEvent = {
		kind: "recovery-change",
		occurredAt: at,
		cause: {
			causeKind: "distress-aid",
			actorId: "player",
			playerRole: "assisted",
		},
		completesAt: nextTrafficDepartureAtS(
			carrierActor(world.seed, row.binding).schedule,
			deliveryDueS(row)! + completedAtS - arrivalAtS,
		),
	};
	return { answer, plan: { row, key, repair } };
}
