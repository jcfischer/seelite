import { describe, expect, test } from "bun:test";
import * as THREE from "three";
import type { CarrierKey } from "../src/carrier-key";
import { FLEE_HULL_FRACTION } from "../src/combat-enemy";
import type { DuelPilot } from "../src/duel";
import { newFlightLeg } from "../src/flight-leg";
import { INCIDENT_ATTACK_S } from "../src/incident-attack";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import { fullCondition } from "../src/ship-condition";
import { makeSystem, makeWorld, steadyFrame } from "../src/sim";
import {
	TRAFFIC_DEMATERIALIZE_KM,
	TRAFFIC_MATERIALIZE_KM,
} from "../src/station-traffic";
import { generateContents } from "../src/system";
import { add, length, normalizeOr, sub, v3 } from "../src/vec3";
import { idleWitchspace } from "../src/witchspace";
import {
	advanceTo,
	effectiveCarrier,
	parseWorld,
	serializeWorld,
	type WorldState,
} from "../src/world-state";
import { idleIncident } from "./helpers/idle-incident";
import { laterCase } from "./helpers/later-case";
import { loadGame } from "./lib/relay-game";

/** https://github.com/jcfischer/seelite/issues/1447 */
const { armed, binding, record, rowOf } = laterCase(2);
const DT = 1 / 20;
const nothing = () => {};
const stubs = (...names: string[]) =>
	Object.fromEntries(names.map((name) => [name, nothing]));

async function attackedGame() {
	const world = makeWorld(47);
	const at = binding.lossAtS + 60;
	world.gameTime = at;
	world.system = makeSystem(record, at);
	const actor = buildHaulerPlans(world.galaxy, record.index, (i) =>
		generateContents(world.galaxy.systems[i]),
	)
		.map((p) => p.actor)
		.find((a) => a.key === binding.key)!;
	const heard: unknown[] = [];
	const raiderPos = () => game.leg.encounter.raider.flight.ship.pos;
	const aim = () => normalizeOr(sub(raiderPos(), world.ship.pos), v3(0, 0, -1));
	const game = await loadGame(
		[
			"advanceShipmentClock",
			"openAttackSite",
			"stepRaider",
			"stepEngagedTraffic",
			"resetFlightToStart",
			"saveEnvelope",
			"noticeDestroyed",
		],
		{
			...stubs(
				"abortSystemSweep",
				"applyOcclusion",
				"clearArrivalRift",
				"clearSystemScopedState",
				"disposeDrawnDerelict",
				"dropPointer",
				"ensureTrafficActors",
				"faceTheStar",
				"flownFullCondition",
				"forgetTrafficContact",
				"rebuildSystem",
				"selectBootTarget",
				"setLocalFrame",
				"setWitchspace",
				"showVictim",
				"syncCargoContacts",
				"syncWreckContacts",
				"commanderRecord",
				"applyCarrierTransition",
				"hailTrafficCarrier",
			),
			world,
			commerceWorld: advanceTo(armed, at),
			leg: newFlightLeg(),
			dock: { phase: "flying" },
			dead: false,
			combatRig: null,
			openingActive: false,
			targetId: null,
			condition: fullCondition("courier"),
			trafficEngagements: new Map(),
			trafficContacts: new Map(),
			trafficMeshes: new Map(),
			derelictMeshes: new Map(),
			wreckContacts: new Map(),
			orientation: new THREE.Quaternion(),
			freighterIncident: idleIncident(),
			trafficCandidates: () => [actor],
			trafficActorByKey: (key: CarrierKey) =>
				key === binding.key ? actor : undefined,
			trafficHomeRecord: () => record,
			carrierCondition: (key: CarrierKey) =>
				effectiveCarrier(
					game.commerceWorld.galaxies[0],
					key,
					game.world.gameTime,
				),
			legalStatus: () => ({}),
			adoptWorld(next: WorldState) {
				game.commerceWorld = next;
			},
			detonate: (kill: { key: CarrierKey }) => heard.push(kill.key),
			takeDamage: () => heard.push("pilot hit"),
			nose: () => v3(0, 0, -1),
			beamAim: () => aim(),
			weaponOrigin: () => game.world.ship.pos,
			assistFrameMotion: () => steadyFrame(v3()),
			missileCombat: { reset: nothing },
			miningRig: { reset: nothing },
			pirateRelay: { arrive: nothing, forgetCalls: nothing },
			dockingComputer: { disengage: nothing },
			computerFollower: { reset: nothing },
			comms: { leaveFlight: nothing },
			armedFireGroup: { reset: nothing },
			keys: { clearAll: nothing },
			ejectDown: () => false,
			ejectHold: null,
			witchspace: idleWitchspace(),
		},
	);
	const { missingShipmentWreck } = await import(
		"../src/missing-shipment-wreck"
	);
	const { pos } = missingShipmentWreck(
		game.commerceWorld,
		world.system,
		at,
	)!.pose;
	world.ship.pos = add(pos, v3(TRAFFIC_MATERIALIZE_KM / 2, 0, 0));
	world.ship.vel = v3();
	game.advanceShipmentClock();
	game.openAttackSite();
	const victim = () => game.trafficEngagements.get(binding.key);
	const pilot = (): DuelPilot => ({
		ship: world.ship,
		nose: v3(0, 0, -1),
		aimOrigin: world.ship.pos,
		aimNose: v3(0, 0, -1),
		hull: 100,
		frame: steadyFrame(v3()),
		solids: [],
	});
	const shot = { fired: false, damage: 0 };
	const fly = (seconds: number, until = () => false) => {
		for (let s = 0; s < seconds && !until(); s += DT) {
			game.stepRaider(DT, shot, []);
			game.stepEngagedTraffic(pilot(), shot, DT);
		}
	};
	const beside = (km: number) => {
		world.ship.pos = add(raiderPos(), v3(km, 0, 0));
	};
	const hitRaider = () => {
		beside(3);
		game.stepRaider(DT, { fired: true, damage: 1 }, []);
	};
	return {
		game,
		heard,
		victim,
		fly,
		hitRaider,
		beside,
		row: () => rowOf(game.commerceWorld),
	};
}

describe("a flight that ends during an attack", () => {
	test("a reset gives the attack back as the fight left it", async () => {
		const { game, victim, fly, row } = await attackedGame();
		const taken = row().attack!.scene!.freighter.condition;
		fly(100);
		const { condition } = victim();
		expect(condition).not.toEqual(taken);
		const at = game.world.gameTime;
		game.resetFlightToStart();
		expect(row().clock).toEqual({ sinceS: at, leftS: INCIDENT_ATTACK_S - 60 });
		expect(row().attack!.scene!.freighter.condition).toEqual(condition);
		expect(game.leg.encounter).toBeNull();
		expect(victim()).toBeUndefined();
	});

	test("the world a dying pilot leaves holds the fight as it was", async () => {
		const { game, victim, fly } = await attackedGame();
		fly(100);
		game.condition = { ...game.condition, hull: 0 };
		game.onDeath = nothing;
		game.noticeDestroyed({ kind: "gunfire", name: "x" });
		expect(game.dead).toBe(true);
		const { world } = game.saveEnvelope();
		const kept = rowOf(
			parseWorld(JSON.parse(JSON.stringify(serializeWorld(world)))),
		);
		expect(kept.attack!.scene!.freighter.condition).toEqual(victim().condition);
	});
});

describe("the raider once its freighter is gone", () => {
	const killed = async () => {
		const flown = await attackedGame();
		flown.fly(INCIDENT_ATTACK_S * 2, () => {
			if (flown.row().phase === "attacked") flown.beside(3);
			return flown.row().phase === "lost";
		});
		expect(flown.row().phase).toBe("lost");
		expect(flown.heard).toEqual([binding.key]);
		return flown;
	};

	test("runs from a pilot who leaves it alone", async () => {
		const { game, heard, fly } = await killed();
		fly(200, () => !game.leg.encounter);
		expect(game.leg.encounter).toBeNull();
		expect(heard).not.toContain("pilot hit");
	});

	test("turns on a pilot who shoots it", async () => {
		const { game, heard, fly, hitRaider } = await killed();
		fly(1);
		expect(game.leg.encounter.raider.flight.phase).toBe("flee");
		hitRaider();
		expect(game.raiderHuntsPilot()).toBe(true);
		fly(120, () => heard.includes("pilot hit"));
		expect(heard).toContain("pilot hit");
	});
});

describe("a raider beaten before its time is up", () => {
	const beaten = async (from: (flown: Flown) => void) => {
		const flown = await attackedGame();
		const { game } = flown;
		from(flown);
		const { raider } = game.leg.encounter;
		const hull = (raider.condition.hullMax * FLEE_HULL_FRACTION) / 2;
		game.leg.encounter = {
			...game.leg.encounter,
			raider: { ...raider, condition: { ...raider.condition, hull } },
		};
		flown.fly(game.leg.attackSite.paceS - 5, () => !game.leg.encounter);
		return flown;
	};
	type Flown = Awaited<ReturnType<typeof attackedGame>>;

	test.each<[string, (flown: Flown) => void]>([
		["from a pilot who stays near", ({ hitRaider }) => hitRaider()],
		["from the freighter alone", () => {}],
	])("flees %s, and the freighter goes free", async (_, from) => {
		const { game, row, heard } = await beaten(from);
		expect(row().phase).toBe("freed");
		expect(game.leg.encounter).toBeNull();
		expect(game.leg.attackSite).toBeNull();
		expect(heard).not.toContain(binding.key);
	});
});

describe("a raider the pilot has provoked", () => {
	test("follows a pilot who runs, and frees nobody while it still fights", async () => {
		const { game, row, fly, hitRaider, beside } = await attackedGame();
		hitRaider();
		expect(game.leg.attackSite.provoked).toBe(true);
		beside(60);
		const gap = () =>
			length(
				sub(game.leg.encounter.raider.flight.ship.pos, game.world.ship.pos),
			);
		const before = gap();
		fly(20);
		expect(gap()).toBeLessThan(before);
		expect(row().phase).toBe("attacked");
		expect(game.leg.encounter.phase).toBe("duel");
	});

	const lured = async () => {
		const flown = await attackedGame();
		flown.hitRaider();
		flown.beside(60);
		flown.fly(40);
		flown.game.leg.regime = "cruise";
		flown.fly(1);
		expect(flown.game.leg.attackSite.provoked).toBe(false);
		return flown;
	};

	test("lured away and left by a cruise, breaks off when its time is up", async () => {
		const { game, row, fly, heard } = await lured();
		let freed = 0;
		const adopt = game.adoptWorld;
		game.adoptWorld = (next: WorldState) => {
			if (row().phase === "attacked" && rowOf(next).phase === "freed") freed++;
			adopt(next);
		};
		fly(game.leg.attackSite.paceS - 5);
		expect(row().phase).toBe("attacked");
		fly(120);
		expect(freed).toBe(1);
		expect(row().phase).toBe("freed");
		expect(heard).not.toContain(binding.key);
		expect(game.leg.encounter).toBeNull();
		expect(game.leg.attackSite).toBeNull();
		expect(game.commerceWorld.galaxies[0].missingShipments).toHaveLength(1);
	});

	test("lured away, still leaves the time that was left to the timeline", async () => {
		const { game, row, victim } = await lured();
		const { leftS } = row().clock!;
		game.world.ship.pos = add(
			victim().flight.ship.pos,
			v3(TRAFFIC_DEMATERIALIZE_KM + 1, 0, 0),
		);
		game.advanceShipmentClock();
		expect(row()).toMatchObject({
			phase: "attacked",
			clock: { sinceS: game.world.gameTime, leftS },
		});
		expect(game.leg.attackSite).toBeNull();
		const due = game.world.gameTime + leftS;
		expect(rowOf(advanceTo(game.commerceWorld, due)).phase).toBe("lost");
	});

	test("in gun range when its time is up, goes on firing and can win", async () => {
		const { game, row, fly } = await attackedGame();
		fly(game.leg.attackSite.paceS - 10);
		game.leg.attackSite = { ...game.leg.attackSite, paceS: 0 };
		fly(DT);
		expect(row().phase).toBe("attacked");
		fly(INCIDENT_ATTACK_S, () => row().phase !== "attacked");
		expect(row().phase).toBe("lost");
	});
});
