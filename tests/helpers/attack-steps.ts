import type { LossFacts } from "../../src/freighter-incident";
import { generateGalaxy } from "../../src/galaxy";
import {
	type AttackScene,
	INCIDENT_ATTACK_S,
	wornTo,
} from "../../src/incident-attack";
import { attackedPos } from "../../src/incident-attack-place";
import {
	buildHaulerPlans,
	inboundCandidates,
} from "../../src/inter-system-traffic";
import { wreckContact } from "../../src/long-range-scanner";
import {
	missingShipmentReading,
	missingShipmentWreck,
} from "../../src/missing-shipment-wreck";
import { makeSystem } from "../../src/sim";
import {
	TRAFFIC_DEMATERIALIZE_KM,
	TRAFFIC_MATERIALIZE_KM,
} from "../../src/station-traffic";
import { generateContents } from "../../src/system";
import { type Vec3 } from "../../src/vec3";
import {
	effectiveCarrier,
	parseWorld,
	serializeWorld,
	type WorldState,
} from "../../src/world-state";
import { idleIncident } from "./idle-incident";
import { laterCase } from "./later-case";

/** https://github.com/jcfischer/seelite/issues/1447 */
export const SYSTEM = 2;
const attack = laterCase(SYSTEM);
export const failure = laterCase(18);
export const { binding, armed, rowOf, record } = attack;
export const onset = binding.lossAtS;
export const due = onset + INCIDENT_ATTACK_S;
export const galaxy = generateGalaxy(47, 0);
const contentsOf = (i: number) => generateContents(galaxy.systems[i]);
const rosterOf = (system: number) => [
	...buildHaulerPlans(galaxy, system, contentsOf).map((p) => p.actor),
	...inboundCandidates(galaxy, system, contentsOf).map((p) => p.actor),
];
export const rosters = { [SYSTEM]: rosterOf(SYSTEM), 18: rosterOf(18) };
export const FAR = { x: 1e12, y: 0, z: 0 };
export const reload = (world: WorldState) =>
	parseWorld(JSON.parse(JSON.stringify(serializeWorld(world))));
export const carrier = (world: WorldState, at = world.gameTime) =>
	effectiveCarrier(world.galaxies[0], binding.key, at, world);
export const beside = (pos: Vec3, km: number) => ({ ...pos, x: pos.x + km });

interface At {
	km?: number;
	shipPos?: Vec3;
	scene?: AttackScene | null;
	free?: boolean;
	system?: number;
	raider?: LossFacts["raider"];
}

export function facts(world: WorldState, now: number, at: At = {}): LossFacts {
	const index = at.system ?? SYSTEM;
	const system = makeSystem(galaxy.systems[index], now);
	const row = rowOf(world);
	const from = () => {
		const attack = at.scene ? { ...row.attack, scene: at.scene } : row.attack;
		if (at.scene || row.phase === "attacked")
			return attackedPos(47, { ...row, attack }, now);
		return missingShipmentWreck(world, system, now)!.pose.pos;
	};
	return {
		world,
		now,
		record: galaxy.systems[index],
		shipPos: at.shipPos ?? (at.km === undefined ? FAR : beside(from(), at.km)),
		engaged: new Set(),
		displayed: new Set(),
		actors: rosters[index as 2 | 18],
		raider: at.raider ?? null,
		near: { system, free: at.free ?? true, scene: at.scene ?? null },
	};
}
export const incident = idleIncident();
export const step = (world: WorldState, now: number, at?: At) =>
	incident.advance(facts(world, now, at)) ?? world;
export const begun = step(armed, onset);
export const near = { km: TRAFFIC_MATERIALIZE_KM - 1 };
export const away = { km: TRAFFIC_DEMATERIALIZE_KM + 1 };
export const hurt = (scene: AttackScene, points: number): AttackScene => ({
	...scene,
	freighter: {
		...scene.freighter,
		offset: beside(scene.freighter.offset, 40),
		vel: { x: 0, y: 2, z: 0 },
		condition: wornTo(scene.freighter.condition, points),
	},
});
export const sceneOf = (world: WorldState) => rowOf(world).attack!.scene!;
export const contactAt = (world: WorldState, system = SYSTEM) => {
	const at = world.gameTime;
	const reading = missingShipmentReading(
		missingShipmentWreck(world, makeSystem(galaxy.systems[system], at), at),
		FAR,
		[],
	);
	return reading ? wreckContact(reading) : null;
};
