import * as THREE from "three";
import type { CarrierKey } from "../../src/carrier-key";
import type { DuelPilot } from "../../src/duel";
import { newFlightLeg } from "../../src/flight-leg";
import { buildHaulerPlans } from "../../src/inter-system-traffic";
import { fullCondition } from "../../src/ship-condition";
import { makeSystem, makeWorld, steadyFrame } from "../../src/sim";
import { TRAFFIC_MATERIALIZE_KM } from "../../src/station-traffic";
import { generateContents } from "../../src/system";
import { add, normalizeOr, sub, v3 } from "../../src/vec3";
import { idleWitchspace } from "../../src/witchspace";
import {
	advanceTo,
	effectiveCarrier,
	type WorldState,
} from "../../src/world-state";
import { idleIncident } from "../helpers/idle-incident";
import { laterCase } from "../helpers/later-case";
import { loadGame } from "./relay-game";

/** https://github.com/jcfischer/seelite/issues/1447 */
export const { armed, binding, record, rowOf } = laterCase(2);
export const DT = 1 / 20;
const nothing = () => {};
const stubs = (...names: string[]) =>
	Object.fromEntries(names.map((name) => [name, nothing]));

/** `Game`'s shipped attack methods beside a freighter under attack. `more` adds
 *  methods and state, and names the stubs that the shipped methods replace. */
export async function attackedGame(
	more: {
		entries?: readonly string[];
		state?: Record<string, unknown>;
		shipped?: readonly string[];
		from?: number;
		armed?: WorldState;
	} = {},
) {
	const world = makeWorld(47);
	const at = more.from ?? binding.lossAtS + 60;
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
			"leaveAttack",
			...(more.entries ?? []),
		],
		{
			...stubs(
				...[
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
				].filter((name) => !more.shipped?.includes(name)),
			),
			world,
			commerceWorld: advanceTo(more.armed ?? armed, at),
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
			comms: { leaveFlight: nothing, talksTo: () => false },
			armedFireGroup: { reset: nothing },
			keys: { clearAll: nothing },
			ejectDown: () => false,
			ejectHold: null,
			witchspace: idleWitchspace(),
			...more.state,
		},
	);
	const { missingShipmentWreck } = await import(
		"../../src/missing-shipment-wreck"
	);
	const pos = missingShipmentWreck(game.commerceWorld, world.system, at)?.pose
		.pos;
	world.ship.pos = add(pos ?? v3(), v3(TRAFFIC_MATERIALIZE_KM / 2, 0, 0));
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
		pilot,
		hitRaider,
		beside,
		row: () => rowOf(game.commerceWorld),
	};
}
