import { systemIndexOfKey } from "./carrier-key";
import { chargeExit } from "./charge-notice";
import type { DuelPilot, PlayerShot } from "./duel";
import type { Offence } from "./legal";
import { PLAYER_KILL } from "./raider-wreck";
import { type FleetStep, PLAYER_SHIP_ID } from "./sim";
import {
	applyDamage,
	type ShieldSide,
	type ShipCondition,
	sideStruck,
} from "./ship-condition";
import type { TrafficActor } from "./station-traffic";
import {
	type Engagement,
	impactCauseOf,
	impactOutcome,
	provoke,
	stepEngagement,
	trafficImpactTransitions,
} from "./traffic-engagement";
import { sub, type Vec3 } from "./vec3";
import type {
	OperationalCondition,
	Provenance,
	TransitionEvent,
} from "./world-state";

/** What reached the carrier. A gun hit is one frame of the fight, landed or not. */
export type CarrierHit =
	| { by: "gun"; pilot: DuelPilot; shot: PlayerShot; dt: number }
	| { by: "missile"; from: Vec3; damage: number }
	| {
			by: "impact";
			step: Pick<FleetStep, "pos" | "vel" | "impacts">;
			pilotDead: boolean;
	  };

/** The struck ship as the world has it before the hit. */
export interface StruckCarrier {
	actor: Pick<TrafficActor, "key" | "callsign" | "homeStationId" | "schedule">;
	condition: OperationalCondition;
	now: number;
}

/** One thing the hit does outside the fight. */
export type CarrierConsequence =
	| { kind: "return-fire"; amount: number; side: ShieldSide }
	| { kind: "hail" }
	| { kind: "offence"; offence: Offence }
	| { kind: "transition"; event: TransitionEvent }
	| { kind: "wreck" }
	| { kind: "exit"; text: string };

interface Landed {
	fight: Engagement;
	returnFire?: { amount: number; side: ShieldSide } | null;
	hails: boolean;
	assaults: boolean;
	cause?: Provenance;
	collision?: { pilotDead: boolean };
}

const hurt = (
	condition: ShipCondition,
	hits: readonly { damage: number; side: ShieldSide }[],
): ShipCondition =>
	hits.reduce((c, { damage, side }) => applyDamage(c, damage, side), condition);

function land(fight: Engagement, hit: CarrierHit): Landed {
	if (hit.by === "gun") {
		const step = stepEngagement(fight, hit.pilot, hit.shot, hit.dt);
		return {
			fight: step.engagement,
			returnFire: step.returnFire,
			hails: step.firstHit,
			assaults: step.assaultCrossed,
		};
	}
	if (hit.by === "missile") {
		const side = sideStruck(
			fight.flight.nose,
			sub(hit.from, fight.flight.ship.pos),
		);
		return {
			fight: {
				...provoke(fight),
				struckOnce: true,
				condition: hurt(fight.condition, [{ damage: hit.damage, side }]),
			},
			hails: !fight.struckOnce,
			assaults: false,
		};
	}
	const { pos, vel, impacts } = hit.step;
	const rammed = impacts.some((i) => i.with === PLAYER_SHIP_ID);
	const flying = rammed ? provoke(fight) : fight;
	return {
		fight: {
			...flying,
			flight: { ...flying.flight, ship: { pos, vel } },
			condition: hurt(fight.condition, impacts),
		},
		hails: false,
		assaults: false,
		cause: impacts.length ? impactCauseOf(impacts, PLAYER_SHIP_ID) : undefined,
		collision: { pilotDead: hit.pilotDead },
	};
}

/**
 * Land one hit on an engaged carrier: the fight after it, whether the ship was
 * lost, and what follows outside the fight, to be applied in the order given.
 * The victim hails first. An offence comes after the transitions of the same
 * act and is charged against the carrier's row as it stood before them.
 */
export function hitCarrier(
	fight: Engagement,
	hit: CarrierHit,
	{ actor, condition: from, now }: StruckCarrier,
): { fight: Engagement; lost: boolean; consequences: CarrierConsequence[] } {
	const landed = land(fight, hit);
	const { collision, cause = PLAYER_KILL, returnFire } = landed;
	const outcome = impactOutcome(fight.condition, landed.fight.condition, from);
	const lost = outcome === "kill";
	const consequences: CarrierConsequence[] = [];
	if (returnFire) consequences.push({ kind: "return-fire", ...returnFire });
	if (landed.hails) consequences.push({ kind: "hail" });
	if (landed.assaults)
		consequences.push({ kind: "offence", offence: "assault" });
	for (const event of trafficImpactTransitions(
		systemIndexOfKey(actor.key),
		actor,
		outcome,
		from,
		now,
		cause,
	))
		consequences.push({ kind: "transition", event });
	if (lost) consequences.push({ kind: "wreck" });
	if (lost || outcome === "divert") {
		if (!collision)
			consequences.push({
				kind: "offence",
				offence: lost ? "destroyed" : "struck",
			});
		else if (lost)
			consequences.push({
				kind: "exit",
				text: `${actor.callsign} destroyed in a collision`,
			});
		else if (!collision.pilotDead)
			consequences.push({
				kind: "exit",
				text: `${actor.callsign} disabled in a collision — running home`,
			});
	}
	return { fight: landed.fight, lost, consequences };
}

/** The exit line of an offence, charged or lawful. */
export function offenceExit(
	offence: Offence,
	carrier: { callsign: string; name: string },
	charged: boolean,
): string {
	if (offence === "assault") return chargeExit(carrier, charged);
	if (offence === "struck")
		return `${carrier.callsign} disabled — running home${charged ? ", and that is an offence" : ""}`;
	return `${carrier.callsign} destroyed${charged ? " — an offence" : ""}`;
}
