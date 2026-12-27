import type { CarrierKey } from "./carrier-key";
import { type CombatEnemyState, GUN_RANGE_KM } from "./combat-enemy";
import { wreckFramePose } from "./derelict";
import {
	combatFit,
	type DuelPilot,
	type Raider,
	type RaiderOrders,
	raiderAtDrop,
} from "./duel";
import {
	type AttackScene,
	endurance,
	type HullScene,
	pilotStruck,
} from "./incident-attack";
import type { Loadout } from "./loadout";
import { openShipmentIn } from "./missing-shipment-rows";
import type { MissingShipmentRow } from "./missing-shipment-state";
import { RAIDER_HULL_ID } from "./raider-slots";
import { fullCondition, type ShipCondition } from "./ship-condition";
import type { Ship, System } from "./sim";
import { type Engagement, engage } from "./traffic-engagement";
import { add, length, sub } from "./vec3";
import type { WorldState } from "./world-state";

const PASS_SHARE = 0.08;

/** The attack that local flight owns: who is in it, and how it is paced. */
export interface AttackSite {
	readonly key: CarrierKey;
	readonly raider: CarrierKey;
	readonly bodyId: string;
	readonly paceS: number;
	readonly from: { readonly paceS: number; readonly points: number };
	readonly firing: boolean;
	readonly provoked: boolean;
	readonly struck: boolean;
}

export interface OpenedAttack {
	site: AttackSite;
	victim: Engagement;
	raider: Raider;
}

const flown = (
	system: System,
	bodyId: string,
	{ offset, vel }: HullScene,
	at: number,
) => {
	const frame = wreckFramePose(system, bodyId, at);
	return { pos: add(frame.pos, offset), vel: add(frame.vel, vel) };
};

/** The attack here that local flight owns, or null. */
export function ownedAttack(
	world: WorldState,
	system: System,
): MissingShipmentRow | null {
	const { galaxy, index } = system.record;
	const row = openShipmentIn(world.galaxies[galaxy], index);
	return row?.phase === "attacked" && row.clock!.local ? row : null;
}

const hunterOf = (
	ship: Ship,
	{ nose, up, condition }: HullScene,
	prey: Ship,
	seed: number,
	fit: Loadout,
): Raider => {
	const flight: CombatEnemyState = {
		...raiderAtDrop(ship.pos, prey, seed),
		ship,
		nose,
		up,
	};
	return { flight, condition, combat: combatFit(RAIDER_HULL_ID, fit) };
};

/** The raider of an owned trap, waiting where its false call came from. */
export function openTrap(
	system: System,
	row: MissingShipmentRow,
	seed: number,
	fit: Loadout,
	at: number,
): Raider {
	const { bodyId, freighter, raider } = row.attack!.scene!;
	const ship = flown(system, bodyId, raider, at);
	const bait = flown(system, bodyId, freighter, at);
	return hunterOf(ship, raider, bait, seed, fit);
}

/** Both ships of an owned attack, flying from exactly what its row holds. */
export function openAttack(
	world: WorldState,
	system: System,
	seeds: { victim: number; raider: number },
	fit: { raider: Loadout },
	at: number,
): OpenedAttack | null {
	const row = ownedAttack(world, system);
	if (!row) return null;
	const { slot, scene } = row.attack!;
	const { bodyId, freighter, raider, paceS, provoked } = scene!;
	const { key, voyage } = row.binding;
	const { pos, vel } = flown(system, bodyId, freighter, at);
	const { nose, up } = freighter;
	const victim = engage(
		{ key, hullId: "freighter", pos, vel, nose, up, voyageOrdinal: voyage },
		seeds.victim,
		{
			assaultAlreadyCharged: false,
			// Stryker disable next-line BooleanLiteral: a freighter is unarmed, so it runs whoever shot it
			byPilot: false,
		},
	);
	return {
		site: {
			key,
			raider: slot!,
			bodyId,
			paceS,
			from: { paceS, points: endurance(freighter.condition) },
			firing: false,
			provoked: provoked === true,
			struck: pilotStruck(scene!),
		},
		victim: { ...victim, condition: freighter.condition },
		raider: hunterOf(
			flown(system, bodyId, raider, at),
			raider,
			{ pos, vel },
			seeds.raider,
			fit.raider,
		),
	};
}

/** The raider wears its victim down over the time its attack has left: it fires
 *  while the freighter is in better shape than that, and holds fire below it. */
export function paceAttack(
	site: AttackSite,
	victim: ShipCondition,
	dt: number,
): AttackSite {
	const paceS = Math.max(0, site.paceS - dt);
	const line = (site.from.points * paceS) / site.from.paceS;
	const above = endurance(victim) - line;
	const pass = PASS_SHARE * endurance(fullCondition("freighter"));
	const firing = paceS === 0 || above > (site.firing ? 0 : pass);
	return { ...site, paceS, firing };
}

/** What the raider does about its victim this step. Once its time is up it
 *  breaks off from a freighter that its guns do not reach. */
export function attackOrders(
	{ paceS, firing }: AttackSite,
	victim: Pick<Engagement, "flight">,
	raider: Pick<Raider, "flight">,
): RaiderOrders {
	const gap = sub(victim.flight.ship.pos, raider.flight.ship.pos);
	// Stryker disable next-line EqualityOperator: the gap is never exactly the guns' range
	const outOfReach = length(gap) > GUN_RANGE_KM;
	return { holdFire: !firing, leave: paceS === 0 && outOfReach };
}

/** Both ships as they are now, against the body the attack is near. */
export function attackScene(
	system: System,
	site: AttackSite,
	victim: Pick<Engagement, "flight" | "condition">,
	raider: Pick<Raider, "flight" | "condition">,
	at: number,
): AttackScene {
	const frame = wreckFramePose(system, site.bodyId, at);
	const hull = ({
		flight: { ship, nose, up },
		condition,
	}: Pick<Raider, "flight" | "condition">): HullScene => ({
		offset: sub(ship.pos, frame.pos),
		vel: sub(ship.vel, frame.vel),
		nose,
		up,
		condition,
	});
	return {
		bodyId: site.bodyId,
		freighter: hull(victim),
		raider: hull(raider),
		paceS: site.paceS,
		...(site.provoked ? { provoked: true as const } : {}),
		...(site.struck ? { struck: true as const } : {}),
	};
}

/** The other ship of the attack as either of them flies against it. The pilot
 *  still aims and fires. */
export const asOpponent = (
	pilot: DuelPilot,
	{ flight, condition }: Pick<Raider, "flight" | "condition">,
): DuelPilot => ({
	...pilot,
	ship: flight.ship,
	nose: flight.nose,
	hull: condition.hull,
	shooter: pilot.ship.pos,
});
