import { systemIndexOfKey } from "./carrier-key";
import { type AssaultAct, chargeExit } from "./charge-notice";
import type { DuelPilot, PlayerShot } from "./duel";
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
	ASSAULT_FIRE_S,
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
	| { by: "missile"; from: Vec3; damage: number; byPilot: boolean }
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
	| { kind: "offence"; offence: "struck" | "destroyed" }
	| { kind: "offence"; offence: "assault"; act: AssaultAct }
	| { kind: "transition"; event: TransitionEvent }
	| { kind: "wreck" }
	| { kind: "exit"; text: string };

const OTHER_MISSILE: Provenance = {
	causeKind: "missile",
	actorId: "unrecorded",
	playerRole: "none",
};

interface Landed {
	fight: Engagement;
	returnFire?: { amount: number; side: ShieldSide } | null;
	hails: boolean;
	assault: AssaultAct | null;
	cause: Provenance;
	offends: boolean;
	meant: boolean;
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
			assault: step.assaultCrossed ? "sustained fire" : null,
			cause: PLAYER_KILL,
			offends: true,
			meant:
				fight.landedFireS < ASSAULT_FIRE_S &&
				step.engagement.landedFireS >= ASSAULT_FIRE_S,
		};
	}
	if (hit.by === "missile") {
		const side = sideStruck(
			fight.flight.nose,
			sub(hit.from, fight.flight.ship.pos),
		);
		const { byPilot } = hit;
		const assaults = byPilot && !fight.assaultCharged;
		return {
			fight: {
				...(byPilot ? provoke(fight) : fight),
				struckOnce: fight.struckOnce || byPilot,
				assaultCharged: fight.assaultCharged || assaults,
				condition: hurt(fight.condition, [{ damage: hit.damage, side }]),
			},
			hails: byPilot && !fight.struckOnce,
			assault: assaults ? "missile hit" : null,
			cause: byPilot ? PLAYER_KILL : OTHER_MISSILE,
			offends: byPilot,
			meant: byPilot,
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
		assault: null,
		cause: impacts.length
			? impactCauseOf(impacts, PLAYER_SHIP_ID)
			: PLAYER_KILL,
		offends: false,
		meant: false,
		collision: { pilotDead: hit.pilotDead },
	};
}

/**
 * Land one hit on an engaged carrier: the fight after it, whether the ship was
 * lost, and what follows outside the fight, to be applied in the order given.
 * The victim hails first. An offence comes after the transitions of the same
 * act and is charged against the carrier's row as it stood before them. The
 * assault is latched on the fight, charged or lawful, so it comes once. `meant` is
 * the same act whatever the law makes of it: sustained fire, or a missile.
 */
export function hitCarrier(
	fight: Engagement,
	hit: CarrierHit,
	{ actor, condition: from, now }: StruckCarrier,
): {
	fight: Engagement;
	lost: boolean;
	meant: boolean;
	consequences: CarrierConsequence[];
} {
	const landed = land(fight, hit);
	const { collision, cause, offends, returnFire } = landed;
	const outcome = impactOutcome(fight.condition, landed.fight.condition, from);
	const lost = outcome === "kill";
	const consequences: CarrierConsequence[] = [];
	if (returnFire) consequences.push({ kind: "return-fire", ...returnFire });
	if (landed.hails) consequences.push({ kind: "hail" });
	if (landed.assault)
		consequences.push({
			kind: "offence",
			offence: "assault",
			act: landed.assault,
		});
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
		if (offends)
			consequences.push({
				kind: "offence",
				offence: lost ? "destroyed" : "struck",
			});
		else if (collision && lost)
			consequences.push({
				kind: "exit",
				text: `${actor.callsign} destroyed in a collision`,
			});
		else if (collision && !collision.pilotDead)
			consequences.push({
				kind: "exit",
				text: `${actor.callsign} disabled in a collision — running home`,
			});
	}
	return { fight: landed.fight, lost, meant: landed.meant, consequences };
}

export type CarrierOffence = Extract<CarrierConsequence, { kind: "offence" }>;

/** The exit line of an offence, charged or lawful. */
export function offenceExit(
	done: CarrierOffence,
	carrier: { callsign: string; name: string },
	charged: boolean,
): string {
	if (done.offence === "assault")
		return chargeExit({ name: carrier.name, act: done.act }, charged);
	if (done.offence === "struck")
		return `${carrier.callsign} disabled — running home${charged ? ", and that is an offence" : ""}`;
	return `${carrier.callsign} destroyed${charged ? " — an offence" : ""}`;
}
