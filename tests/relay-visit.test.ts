import { describe, expect, test } from "bun:test";
import { generateGalaxy } from "../src/galaxy";
import { stockLoadout } from "../src/loadout";
import {
	RELAY_IDENTIFY_RANGE_KM,
	RELAY_INTEGRITY,
	RELAY_REPAIR_S,
	RELAY_SIGNAL_RANGE_KM,
	RELAY_WRECK_S,
	relayActive,
	relayDestruction,
	relayPosition,
	relayVelocity,
} from "../src/pirate-relay";
import { raiderDestruction } from "../src/raider-wreck";
import { raiderSlots } from "../src/raider-slots";
import {
	RELAY_TENDER_HULL_ID,
	relayPlan,
	relaySlot,
	relayTenderSlot,
} from "../src/relay-slot";
import {
	RELAY_TENDER_INBOUND_S,
	tenderEntry,
	tenderKill,
	tenderOffset,
} from "../src/relay-tender";
import {
	type RelayFacts,
	type RelayShot,
	RelayVisit,
} from "../src/relay-visit";
import { fullCondition } from "../src/ship-condition";
import { generateContents } from "../src/system";
import {
	add,
	length,
	normalizeOr,
	scale,
	sub,
	type Vec3,
	v3,
} from "../src/vec3";
import {
	applyTransition,
	newWorld,
	observe,
	type WorldState,
} from "../src/world-state";
import { ACTIVE, INACTIVE, RELAY_SEED, withScanner } from "./lib/relay-game";

const SYSTEMS = generateGalaxy(RELAY_SEED, 0).systems;
const placeOf = (index: number, now = 100) => ({
	record: SYSTEMS[index],
	contents: generateContents(SYSTEMS[index]),
	now,
});
const HERE = placeOf(ACTIVE);
const PLAN = relayPlan(HERE.contents, HERE.record.seed)!;
const RELAY = relaySlot(ACTIVE).key;
const TENDER = relayTenderSlot(ACTIVE).key;
const FITTED = withScanner(stockLoadout("courier"));
const NOTHING = { found: null, defender: null, kill: null };
const known = () =>
	observe(newWorld(RELAY_SEED), 0, RELAY, 100, "identification");
const relayPos = (now = 100) => relayPosition(PLAN, HERE.contents, now);
const off = (pos: Vec3, km: number) => ({ ...pos, x: pos.x + km });

const facts = (over: Partial<RelayFacts> = {}): RelayFacts => {
	const now = over.now ?? HERE.now;
	return {
		...HERE,
		now,
		world: newWorld(RELAY_SEED),
		dt: 0,
		shipPos: off(relayPos(now), 1),
		hull: "courier",
		loadout: FITTED,
		shot: null,
		raidersFly: true,
		encounterActive: false,
		...over,
	};
};

const shotAt = (pos: Vec3, damage: number, from = off(pos, 1)): RelayShot => ({
	damage,
	origin: from,
	aim: normalizeOr(sub(pos, from), v3(1, 0, 0)),
	eye: from,
});

const wrecked = (at = 100) =>
	applyTransition(
		newWorld(RELAY_SEED),
		0,
		RELAY,
		relayDestruction(ACTIVE, at, PLAN.watchedStationId),
	);

const TENDER_HERE = 100 + RELAY_WRECK_S;
const PARKED = TENDER_HERE + RELAY_TENDER_INBOUND_S;
const parked = (over: Partial<RelayFacts> = {}) =>
	facts({ world: wrecked(), now: PARKED, ...over });
const tenderPos = (relay: RelayVisit, now = PARKED) =>
	relay.tenderAt({ ...HERE, now })!.pos;

test("the fixture's systems have and lack an active relay", () => {
	expect(relayActive(SYSTEMS[ACTIVE])).toBe(true);
	expect(relayActive(SYSTEMS[INACTIVE])).toBe(false);
});

describe("what is read of the relay", () => {
	test("nothing before the first step", () => {
		const relay = new RelayVisit();
		expect(relay.relayAt(HERE)).toBeNull();
		expect(relay.tenderAt(HERE)).toBeNull();
		expect(relay.condition).toBeNull();
		expect(relay.hull).toBe(RELAY_INTEGRITY);
		expect(relay.planIn(HERE)).toEqual(PLAN);
	});

	test("nothing where the relay is inactive, whatever the gun does", () => {
		const relay = new RelayVisit();
		const place = placeOf(INACTIVE);
		const step = relay.step(
			facts({ ...place, shot: shotAt(relayPos(), RELAY_INTEGRITY) }),
		);
		expect(step).toEqual(NOTHING);
		expect(relay.planIn(place)).toBeNull();
		expect(relay.relayAt(place)).toBeNull();
	});

	test("a step into a system with no relay drops the last one's reading and tender", () => {
		const relay = new RelayVisit();
		relay.step(parked());
		relay.step(facts(placeOf(INACTIVE)));
		expect(relay.condition).toBeNull();
		expect(relay.tenderAt({ ...HERE, now: PARKED })).toBeNull();
	});

	test("the plan is worked out once per system", () => {
		const relay = new RelayVisit();
		expect(relay.planIn(HERE)).toBe(relay.planIn(HERE));
		expect(relay.planIn(placeOf(INACTIVE))).toBeNull();
		expect(relay.planIn(HERE)).toEqual(PLAN);
	});

	test("it is placed where the clock stands, not where the step read it", () => {
		const relay = new RelayVisit();
		relay.step(facts());
		const read = relay.relayAt({ ...HERE, now: 160 })!;
		expect(read.pos).toEqual(relayPos(160));
		expect(read.pos).not.toEqual(relayPos());
		expect(read.vel).toEqual(relayVelocity(PLAN, HERE.contents, 160));
	});

	test("it names the watched station, wherever that stands in the list", () => {
		const { stations } = HERE.contents;
		const { name } = stations.find((s) => s.id === PLAN.watchedStationId)!;
		expect(stations.length).toBeGreaterThan(1);
		for (const listed of [stations, [...stations].reverse()]) {
			const relay = new RelayVisit();
			relay.step(facts({ contents: { ...HERE.contents, stations: listed } }));
			expect(relay.relayAt(HERE)).toMatchObject({
				key: RELAY,
				watched: name,
				condition: "operational",
			});
		}
	});
});

describe("finding it is the Long-Range Scanner's (#481)", () => {
	const found = (km: number, loadout = FITTED, world?: WorldState) => {
		const relay = new RelayVisit();
		const step = relay.step(
			facts({
				shipPos: off(relayPos(), km),
				loadout,
				...(world && { world }),
			}),
		);
		const { identified, signal } = relay.relayAt(HERE)!;
		return { found: step.found, identified, signal: signal !== null };
	};

	test("a signal inside its range, silence beyond it", () => {
		expect(found(RELAY_SIGNAL_RANGE_KM * 0.9)).toEqual({
			found: null,
			identified: false,
			signal: true,
		});
		expect(found(RELAY_SIGNAL_RANGE_KM * 1.1).signal).toBe(false);
	});

	test("identified from the edge of the near range, and reported to be recorded", () => {
		expect(
			length(sub(relayPos(), off(relayPos(), RELAY_IDENTIFY_RANGE_KM))),
		).toBe(RELAY_IDENTIFY_RANGE_KM);
		expect(found(RELAY_IDENTIFY_RANGE_KM)).toEqual({
			found: RELAY,
			identified: true,
			signal: true,
		});
		expect(found(RELAY_IDENTIFY_RANGE_KM * 1.001).identified).toBe(false);
	});

	test("reported once: a known relay is identified at any range and not found again", () => {
		expect(found(1, FITTED, known()).found).toBeNull();
		expect(found(1e6, FITTED, known())).toEqual({
			found: null,
			identified: true,
			signal: false,
		});
	});

	test("without the module a known relay goes dark and its row is kept", () => {
		const dark = { found: null, identified: false, signal: false };
		expect(found(1, stockLoadout("courier"))).toEqual(dark);
		expect(found(1, stockLoadout("courier"), known())).toEqual(dark);
	});

	test("the shot needs no module", () => {
		const relay = new RelayVisit();
		relay.step(
			facts({ loadout: stockLoadout("courier"), shot: shotAt(relayPos(), 5) }),
		);
		expect(relay.hull).toBe(RELAY_INTEGRITY - 5);
	});
});

describe("the cue on the glass", () => {
	const identity = { x: 0, y: 0, z: 0, w: 1 };
	const cueFrom = (offset: Vec3, nose: Vec3, world?: WorldState) => {
		const relay = new RelayVisit();
		const pos = add(relayPos(), offset);
		relay.step(facts({ shipPos: pos, ...(world && { world }) }));
		return relay.cue(HERE, { pos, nose, orientation: identity });
	};

	test("none beyond the signal's range, though the relay is known", () => {
		const far = v3(1e6, 0, 0);
		expect(cueFrom(far, v3(1, 0, 0), known())).toBeNull();
	});

	test("the bare signal gives strength and bearing and holds back the range", () => {
		const cue = cueFrom(v3(0, 0, 1_000), v3(1, 0, 0))!;
		expect(cue).toMatchObject({ phase: "signal", km: null, arrowDeg: -90 });
		expect(cue.offNoseDeg).toBeCloseTo(90, 6);
		expect(cue.strength).toBeGreaterThan(0);
		expect(cue.strength).toBeLessThan(1);
	});

	test("identified, it gives the range as well", () => {
		const cue = cueFrom(v3(0, 0, -100), v3(0, 0, -1))!;
		expect(cue).toMatchObject({ phase: "identified", strength: 1 });
		expect(cue.km).toBeCloseTo(100, 3);
		expect(cue.offNoseDeg).toBeCloseTo(180, 6);
	});

	test("destroyed, it reads down", () => {
		const world = applyTransition(
			known(),
			0,
			RELAY,
			relayDestruction(ACTIVE, 100, PLAN.watchedStationId),
		);
		expect(cueFrom(v3(0, 0, 100), v3(0, 0, -1), world)).toMatchObject({
			phase: "down",
			condition: "destroyed",
		});
	});

	test("on top of the relay there is no bearing to be off", () => {
		expect(cueFrom(v3(), v3(1, 0, 0))).toMatchObject({
			offNoseDeg: 0,
			arrowDeg: null,
			km: 0,
		});
	});
});

describe("shooting the relay", () => {
	test("a hit spends its hull and calls a defender; a miss does neither", () => {
		const relay = new RelayVisit();
		const hit = shotAt(relayPos(), 25);
		const miss = { ...hit, aim: scale(hit.aim, -1) };
		expect(relay.step(facts({ shot: miss })).defender).toBeNull();
		expect(relay.hull).toBe(RELAY_INTEGRITY);
		const { defender, kill } = relay.step(facts({ shot: hit }));
		expect(relay.hull).toBe(RELAY_INTEGRITY - 25);
		expect(defender?.origin).toBe("defender");
		expect(kill).toBeNull();
		expect(relay.calls).toEqual({
			[RELAY]: { instance: 0, calls: 1, spent: false },
		});
	});

	test("the last hit reports one transition, and it reads destroyed at once", () => {
		const relay = new RelayVisit();
		const { kill } = relay.step(
			facts({ shot: shotAt(relayPos(), RELAY_INTEGRITY + 5) }),
		);
		expect(kill).toEqual({
			target: "relay",
			key: RELAY,
			pos: relayPos(),
			vel: relayVelocity(PLAN, HERE.contents, 100),
			transitions: [
				{
					key: RELAY,
					event: relayDestruction(ACTIVE, 100, PLAN.watchedStationId),
				},
			],
		});
		expect(relay.hull).toBe(0);
		expect(relay.condition).toBe("destroyed");
	});

	test("a wreck takes no fire", () => {
		const relay = new RelayVisit();
		const step = relay.step(
			facts({ world: wrecked(), shot: shotAt(relayPos(), 5) }),
		);
		expect(step.defender).toBeNull();
		expect(step.kill).toBeNull();
		expect(relay.hull).toBe(RELAY_INTEGRITY);
		expect(relay.condition).toBe("destroyed");
	});

	test("a replacement starts whole", () => {
		const relay = new RelayVisit();
		relay.step(facts({ shot: shotAt(relayPos(), 25) }));
		relay.step(facts());
		expect(relay.hull).toBe(RELAY_INTEGRITY - 25);
		relay.step(
			facts({ world: wrecked(), now: 101 + RELAY_WRECK_S + RELAY_REPAIR_S }),
		);
		expect(relay.condition).toBe("operational");
		expect(relay.hull).toBe(RELAY_INTEGRITY);
	});

	test("nobody is called where raiders do not fly, or while a fight is on", () => {
		const relay = new RelayVisit();
		const shot = shotAt(relayPos(), 1);
		for (const over of [{ raidersFly: false }, { encounterActive: true }])
			expect(relay.step(facts({ shot, ...over })).defender).toBeNull();
		expect(relay.calls).toEqual({});
		expect(relay.hull).toBe(RELAY_INTEGRITY - 2);
	});

	test("a system with every raider down sends nobody, and the attack is answered", () => {
		const relay = new RelayVisit();
		let world = newWorld(RELAY_SEED);
		for (const { key } of raiderSlots(ACTIVE, HERE.record.government))
			world = applyTransition(world, 0, key, raiderDestruction(ACTIVE, 100));
		const step = relay.step(facts({ world, shot: shotAt(relayPos(), 1) }));
		expect(step.defender).toBeNull();
		expect(relay.calls[RELAY]).toMatchObject({ calls: 1, spent: true });
	});
});

describe("the repair tender", () => {
	const whole = fullCondition(RELAY_TENDER_HULL_ID);

	test("there while the relay is being replaced, and at no other time", () => {
		const relay = new RelayVisit();
		const at = (now: number, world = wrecked()) => {
			relay.step(facts({ world, now }));
			return relay.tenderAt({ ...HERE, now }) !== null;
		};
		expect(at(100, newWorld(RELAY_SEED))).toBe(false);
		expect(at(TENDER_HERE - 1)).toBe(false);
		expect(at(TENDER_HERE)).toBe(true);
		expect(at(TENDER_HERE + RELAY_REPAIR_S + 1)).toBe(false);
	});

	test("rides the relay's frame in from its entry, nose to the wreck", () => {
		const relay = new RelayVisit();
		const now = TENDER_HERE + 60;
		relay.step(facts({ world: wrecked(), now }));
		const entry = tenderEntry(HERE.record.seed);
		const { offset, vel } = tenderOffset(entry, 60);
		expect(relay.tenderAt({ ...HERE, now })).toEqual({
			key: TENDER,
			since: TENDER_HERE,
			nose: scale(entry, -1),
			pos: add(relayPos(now), offset),
			vel: add(relayVelocity(PLAN, HERE.contents, now), vel),
		});
	});

	test("needs no scanner to be there or to be hit", () => {
		const relay = new RelayVisit();
		const loadout = stockLoadout("courier");
		relay.step(parked({ loadout }));
		relay.step(parked({ loadout, shot: shotAt(tenderPos(relay), 25) }));
		expect(relay.tenderCondition).not.toEqual(whole);
	});

	test("the pool a shot meets is the side it is seen from", () => {
		const entry = tenderEntry(HERE.record.seed);
		for (const [side, away] of [
			["aft", entry],
			["fore", scale(entry, -1)],
		] as const) {
			const relay = new RelayVisit();
			relay.step(parked());
			const pos = tenderPos(relay);
			const shot = shotAt(pos, 25, add(pos, scale(away, 0.1)));
			const { defender, kill } = relay.step(parked({ shot }));
			expect(relay.tenderCondition).toMatchObject({
				fore: whole.fore,
				aft: whole.aft,
				hull: whole.hull,
				[side]: whole[side] - 25,
			});
			expect(defender?.origin).toBe("defender");
			expect(kill).toBeNull();
			expect(relay.calls[TENDER]).toMatchObject({ calls: 1 });
		}
	});

	test("a miss costs it nothing, and its shields recharge in a pause", () => {
		const relay = new RelayVisit();
		relay.step(parked());
		const shot = shotAt(tenderPos(relay), 25);
		relay.step(parked({ shot: { ...shot, aim: scale(shot.aim, -1) } }));
		expect(relay.tenderCondition).toMatchObject({
			fore: whole.fore,
			aft: whole.aft,
		});
		relay.step(parked({ shot }));
		const pools = () => relay.tenderCondition.fore + relay.tenderCondition.aft;
		const struck = pools();
		for (let s = 0; s < 20; s++) relay.step(parked({ dt: 1 }));
		expect(pools()).toBeGreaterThan(struck);
	});

	test("its kill reports both halves, its own and the relay's set-back, and it is gone", () => {
		const relay = new RelayVisit();
		relay.step(parked());
		const pos = tenderPos(relay);
		const { vel } = relay.tenderAt({ ...HERE, now: PARKED })!;
		const { kill } = relay.step(parked({ shot: shotAt(pos, 1e4) }));
		expect(kill).toEqual({
			target: "tender",
			key: TENDER,
			pos,
			vel,
			transitions: tenderKill(ACTIVE, PARKED, PLAN.watchedStationId),
		});
		expect(relay.tenderAt({ ...HERE, now: PARKED })).toBeNull();
		expect(relay.condition).toBe("repairing");
	});

	test("a new visit starts whole, though its slot keeps its ordinal", () => {
		const relay = new RelayVisit();
		relay.step(parked());
		relay.step(parked({ shot: shotAt(tenderPos(relay), 25) }));
		expect(relay.tenderCondition).not.toEqual(whole);
		const later = 5_000;
		const world = wrecked(100 + later);
		relay.step(facts({ world, now: TENDER_HERE + later }));
		expect(relay.tenderCondition).toEqual(whole);
	});
});

describe("what a visit leaves behind", () => {
	const fought = () => {
		const relay = new RelayVisit();
		relay.step(facts({ shot: shotAt(relayPos(), 25) }));
		relay.step(parked());
		relay.step(parked({ shot: shotAt(tenderPos(relay), 25) }));
		return relay;
	};

	test("an arrival leaves only the calls", () => {
		const relay = fought();
		const { calls } = relay;
		expect(Object.keys(calls)).toEqual([RELAY, TENDER]);
		relay.arrive();
		const fresh = new RelayVisit();
		Object.assign(fresh, { watches: calls });
		expect(relay).toEqual(fresh);
	});

	test("a new flight forgets the calls too", () => {
		const relay = fought();
		relay.arrive();
		relay.forgetCalls();
		expect(relay).toEqual(new RelayVisit());
	});

	test("two arrivals share no state", () => {
		const relay = new RelayVisit();
		relay.step(facts({ shot: shotAt(relayPos(), 25) }));
		expect(new RelayVisit().hull).toBe(RELAY_INTEGRITY);
		expect(length(sub(relay.relayAt(HERE)!.pos, relayPos()))).toBe(0);
	});
});
