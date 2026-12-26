import { describe, expect, test } from "bun:test";
import { type DisplayContact, targetDesignation } from "../src/display-contact";
import type { LossFacts } from "../src/freighter-incident";
import { generateGalaxy } from "../src/galaxy";
import {
	type AttackScene,
	clockDueS,
	endurance,
	INCIDENT_ATTACK_S,
	isAttackScene,
	isClock,
	rested,
	wornTo,
} from "../src/incident-attack";
import { attackedPos } from "../src/incident-attack-place";
import { freedPose } from "../src/incident-attack-pose";
import { JUMP_CHARGE_S } from "../src/hyperspace";
import { INCIDENT_WRECK_S, incidentPhaseAt } from "../src/incident-time";
import {
	buildHaulerPlans,
	inboundCandidates,
} from "../src/inter-system-traffic";
import { wreckContact } from "../src/long-range-scanner";
import { withShipment } from "../src/missing-shipment-rows";
import type { MissingShipmentRow } from "../src/missing-shipment-state";
import {
	missingShipmentReading,
	missingShipmentWreck,
} from "../src/missing-shipment-wreck";
import { raiderSlots } from "../src/raider-slots";
import { raiderDestruction } from "../src/raider-wreck";
import { fullCondition } from "../src/ship-condition";
import { makeSystem } from "../src/sim";
import {
	TRAFFIC_DEMATERIALIZE_KM,
	TRAFFIC_MATERIALIZE_KM,
} from "../src/station-traffic";
import { generateContents } from "../src/system";
import { trafficPresence } from "../src/traffic-engagement";
import { length, sub, type Vec3 } from "../src/vec3";
import {
	advanceTo,
	applyTransition,
	departShipmentSystem,
	effectiveCarrier,
	freeAttacked,
	loseAttacked,
	parseWorld,
	serializeWorld,
	type WorldState,
} from "../src/world-state";
import { idleIncident } from "./helpers/idle-incident";
import { laterCase } from "./helpers/later-case";

/** https://github.com/jcfischer/seelite/issues/1447 */
const SYSTEM = 2;
const attack = laterCase(SYSTEM);
const failure = laterCase(18);
const { binding, armed, rowOf, record } = attack;
const onset = binding.lossAtS;
const due = onset + INCIDENT_ATTACK_S;
const galaxy = generateGalaxy(47, 0);
const contentsOf = (i: number) => generateContents(galaxy.systems[i]);
const rosterOf = (system: number) => [
	...buildHaulerPlans(galaxy, system, contentsOf).map((p) => p.actor),
	...inboundCandidates(galaxy, system, contentsOf).map((p) => p.actor),
];
const rosters = { [SYSTEM]: rosterOf(SYSTEM), 18: rosterOf(18) };
const FAR = { x: 1e12, y: 0, z: 0 };
const reload = (world: WorldState) =>
	parseWorld(JSON.parse(JSON.stringify(serializeWorld(world))));
const carrier = (world: WorldState, at = world.gameTime) =>
	effectiveCarrier(world.galaxies[0], binding.key, at, world);
const beside = (pos: Vec3, km: number) => ({ ...pos, x: pos.x + km });

interface At {
	km?: number;
	shipPos?: Vec3;
	scene?: AttackScene | null;
	free?: boolean;
	system?: number;
	raider?: LossFacts["raider"];
}

function facts(world: WorldState, now: number, at: At = {}): LossFacts {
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
const incident = idleIncident();
const step = (world: WorldState, now: number, at?: At) =>
	incident.advance(facts(world, now, at)) ?? world;
const begun = step(armed, onset);
const near = { km: TRAFFIC_MATERIALIZE_KM - 1 };
const away = { km: TRAFFIC_DEMATERIALIZE_KM + 1 };
const hurt = (scene: AttackScene, points: number): AttackScene => ({
	...scene,
	freighter: {
		...scene.freighter,
		offset: beside(scene.freighter.offset, 40),
		vel: { x: 0, y: 2, z: 0 },
		condition: wornTo(scene.freighter.condition, points),
	},
});
const sceneOf = (world: WorldState) => rowOf(world).attack!.scene!;
const contactAt = (world: WorldState, system = SYSTEM) => {
	const at = world.gameTime;
	const reading = missingShipmentReading(
		missingShipmentWreck(world, makeSystem(galaxy.systems[system], at), at),
		FAR,
		[],
	);
	return reading ? wreckContact(reading) : null;
};

describe("an attack far from the pilot", () => {
	test("begins with a live raider of the system and a beacon", () => {
		const row = rowOf(begun);
		expect(row.phase).toBe("attacked");
		expect(incidentPhaseAt(row, onset)).toBe("attacked");
		expect(row.clock).toEqual({ sinceS: onset, leftS: INCIDENT_ATTACK_S });
		expect(raiderSlots(SYSTEM, record.government).map((s) => s.key)).toContain(
			row.attack!.slot!,
		);
		expect(trafficPresence(carrier(begun))).toBe("absent");
		expect(contactAt(begun)).toMatchObject({
			name: "Distress beacon",
			kind: "beacon",
		});
		expect(row.observations).toEqual([]);
	});

	test("ends in one loss when its time runs out", () => {
		expect(rowOf(advanceTo(begun, due - 1)).phase).toBe("attacked");
		const lost = advanceTo(begun, due);
		const row = rowOf(lost);
		expect(row).toMatchObject({
			phase: "lost",
			attack: { endedAtS: due },
			loss: { damage: "pirate" },
		});
		expect(row.clock).toBeUndefined();
		expect(carrier(lost)).toMatchObject({
			instanceOrdinal: binding.instance,
			condition: "destroyed",
		});
		expect(contactAt(lost)?.name).toBe("Distress beacon");
		expect(advanceTo(advanceTo(lost, due + 60), due + 120)).toEqual(
			advanceTo(lost, due + 120),
		);
	});

	test("one long step gives the same world as many", () => {
		const late = due + INCIDENT_WRECK_S;
		const slow = [onset, onset + 90, due, due + 200, late].reduce(
			(world, at) => advanceTo(world, at),
			armed,
		);
		expect(advanceTo(armed, late)).toEqual(slow);
	});

	test("without an operational raider the freighter flies on", () => {
		const slots = raiderSlots(SYSTEM, record.government);
		const at = armed.gameTime;
		const empty = slots.reduce(
			(world, slot) =>
				applyTransition(world, 0, slot.key, raiderDestruction(SYSTEM, at)),
			armed,
		);
		const next = advanceTo(empty, onset);
		expect(rowOf(next)).toBeUndefined();
		expect(carrier(next).condition).toBe("operational");
	});

	test("one that would start beside the pilot is cancelled", () => {
		const place = attackedPos(47, rowOf(begun), onset);
		const beginsAt = (km: number) =>
			step(armed, onset, { shipPos: beside(place, km) }).galaxies[0]
				.missingShipments;
		expect(beginsAt(TRAFFIC_DEMATERIALIZE_KM - 1)).toEqual([]);
		expect(beginsAt(TRAFFIC_DEMATERIALIZE_KM + 1)).toHaveLength(1);
	});

	test("a raider that is busy with the pilot is not the attacker", () => {
		const slot = rowOf(begun).attack!.slot!;
		const other = rowOf(step(armed, onset, { raider: slot }));
		expect(other.attack!.slot).not.toBe(slot);
	});

	test("goes on after a pilot in another system has left it unheard", () => {
		expect(rowOf(departShipmentSystem(begun, 0, 9))).toEqual(rowOf(begun));
	});

	test("a row without the mark is lost at once, as before", () => {
		const { attack: _none, ...old } = rowOf(armed);
		const saved = reload(withShipment(armed, 0, old as MissingShipmentRow));
		const row = rowOf(step(saved, onset, { raider: null }));
		expect(row).toMatchObject({ phase: "lost" });
		expect(row.attack).toBeUndefined();
		expect(row.clock).toBeUndefined();
	});
});

describe("one owner at a time", () => {
	const at = onset + 100;
	const waiting = step(begun, at);
	const taken = step(waiting, at, near);

	test("local flight takes the attack where and as it is", () => {
		const row = rowOf(taken);
		expect(row.clock).toEqual({
			sinceS: at,
			leftS: INCIDENT_ATTACK_S - 100,
			local: true,
		});
		const { freighter, raider, paceS } = sceneOf(taken);
		expect(paceS).toBe(INCIDENT_ATTACK_S - 100);
		expect(attackedPos(47, row, at)).toEqual(attackedPos(47, rowOf(begun), at));
		expect(endurance(freighter.condition)).toBeCloseTo(
			(endurance(fullCondition("freighter")) * (INCIDENT_ATTACK_S - 100)) /
				INCIDENT_ATTACK_S,
		);
		expect(length(sub(raider.offset, freighter.offset))).toBeGreaterThan(1);
		expect(contactAt(taken)).toBeNull();
	});

	test("its distant clock stands still", () => {
		const scene = sceneOf(taken);
		const later = step(taken, due + 1_000, { scene, km: 0 });
		expect(rowOf(later).phase).toBe("attacked");
		expect(clockDueS(rowOf(later).clock!)).toBe(Number.POSITIVE_INFINITY);
		expect(carrier(later).condition).toBe("repairing");
	});

	test("nothing changes hands between the two distances", () => {
		const between = {
			km: (TRAFFIC_MATERIALIZE_KM + TRAFFIC_DEMATERIALIZE_KM) / 2,
		};
		expect(step(waiting, at, between)).toBe(waiting);
		const scene = sceneOf(taken);
		expect(step(taken, at + 5, { ...between, scene })).toBe(taken);
	});

	test("a busy pilot leaves it with the timeline", () => {
		expect(step(waiting, at, { ...near, free: false })).toBe(waiting);
	});

	test("both directions twice, with a save each way", () => {
		const first = hurt(sceneOf(taken), 90);
		const left = reload(step(taken, at + 30, { ...away, scene: first }));
		expect(rowOf(left).clock).toEqual({ sinceS: at + 30, leftS: 200 });
		expect(sceneOf(left)).toEqual(first);
		expect(contactAt(left)?.pos).toEqual(attackedPos(47, rowOf(left), at + 30));

		const again = step(left, at + 80, near);
		expect(rowOf(again).clock).toEqual({
			sinceS: at + 80,
			leftS: 150,
			local: true,
		});
		expect(sceneOf(again).freighter.offset).toEqual(first.freighter.offset);
		expect(endurance(sceneOf(again).freighter.condition)).toBeCloseTo(
			(90 * 150) / 200,
		);
		expect(rowOf(again).attack!.slot).toBe(rowOf(begun).attack!.slot);

		const live = hurt(sceneOf(again), 40);
		const saved = reload(
			incident.worldAt(facts(again, at + 100, { km: 1, scene: live })),
		);
		expect(sceneOf(saved)).toEqual(live);
		expect(rowOf(saved).clock?.local).toBe(true);
		expect(step(saved, at + 101, near)).toBe(saved);

		const gone = step(saved, at + 200, { ...away, scene: live });
		const lost = step(gone, at + 350);
		expect(rowOf(gone).clock).toEqual({ sinceS: at + 200, leftS: 150 });
		expect(rowOf(lost)).toMatchObject({
			phase: "lost",
			attack: { endedAtS: at + 350 },
		});
		expect(carrier(lost).instanceOrdinal).toBe(binding.instance);
		expect(lost.galaxies[0].missingShipments).toHaveLength(1);
		expect(rowOf(reload(lost))).toEqual(rowOf(lost));
	});

	test("an approach broken off by a jump leaves the actual fight", () => {
		const scene = hurt(sceneOf(taken), 60);
		const f = facts(taken, at + 10, { km: 5, scene });
		const left = incident.leave(f);
		expect(rowOf(left)).toMatchObject({
			clock: { sinceS: at + 10, leftS: 200 },
			attack: { scene },
		});
		expect(rowOf(left).clock!.local).toBeUndefined();
	});

	test("a pilot who loads elsewhere gives it back", () => {
		const elsewhere = step(taken, at + 10, { system: 18, shipPos: FAR });
		expect(rowOf(elsewhere).clock).toEqual({ sinceS: at + 10, leftS: 200 });
		const blocked = step(taken, at + 10, { km: 1, free: false });
		expect(rowOf(blocked).clock!.local).toBeUndefined();
	});

	test("a raider that turned on the pilot goes back to its victim", () => {
		const scene = { ...sceneOf(taken), provoked: true as const };
		const left = step(taken, at + 10, { ...away, scene });
		expect(sceneOf(step(left, at + 20, near)).provoked).toBeUndefined();
	});
});

describe("how local flight ends an attack", () => {
	const at = onset + 100;
	const live = hurt(sceneOf(step(begun, at, near)), 50);
	const row = {
		...rowOf(step(begun, at, near)),
		attack: { ...rowOf(begun).attack, scene: live },
	};
	const fought = withShipment(step(begun, at, near), 0, row);

	test("the raider wins: one loss, at that place and time", () => {
		const lost = loseAttacked(advanceTo(fought, at + 50), 0, row, at + 50);
		expect(rowOf(lost).loss!.pos).toEqual(attackedPos(47, row, at + 50));
		expect(carrier(lost).condition).toBe("destroyed");
		const later = step(lost, due + 500);
		expect(rowOf(later).attack!.endedAtS).toBe(at + 50);
		expect(rowOf(reload(later))).toEqual(rowOf(later));
		expect(carrier(later).instanceOrdinal).toBe(binding.instance);
	});

	test("the raider is gone: the freighter flies the rest of its route", () => {
		const freed = freeAttacked(advanceTo(fought, at + 50), 0, row, at + 50);
		const { arrivesAtS } = rowOf(freed).attack!;
		expect(arrivesAtS!).toBeGreaterThan(at + 50 + JUMP_CHARGE_S);
		expect(contactAt(freed)).toMatchObject({
			kind: "ship",
			condition: "operational",
		});
		expect(rowOf(reload(freed))).toEqual(rowOf(freed));
		const poseAt = (t: number) =>
			freedPose(47, makeSystem(record, t), rowOf(freed), t);
		expect(poseAt(at + 50).pos).toEqual(attackedPos(47, row, at + 50));
		const moving = sub(
			poseAt(at + 50).vel,
			missingShipmentWreck(begun, makeSystem(record, at + 50), at + 50)!.pose
				.vel,
		);
		expect(moving.y).toBeCloseTo(live.freighter.vel.y);
		const cruise = at + 50 + JUMP_CHARGE_S;
		expect(
			length(sub(poseAt(cruise).pos, poseAt(cruise + 1e-9).pos)),
		).toBeLessThan(1);

		const home = step(freed, arrivesAtS! + 1);
		expect(rowOf(home)).toMatchObject({
			phase: "freed",
			resolvedAtS: arrivesAtS,
			timeline: { outcome: "recovered" },
		});
		expect(rowOf(reload(home))).toEqual(rowOf(home));
		expect(contactAt(home)).toBeNull();
		const flying = effectiveCarrier(
			home.galaxies[0],
			binding.key,
			arrivesAtS! + 86_400,
			home,
		);
		expect(flying).toMatchObject({
			condition: "operational",
			instanceOrdinal: binding.instance,
		});
	});
});

describe("a disabled freighter the pilot is beside", () => {
	const { lost, found, binding: b } = failure;
	const rowIn = failure.rowOf;
	const at = found.gameTime;
	const go = (world: WorldState, now: number, km: number) =>
		step(world, now, { km, system: 18 });
	const ship = (world: WorldState) =>
		effectiveCarrier(world.galaxies[0], b.key, world.gameTime, world);

	test("waits for its tow while they are there", () => {
		const held = go(found, at + 1, 10);
		expect(rowIn(held).clock).toEqual({
			sinceS: at + 1,
			leftS: b.lossAtS + INCIDENT_WRECK_S - at - 1,
			local: true,
		});
		const late = b.lossAtS + INCIDENT_WRECK_S * 3;
		const waiting = go(held, late, 10);
		expect(rowIn(waiting).resolvedAtS).toBeUndefined();
		expect(trafficPresence(ship(advanceTo(waiting, late)))).toBe("absent");
		expect(rowIn(reload(advanceTo(waiting, late)))).toEqual(rowIn(waiting));

		const left = go(waiting, late, TRAFFIC_DEMATERIALIZE_KM + 1);
		const towAt = late + rowIn(held).clock!.leftS;
		expect(rowIn(step(left, towAt - 1, { system: 18 })).resolvedAtS).toBe(
			undefined,
		);
		const towed = step(left, towAt, { system: 18 });
		expect(rowIn(towed)).toMatchObject({
			resolvedAtS: towAt,
			timeline: { outcome: "towed" },
		});
		expect(rowIn(reload(towed))).toEqual(rowIn(towed));
	});

	test("a pilot who only hears of it changes nothing", () => {
		expect(step(lost, at + 5, { system: 18 })).toBe(lost);
	});

	test("one that has been helped is on its own schedule", () => {
		const aided = failure.aided();
		expect(go(aided, at + 1, 1)).toBe(aided);
	});

	test("is listed as a ship", () => {
		const contact = contactAt(found, 18) as DisplayContact;
		expect(contact.kind).toBe("ship");
		expect(targetDesignation(contact)).toBe("SHIP · FREIGHTER · DISABLED");
	});
});

describe("a saved attack", () => {
	const at = onset + 100;
	const taken = step(begun, at, near);
	const broken = (
		world: WorldState,
		edit: (row: Record<string, any>) => void,
	) => {
		const raw = JSON.parse(JSON.stringify(serializeWorld(world)));
		edit(raw.galaxies[0].missingShipments[0]);
		return () => parseWorld(raw);
	};

	test("survives a save at every stage", () => {
		for (const world of [armed, begun, taken, advanceTo(begun, due + 5)])
			expect(rowOf(reload(world))).toEqual(rowOf(world));
	});

	test.each<[string, WorldState, (row: Record<string, any>) => void]>([
		["a slot of no system", begun, (r) => (r.attack.slot = "2:raider-99")],
		["no slot", begun, (r) => delete r.attack.slot],
		["no clock", begun, (r) => delete r.clock],
		["a clock that has run out", taken, (r) => (r.clock.leftS = 0)],
		["too much time", begun, (r) => (r.clock.leftS = INCIDENT_ATTACK_S + 1)],
		["a start before the attack", begun, (r) => (r.clock.sinceS = onset - 1)],
		["local without its ships", taken, (r) => delete r.attack.scene],
		["a cause", begun, (r) => (r.cause = "accident")],
		["a loss", begun, (r) => (r.phase = "lost")],
		["an escape", begun, (r) => (r.phase = "freed")],
		["an end", begun, (r) => (r.attack.endedAtS = onset)],
		["an unknown field", begun, (r) => (r.attack.boss = true)],
		["a body of no system", taken, (r) => (r.attack.scene.bodyId = "moon-x")],
		["an attack before its time", armed, (r) => (r.phase = "attacked")],
	])("is refused with %s", (_, world, edit) => {
		expect(broken(world, edit)).toThrow();
	});

	test("a loss elsewhere is refused", () => {
		const lost = advanceTo(begun, due + 5);
		expect(broken(lost, (r) => (r.loss.pos.x += 1))).toThrow();
		expect(broken(lost, (r) => (r.attack.endedAtS -= 1))).toThrow();
	});
});

describe("the figures of a fight", () => {
	const whole = fullCondition("freighter");

	test("wear takes the shields first", () => {
		const half = wornTo(whole, whole.hull);
		expect([half.fore, half.aft, half.hull]).toEqual([0, 0, whole.hull]);
		expect(endurance(wornTo(whole, 7))).toBe(7);
		expect(wornTo(whole, endurance(whole))).toEqual(whole);
	});

	test("wear takes from both shields, and none leaves a ship as it is", () => {
		const struck = { ...whole, fore: whole.fore - 5, aft: whole.aft - 2 };
		expect(wornTo(struck, endurance(struck))).toEqual(struck);
		const worn = wornTo(struck, endurance(struck) - 3);
		expect([worn.fore, worn.aft]).toEqual([struck.fore - 3, struck.aft - 3]);
		expect(endurance(worn)).toBe(endurance(struck) - 3);
	});

	test("a rest refills the shields in its own time, of a hull that still can", () => {
		const bare = wornTo(whole, whole.hull);
		expect(rested(bare, 0)).toEqual(bare);
		expect(rested(bare, 5).fore).toBeGreaterThan(0);
		expect(rested(bare, 5).fore).toBeLessThan(whole.shieldMax);
		expect(rested(bare, INCIDENT_ATTACK_S).fore).toBe(whole.shieldMax);
		expect(rested(wornTo(whole, 1), INCIDENT_ATTACK_S).fore).toBe(0);
		expect(rested({ ...whole, hull: 9, heat: 5 }, 10)).toMatchObject({
			hull: 9,
			heat: 0,
		});
	});

	test("only whole scenes and possible clocks are read back", () => {
		const scene = sceneOf(step(begun, onset + 1, near));
		const bodies = [scene.bodyId];
		expect(isAttackScene(scene, bodies)).toBe(true);
		expect(isAttackScene({ ...scene, provoked: true }, bodies)).toBe(true);
		expect(isAttackScene({ ...scene, provoked: false }, bodies)).toBe(false);
		expect(isAttackScene({ ...scene, paceS: "1" }, bodies)).toBe(false);
		expect(isAttackScene([], bodies)).toBe(false);
		const dead = structuredClone(scene);
		dead.freighter.condition.hull = 0;
		expect(isAttackScene(dead, bodies)).toBe(false);
		const lame = structuredClone(scene) as any;
		lame.raider.nose.x = null;
		expect(isAttackScene(lame, bodies)).toBe(false);
		const clock = { sinceS: 5, leftS: 10 };
		expect(isClock(clock, 5, 10, 5)).toBe(true);
		expect(isClock({ ...clock, local: true }, 0, 20, 9)).toBe(true);
		expect(isClock({ ...clock, local: false }, 0, 20, 9)).toBe(false);
		expect(isClock(clock, 6, 10, 9)).toBe(false);
		expect(isClock(clock, 0, 9, 9)).toBe(false);
		expect(isClock(clock, 0, 10, 4)).toBe(false);
	});
});
