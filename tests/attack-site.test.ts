import { describe, expect, test } from "bun:test";
import {
	attackScene,
	openAttack,
	ownedAttack,
	paceAttack,
} from "../src/attack-site";
import { attackEncounter, stepEncounter, turnOnPilot } from "../src/encounter";
import type { CarrierKey } from "../src/carrier-key";
import {
	type AttackScene,
	endurance,
	INCIDENT_ATTACK_S,
	wornTo,
} from "../src/incident-attack";
import { npcLoadout } from "../src/npc-loadout";
import { missingShipmentWreck } from "../src/missing-shipment-wreck";
import { RAIDER_HULL_ID } from "../src/raider-slots";
import { isAlive } from "../src/ship-condition";
import { makeSystem } from "../src/sim";
import { TRAFFIC_MATERIALIZE_KM } from "../src/station-traffic";
import { add, length, scale, sub, v3 } from "../src/vec3";
import { advanceTo, type WorldState } from "../src/world-state";
import { FIGHT_DT, farPilot, fight, NO_SHOT } from "./helpers/attack-fight";
import { idleIncident } from "./helpers/idle-incident";
import { laterCase } from "./helpers/later-case";

/** https://github.com/jcfischer/seelite/issues/1447 */
const { armed, binding, record, rowOf } = laterCase(2);
const incident = idleIncident();

function takenAt(at: number): WorldState {
	const world = advanceTo(armed, at);
	const system = makeSystem(record, at);
	const seen = incident.advance({
		world,
		now: at,
		record,
		shipPos: add(freighterPos(world, at), v3(TRAFFIC_MATERIALIZE_KM - 1, 0, 0)),
		engaged: new Set(),
		displayed: new Set(),
		actors: [],
		near: { system, free: true, scene: null },
	});
	return seen!;
}

const loadout = npcLoadout(RAIDER_HULL_ID, 7);

function freighterPos(world: WorldState, at: number) {
	return missingShipmentWreck(world, makeSystem(record, at), at)!.pose.pos;
}

function open(world: WorldState, at: number) {
	const opened = openAttack(
		world,
		makeSystem(record, at),
		{ victim: 11, raider: 12 },
		{ raider: loadout },
		at,
	)!;
	const encounter = attackEncounter(
		record,
		opened.site.raider,
		opened.raider,
		loadout,
		at,
	);
	return { ...opened, encounter };
}

function sameScene(got: AttackScene, want: AttackScene) {
	for (const ship of ["freighter", "raider"] as const) {
		for (const part of ["offset", "vel", "nose", "up"] as const)
			expect(length(sub(got[ship][part], want[ship][part]))).toBeLessThan(1e-6);
		expect(got[ship].condition).toEqual(want[ship].condition);
	}
	expect(got.paceS).toBe(want.paceS);
}

describe("an attack flown locally", () => {
	const at = binding.lossAtS + 60;
	const world = takenAt(at);

	test("is the row's own freighter and raider", () => {
		const { site, victim, raider } = open(world, at);
		const row = rowOf(world);
		expect(site).toMatchObject({
			key: binding.key,
			raider: row.attack!.slot,
			paceS: INCIDENT_ATTACK_S - 60,
			provoked: false,
		});
		expect(victim.voyageOrdinal).toBe(binding.voyage);
		expect(
			length(
				sub(victim.flight.ship.pos, freighterPos(advanceTo(armed, at), at)),
			),
		).toBeLessThan(1e-6);
		const system = makeSystem(record, at);
		const scene = attackScene(system, site, victim, raider, at);
		sameScene(scene, row.attack!.scene!);
	});

	test("leaves and comes back in the same pose, speed and state", () => {
		const { encounter, site, victim } = fight(open(world, at), 100);
		const then = at + 100;
		const system = makeSystem(record, then);
		const live = attackScene(system, site, victim, encounter.raider!, then);
		const pos = add(freighterPos(advanceTo(armed, at), at), v3(1e6, 0, 0));
		const facts = (km: number, seen: AttackScene | null, w: WorldState) => ({
			world: w,
			now: then,
			record,
			shipPos: add(victim.flight.ship.pos, v3(km, 0, 0)),
			engaged: new Set<CarrierKey>(),
			displayed: new Set<CarrierKey>(),
			actors: [],
			near: { system, free: true, scene: seen },
		});
		const left = incident.advance(facts(length(pos), live, world))!;
		expect(rowOf(left).attack!.scene).toEqual(live);
		const back = incident.advance(facts(1, null, left))!;
		const again = open(back, then);
		const scene = attackScene(
			system,
			again.site,
			again.victim,
			again.raider,
			then,
		);
		sameScene(scene, { ...live, paceS: scene.paceS });
	});

	test("nobody else has one", () => {
		const system = makeSystem(record, at);
		expect(ownedAttack(advanceTo(armed, at), system)).toBeNull();
		expect(
			openAttack(
				armed,
				system,
				{ victim: 1, raider: 2 },
				{ raider: loadout },
				at,
			),
		).toBeNull();
	});

	test("lasts about as long as the attack had left", () => {
		const end = fight(open(world, at), INCIDENT_ATTACK_S * 2);
		expect(isAlive(end.victim.condition)).toBe(false);
		expect(end.hits).toBeGreaterThan(0);
		const left = INCIDENT_ATTACK_S - 60;
		expect(end.flownS).toBeGreaterThan(left * 0.75);
		expect(end.flownS).toBeLessThan(left * 1.25);
	});

	test("saved in the middle, it goes on with the same wear", () => {
		const half = fight(open(world, at), 100);
		const system = makeSystem(record, at + 100);
		const scene = attackScene(
			system,
			half.site,
			half.victim,
			half.encounter.raider!,
			at + 100,
		);
		const row = rowOf(world);
		const saved = {
			...world,
			galaxies: world.galaxies.map((env, i) =>
				i
					? env
					: {
							...env,
							missingShipments: [{ ...row, attack: { ...row.attack, scene } }],
						},
			),
		};
		const again = open(saved, at + 100);
		expect(again.victim.condition).toEqual(half.victim.condition);
		expect(again.site.paceS).toBeCloseTo(INCIDENT_ATTACK_S - 160, 0);
		const end = fight(again, INCIDENT_ATTACK_S);
		expect(end.flownS).toBeGreaterThan((INCIDENT_ATTACK_S - 160) * 0.7);
	});

	test("the raider fires in passes, and freely once its time is up", () => {
		const { site, victim } = open(world, at);
		const whole = endurance(victim.condition);
		expect(paceAttack(site, victim.condition, FIGHT_DT).firing).toBe(false);
		const later = paceAttack(site, victim.condition, site.paceS / 2);
		expect(later.firing).toBe(true);
		const worn = wornTo(victim.condition, whole / 4);
		expect(paceAttack(later, worn, FIGHT_DT).firing).toBe(false);
		const last = paceAttack(later, wornTo(victim.condition, 1), site.paceS);
		expect(last).toMatchObject({ firing: true, paceS: 0 });
	});

	test("a raider told to leave runs from the pilot and holds its fire", () => {
		const { encounter } = open(world, at);
		const { pos } = encounter.raider!.flight.ship;
		const pilot = farPilot(add(pos, scale(encounter.raider!.flight.nose, 3)));
		const step = stepEncounter(encounter, {
			gameTime: at,
			dt: FIGHT_DT,
			inCruise: false,
			pilot,
			shot: NO_SHOT,
			orders: { leave: true },
		});
		expect(step.raiderHit).toBeNull();
		expect(step.encounter.raider!.flight.phase).toBe("flee");
	});

	test("a raider on its way out comes back for a pilot who turns it", () => {
		const { encounter } = open(world, at);
		const { raider } = encounter;
		const { pos } = raider!.flight.ship;
		const pilot = farPilot(add(pos, scale(raider!.flight.nose, 3)));
		const frame = { gameTime: at, dt: FIGHT_DT, inCruise: false, pilot };
		const leaving = stepEncounter(encounter, {
			...frame,
			shot: NO_SHOT,
			orders: { leave: true },
		}).encounter;
		const turned = turnOnPilot(leaving);
		expect(turned).toMatchObject({ origin: "defender", phase: "duel" });
		const next = stepEncounter(turned, { ...frame, shot: NO_SHOT, orders: {} });
		expect(next.encounter.raider!.flight.phase).not.toBe("flee");
	});
});
