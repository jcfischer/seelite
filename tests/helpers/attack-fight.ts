import {
	asOpponent,
	attackOrders,
	type OpenedAttack,
	paceAttack,
} from "../../src/attack-site";
import type { DuelPilot } from "../../src/duel";
import { type Encounter, stepEncounter } from "../../src/encounter";
import { applyDamage, isAlive } from "../../src/ship-condition";
import { steadyFrame } from "../../src/sim";
import { stepEngagement } from "../../src/traffic-engagement";
import { v3 } from "../../src/vec3";

export const FIGHT_DT = 1 / 20;
export const NO_SHOT = { fired: false, damage: 0 };

export const farPilot = (pos = v3(1e9, 0, 0)): DuelPilot => ({
	ship: { pos, vel: v3() },
	nose: v3(0, 0, -1),
	aimOrigin: pos,
	aimNose: v3(0, 0, -1),
	hull: 100,
	frame: steadyFrame(v3()),
	solids: [],
});

/** The attack flown on by itself, through the shipped steps, until its freighter
 *  is destroyed or `forS` has passed. */
export function fight(
	from: OpenedAttack & { encounter: Encounter },
	forS: number,
	paced = true,
) {
	let { site, victim } = from;
	let encounter: Encounter = from.encounter;
	const pilot = farPilot();
	let flownS = 0;
	let hits = 0;
	while (flownS < forS && isAlive(victim.condition) && encounter.raider) {
		site = paceAttack(site, victim.condition, FIGHT_DT);
		const step = stepEncounter(encounter, {
			gameTime: flownS,
			dt: FIGHT_DT,
			inCruise: true,
			pilot: asOpponent(pilot, victim),
			shot: NO_SHOT,
			orders: paced ? attackOrders(site, victim, encounter.raider) : {},
		});
		encounter = step.encounter;
		if (step.raiderHit) {
			hits++;
			victim = {
				...victim,
				condition: applyDamage(
					victim.condition,
					step.raiderHit.amount,
					step.raiderHit.side,
				),
			};
		}
		if (encounter.raider)
			victim = stepEngagement(
				victim,
				asOpponent(pilot, encounter.raider),
				NO_SHOT,
				FIGHT_DT,
			).engagement;
		flownS += FIGHT_DT;
	}
	return { site, victim, encounter, flownS, hits };
}
