import { describe, expect, test } from "bun:test";
import { type DisplayContact, targetDesignation } from "../src/display-contact";
import {
	clockDueS,
	endurance,
	INCIDENT_ATTACK_S,
	bodyIds,
} from "../src/incident-attack";
import { attackedPos, coasted } from "../src/incident-attack-place";
import { freedCruising, freedPose } from "../src/incident-attack-pose";
import { drawAttacker } from "../src/incident-cause";
import { handOverIncident } from "../src/incident-handover";
import { JUMP_CHARGE_S } from "../src/hyperspace";
import {
	deliveryDueS,
	INCIDENT_WRECK_S,
	advanceIncident,
	incidentPhaseAt,
} from "../src/incident-time";
import { wreckContact } from "../src/long-range-scanner";
import { withShipment } from "../src/missing-shipment-rows";
import { type MissingShipmentRow } from "../src/missing-shipment-state";
import { wreckFramePose } from "../src/derelict";
import {
	type HullDamage,
	missingShipmentWreck,
} from "../src/missing-shipment-wreck";
import { raiderSlots } from "../src/raider-slots";
import { raiderDestruction } from "../src/raider-wreck";
import { fullCondition } from "../src/ship-condition";
import { makeSystem } from "../src/sim";
import {
	nextTrafficDepartureAtS,
	TRAFFIC_DEMATERIALIZE_KM,
	TRAFFIC_MATERIALIZE_KM,
} from "../src/station-traffic";
import { generateContents, placeBodies } from "../src/system";
import {
	trafficAttack,
	trafficPresence,
	trafficRejoins,
} from "../src/traffic-engagement";
import { add, length, sub } from "../src/vec3";
import {
	advanceTo,
	applyTransition,
	departShipmentSystem,
	effectiveCarrier,
	freeAttacked,
	loseAttacked,
	type WorldState,
} from "../src/world-state";
import { laterCase } from "./helpers/later-case";
import {
	armed,
	binding,
	record,
	rowOf,
	SYSTEM,
	failure,
	onset,
	due,
	galaxy,
	rosters,
	FAR,
	reload,
	carrier,
	beside,
	facts,
	incident,
	step,
	begun,
	near,
	away,
	hurt,
	sceneOf,
	contactAt,
} from "./helpers/attack-steps";

/** https://github.com/jcfischer/seelite/issues/1447 */
describe("an attack far from the pilot", () => {
	test("a scene can name any body of its system", () => {
		const contents = generateContents(record);
		expect(bodyIds(contents)).toEqual(
			placeBodies(contents, onset).map(({ id }) => id),
		);
	});
	test("a raider that is only repaired during the attack is not the attacker", () => {
		const { gameTime } = armed;
		const cause = {
			causeKind: "test",
			actorId: "test",
			playerRole: "none",
		} as const;
		const busy = raiderSlots(SYSTEM, record.government).reduce(
			(world, { key }) =>
				trafficAttack(key, gameTime)
					.map((event) =>
						event.kind === "repair-start"
							? { ...event, cause, completesAt: onset + 60 }
							: { ...event, cause },
					)
					.reduce((w, event) => applyTransition(w, 0, key, event), world),
			armed,
		);
		const slots = raiderSlots(SYSTEM, record.government);
		const later = advanceTo(busy, due + 5);
		for (const { key } of slots)
			expect(
				effectiveCarrier(later.galaxies[0], key, due, later).condition,
			).toBe("operational");
		expect(later.galaxies[0].missingShipments).toEqual([]);
		expect(later).toEqual(advanceTo(advanceTo(busy, onset), due + 5));
	});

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

	test("its raider is drawn among those free to fly", () => {
		for (const system of [0, 1, 2, 4, 6, 8]) {
			const other = laterCase(system);
			const b = other.binding;
			const { attack: got } = other.rowOf(advanceTo(other.armed, b.lossAtS));
			const slots = raiderSlots(system, other.record.government);
			expect(got).toEqual({
				slot: slots[Math.floor(drawAttacker(47, b) * slots.length)].key,
				instance: 0,
			});
		}
	});

	test("the carrier's record names the raider, for the stop and for the kill", () => {
		const slot = rowOf(begun).attack!.slot!;
		const by = (causeKind: string) => ({
			causeKind,
			actorId: slot,
			playerRole: "none" as const,
		});
		expect(trafficAttack(slot, onset).map(({ cause }) => cause)).toEqual([
			by("pirate-weapons"),
			by("pirate-attack"),
		]);
		expect(begun.galaxies[0].objective[binding.key].recovery).toMatchObject({
			consequenceArea: "route",
			initiatedBy: by("pirate-attack"),
		});
		expect(trafficRejoins(onset, due)).toEqual({
			kind: "recovery-change",
			occurredAt: onset,
			cause: {
				causeKind: "incident-schedule",
				actorId: "unrecorded",
				playerRole: "none",
			},
			completesAt: due,
		});
		const killed = JSON.stringify(advanceTo(begun, due).galaxies[0].episodes);
		expect(killed).toContain(JSON.stringify(by("pirate-weapons")).slice(1, -1));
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

	test("a pilot who is far away changes nothing", () => {
		expect(step(waiting, at, away)).toBe(waiting);
	});

	test("the fight here goes on although the pilot is busy with it", () => {
		const scene = sceneOf(taken);
		const busy = { km: 1, free: false, scene };
		expect(step(taken, at + 5, busy)).toBe(taken);
	});

	test("a release leaves the carrier waiting, with the last ships it knew", () => {
		const gone = { ...away, shipPos: FAR };
		const left = step(taken, at + 5, gone);
		expect(rowOf(left).clock!.local).toBeUndefined();
		expect(sceneOf(left)).toEqual(sceneOf(taken));
		expect(left.galaxies[0].objective).toEqual(taken.galaxies[0].objective);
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
		const back = sceneOf(step(left, at + 20, near));
		expect(back.provoked).toBeUndefined();
		expect(back.struck).toBe(true);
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

describe("what local flight reports", () => {
	const at = onset + 100;
	const taken = step(begun, at, near);
	const scene = hurt(sceneOf(taken), 50);
	const now = at + 40;
	const end = (world: WorldState, how: "lost" | "freed") =>
		incident.endAttack(facts(world, now, { km: 1, scene }), how);

	test("ends the attack as it is now", () => {
		const lost = end(taken, "lost");
		expect(rowOf(lost)).toMatchObject({
			phase: "lost",
			attack: { endedAtS: now, scene },
		});
		const freed = end(taken, "freed");
		expect(rowOf(freed)).toMatchObject({
			phase: "freed",
			attack: { endedAtS: now, scene },
		});
	});

	test("changes nothing once the attack is over, or where there is none", () => {
		for (const how of ["lost", "freed"] as const) {
			const over = advanceTo(begun, due);
			const late = { ...facts(over, due), now: due };
			expect(incident.endAttack(late, how)).toEqual(over);
			const empty = {
				...over,
				galaxies: over.galaxies.map((env) => ({
					...env,
					missingShipments: [],
				})),
			};
			const none = { ...facts(begun, due), world: empty };
			expect(incident.endAttack(none, how).galaxies).toEqual(empty.galaxies);
		}
	});
});

describe("a freighter that got away", () => {
	const at = onset + 100;
	const taken = step(begun, at, near);
	const scene = hurt(sceneOf(taken), 50);
	const freed = incident.endAttack(facts(taken, at, { km: 1, scene }), "freed");
	const row = rowOf(freed);
	const { arrivesAtS } = row.attack!;

	test("is recovering until it arrives, and then settled for good", () => {
		expect(deliveryDueS(row)).toBe(arrivesAtS);
		expect(incidentPhaseAt(row, arrivesAtS! - 1)).toBe("recovering");
		expect(rowOf(advanceTo(freed, arrivesAtS! - 1)).resolvedAtS).toBe(
			undefined,
		);
		const home = advanceTo(freed, arrivesAtS!);
		expect(rowOf(home)).toMatchObject({
			resolvedAtS: arrivesAtS,
			timeline: { intervention: "none", outcome: "recovered" },
		});
		expect(incidentPhaseAt(rowOf(home), arrivesAtS!)).toBe("settled");
		expect(rowOf(advanceTo(home, arrivesAtS! + 50))).toEqual(rowOf(home));
	});

	test("is kept while it flies when the pilot jumps away", () => {
		expect(rowOf(departShipmentSystem(freed, 0, 9))).toEqual(row);
	});

	test("its carrier flies its first departure after the visit it makes up", () => {
		const { schedule } = rosters[SYSTEM].find((a) => a.key === binding.key)!;
		const visitS = binding.completedAtS - binding.arrivalAtS;
		const departs = nextTrafficDepartureAtS(schedule, arrivesAtS! + visitS);
		const conditionAt = (t: number) => carrier(advanceTo(freed, t)).condition;
		expect(conditionAt(departs - 1)).toBe("repairing");
		expect(conditionAt(departs + 1)).toBe("operational");
	});

	test("coasts to a stop while its drive spools, and is solid until it cruises", () => {
		const { offset, vel } = scene.freighter;
		const start = coasted(row, 0);
		expect(start.offset).toEqual(offset);
		expect(start.vel).toEqual(vel);
		const half = coasted(row, JUMP_CHARGE_S / 2);
		expect(half.vel.y).toBeCloseTo(vel.y / 2);
		expect(half.offset.y - offset.y).toBeCloseTo(vel.y * JUMP_CHARGE_S * 0.375);
		const rest = coasted(row, JUMP_CHARGE_S);
		expect(rest.vel.y).toBeCloseTo(0);
		expect(rest.offset.y - offset.y).toBeCloseTo((vel.y * JUMP_CHARGE_S) / 2);
		const goes = at + JUMP_CHARGE_S;
		expect(freedCruising(row, goes)).toBe(false);
		expect(freedCruising(row, goes + 0.1)).toBe(true);
	});

	test("two of them are not mixed up", () => {
		const other = laterCase(4);
		const start = other.binding.lossAtS;
		const attacked = advanceTo(other.armed, start);
		const placeOf = () => attackedPos(47, other.rowOf(attacked), start);
		const alone = placeOf();
		attackedPos(47, rowOf(begun), onset);
		expect(placeOf()).toEqual(alone);
		expect(attackedPos(47, rowOf(begun), onset)).not.toEqual(alone);
		const wreck = missingShipmentWreck(
			attacked,
			makeSystem(other.record, start),
			start,
		)!;
		expect(length(sub(wreck.pose.pos, alone))).toBeLessThan(1e-6);
		const cruise = at + JUMP_CHARGE_S + 5;
		const system = makeSystem(record, cruise);
		const one = freedPose(47, system, row, cruise);
		const later = { ...row, attack: { ...row.attack, endedAtS: at + 2 } };
		expect(freedPose(47, system, later, cruise).pos).not.toEqual(one.pos);
		expect(freedPose(47, system, row, cruise)).toEqual(one);
		expect(one.hull).toBe("freighter");
		expect(freedPose(47, makeSystem(record, at), row, at).hull).toBe(
			"freighter",
		);
	});
});

describe("what the pilot can find of an attacked freighter", () => {
	const at = onset + 100;
	const taken = step(begun, at, near);
	const { slot } = rowOf(begun).attack!;
	const starId = makeSystem(record, at).contents.star.id;
	const planetId = generateContents(record).planets[0].id;
	const beside = (bodyId: string) => {
		const scene = { ...hurt(sceneOf(taken), 50), bodyId };
		return incident.endAttack(facts(taken, at, { km: 1, scene }), "freed");
	};
	const find = (world: WorldState, now: number) =>
		missingShipmentWreck(world, makeSystem(record, now), now);

	test("it is a beacon while attacked, and a named ship once free", () => {
		const victim = find(begun, onset)!;
		expect(victim).toMatchObject({
			identified: false,
			beacon: true,
			damage: "none",
			row: { instanceOrdinal: binding.instance, stored: true, containers: [] },
		});
		expect(victim.row.containers).toEqual([]);
		expect(victim.pose.hull).toBe("freighter");
		expect(victim.solidAt(due)).toBe(true);
		expect(slot).toBeDefined();
		const ship = find(beside(starId), at)!;
		expect(ship).toMatchObject({
			identified: true,
			beacon: false,
			damage: "escaped",
		});
		expect(ship.solidAt(at + JUMP_CHARGE_S)).toBe(true);
		expect(ship.solidAt(at + JUMP_CHARGE_S + 1)).toBe(false);
	});

	test("only one beside the star is far out", () => {
		expect(find(beside(starId), at)!.region).toBe("Far from any station");
		expect(find(beside(planetId), at)!.region).toBeUndefined();
	});

	test("its place is counted from the body it is beside", () => {
		const row = rowOf(beside(planetId));
		const { pos } = wreckFramePose(makeSystem(record, at), planetId, at);
		const { offset } = row.attack!.scene!.freighter;
		expect(attackedPos(47, row, at)).toEqual(add(pos, offset));
	});

	test("it crosses the system and is gone when it arrives", () => {
		const freed = beside(starId);
		const row = rowOf(freed);
		const { arrivesAtS } = row.attack!;
		const poseAt = (t: number) => freedPose(47, makeSystem(record, t), row, t);
		const travelled = length(
			sub(poseAt(arrivesAtS! - 1).pos, poseAt(at + JUMP_CHARGE_S).pos),
		);
		expect(travelled).toBeGreaterThan(TRAFFIC_DEMATERIALIZE_KM);
		expect(find(freed, arrivesAtS! - 1)).not.toBeNull();
		expect(find(freed, arrivesAtS!)).toBeNull();
	});

	test("once home, its record is left alone", () => {
		const freed = beside(starId);
		const { arrivesAtS } = rowOf(freed).attack!;
		const home = rowOf(advanceTo(freed, arrivesAtS!));
		expect(advanceIncident(home, arrivesAtS! + 50)).toBe(home);
	});

	test("a destroyed hull is a wreck, and any other a ship", () => {
		const reading = { ...find(begun, onset)!, identified: true };
		const kindOf = (damage?: HullDamage) =>
			wreckContact({ ...reading, damage })!.kind;
		expect(kindOf("attack")).toBe("wreck");
		expect(kindOf()).toBe("wreck");
		expect(kindOf("none")).toBe("ship");
		expect(kindOf("escaped")).toBe("ship");
	});

	test("the ship that replaces a lost one comes from its home station", () => {
		const { homeStationId } = rosters[SYSTEM].find(
			(a) => a.key === binding.key,
		)!;
		const { scheduled } = advanceTo(begun, due).galaxies[0].objective[
			binding.key
		];
		expect(scheduled!.initiatedBy!.actorId).toBe(`${SYSTEM}:${homeStationId}`);
	});
});

describe("other losses the pilot is beside", () => {
	test("an accident stays with the timeline", () => {
		const { lost, binding: b } = laterCase(24);
		const now = lost.gameTime;
		const system = makeSystem(galaxy.systems[24], now);
		const { pos } = missingShipmentWreck(lost, system, now)!.pose;
		const beside24 = { system, shipPos: pos, now, free: true, scene: null };
		expect(b.system).toBe(24);
		expect(handOverIncident(lost, beside24)).toBe(lost);
	});

	test("one that has not happened yet does too", () => {
		const { armed: early, binding: b } = failure;
		const now = b.lossAtS - 1;
		const before = advanceTo(early, now);
		const system = makeSystem(galaxy.systems[18], now);
		const pilot = { system, shipPos: FAR, now, free: true, scene: null };
		expect(handOverIncident(before, pilot)).toBe(before);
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

	test("stays with a pilot who is busy, and flies again after its tow", () => {
		const held = go(found, at + 1, 10);
		expect(step(held, at + 5, { km: 10, system: 18, free: false })).toBe(held);
		const left = go(held, at + 9, TRAFFIC_DEMATERIALIZE_KM + 1);
		const towAt = at + 9 + rowIn(held).clock!.leftS;
		expect(ship(advanceTo(left, towAt - 1)).condition).toBe("repairing");
		expect(ship(advanceTo(left, towAt + 86_400)).condition).toBe("operational");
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
