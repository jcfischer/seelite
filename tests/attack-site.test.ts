import { describe, expect, test } from "bun:test";
import {
	asOpponent,
	attackScene,
	openAttack,
	ownedAttack,
	paceAttack,
} from "../src/attack-site";
import {
	attackEncounter,
	type Encounter,
	stepEncounter,
} from "../src/encounter";
import type { DuelPilot } from "../src/duel";
import { endurance, INCIDENT_ATTACK_S, wornTo } from "../src/incident-attack";
import { npcLoadout } from "../src/npc-loadout";
import { missingShipmentWreck } from "../src/missing-shipment-wreck";
import { RAIDER_HULL_ID } from "../src/raider-slots";
import { applyDamage, isAlive } from "../src/ship-condition";
import { makeSystem, steadyFrame } from "../src/sim";
import { TRAFFIC_MATERIALIZE_KM } from "../src/station-traffic";
import { stepEngagement } from "../src/traffic-engagement";
import { add, length, scale, sub, v3 } from "../src/vec3";
import { advanceTo, type WorldState } from "../src/world-state";
import { idleIncident } from "./helpers/idle-incident";
import { laterCase } from "./helpers/later-case";

/** https://github.com/jcfischer/seelite/issues/1447 */
const { armed, binding, record, rowOf } = laterCase(2);
const incident = idleIncident();
const DT = 1 / 20;
const NO_SHOT = { fired: false, damage: 0 };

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

const farPilot = (pos = v3(1e9, 0, 0)): DuelPilot => ({
	ship: { pos, vel: v3() },
	nose: v3(0, 0, -1),
	aimOrigin: pos,
	aimNose: v3(0, 0, -1),
	hull: 100,
	frame: steadyFrame(v3()),
	solids: [],
});

function fight(from: ReturnType<typeof open>, forS: number) {
	let { site, victim } = from;
	let encounter: Encounter = from.encounter;
	const pilot = farPilot();
	let flownS = 0;
	let hits = 0;
	while (flownS < forS && isAlive(victim.condition) && encounter.raider) {
		site = paceAttack(site, victim.condition, DT);
		const step = stepEncounter(encounter, {
			gameTime: flownS,
			dt: DT,
			inCruise: true,
			pilot: asOpponent(pilot, victim),
			shot: NO_SHOT,
			orders: { holdFire: !site.firing },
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
				DT,
			).engagement;
		flownS += DT;
	}
	return { site, victim, encounter, flownS, hits };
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
		const saved = row.attack!.scene!;
		expect(scene.freighter.condition).toEqual(saved.freighter.condition);
		expect(length(sub(scene.raider.offset, saved.raider.offset))).toBeLessThan(
			1e-6,
		);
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
		expect(paceAttack(site, victim.condition, DT).firing).toBe(false);
		const later = paceAttack(site, victim.condition, site.paceS / 2);
		expect(later.firing).toBe(true);
		const worn = wornTo(victim.condition, whole / 4);
		expect(paceAttack(later, worn, DT).firing).toBe(false);
		const last = paceAttack(later, wornTo(victim.condition, 1), site.paceS);
		expect(last).toMatchObject({ firing: true, paceS: 0 });
	});

	test("a raider told to leave runs from the pilot and holds its fire", () => {
		const { encounter } = open(world, at);
		const { pos } = encounter.raider!.flight.ship;
		const pilot = farPilot(add(pos, scale(encounter.raider!.flight.nose, 3)));
		const step = stepEncounter(encounter, {
			gameTime: at,
			dt: DT,
			inCruise: false,
			pilot,
			shot: NO_SHOT,
			orders: { leave: true },
		});
		expect(step.raiderHit).toBeNull();
		expect(step.encounter.raider!.flight.phase).toBe("flee");
	});
});
