import type { CarrierKey } from "./carrier-key";
import { carrierActor } from "./incident-resume";
import {
	type AttackScene,
	clockDueS,
	endurance,
	INCIDENT_ATTACK_S,
	rested,
	wornTo,
} from "./incident-attack";
import { attackedPose } from "./incident-attack-pose";
import { towDueS } from "./incident-time";
import { missingShipmentWreck } from "./missing-shipment-wreck";
import { openShipmentIn, withShipment } from "./missing-shipment-rows";
import type { MissingShipmentRow } from "./missing-shipment-state";
import { RAIDER_HULL_ID } from "./raider-slots";
import { wreckFramePose } from "./derelict";
import { fullCondition, type ShipCondition } from "./ship-condition";
import type { System } from "./sim";
import {
	nextTrafficDepartureAtS,
	TRAFFIC_DEMATERIALIZE_KM,
	TRAFFIC_MATERIALIZE_KM,
} from "./station-traffic";
import { add, length, normalizeOr, scale, sub, type Vec3 } from "./vec3";
import { rejoinTraffic, type WorldState } from "./world-state";

/** How far from its victim a raider is when local flight first shows them. */
export const ATTACK_STANDOFF_KM = 4;

/** What the pilot's ship can say about an incident nearby. */
export interface PilotNear {
	system: System;
	shipPos: Vec3;
	now: number;
	free: boolean;
	scene: AttackScene | null;
	raiderWhole?: (key: CarrierKey) => ShipCondition;
}

const heldRow = (row: MissingShipmentRow) =>
	row.phase === "attacked" ||
	(row.phase === "lost" &&
		row.cause === "failure" &&
		row.timeline?.aidAtS === undefined);

function sceneAt(
	seed: number,
	{ system, now, raiderWhole }: PilotNear,
	row: MissingShipmentRow,
	leftS: number,
): AttackScene {
	const before = row.attack!.scene;
	if (before) {
		const { freighter, raider } = before;
		const { provoked: _over, ...scene } = before;
		const share = leftS / row.clock!.leftS;
		return {
			...scene,
			paceS: leftS,
			freighter: {
				...freighter,
				condition: wornTo(
					freighter.condition,
					endurance(freighter.condition) * share,
				),
			},
			raider: {
				...raider,
				condition: rested(raider.condition, now - row.clock!.sinceS),
			},
		};
	}
	const { bodyId, offset, nose, up } = attackedPose(seed, system, row, now);
	const whole = fullCondition("freighter");
	const vel = { x: 0, y: 0, z: 0 };
	const astern = normalizeOr(add(scale(nose, -1), scale(up, 0.5)), nose);
	return {
		bodyId,
		paceS: leftS,
		freighter: {
			offset,
			vel,
			nose,
			up,
			condition: wornTo(whole, (endurance(whole) * leftS) / INCIDENT_ATTACK_S),
		},
		raider: {
			offset: add(offset, scale(astern, ATTACK_STANDOFF_KM)),
			vel,
			nose: scale(astern, -1),
			up,
			condition:
				raiderWhole?.(row.attack!.slot!) ?? fullCondition(RAIDER_HULL_ID),
		},
	};
}

function take(
	world: WorldState,
	row: MissingShipmentRow,
	pilot: PilotNear,
): WorldState {
	const { now } = pilot;
	const attacked = row.phase === "attacked";
	const dueAtS = attacked ? clockDueS(row.clock!) : towDueS(row);
	const leftS = dueAtS - now;
	const { galaxy, key } = row.binding;
	const held = withShipment(world, galaxy, {
		...row,
		clock: { sinceS: now, leftS, local: true },
		...(attacked
			? {
					attack: {
						...row.attack,
						scene: sceneAt(world.seed, pilot, row, leftS),
					},
				}
			: {}),
	});
	return attacked ? held : rejoinTraffic(held, galaxy, key, now);
}

function release(
	world: WorldState,
	row: MissingShipmentRow,
	now: number,
): WorldState {
	const { galaxy, key } = row.binding;
	const { leftS } = row.clock!;
	const running = withShipment(world, galaxy, {
		...row,
		clock: { sinceS: now, leftS },
	});
	if (row.phase === "attacked") return running;
	const { schedule } = carrierActor(world.seed, row.binding);
	const departsAtS = nextTrafficDepartureAtS(schedule, now + leftS);
	return rejoinTraffic(running, galaxy, key, now, departsAtS);
}

const placeOf = (system: System, scene: AttackScene, at: number): Vec3 =>
	add(wreckFramePose(system, scene.bodyId, at).pos, scene.freighter.offset);

function withScene(
	world: WorldState,
	row: MissingShipmentRow,
	scene: AttackScene | null,
): { world: WorldState; row: MissingShipmentRow } {
	if (!scene || row.phase !== "attacked") return { world, row };
	const seen = { ...row, attack: { ...row.attack, scene } };
	return { world: withShipment(world, row.binding.galaxy, seen), row: seen };
}

function releaseElsewhere(
	world: WorldState,
	now: number,
	here: MissingShipmentRow | undefined,
): WorldState {
	let next = world;
	for (const env of world.galaxies)
		for (const row of env.missingShipments)
			if (row !== here && row.clock?.local && heldRow(row))
				next = release(next, row, now);
	return next;
}

/** The pilot leaves for good: a jump, or a berth. */
export function leaveIncident(world: WorldState, pilot: PilotNear): WorldState {
	const { galaxy, index } = pilot.system.record;
	const row = openShipmentIn(world.galaxies[galaxy], index);
	const seen =
		row?.clock?.local && row.phase === "attacked"
			? withScene(world, row, pilot.scene).world
			: world;
	return releaseElsewhere(seen, pilot.now, undefined);
}

/**
 * One owner at a time for an unsettled incident. Local flight takes it when the
 * pilot comes near and its clock then stands still; the timeline takes it back,
 * with the time that was left, once they are far away or gone. `world` must
 * already be settled at `now`. Returns `world` itself when nothing changes.
 */
export function handOverIncident(
	world: WorldState,
	pilot: PilotNear,
): WorldState {
	const { system, shipPos, now, free, scene } = pilot;
	const { galaxy, index } = system.record;
	const row = openShipmentIn(world.galaxies[galaxy], index);
	const next = releaseElsewhere(world, now, row);
	if (!row || !heldRow(row)) return next;
	const attacked = row.phase === "attacked";
	if (row.clock?.local) {
		const last = scene ?? row.attack?.scene;
		const pos =
			attacked && last
				? placeOf(system, last, now)
				: missingShipmentWreck(next, system, now)!.pose.pos;
		const stays =
			length(sub(pos, shipPos)) <= TRAFFIC_DEMATERIALIZE_KM &&
			(!attacked || scene !== null || free);
		if (stays) return next;
		const seen = withScene(next, row, scene);
		return release(seen.world, seen.row, now);
	}
	const { pos } = missingShipmentWreck(next, system, now)!.pose;
	return length(sub(pos, shipPos)) <= TRAFFIC_MATERIALIZE_KM &&
		(!attacked || free)
		? take(next, row, pilot)
		: next;
}

/** `world` with local flight's own state of an attack, for a save. */
export function withLiveScene(world: WorldState, pilot: PilotNear): WorldState {
	const { galaxy, index } = pilot.system.record;
	const row = openShipmentIn(world.galaxies[galaxy], index);
	return row?.clock?.local ? withScene(world, row, pilot.scene).world : world;
}
