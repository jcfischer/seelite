import type { CarrierKey } from "./carrier-key";
import type { MissingShipmentRow } from "./missing-shipment-state";
import {
	fullCondition,
	stepCondition,
	type ShipCondition,
} from "./ship-condition";
import type { SystemContents } from "./system";
import type { Vec3 } from "./vec3";

/** How long an attack on a freighter lasts when nobody interferes.
 *  https://github.com/jcfischer/seelite/issues/1447 */
export const INCIDENT_ATTACK_S = 5 * 60;

/** The time an unsettled incident has left. It runs from `sinceS`, and stands
 *  still while local flight owns the ship. */
export interface IncidentClock {
	sinceS: number;
	leftS: number;
	local?: true;
}

/** A ship of the attack against the body it is near. */
export interface HullScene {
	offset: Vec3;
	vel: Vec3;
	nose: Vec3;
	up: Vec3;
	condition: ShipCondition;
}

/** What local flight last knew of both ships. */
export interface AttackScene {
	bodyId: string;
	freighter: HullScene;
	raider: HullScene;
	paceS: number;
	provoked?: true;
	struck?: true;
}

/** Whether the pilot has hit the raider of this attack. A raider that fights
 *  the pilot was hit by them. */
export const pilotStruck = ({ struck, provoked }: AttackScene): boolean =>
	struck === true || provoked === true;

/** An attack that takes time. Empty until it begins. */
export interface ShipmentAttack {
	slot?: CarrierKey;
	instance?: number;
	scene?: AttackScene;
	endedAtS?: number;
	arrivesAtS?: number;
	byPilot?: true;
	called?: true;
	trap?: true;
}

/** Whether the pilot has attacked this freighter: by sustained fire, with a
 *  missile, or by destroying it. */
export const attackedByPilot = ({
	attack,
	assaultedByPilot,
}: Pick<MissingShipmentRow, "attack" | "assaultedByPilot">): boolean =>
	assaultedByPilot === true || attack?.byPilot === true;

/** When this clock runs out: never while it stands still. */
export const clockDueS = ({ sinceS, leftS, local }: IncidentClock): number =>
	local ? Number.POSITIVE_INFINITY : sinceS + leftS;

/** When the freighter was destroyed, or stopped by a failure. */
export const lostAtS = ({
	attack,
	binding,
}: Pick<MissingShipmentRow, "attack" | "binding">): number =>
	attack?.endedAtS ?? binding.lossAtS;

/** When this freighter stopped flying its route: a pilot can destroy it before
 *  its attackers would have reached it. */
export const stoppedAtS = ({
	attack,
	binding,
}: Pick<MissingShipmentRow, "attack" | "binding">): number =>
	Math.min(binding.lossAtS, attack?.endedAtS ?? binding.lossAtS);

/** When this freighter is lost if no pilot comes near. */
export const latestLossAtS = ({
	attack,
	binding,
}: Pick<MissingShipmentRow, "attack" | "binding">): number =>
	binding.lossAtS + (attack ? INCIDENT_ATTACK_S : 0);

/** The least damage that destroys this ship: its weaker shield, then its hull. */
export const endurance = ({ fore, aft, hull }: ShipCondition): number =>
	Math.min(fore, aft) + hull;

/** `condition` worn down until its endurance is `points`. */
export function wornTo(condition: ShipCondition, points: number) {
	const hull = Math.min(condition.hull, points);
	const wear = Math.max(0, endurance(condition) - Math.max(points, hull));
	const worn = (shield: number) => Math.max(0, shield - wear);
	return {
		...condition,
		hull,
		fore: worn(condition.fore),
		aft: worn(condition.aft),
	};
}

/** A ship that nobody has fired on for `forS`, by the law every ship recharges by. */
export function rested(condition: ShipCondition, forS: number): ShipCondition {
	let next = condition;
	// Stryker disable next-line EqualityOperator: a step of no time changes nothing
	for (let left = forS; left > 0; left--)
		next = stepCondition(next, Math.min(1, left), false).condition;
	return next;
}

const finite = (v: unknown): v is number => Number.isFinite(v);
/** Whether `raw` holds every wanted field, and beyond them only optional ones. */
export const hasKeys = (
	raw: unknown,
	wanted: string[],
	optional?: string[],
) => {
	if (!raw) return false;
	const keys = Object.keys(raw);
	return (
		wanted.every((k) => keys.includes(k)) &&
		keys.every((k) => wanted.includes(k) || optional?.includes(k))
	);
};
const isVec = (raw: unknown) =>
	hasKeys(raw, ["x", "y", "z"]) && Object.values(raw as Vec3).every(finite);

function isCondition(raw: unknown): boolean {
	if (!hasKeys(raw, Object.keys(fullCondition("freighter")))) return false;
	const { heatLocked, ...figures } = raw as ShipCondition;
	const { fore, aft, shieldMax, hull, hullMax } = figures;
	return (
		typeof heatLocked === "boolean" &&
		Object.values(figures).every((v) => finite(v) && v >= 0) &&
		fore <= shieldMax &&
		aft <= shieldMax &&
		hull > 0 &&
		hull <= hullMax
	);
}

const isHullScene = (raw: unknown) => {
	if (!hasKeys(raw, ["offset", "vel", "nose", "up", "condition"])) return false;
	const { condition, ...vectors } = raw as HullScene;
	return Object.values(vectors).every(isVec) && isCondition(condition);
};

export const bodyIds = ({
	star,
	planets,
	stations,
}: SystemContents): string[] => [
	star.id,
	...planets.flatMap(({ id, moons }) => [id, ...moons.map((m) => m.id)]),
	...stations.map(({ id }) => id),
];

/** Whether a saved scene holds two whole ships beside one of `bodies`. */
export function isAttackScene(
	raw: unknown,
	bodies: readonly string[],
): raw is AttackScene {
	if (
		!hasKeys(
			raw,
			["bodyId", "freighter", "raider", "paceS"],
			["provoked", "struck"],
		)
	)
		return false;
	const { bodyId, freighter, raider, paceS, provoked, struck } =
		raw as AttackScene;
	return (
		bodies.includes(bodyId) &&
		isHullScene(freighter) &&
		isHullScene(raider) &&
		finite(paceS) &&
		paceS >= 0 &&
		paceS <= INCIDENT_ATTACK_S &&
		(provoked === undefined || provoked === true) &&
		(struck === undefined || struck === true)
	);
}

/** Whether a saved clock can have been running at `now` since `fromS`. */
export const isClock = (
	raw: unknown,
	fromS: number,
	longestS: number,
	now: number,
): raw is IncidentClock => {
	if (!hasKeys(raw, ["sinceS", "leftS"], ["local"])) return false;
	const { sinceS, leftS, local } = raw as IncidentClock;
	return (
		finite(sinceS) &&
		sinceS >= fromS &&
		sinceS <= now &&
		finite(leftS) &&
		leftS > 0 &&
		leftS <= longestS &&
		(local === undefined || local === true)
	);
};
