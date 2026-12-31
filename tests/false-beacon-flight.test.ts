import { describe, expect, test } from "bun:test";
import { CommsControl } from "../src/comms-control";
import type { Presence } from "../src/conversation";
import { BEACON_REPEAT_S } from "../src/distress-call";
import { type Encounter, stepEncounter } from "../src/encounter";
import type { TrapMode } from "../src/false-beacon";
import { INCIDENT_ATTACK_S } from "../src/incident-attack";
import { INTERDICTION_RANGE_KM } from "../src/interdiction";
import { shipmentHandoffs } from "../src/missing-shipment-handoff";
import { lostFreighterId } from "../src/missing-shipment-wreck";
import { DISTRESS_LINES } from "../src/pilot-lines";
import {
	TRAFFIC_DEMATERIALIZE_KM,
	TRAFFIC_MATERIALIZE_KM,
} from "../src/station-traffic";
import { add, length, sub, v3 } from "../src/vec3";
import { advanceTo, parseWorld, serializeWorld } from "../src/world-state";
import { arrival } from "./helpers/trap-case";
import { attackedGame, binding, DT, record } from "./lib/attack-game";

/** https://github.com/jcfischer/seelite/issues/1452 */
const beacon = lostFreighterId(record.index);
const logged = (text: string) => `${DISTRESS_LINES.name}: ${text}`;

async function flight(mode: TrapMode, state: Record<string, unknown> = {}) {
	const armed = arrival(mode);
	const played: string[] = [];
	const flown = await attackedGame({
		armed,
		from: armed.gameTime,
		entries: [
			"stepDistress",
			"commsPresence",
			"hailTarget",
			"reachParty",
			"radioOpen",
			"lostWreck",
			"springTrap",
			"listRaider",
		],
		state: {
			flownHull: "courier",
			radioFitted: true,
			deckSettled: true,
			distressHeardAtS: Number.NEGATIVE_INFINITY,
			hails: [],
			raiderContact: { id: "raider", pos: v3(), velocity: v3() },
			raiderListed: false,
			registerContact: () => {},
			slotOperational(this: any, key: string) {
				return this.carrierCondition(key).condition === "operational";
			},
			tenderContact: { id: "tender" },
			trafficRoutes: [],
			radioOnScreen: () => true,
			legalStatus: () => flown.game.commerceWorld.galaxies[0].legalStatus,
			play: ({ kind }: { kind: string }) => played.push(kind),
			consoleNotify: () => played.push("message"),
			bodyFor: (id: string) => ({
				id,
				kind: "beacon",
				name: "Distress beacon",
				pos: flown.game.lostWreck()?.pose.pos ?? flown.game.world.ship.pos,
			}),
			...state,
		},
	});
	const { game } = flown;
	game.comms = new CommsControl({
		gameTime: () => game.world.gameTime,
		fitted: () => game.radioFitted,
		inFlight: () => game.radioOpen(),
		onScreen: () => true,
		missileIncoming: () => false,
		who: (id): Presence => game.commsPresence(id),
		targetId: () => game.targetId,
		target: () => (game.targetId ? game.hailTarget(game.targetId) : null),
		reach: (id) => game.reachParty(id),
		facts: () => ({ own: {}, record: {}, reports: [], found: new Set() }),
		requestDocking: () => "",
		offerAid: () => "",
		answerDemand: () => "",
		hearReport: () => {},
		shipSays: () => {},
		tone: (sound) =>
			sound === "distress" ? game.soundDistress() : game.consoleNotify(),
	});
	const steps = (seconds: number) => {
		for (let s = 0; s < seconds; s += 0.5) {
			game.world.gameTime += 0.5;
			game.advanceShipmentClock();
			game.openAttackSite();
			game.comms.step(0.5);
			game.stepDistress();
		}
	};
	const log = () =>
		game.hails.map((h: { line: { text: string } }) => h.line.text);
	return { ...flown, game, played, steps, log };
}

async function far(mode: TrapMode, state?: Record<string, unknown>) {
	const flown = await flight(mode, state);
	const { game } = flown;
	game.commerceWorld = arrival(mode);
	game.leg.attackSite = null;
	game.leg.encounter = null;
	game.leg.encounterView = null;
	game.trafficEngagements.clear();
	game.targetId = null;
	const { pos } = game.lostWreck().pose;
	game.world.ship.pos = add(pos, v3(5e5, 0, 0));
	game.wreckContacts.set(beacon, { kind: "beacon" });
	return flown;
}

type Far = Awaited<ReturnType<typeof far>>;

describe("a real and a false call sound the same", () => {
	const seen = ({ game, played, log }: Far) => ({
		screen: game.comms.screen(),
		note: game.comms.shipNote,
		missed: game.comms.missedCalls,
		beacon: game.lostWreck()?.pose,
		log: log(),
		played: [...played],
	});
	const pair = async (state?: Record<string, unknown>) => {
		const flights = [
			await far("trap-may-come", state),
			await far("always-real", state),
		];
		return {
			flights,
			both: (act: (flown: Far) => void) => {
				for (const flown of flights) act(flown);
				const [trap, real] = flights.map(seen);
				expect(trap).toEqual(real);
				return trap;
			},
		};
	};

	test("when they are answered, and hailed again and again", async () => {
		const { both } = await pair();
		expect(both(({ steps }) => steps(1)).log).toEqual([
			logged(DISTRESS_LINES.mayday),
		]);
		both(({ game }) => game.comms.choose("answer"));
		for (let i = 0; i < 20; i++) both(({ steps }) => steps(1));
		both(({ game }) => {
			game.comms.choose("end");
			game.targetId = beacon;
		});
		const { played } = both(({ steps }) => steps(BEACON_REPEAT_S * 3));
		expect(played.length).toBeGreaterThan(2);
		for (let i = 0; i < 3; i++) {
			const again = both(({ game, steps }) => {
				game.comms.talk();
				steps(1);
			});
			expect(again.screen.line.text).toBe(DISTRESS_LINES.again);
			both(({ steps }) => steps(10));
			both(({ game }) => game.comms.choose(game.comms.screen().rows[0].id));
			both(({ steps }) => steps(20));
		}
	});

	test("when nobody answers", async () => {
		const { both } = await pair();
		for (let i = 0; i < 20; i++) both(({ steps }) => steps(5));
		expect(both(() => {}).missed).toHaveLength(1);
	});

	test("in a ship without a screen for calls", async () => {
		const { both } = await pair({ flownHull: "freighter", radioFitted: false });
		expect(both(({ steps }) => steps(1)).note).toBe(
			logged(DISTRESS_LINES.mayday),
		);
		both(({ steps }) => steps(60));
	});

	test("to a pilot who is still talking when the time is up", async () => {
		const { both, flights } = await pair();
		both(({ steps }) => steps(1));
		both(({ game }) => game.comms.choose("answer"));
		for (const { game, steps } of flights) {
			steps(INCIDENT_ATTACK_S - 62);
			expect(game.comms.screen().state).toBe("talk");
			steps(1.5);
			expect(game.comms.screen().line.text).toBe("The signal stopped.");
		}
		const [trap, real] = flights;
		expect(trap.game.comms.screen()).toEqual(real.game.comms.screen());
	});
});

describe("a pilot who comes to help", () => {
	const near = async (mode: TrapMode = "trap-may-come") => {
		const flown = await far(mode);
		const { game, steps } = flown;
		steps(1);
		game.targetId = beacon;
		const { pos } = game.lostWreck().pose;
		game.leg.regime = "cruise";
		const arrive = (km: number) => {
			game.world.ship.pos = add(pos, v3(km, 0, 0));
			steps(0.5);
		};
		return { ...flown, arrive };
	};
	const raiderKm = ({ game }: { game: any }) =>
		length(sub(game.leg.encounter.raider.flight.ship.pos, game.world.ship.pos));

	test("finds one raider where the beacon was, and no freighter", async () => {
		const flown = await near();
		const { game, arrive, row, log, victim } = flown;
		arrive(TRAFFIC_MATERIALIZE_KM + 100);
		expect(row().attack!.trap).toBe(true);
		const said = log();
		const { slot } = row().attack!;
		arrive(TRAFFIC_MATERIALIZE_KM - 100);
		expect(row()).toBeUndefined();
		expect(game.lostWreck()).toBeNull();
		expect(game.leg.attackSite).toBeNull();
		expect(victim()).toBeUndefined();
		expect(game.leg.encounter).toMatchObject({
			origin: "trap",
			phase: "duel",
			slot: { key: slot },
		});
		expect(game.targetId).toBe(slot);
		expect(game.leg.encounterView).toMatchObject({ key: slot });
		expect(raiderKm(flown)).toBeCloseTo(TRAFFIC_MATERIALIZE_KM - 100, -1);
		expect(log()).toEqual(said);
	});

	test("finds nobody when that raider has been destroyed since", async () => {
		const { game, arrive } = await near();
		game.slotOperational = () => false;
		arrive(TRAFFIC_MATERIALIZE_KM - 100);
		expect(game.leg.encounter).toBeNull();
		expect(game.targetId).toBe(beacon);
	});

	test("keeps another target", async () => {
		const { game, arrive } = await near();
		game.targetId = "elsewhere";
		arrive(TRAFFIC_MATERIALIZE_KM - 100);
		expect(game.leg.encounter.origin).toBe("trap");
		expect(game.targetId).toBe("elsewhere");
	});

	const sprung = async () => {
		const flown = await near();
		flown.arrive(TRAFFIC_MATERIALIZE_KM - 100);
		return flown;
	};

	test("is not attacked in cruise, or until the raider can reach", async () => {
		const { game, beside, fly, heard } = await sprung();
		beside(3);
		fly(5);
		expect(game.leg.encounter.origin).toBe("trap");
		game.leg.regime = "normal";
		beside(INTERDICTION_RANGE_KM + 1);
		fly(5);
		expect(game.leg.encounter.origin).toBe("trap");
		expect(heard).toEqual([]);
	});

	test("is attacked once out of cruise beside it", async () => {
		const { game, beside, fly, heard } = await sprung();
		game.leg.regime = "normal";
		beside(3);
		fly(120, () => heard.includes("pilot hit"));
		expect(game.leg.encounter.origin).toBe("provoked");
		expect(heard).toContain("pilot hit");
	});

	test("escapes by turning away, and by cruise once the fight is on", async () => {
		const away = await sprung();
		away.beside(TRAFFIC_DEMATERIALIZE_KM - 1);
		away.fly(DT);
		expect(away.game.leg.encounter).not.toBeNull();
		away.beside(TRAFFIC_DEMATERIALIZE_KM + 1);
		away.fly(DT);
		expect(away.game.leg.encounter).toBeNull();
		expect(away.game.leg.lastExit).toStartWith("escaped ");
		const fled = await sprung();
		fled.game.leg.regime = "normal";
		fled.beside(3);
		fled.fly(1);
		fled.game.leg.regime = "cruise";
		fled.fly(DT);
		expect(fled.game.leg.encounter).toBeNull();
	});

	test("turns the raider by a hit before it has moved", async () => {
		const { game } = await sprung();
		game.provokeRaider();
		expect(game.leg.encounter.origin).toBe("provoked");
	});

	describe("leaves no line in the Journal when the call was false", () => {
		type Near = Awaited<ReturnType<typeof near>>;
		const hit = ({ game, hitRaider }: Near) => {
			hitRaider();
			expect(game.leg.encounter.origin).toBe("provoked");
		};
		const destroy = (flown: Near) => {
			const { encounter } = flown.game.leg;
			const { raider } = encounter;
			const condition = { ...raider.condition, fore: 0, aft: 0, hull: 0.5 };
			flown.game.leg.encounter = {
				...encounter,
				raider: { ...raider, condition },
			};
			flown.hitRaider();
			expect(flown.game.leg.encounter).toBeNull();
		};
		const linesAfter = async (mode: TrapMode, act: (flown: Near) => void) => {
			const flown = await near(mode);
			const { game, arrive } = flown;
			arrive(TRAFFIC_MATERIALIZE_KM - 100);
			game.leg.regime = "normal";
			act(flown);
			const now = game.world.gameTime + 3 * 86_400;
			const saved = parseWorld(
				JSON.parse(JSON.stringify(serializeWorld(game.commerceWorld))),
			);
			return shipmentHandoffs(advanceTo(saved, now), null, now);
		};

		test("and the pilot hit its raider", async () => {
			expect(await linesAfter("trap-may-come", hit)).toEqual([]);
		});

		test("and the pilot destroyed its raider, unlike a real one", async () => {
			expect(await linesAfter("trap-may-come", destroy)).toEqual([]);
			const [saved] = await linesAfter("always-real", destroy);
			expect(saved.lines[0]).toEndWith("You fought off its attacker.");
		});
	});

	test("finds no second raider after a save", async () => {
		const { game, steps, row } = await sprung();
		game.commerceWorld = parseWorld(
			JSON.parse(JSON.stringify(serializeWorld(game.commerceWorld))),
		);
		game.leg.encounter = null;
		steps(5);
		expect(row()).toBeUndefined();
		expect(game.leg.encounter).toBeNull();
	});

	test("meets a fighting freighter at a real one", async () => {
		const { game, arrive, victim } = await near("always-real");
		arrive(TRAFFIC_MATERIALIZE_KM - 100);
		expect(game.leg.encounter.origin).toBe("attack");
		expect(victim()).toBeDefined();
		expect(game.targetId).toBe(binding.key);
	});
});

describe("a waiting raider", () => {
	const waiting = async () => {
		const { game, pilot } = await flight("trap-may-come");
		const encounter: Encounter = game.leg.encounter;
		const flightOf = encounter.raider!.flight;
		const ship = { pos: v3(), vel: v3(1, 2, 3) };
		const raider = { ...encounter.raider!, flight: { ...flightOf, ship } };
		const stepped = (km: number, inCruise: boolean, e: Partial<Encounter>) =>
			stepEncounter(
				{ ...encounter, raider, ...e },
				{
					gameTime: 0,
					dt: 2,
					inCruise,
					pilot: { ...pilot(), ship: { pos: v3(km, 0, 0), vel: v3() } },
					shot: { fired: true, damage: 100 },
				},
			);
		return { ship, stepped };
	};

	test("turns on a pilot at the edge of its reach", async () => {
		const { stepped } = await waiting();
		const { encounter } = stepped(INTERDICTION_RANGE_KM, false, {});
		expect(encounter.origin).toBe("provoked");
	});

	test("waits for a pilot at the edge of local flight", async () => {
		const { stepped } = await waiting();
		const { encounter } = stepped(TRAFFIC_DEMATERIALIZE_KM, true, {});
		expect(encounter.phase).toBe("duel");
	});

	test("does nothing more once it is over", async () => {
		const { stepped } = await waiting();
		const over = { phase: "over" as const, end: "fled" as const, raider: null };
		const step = stepped(1, false, over);
		expect(step.encounter).toMatchObject(over);
		expect(step.contact).toBeNull();
	});

	test("keeps its course and is not hit", async () => {
		const { ship, stepped } = await waiting();
		const step = stepped(0, true, {});
		expect(step.encounter.raider!.flight.ship).toEqual({
			pos: v3(2, 4, 6),
			vel: ship.vel,
		});
		expect(step).toMatchObject({ raiderHit: null, drop: false, wreck: null });
		expect(step.contact!.pos).toEqual(step.encounter.raider!.flight.ship.pos);
	});
});
