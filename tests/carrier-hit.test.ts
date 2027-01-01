import { describe, expect, test } from "bun:test";
import {
	type CarrierConsequence,
	type CarrierHit,
	type CarrierOffence,
	hitCarrier,
	offenceExit,
} from "../src/carrier-hit";
import type { HullId } from "../src/hull";
import { PLAYER_KILL } from "../src/raider-wreck";
import { PLAYER_SHIP_ID, type ShipImpact } from "../src/sim";
import {
	ASSAULT_FIRE_S,
	type Engagement,
	engage,
	impactCause,
} from "../src/traffic-engagement";
import { v3 } from "../src/vec3";
import type { OperationalCondition } from "../src/world-state";
import { carrierWith } from "./lib/carrier-hit-game";

const NOW = 5_000;
const LETHAL = 1e6;

const fightWith = (
	hullId: HullId = "freighter",
	over: Partial<Engagement> = {},
	byPilot = true,
): Engagement => ({
	...engage(
		{
			key: carrierWith(hullId, "clean").key,
			hullId,
			pos: v3(0, 0, -2),
			vel: v3(),
			nose: v3(0, 0, -1),
			up: v3(0, 1, 0),
			voyageOrdinal: 3,
		},
		1,
		{ assaultAlreadyCharged: false, byPilot },
	),
	...over,
});

const bared = (fight: Engagement): Engagement => ({
	...fight,
	condition: { ...fight.condition, fore: 0, aft: 0 },
});

const land = (
	fight: Engagement,
	hit: CarrierHit,
	condition: OperationalCondition = "operational",
) =>
	hitCarrier(fight, hit, {
		actor: carrierWith(fight.hullId, "clean"),
		condition,
		now: NOW,
	});

const gun = (damage: number, dt = 0.1): CarrierHit => ({
	by: "gun",
	pilot: {
		ship: { pos: v3(), vel: v3() },
		nose: v3(0, 0, -1),
		aimOrigin: v3(),
		aimNose: v3(0, 0, -1),
		hull: 100,
		frame: { start: v3(), end: v3() },
		solids: [],
	},
	shot: { fired: damage > 0, damage },
	dt,
});

const missile = (damage: number, from = v3(), byPilot = true): CarrierHit => ({
	by: "missile",
	from,
	damage,
	byPilot,
});

const impact = (
	meetings: readonly [met: string, damage: number][],
	pilotDead = false,
): CarrierHit => ({
	by: "impact",
	step: {
		pos: v3(1, 2, 3),
		vel: v3(4, 5, 6),
		impacts: meetings.map(
			([met, damage]): ShipImpact => ({
				with: met,
				damage,
				ship: true,
				closingKms: 1,
				side: "fore",
				resting: false,
			}),
		),
	},
	pilotDead,
});

const RAM: [string, number] = [PLAYER_SHIP_ID, 5];

const said = (consequences: readonly CarrierConsequence[]) =>
	consequences.map((c) => {
		if (c.kind === "offence") return c.offence;
		return c.kind === "transition" ? c.event.kind : c.kind;
	});

const causes = (consequences: readonly CarrierConsequence[]) =>
	consequences.flatMap((c) =>
		c.kind === "transition" && c.event.kind !== "repair-start"
			? [c.event.cause]
			: [],
	);

describe("one order of consequences, whatever delivered the hit", () => {
	test("the victim hails before its loss is written, and the kill is charged after the wreck", () => {
		const shot = land(fightWith(), gun(LETHAL));
		expect(said(shot.consequences)).toEqual([
			"hail",
			"destroy",
			"wreck",
			"destroyed",
		]);
		expect(shot.lost).toBe(true);
		expect(causes(shot.consequences)).toEqual([PLAYER_KILL]);
	});

	test("the clock's charge comes between the hail and the loss", () => {
		const shot = land(fightWith(), gun(LETHAL, ASSAULT_FIRE_S));
		expect(said(shot.consequences)).toEqual([
			"hail",
			"assault",
			"destroy",
			"wreck",
			"destroyed",
		]);
	});

	test("a hull strike diverts, then is charged, and the fight goes on", () => {
		for (const hit of [gun(1), missile(1)]) {
			const { lost, consequences } = land(
				bared(
					fightWith("freighter", { struckOnce: true, assaultCharged: true }),
				),
				hit,
			);
			expect(said(consequences)).toEqual(["disable", "repair-start", "struck"]);
			expect(causes(consequences)).toEqual([PLAYER_KILL]);
			expect(lost).toBe(false);
		}
	});

	test("a carrier on its way home is not diverted twice, and its kill interrupts the repair", () => {
		const fight = bared(
			fightWith("freighter", { struckOnce: true, assaultCharged: true }),
		);
		expect(land(fight, missile(1), "repairing").consequences).toEqual([]);
		expect(
			said(land(fight, missile(LETHAL), "repairing").consequences),
		).toEqual(["interrupt", "destroy", "wreck", "destroyed"]);
	});

	test("shields alone write nothing to the world", () => {
		for (const hit of [gun(1), missile(1), impact([RAM])])
			expect(
				land(
					fightWith("freighter", { struckOnce: true, assaultCharged: true }),
					hit,
				).consequences,
			).toEqual([]);
	});
});

describe("the gun", () => {
	test("a frame that lands nothing changes no condition and says nothing", () => {
		const fight = fightWith();
		const { fight: after, consequences } = land(fight, gun(0));
		expect(consequences).toEqual([]);
		expect(after.condition).toMatchObject({
			fore: fight.condition.fore,
			aft: fight.condition.aft,
			hull: fight.condition.hull,
		});
		expect(after.struckOnce).toBe(false);
	});

	test("an armed hull's return fire comes back first", () => {
		const fight = fightWith("patrol", {});
		fight.flight = {
			...fight.flight,
			nose: v3(0, 0, 1),
			phase: "attack",
		};
		let now = fight;
		let returned: readonly CarrierConsequence[] = [];
		for (let i = 0; i < 200 && returned.length === 0; i++) {
			const step = land(now, gun(0));
			now = step.fight;
			returned = step.consequences;
		}
		expect(returned).toEqual([
			{ kind: "return-fire", amount: expect.any(Number), side: "fore" },
		]);
	});
});

describe("a missile", () => {
	test("strikes the side it came from and is the first hit once", () => {
		const fight = fightWith();
		const astern = land(fight, missile(7, v3()));
		expect(fight.condition.aft - astern.fight.condition.aft).toBe(7);
		expect(astern.fight.condition.fore).toBe(fight.condition.fore);
		expect(said(astern.consequences)).toContain("hail");
		const ahead = land(astern.fight, missile(7, v3(0, 0, -9)));
		expect(fight.condition.fore - ahead.fight.condition.fore).toBe(7);
		expect(said(ahead.consequences)).not.toContain("hail");
	});

	test("the pilot's is assault with the first hit, before the loss, and once", () => {
		const first = land(fightWith(), missile(1));
		expect(first.consequences).toEqual([
			{ kind: "hail" },
			{ kind: "offence", offence: "assault", act: "missile hit" },
		]);
		expect(first.fight.assaultCharged).toBe(true);
		expect(land(first.fight, missile(1)).consequences).toEqual([]);
		expect(said(land(fightWith(), missile(LETHAL)).consequences)).toEqual([
			"hail",
			"assault",
			"destroy",
			"wreck",
			"destroyed",
		]);
	});

	test("one the pilot did not fire is nobody's offence, on any rung", () => {
		const absorbed = land(
			fightWith("patrol", {}, false),
			missile(1, v3(), false),
		);
		expect(absorbed.consequences).toEqual([]);
		expect(absorbed.fight).toMatchObject({
			assaultCharged: false,
			struckOnce: false,
			intent: "civilian",
		});
		const other = {
			causeKind: "missile",
			actorId: "unrecorded",
			playerRole: "none",
		} as const;
		const struck = land(bared(fightWith()), missile(1, v3(), false));
		expect(said(struck.consequences)).toEqual(["disable", "repair-start"]);
		expect(causes(struck.consequences)).toEqual([other]);
		const killed = land(fightWith(), missile(LETHAL, v3(), false));
		expect(said(killed.consequences)).toEqual(["destroy", "wreck"]);
		expect(causes(killed.consequences)).toEqual([other]);
	});

	test("leaves a charge already paid latched, whoever fired it", () => {
		const paid = fightWith("freighter", {
			assaultCharged: true,
			struckOnce: true,
		});
		for (const byPilot of [true, false]) {
			const { fight, consequences } = land(paid, missile(1, v3(), byPilot));
			expect(consequences).toEqual([]);
			expect(fight).toMatchObject({ assaultCharged: true, struckOnce: true });
		}
	});

	test("turns an armed hull running from someone else's collision on the pilot", () => {
		const fight = fightWith("patrol", {}, false);
		expect(fight.intent).toBe("civilian");
		expect(land(fight, missile(1)).fight.intent).toBe("attacker");
	});
});

describe("an attack that was meant", () => {
	const after = (landedFireS: number, hit: CarrierHit) =>
		land(fightWith("freighter", { landedFireS }), hit).meant;

	test("is fire that has landed for long enough, once", () => {
		expect(after(0, gun(0.01))).toBe(false);
		expect(after(0, gun(0.01, ASSAULT_FIRE_S))).toBe(true);
		expect(after(ASSAULT_FIRE_S - 0.2, gun(0.01))).toBe(false);
		expect(after(ASSAULT_FIRE_S - 0.05, gun(0.01))).toBe(true);
		expect(after(ASSAULT_FIRE_S - 0.05, gun(0))).toBe(false);
		expect(after(ASSAULT_FIRE_S, gun(0.01))).toBe(false);
	});

	test("is a stray hit on a bared hull no more than on a shield", () => {
		expect(land(bared(fightWith()), gun(0.01)).meant).toBe(false);
	});

	test("is the pilot's own missile, and never a collision", () => {
		expect(after(0, missile(1))).toBe(true);
		expect(after(0, missile(1, v3(), false))).toBe(false);
		expect(after(0, impact([RAM]))).toBe(false);
	});
});

describe("an impact", () => {
	test("leaves the ship where the meeting did, and hails and charges nobody", () => {
		const { fight, consequences } = land(fightWith(), impact([RAM]));
		expect(fight.flight.ship).toEqual({ pos: v3(1, 2, 3), vel: v3(4, 5, 6) });
		expect(fight.struckOnce).toBe(false);
		expect(consequences).toEqual([]);
	});

	test("with nothing met, only moves it", () => {
		const fight = fightWith();
		const moved = land(fight, impact([]));
		expect(moved.fight.condition).toEqual(fight.condition);
		expect(moved.fight.flight.ship.pos).toEqual(v3(1, 2, 3));
		expect(moved.consequences).toEqual([]);
	});

	test("only the pilot's own hull gives an armed carrier cause", () => {
		const fight = fightWith("patrol", {}, false);
		expect(land(fight, impact([["station", 1]])).fight.intent).toBe("civilian");
		expect(land(fight, impact([["station", 1], RAM])).fight.intent).toBe(
			"attacker",
		);
	});

	test("a divert is named for the worst meeting, and a dead pilot is not told", () => {
		const fight = bared(fightWith());
		const met = land(fight, impact([["station", 9], RAM]));
		expect(met.fight.condition.hull).toBe(fight.condition.hull - 14);
		expect(said(met.consequences)).toEqual(["disable", "repair-start", "exit"]);
		expect(causes(met.consequences)).toEqual([impactCause("station")]);
		expect(met.consequences.at(-1)).toEqual({
			kind: "exit",
			text: "Test freighter disabled in a collision — running home",
		});
		expect(said(land(fight, impact([RAM], true)).consequences)).toEqual([
			"disable",
			"repair-start",
		]);
	});

	test("a kill leaves the wreck and no offence, whoever is left to read it", () => {
		for (const pilotDead of [false, true]) {
			const { lost, consequences } = land(
				fightWith(),
				impact([[PLAYER_SHIP_ID, LETHAL]], pilotDead),
			);
			expect(lost).toBe(true);
			expect(said(consequences)).toEqual(["destroy", "wreck", "exit"]);
			expect(causes(consequences)).toEqual([impactCause(null)]);
			expect(consequences.at(-1)).toEqual({
				kind: "exit",
				text: "Test freighter destroyed in a collision",
			});
		}
	});
});

test("an offence's exit line says whether it was charged", () => {
	const carrier = { callsign: "Porter TR-01", name: "Xelale" };
	const done: CarrierOffence[] = [
		{ kind: "offence", offence: "assault", act: "sustained fire" },
		{ kind: "offence", offence: "assault", act: "missile hit" },
		{ kind: "offence", offence: "struck" },
		{ kind: "offence", offence: "destroyed" },
	];
	const lines = done.flatMap((o) => [
		offenceExit(o, carrier, true),
		offenceExit(o, carrier, false),
	]);
	expect(lines).toEqual([
		"Xelale — sustained fire on a citizen, and that is an offence",
		"Xelale — sustained fire",
		"Xelale — missile hit on a citizen, and that is an offence",
		"Xelale — missile hit",
		"Porter TR-01 disabled — running home, and that is an offence",
		"Porter TR-01 disabled — running home",
		"Porter TR-01 destroyed — an offence",
		"Porter TR-01 destroyed",
	]);
});
