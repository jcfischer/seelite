import { carrierKey } from "../../src/carrier-key";
import { carrierStanding } from "../../src/carrier-standing";
import { shipPose } from "../../src/collision";
import { newFlightLeg } from "../../src/flight-leg";
import type { HoldOutcome } from "../../src/holdings";
import { HULL_SPECS, type HullId } from "../../src/hull";
import { emptyLadderRecord, emptyPending } from "../../src/ladder";
import type { Standing } from "../../src/legal";
import { emptyRequests } from "../../src/requests";
import { type FleetStep, makeWorld, type ShipImpact } from "../../src/sim";
import { newCommander } from "../../src/station-commerce";
import type { TrafficActor } from "../../src/station-traffic";
import { add, v3 } from "../../src/vec3";
import { newWorld, type WorldState } from "../../src/world-state";
import { liveGame } from "./game-methods";

const SEED = 19;
export const START_S = 40_000;
const RANGE_KM = 2;

/** A carrier of this hull whose first instance has this standing at the start. */
export function carrierWith(hullId: HullId, standing: Standing): TrafficActor {
	const { record } = makeWorld(SEED).system;
	for (let ordinal = 0; ordinal < 1_000; ordinal++) {
		const localCarrierId = `station-trade/tr-${ordinal}`;
		const key = carrierKey(record.index, localCarrierId);
		if (
			carrierStanding(record.seed, key, 0, START_S) !== standing ||
			carrierStanding(record.seed, key, 0, START_S + 600) !== standing
		)
			continue;
		return {
			key,
			localCarrierId,
			homeStationId: "station-trade",
			ordinal,
			hullId,
			variant: HULL_SPECS[hullId].variant,
			callsign: `Test ${hullId}`,
			schedule: {
				cycleS: 3_600,
				departureAtS: 100,
				parkedDuty: 0.5,
				awayS: 1_800,
			},
		};
	}
	throw new Error(`no ${standing} carrier`);
}

/** `Game`'s shipped gun, missile and collision paths against one carrier, with everything they say, sound, save or damage written to `heard` in order. */
export async function carrierHitGame(actor: TrafficActor) {
	const heard: unknown[] = [];
	const world = makeWorld(SEED);
	world.gameTime = START_S;
	const station = world.system.bodies.find((b) => b.kind === "station")!;
	world.ship.pos = add(station.pos, v3(500, 0, 0));
	world.ship.vel = v3();
	const leg = newFlightLeg();
	let exit = "";
	Object.defineProperty(leg, "lastExit", {
		get: () => exit,
		set: (text: string) => {
			exit = text;
			heard.push({ exit: text });
		},
	});
	const law = (state: WorldState) => {
		const { heat, witnesses, assaulted } = state.galaxies[0].legalStatus;
		return { heat, witnesses, assaulted };
	};
	const adopted = (game: any, next: WorldState, cause: string) => {
		const wrote = next !== game.commerceWorld;
		game.commerceWorld = next;
		const { condition, recovery } = game.carrierCondition(actor.key);
		heard.push({
			adopt: cause,
			wrote,
			law: law(next),
			condition,
			completesAt: recovery?.completesAt ?? null,
			latest: next.galaxies[0].episodes[actor.key]?.latest ?? null,
		});
	};
	const at = add(world.ship.pos, v3(0, 0, -RANGE_KM));
	const mesh = {
		parent: {} as object | null,
		removeFromParent() {
			mesh.parent = null;
		},
	};
	const game = await liveGame(
		["stepTrafficEngagements", "landMissile", "landFleet", "hailRailValue"],
		{
			world,
			leg,
			commerceWorld: newWorld(SEED),
			commander: newCommander("courier"),
			requests: emptyRequests(),
			ladders: emptyLadderRecord(),
			ladderPending: emptyPending(),
			dead: false,
			condition: { hull: 100 },
			frameBody: null,
			hails: [],
			charges: [],
			hailed: new Map(),
			targetId: actor.key,
			trafficEngagements: new Map(),
			trafficContacts: new Map([
				[actor.key, { id: actor.key, pos: at, velocity: v3(0, 0, -0.05) }],
			]),
			trafficMeshes: new Map([[actor.key, mesh]]),
			trafficRoutes: [
				{
					key: actor.key,
					nose: v3(0, 0, -1),
					up: v3(0, 1, 0),
					visitAwayOrdinal: 7,
				},
			],
			trafficActorByKey: (key: string) =>
				key === actor.key ? actor : undefined,
			aim: v3(0, 0, -1),
			nose: () => v3(0, 0, -1),
			beamAim(this: any) {
				return this.aim;
			},
			weaponOrigin: () => world.ship.pos,
			localFrame: () => v3(),
			localFrameMotion: () => ({ start: v3(), end: v3() }),
			leaveWreck: () => null,
			rememberAssault() {},
			closeAttackSite() {},
			victimFreed() {},
			unregisterContact: (contact: { id: string }) =>
				heard.push({ unregistered: contact.id }),
			takeDamage: (...args: unknown[]) => heard.push({ takeDamage: args }),
			consoleNotify: (...args: unknown[]) => heard.push({ notify: args }),
			sayComms: (...args: unknown[]) => heard.push({ voice: args }),
			detonate: (kill: unknown) => heard.push({ detonate: kill }),
			adoptWorld(this: any, next: WorldState) {
				adopted(this, next, "world");
			},
			adoptHoldings(this: any, outcome: HoldOutcome) {
				this.ladderPending = outcome.holdings.ladderPending;
				adopted(this, outcome.world, outcome.kind);
			},
		},
	);
	const fight = () => game.trafficEngagements.get(actor.key);
	const where = () => fight()?.flight.ship.pos ?? at;
	return {
		game,
		heard,
		fight,
		condition(over: Record<string, number>) {
			const now = fight();
			game.trafficEngagements.set(actor.key, {
				...now,
				condition: { ...now.condition, ...over },
			});
		},
		gun(damage: number, dt = 0.25, onTarget = true) {
			world.gameTime += dt;
			world.ship.pos = add(where(), v3(0, 0, RANGE_KM));
			game.aim = v3(0, 0, onTarget ? -1 : 1);
			game.stepTrafficEngagements(dt, { fired: damage > 0, damage }, []);
		},
		missile(over: Record<string, unknown> = {}) {
			game.landMissile(
				{
					targetId: actor.key,
					pos: add(where(), v3(0, 0, 0.1)),
					nose: v3(0, 0, -1),
					leftS: 5,
					...over,
				},
				{
					id: actor.key,
					pos: where(),
					vel: fight()?.flight.ship.vel ?? v3(0, 0, -0.05),
					radiusKm: 0.05,
				},
			);
		},
		impact(
			meetings: readonly Pick<ShipImpact, "with" | "damage">[],
			projected = !fight(),
		) {
			const pose = shipPose(where(), v3(0, 0, -1), v3(0, 1, 0));
			const step: FleetStep = {
				id: actor.key,
				pos: add(where(), v3(0.01, 0, 0)),
				vel: v3(0.02, 0, 0),
				impacts: meetings.map((meeting) => ({
					ship: true,
					closingKms: 0.2,
					side: "aft",
					resting: false,
					...meeting,
				})),
				ghosts: [],
			};
			game.landFleet(
				[step],
				[{ id: actor.key, projected, motion: { start: pose, end: pose } }],
			);
		},
		snapshot() {
			const now = fight();
			return {
				heard: heard.splice(0),
				fight: now
					? {
							condition: now.condition,
							intent: now.intent,
							phase: now.flight.phase,
							pos: now.flight.ship.pos,
							seed: now.flight.seed,
							voyageOrdinal: now.voyageOrdinal,
							landedFireS: now.landedFireS,
							assaultCharged: now.assaultCharged,
							struckOnce: now.struckOnce,
						}
					: null,
				rail: game.hailRailValue(),
				hails: game.hails.map((h: any) => h.line.text),
				charges: game.charges.map((c: any) => c.text),
				glass: leg.charged,
				canisters: leg.canisters,
				contact: game.trafficContacts.has(actor.key),
				drawn: mesh.parent !== null,
				target: game.targetId,
				combatPay: game.ladderPending.combat,
			};
		},
	};
}

export type CarrierHitGame = Awaited<ReturnType<typeof carrierHitGame>>;
