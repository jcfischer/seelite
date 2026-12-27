import { describe, expect, test } from "bun:test";
import {
	attackOrders,
	attackScene,
	openAttack,
	openTrap,
	ownedAttack,
	paceAttack,
} from "../src/attack-site";
import { attackEncounter, stepEncounter, turnOnPilot } from "../src/encounter";
import type { CarrierKey } from "../src/carrier-key";
import {
	type AttackScene,
	endurance,
	INCIDENT_ATTACK_S,
	latestLossAtS,
	wornTo,
} from "../src/incident-attack";
import { npcLoadout } from "../src/npc-loadout";
import { missingShipmentWreck } from "../src/missing-shipment-wreck";
import { GUN_RANGE_KM } from "../src/combat-enemy";
import { withShipment } from "../src/missing-shipment-rows";
import { RAIDER_HULL_ID, raiderSlots } from "../src/raider-slots";
import { engage } from "../src/traffic-engagement";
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

	test("a trap's raider waits just where an attack's raider flies", () => {
		const system = makeSystem(record, at);
		expect(openTrap(system, rowOf(world), 12, loadout, at)).toEqual(
			open(world, at).raider,
		);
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
		expect(turned).toMatchObject({ origin: "provoked", phase: "duel" });
		const next = stepEncounter(turned, { ...frame, shot: NO_SHOT, orders: {} });
		expect(next.encounter.raider!.flight.phase).not.toBe("flee");
	});

	test("only the attack itself is flown, not a loss or an empty system", () => {
		const system = makeSystem(record, at);
		const none = {
			...world,
			galaxies: world.galaxies.map((env) => ({ ...env, missingShipments: [] })),
		};
		expect(ownedAttack(none, system)).toBeNull();
		const over = advanceTo(armed, latestLossAtS(rowOf(armed)));
		expect(rowOf(over).phase).toBe("lost");
		expect(ownedAttack(over, system)).toBeNull();
		expect(ownedAttack(world, system)).toBe(rowOf(world));
	});

	test("opens with no offence of the pilot's and keeps a raider provoked", () => {
		const { site, victim, raider, encounter } = open(world, at);
		expect(victim).toMatchObject({ assaultCharged: false, struckOnce: false });
		const fresh = engage(
			{
				key: binding.key,
				hullId: "freighter",
				...victim.flight.ship,
				nose: victim.flight.nose,
				up: victim.flight.up,
				voyageOrdinal: binding.voyage,
			},
			11,
			{ assaultAlreadyCharged: false, byPilot: false },
		);
		expect(victim).toEqual({ ...fresh, condition: victim.condition });
		expect(encounter).toMatchObject({
			origin: "attack",
			phase: "duel",
			bearing: "ahead",
			slot: { key: site.raider },
		});
		const system = makeSystem(record, at);
		expect(attackScene(system, site, victim, raider, at)).not.toHaveProperty(
			"provoked",
		);
		const scene = attackScene(
			system,
			{ ...site, provoked: true, struck: true },
			victim,
			raider,
			at,
		);
		expect(scene).toMatchObject({ provoked: true, struck: true });
		const angry = withShipment(world, 0, {
			...rowOf(world),
			attack: { ...rowOf(world).attack, scene },
		});
		expect(open(angry, at).site).toMatchObject({
			provoked: true,
			struck: true,
		});
	});

	test("any slot of the system can be the attacker", () => {
		const { raider } = open(world, at);
		for (const slot of raiderSlots(record.index, record.government))
			expect(
				attackEncounter(record, slot.key, raider, loadout, at),
			).toMatchObject({ slot: { key: slot.key } });
	});

	test("a freighter just as worn as it should be is not shot", () => {
		const { site, victim } = open(world, at);
		const paced = paceAttack({ ...site, firing: true }, victim.condition, 0);
		expect(paced.firing).toBe(false);
	});

	test("a raider turned on the pilot starts its attack anew", () => {
		const { encounter } = open(world, at);
		const { raider } = encounter;
		const flight = { ...raider!.flight, phase: "flee" as const };
		const turned = turnOnPilot({
			...encounter,
			raider: { ...raider!, flight },
		});
		expect(turned.raider!.flight).toEqual({ ...flight, phase: "acquire" });
	});

	test("the raider gives up only when its time is up and its guns do not reach", () => {
		const { site, victim, raider } = open(world, at);
		const apart = (km: number) => {
			const { ship } = raider.flight;
			const pos = add(victim.flight.ship.pos, v3(km, 0, 0));
			return { flight: { ...raider.flight, ship: { ...ship, pos } } };
		};
		const leaves = (paceS: number, km: number) =>
			attackOrders({ ...site, paceS }, victim, apart(km)).leave;
		expect(leaves(0, GUN_RANGE_KM + 1)).toBe(true);
		expect(leaves(0, GUN_RANGE_KM - 1)).toBe(false);
		expect(leaves(1, GUN_RANGE_KM + 1)).toBe(false);
		expect(attackOrders(site, victim, raider).holdFire).toBe(true);
		const firing = { ...site, firing: true };
		expect(attackOrders(firing, victim, raider).holdFire).toBe(false);
	});
});
