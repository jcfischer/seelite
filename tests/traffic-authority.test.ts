import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
	type CarrierKey,
	compareCarrierKeys,
	systemIndexOfKey,
} from "../src/carrier-key";
import { START_GALAXY, makeSystem } from "../src/sim";
import { generateGalaxy } from "../src/galaxy";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import type { PlayerLaneRequest } from "../src/launch-hold";
import {
	projectParkedTrafficActor,
	projectSystemTrafficAuthority,
} from "../src/station-route";
import { generateContents } from "../src/system";
import { TrafficAuthority, type TrafficHost } from "../src/traffic-authority";
import type { EffectiveCarrier } from "../src/world-state";
import { repoPath } from "./lib/source-scan";

const galaxy = generateGalaxy(47, START_GALAXY);
const TRADE = "station-trade";
const REFINERY = "station-refinery";
const OPERATIONAL: EffectiveCarrier = {
	instanceOrdinal: 0,
	condition: "operational",
	recovery: undefined,
};
const STRUCK: EffectiveCarrier = {
	instanceOrdinal: 0,
	condition: "repairing",
	recovery: {
		kind: "repair",
		processId: "p",
		consequenceArea: "a",
		startedAt: 0,
		completesAt: 1e9,
		initiatedBy: { causeKind: "t", actorId: "t", playerRole: "none" } as any,
	},
};

type Projector = NonNullable<ConstructorParameters<typeof TrafficAuthority>[1]>;

const fixture = (
	systemIndex = 2,
	atS = 0,
	projector?: Projector,
	departures?: TrafficHost["departures"],
) => {
	const state = {
		gameTime: atS,
		system: makeSystem(galaxy.systems[systemIndex], atS),
		conditions: new Map<CarrierKey, EffectiveCarrier>(),
		docking: new Map<string, { berthId: string | null }>(),
		requests: new Map<string, PlayerLaneRequest>(),
		dock: { phase: "flying", stationId: null } as ReturnType<
			TrafficHost["dock"]
		>,
		rejoins: 0,
		rejoinsAsked: [] as [CarrierKey, number][],
	};
	const traffic = new TrafficAuthority(
		{
			gameTime: () => state.gameTime,
			departures,
			galaxy: () => galaxy,
			system: () => state.system,
			condition: (key) => state.conditions.get(key) ?? OPERATIONAL,
			rejoinsAtS: (actor, at) => {
				state.rejoinsAsked.push([actor.key, at]);
				return state.rejoins;
			},
			dockingStates: () => state.docking,
			laneRequests: () => state.requests,
			dock: () => state.dock,
		},
		projector,
	);
	const enter = () => {
		traffic.clear();
		traffic.enter(() => {});
	};
	const at = (tick: number) => {
		state.gameTime = tick / 10;
		traffic.advance();
	};
	const warm = (tick: number) => {
		for (let i = 0; i < 2_000 && !traffic.ready(); i++) at(tick);
		expect(traffic.ready()).toBe(true);
	};
	const route = (key: string) => traffic.routes.find((r) => r.key === key);
	return { traffic, state, enter, at, warm, route };
};

const entered = (tick: number) => {
	const game = fixture(2, tick / 10);
	game.enter();
	game.warm(tick);
	return game;
};

type Game = ReturnType<typeof fixture>;

const standing = ({ traffic }: Game): string[] =>
	traffic.routes.flatMap((r) =>
		r.berthId && r.terminalStationId
			? [`${r.terminalStationId}/${r.berthId}`]
			: [],
	);

const held = ({ traffic }: Game): string[] =>
	[...traffic.heldBerths].flatMap(([id, berths]) =>
		[...berths].map((berth) => `${id}/${berth}`),
	);

describe("entering a system", () => {
	test("sorts the roster into homes and foreign inbound, under one ordered candidate list", () => {
		const { traffic, enter } = fixture();
		expect(traffic.systemIndex).toBe(-1);
		expect(traffic.candidates()).toEqual([]);
		expect(traffic.carrierTimeline).toEqual([]);
		enter();
		expect(traffic.systemIndex).toBe(2);
		expect(traffic.actors.map((a) => systemIndexOfKey(a.key))).toEqual(
			traffic.actors.map(() => 2),
		);
		expect(traffic.inbound.length).toBeGreaterThan(0);
		expect(traffic.inbound.some((a) => systemIndexOfKey(a.key) === 2)).toBe(
			false,
		);
		const keys = traffic.candidates().map((a) => a.key);
		expect(keys).toEqual([...keys].sort(compareCarrierKeys));
		expect(new Set(keys)).toEqual(
			new Set([...traffic.actors, ...traffic.inbound].map((a) => a.key)),
		);
		for (const actor of traffic.candidates())
			expect(traffic.actorByKey(actor.key)).toBe(actor);
		const haulers = [...traffic.haulers];
		expect(haulers.length).toBeGreaterThan(0);
		expect(haulers.every((plan) => plan.vocation === "hauler")).toBe(true);
	});

	test("lets the world settle the homes before it parks them, so a carrier struck there is drawn once", () => {
		const { traffic, state } = fixture();
		let homes: readonly { key: CarrierKey }[] = [];
		traffic.enter((settled) => {
			homes = settled;
			expect(traffic.routes).toEqual([]);
			state.conditions.set(settled[0].key, STRUCK);
			state.conditions.set(settled[1].key, {
				...OPERATIONAL,
				condition: "destroyed",
			});
		});
		expect(homes).toBe(traffic.actors);
		const drawn = traffic.routes.map((r) => r.key);
		expect(drawn[0]).toBe(homes[0].key);
		expect(drawn).not.toContain(homes[1].key);
		expect([...drawn].sort()).toEqual(
			homes
				.map((a) => a.key)
				.filter((key) => key !== homes[1].key)
				.sort(),
		);
	});

	test("parks a carrier only while its first departure is still ahead", () => {
		const { traffic, enter, state } = fixture();
		enter();
		const departures = traffic.actors
			.map((a) => a.schedule.departureAtS)
			.sort((a, b) => a - b);
		state.gameTime = departures[2];
		enter();
		expect(traffic.projectionAtS).toBe(departures[2]);
		expect(traffic.routes.map((r) => r.key).sort()).toEqual(
			traffic.actors
				.filter((a) => a.schedule.departureAtS > departures[2])
				.map((a) => a.key)
				.sort(),
		);
	});

	test("holds exactly the berths its parked carriers stand in", () => {
		const game = fixture();
		game.enter();
		expect(game.traffic.routes.every((r) => r.phase === "parked-home")).toBe(
			true,
		);
		expect(standing(game).length).toBe(game.traffic.actors.length);
		expect(held(game).sort()).toEqual(standing(game).sort());
	});

	test("a parked carrier always stands in a berth of its home station, so none is drawn without one", () => {
		let parked = 0;
		for (let index = 0; index < galaxy.systems.length; index += 8) {
			const system = makeSystem(galaxy.systems[index], 0);
			for (const { actor } of buildHaulerPlans(galaxy, index, (i) =>
				generateContents(galaxy.systems[i]),
			)) {
				const projection = projectParkedTrafficActor({
					actor,
					gameTime: 0,
					projectionSystem: system,
				});
				expect(projection.berthId).toBeString();
				expect(projection.terminalStationId).toBe(actor.homeStationId);
				parked++;
			}
		}
		expect(parked).toBeGreaterThan(100);
	});

	test("reuses a system's contents until the next entry, and refuses one the galaxy lacks", () => {
		const { traffic, enter, state } = fixture();
		enter();
		expect(traffic.contentsFor(2)).toBe(state.system.contents);
		const foreign = traffic.contentsFor(71);
		expect(foreign).toEqual(generateContents(galaxy.systems[71]));
		expect(traffic.contentsFor(71)).toBe(foreign);
		enter();
		expect(traffic.contentsFor(71)).not.toBe(foreign);
		expect(() => traffic.contentsFor(-5)).toThrow("Traffic system -5 missing");
	});

	test("a roster replaced by reference replaces the candidates", () => {
		const { traffic, enter } = fixture();
		enter();
		const before = traffic.candidates();
		expect(traffic.candidates()).toBe(before);
		const [kept, dropped] = traffic.actors;
		traffic.actors = [kept];
		expect(traffic.actorByKey(dropped.key)).toBeUndefined();
		expect(traffic.candidates()).toHaveLength(1 + traffic.inbound.length);
		traffic.inbound = [];
		expect(traffic.candidates()).toEqual([kept]);
	});

	test("entering another system leaves no hauler of the last behind", () => {
		const { traffic, enter, state } = fixture();
		enter();
		const before = [...traffic.haulers].map((p) => p.actor.key);
		state.system = makeSystem(galaxy.systems[5], 0);
		enter();
		const now = new Set(traffic.candidates().map((a) => a.key));
		expect([...traffic.haulers].every((p) => now.has(p.actor.key))).toBe(true);
		expect(before.every((key) => now.has(key))).toBe(false);
	});
});

describe("warming up", () => {
	test("replays at most four carriers a call, parked meanwhile, and answers nothing until done", () => {
		const { traffic, enter, at } = fixture();
		enter();
		expect(traffic.ready()).toBe(false);
		const total = traffic.candidates().length;
		const steps: number[] = [];
		for (let i = 0; i < 2_000 && traffic.warmIndex < total; i++) {
			const before = traffic.warmIndex;
			at(5);
			steps.push(traffic.warmIndex - before);
			expect(traffic.tick).toBeNaN();
			expect(traffic.projectionAtS).toBe(0.5);
			expect(traffic.ready()).toBe(false);
			expect(traffic.routes.length).toBe(traffic.actors.length);
		}
		expect(Math.max(...steps)).toBe(4);
		expect(steps.reduce((a, b) => a + b)).toBe(total);
		at(5);
		expect(traffic.tick).toBe(5);
		expect(traffic.ready()).toBe(true);
		expect(traffic.routes.length).toBe(total);
	});

	test("never publishes a route that is still being worked out", () => {
		const answers: boolean[] = [];
		const { traffic, enter, at } = fixture(2, 510, (ask) => {
			const route = projectSystemTrafficAuthority(ask);
			answers.push(route.warmIncomplete);
			return route;
		});
		enter();
		for (let i = 0; i < 2_000 && !traffic.ready(); i++) {
			at(5_100 + i);
			expect(traffic.routes.some((r) => r.warmIncomplete)).toBe(false);
		}
		expect(traffic.ready()).toBe(true);
		expect(answers).toContain(true);
	});

	test("spreads a long replay over calls instead of spending it in one", () => {
		const game = fixture(2, 510);
		game.enter();
		game.at(5100);
		expect(game.traffic.warmIndex).toBeLessThan(4);
	});
});

describe("the authority tick", () => {
	test("arbitrates once a tick, and keeps the last tick's routes and time", () => {
		const { traffic, at } = entered(20);
		const [first] = traffic.routes;
		at(20.5);
		expect(traffic.routes[0]).toBe(first);
		const before = [...traffic.routes];
		at(21);
		expect(traffic.tick).toBe(21);
		expect(traffic.projectionAtS).toBe(2.1);
		expect(traffic.previousProjectionAtS).toBe(2);
		expect([...traffic.previousRoutes]).toEqual(before.map((r) => [r.key, r]));
		expect(traffic.routes).not.toContain(first);
	});

	test("clear forgets the system's whole traffic", () => {
		const { traffic, at } = entered(5_250);
		at(5_265);
		at(5_266);
		traffic.openPlayerEvent(TRADE, "lane", 1);
		for (const kept of [
			traffic.routes,
			traffic.carrierTimeline,
			traffic.playerTimeline,
		])
			expect(kept.length).toBeGreaterThan(0);
		for (const kept of [
			traffic.previousRoutes,
			traffic.heldBerths,
			traffic.cruiseCache,
			traffic.berthCache,
		])
			expect(kept.size).toBeGreaterThan(0);
		traffic.clear();
		for (const gone of [
			traffic.routes,
			traffic.carrierTimeline,
			traffic.playerTimeline,
		])
			expect(gone).toHaveLength(0);
		for (const gone of [
			traffic.previousRoutes,
			traffic.heldBerths,
			traffic.cruiseCache,
			traffic.berthCache,
		])
			expect(gone.size).toBe(0);
		expect(traffic.warmIndex).toBe(0);
		expect(traffic.tick).toBeNaN();
		expect(traffic.projectionAtS).toBeNaN();
		expect(traffic.previousProjectionAtS).toBeNaN();
	});

	test("asks when a repaired hauler rejoins, for haulers only", () => {
		const { traffic, state } = entered(20);
		const hauler = [...traffic.haulers][0].actor;
		state.rejoinsAsked = [];
		expect(traffic.voyages(hauler, 2)).toBeDefined();
		expect(state.rejoinsAsked).toEqual([[hauler.key, 2]]);
		const haulers = new Set([...traffic.haulers].map((p) => p.actor.key));
		const local = traffic.actors.find((a) => !haulers.has(a.key))!;
		expect(traffic.voyages(local, 2)).toBeUndefined();
	});
});

describe("the berth rules", () => {
	test("a settled carrier keeps its berth when its grant is lost: seed 54 re-dealt deck-deep to port-near 0.1 s after parking (#279)", () => {
		const game = entered(7_200);
		const { traffic, at, route } = game;
		const settled = new Set<string>();
		for (let tick = 7_201; tick <= 7_300; tick++) {
			const before = new Map(traffic.routes.map((r) => [r.key, r]));
			if (tick % 10 === 0) traffic.berthCache.clear();
			at(tick);
			for (const [key, prior] of before) {
				const now = route(key)!;
				if (
					["parked-home", "docked-away", "launch-queued"].includes(
						prior.phase,
					) &&
					prior.phase === now.phase
				) {
					settled.add(key);
					expect(`${key} ${now.berthId}`).toBe(`${key} ${prior.berthId}`);
				}
			}
		}
		expect(settled.size).toBeGreaterThan(1);
	});

	test("two carriers never hold one berth, and every berth stood in is held", () => {
		const game = entered(5_250);
		for (let tick = 5_251; tick <= 5_400; tick++) {
			if (tick % 25 === 0) game.traffic.berthCache.clear();
			game.at(tick);
			const berths = standing(game);
			expect(new Set(berths).size).toBe(berths.length);
			expect(held(game)).toEqual(expect.arrayContaining(berths));
		}
	});

	test("a carrier is not dealt the berth the player holds", () => {
		const game = entered(5_400);
		const settled = game.traffic.routes.find((r) => r.phase === "docked-away")!;
		const berth = [settled.terminalStationId!, settled.berthId!];
		game.state.docking.set("station-none", { berthId: null });
		game.state.docking.set(berth[0], { berthId: berth[1] });
		game.at(5_401);
		expect([...game.traffic.heldBerths.keys()]).not.toContain("station-none");
		expect(held(game)).toContain(berth.join("/"));
		expect(standing(game)).not.toContain(berth.join("/"));
	});

	test("a struck carrier's berth is held on the tick of the strike and never dealt again (#387)", () => {
		const game = entered(5_800);
		const { traffic, state, at, route } = game;
		const away = traffic.actors.filter(
			(a) => route(a.key)!.phase !== "parked-home",
		);
		expect(away.length).toBeGreaterThan(2);
		let tick = 5_800;
		for (const { key } of away) {
			state.conditions.set(key, STRUCK);
			for (let i = 0; i < 12; i++) {
				if (i % 4 === 0) traffic.berthCache.clear();
				at(++tick);
				const struck = route(key)!;
				expect(struck.phase).toBe("parked-home");
				const own = `${struck.terminalStationId}/${struck.berthId}`;
				expect(held(game)).toContain(own);
			}
		}
		expect(traffic.ready()).toBe(true);
		expect(traffic.diverted().map((a) => a.key)).toEqual(
			away.map((a) => a.key),
		);
	});
});

describe("the player's claims on a lane", () => {
	test("an event opens once, closes at the clock, and can be opened again", () => {
		const { traffic, state } = fixture();
		const hull = { lengthKm: 1, beamKm: 2, heightKm: 3 };
		traffic.openPlayerEvent(TRADE, "clearance", 4, undefined, hull);
		traffic.openPlayerEvent(TRADE, "clearance", 5);
		traffic.openPlayerEvent(TRADE, "lane", 6, "launch");
		traffic.openPlayerEvent(REFINERY, "lane", 7);
		const player = { kind: "player" };
		const toS = Number.POSITIVE_INFINITY;
		expect(traffic.playerTimeline).toStrictEqual([
			{
				stationId: TRADE,
				kind: "clearance",
				fromS: 4,
				toS,
				participant: player,
				hull,
			},
			{
				stationId: TRADE,
				kind: "lane",
				fromS: 6,
				toS,
				participant: player,
				committed: true,
				movement: "launch",
			},
			{
				stationId: REFINERY,
				kind: "lane",
				fromS: 7,
				toS,
				participant: player,
				committed: true,
			},
		] as any);
		state.gameTime = 9;
		traffic.closePlayerEvent(TRADE, "lane");
		expect(traffic.playerTimeline.map((e) => e.toS)).toEqual([toS, 9, toS]);
		state.gameTime = 11;
		traffic.closePlayerEvent(TRADE, "lane");
		expect(traffic.playerTimeline.map((e) => e.toS)).toEqual([toS, 9, toS]);
		traffic.openPlayerEvent(TRADE, "lane", 12);
		traffic.closePlayerEvent(TRADE, "lane");
		expect(traffic.playerTimeline.map((e) => e.toS)).toEqual([toS, 9, toS, 11]);
	});

	test("events survive as long as a visit can replay them, and no longer", () => {
		const { traffic, at } = entered(20);
		const cycle = Math.max(
			...traffic.candidates().map((a) => a.schedule.cycleS),
		);
		for (const toS of [-3 * cycle, 1])
			for (const timeline of [traffic.playerTimeline, traffic.carrierTimeline])
				timeline.push({
					stationId: TRADE,
					kind: "lane",
					fromS: toS - 1,
					toS,
					participant: { kind: "player" },
				});
		at(21);
		for (const timeline of [traffic.playerTimeline, traffic.carrierTimeline])
			expect(timeline.filter((e) => e.toS <= 1).map((e) => e.toS)).toEqual([1]);
	});
});

type Route = Awaited<ReturnType<Projector>>;
type Ask = Parameters<Projector>[0];

const cruising = (key: CarrierKey, over: Partial<Route> = {}): Route =>
	({
		key,
		phase: "cruise",
		berthId: null,
		terminalStationId: null,
		destinationStationId: null,
		laneRequest: null,
		queueRequest: null,
		laneStartedAtS: null,
		warmIncomplete: false,
		...over,
	}) as Route;

const VISIT = {
	visitDepartureAtS: 10,
	visitLaunchReadyAtS: 11,
	visitAwayOrdinal: 3,
	visitHomeBerthId: "home-berth",
	visitOutboundDepartureAtS: 12,
	visitOutboundArrivalAtS: 13,
	visitReturnDepartureAtS: 14,
	visitReturnArrivalAtS: 15,
};
const VISITING = {
	departureAtS: 10,
	launchReadyAtS: 11,
	awayOrdinal: 3,
	homeBerthId: "home-berth",
	outboundDepartureAtS: 12,
	outboundArrivalAtS: 13,
	returnDepartureAtS: 14,
	returnArrivalAtS: 15,
};
const TICK = 5_000;
const AT_S = TICK / 10;

test("a projected departure reaches the stock ledger exactly on its tick, never before or twice", () => {
	const launches: CarrierKey[] = [];
	const due = (TICK + 2) / 10;
	const game = fixture(
		2,
		AT_S,
		({ actor }) =>
			cruising(actor.key, { phase: "departing", departureStartedAtS: due }),
		(list) => {
			for (const { actor } of list) launches.push(actor.key);
		},
	);
	game.enter();
	game.warm(TICK);
	game.at(TICK + 1);
	expect(launches).toEqual([]);
	game.at(TICK + 2);
	const roster = game.traffic.routes
		.filter((r) => r.phase === "departing")
		.map((r) => r.key);
	expect(roster.length).toBeGreaterThan(0);
	expect(launches).toEqual(roster);
	game.at(TICK + 3);
	expect(launches).toEqual(roster);
});

const scripted = (
	prior: (keys: CarrierKey[]) => Route[],
	answer: (ask: Ask, turn: number) => Partial<Route> = () => ({}),
	carriers = 2,
) => {
	const asks: (Omit<Ask, "occupiedByStation" | "playerTimeline"> & {
		occupied: Record<string, string[]>;
		lanes: Ask["playerTimeline"];
	})[] = [];
	const turns = new Map<CarrierKey, number>();
	const script: { hook?: (ask: Ask) => void } = {};
	const game = fixture(2, AT_S, (ask) => {
		const preview = ask.recordBerthAssignments === false;
		asks.push({
			...ask,
			occupied: Object.fromEntries(
				[...(ask.occupiedByStation ?? [])].map(([id, b]) => [id, [...b]]),
			),
			lanes: [...(ask.playerTimeline ?? [])],
		});
		script.hook?.(ask);
		const turn = preview ? 0 : (turns.get(ask.actor.key) ?? 0) + 1;
		turns.set(ask.actor.key, turn);
		return cruising(ask.actor.key, answer(ask, turn));
	});
	const { traffic } = game;
	game.enter();
	const homeless = new Set([...traffic.haulers].map((p) => p.actor.key));
	traffic.actors = traffic.actors
		.filter((a) => !homeless.has(a.key))
		.slice(0, carriers);
	traffic.inbound = [];
	traffic.warmIndex = carriers;
	const keys = traffic.actors.map((a) => a.key);
	traffic.routes.length = 0;
	traffic.routes.push(...prior(keys));
	const live = () => asks.filter((a) => a.recordBerthAssignments !== false);
	return Object.assign(script, game, {
		keys,
		asks,
		live,
		tick: () => game.at(TICK),
	});
};

const berthed = (stationId: string, berthId: string): Partial<Route> => ({
	terminalStationId: stationId,
	berthId,
});

describe("a carrier's visit across a tick", () => {
	test("continues the visit its last route carried, unless that route had ended it", () => {
		const game = scripted(([a, b]) => [
			cruising(a, VISIT),
			cruising(b, { ...VISIT, phase: "parked-home" }),
		]);
		game.tick();
		const visits = game.asks.map((a) => [a.actor.key, a.activeVisit]);
		const [a, b] = game.keys;
		expect(visits).toEqual([
			[a, VISITING],
			[b, undefined],
			[a, VISITING],
			[b, undefined],
		]);
	});

	for (const missing of [
		"visitDepartureAtS",
		"visitLaunchReadyAtS",
		"visitAwayOrdinal",
	] as const)
		test(`a route without ${missing} carries no visit`, () => {
			const game = scripted(
				([a]) => [cruising(a, { ...VISIT, [missing]: undefined })],
				undefined,
				1,
			);
			game.tick();
			expect(game.asks.map((a) => a.activeVisit)).toEqual([
				undefined,
				undefined,
			]);
		});

	const leaving = (
		prior: Partial<Route>,
		projected: Partial<Route>,
	): Ask["activeVisit"][] => {
		const game = scripted(
			([a]) => [cruising(a, prior)],
			() => projected,
			1,
		);
		game.tick();
		return game.live().map((a) => a.activeVisit);
	};
	const LEFT = {
		departureAtS: 10,
		launchReadyAtS: AT_S,
		awayOrdinal: 3,
		homeBerthId: "stood-in",
	};

	test("a carrier leaving a parked berth leaves now, from the berth it stood in, not when the schedule said", () => {
		const parked = { phase: "parked-home", berthId: "stood-in" } as const;
		expect(leaving(parked, VISIT)).toEqual([undefined, LEFT]);
		expect(leaving({ phase: "parked-home" }, VISIT)).toEqual([
			undefined,
			{ ...LEFT, homeBerthId: "home-berth" },
		]);
		const late = { ...VISIT, departureStartedAtS: AT_S - 0.06 };
		expect(leaving(parked, late)).toHaveLength(2);
		const onTime = { ...VISIT, departureStartedAtS: AT_S - 0.05 };
		expect(leaving(parked, onTime)).toHaveLength(1);
		for (const phase of ["parked-home", "launch-queued"] as const)
			expect(leaving(parked, { ...VISIT, phase })).toHaveLength(1);
		expect(leaving(parked, {})).toHaveLength(1);
		expect(leaving({ berthId: "stood-in" }, VISIT)).toHaveLength(1);
	});

	test("a carrier promoted out of a queue arrives now, on the leg it was queued for", () => {
		for (const phase of [
			"clearance-queued",
			"lane-queued",
			"yielding",
		] as const) {
			const out = { ...VISIT, phase, destinationStationId: "station-far" };
			expect(leaving(out, {})).toEqual([
				VISITING,
				{ ...VISITING, outboundArrivalAtS: AT_S },
			]);
			expect(leaving({ ...out, visitAwayOrdinal: undefined }, VISIT)).toEqual([
				undefined,
				{ ...VISITING, outboundArrivalAtS: AT_S },
			]);
			expect(leaving({ phase }, {})).toEqual([undefined]);
			for (const still of [
				"clearance-queued",
				"lane-queued",
				"yielding",
			] as const)
				expect(leaving(out, { phase: still })).toHaveLength(1);
		}
		const game = scripted(
			([a]) => [
				cruising(a, {
					...VISIT,
					phase: "lane-queued",
					destinationStationId: TRADE,
				}),
			],
			undefined,
			1,
		);
		game.traffic.actors[0] = {
			...game.traffic.actors[0],
			homeStationId: TRADE,
		};
		game.traffic.actors = [...game.traffic.actors];
		game.tick();
		expect(game.live().at(-1)!.activeVisit).toEqual({
			...VISITING,
			returnArrivalAtS: AT_S,
		});
	});
});

describe("who holds a berth while the turns are dealt", () => {
	const occupiedFor = (game: ReturnType<typeof scripted>, key: CarrierKey) =>
		game.asks.filter((a) => a.actor.key === key).map((a) => a.occupied);

	test("each carrier is dealt berths without its own last one, and with everyone else's", () => {
		const game = scripted(([a, b]) => [
			cruising(a, { phase: "docked-away", ...berthed(TRADE, "one") }),
			cruising(b, { phase: "docked-away", ...berthed(TRADE, "two") }),
		]);
		game.state.docking.set(REFINERY, { berthId: "player" });
		game.tick();
		const [a, b] = game.keys;
		expect(occupiedFor(game, a)).toEqual([
			{ [REFINERY]: ["player"], [TRADE]: ["two"] },
			{ [REFINERY]: ["player"], [TRADE]: ["two"] },
		]);
		expect(occupiedFor(game, b)).toEqual([
			{ [REFINERY]: ["player"], [TRADE]: ["one"] },
			{ [REFINERY]: ["player"], [TRADE]: [] },
		]);
	});

	test("a berth two carriers claim, or the player reserved, is freed for neither", () => {
		const game = scripted(([a, b]) => [
			cruising(a, berthed(TRADE, "one")),
			cruising(b, berthed(TRADE, "one")),
		]);
		game.tick();
		for (const ask of game.asks)
			expect(ask.occupied).toEqual({ [TRADE]: ["one"] });
		const reserved = scripted(
			([a]) => [cruising(a, berthed(TRADE, "one"))],
			undefined,
			1,
		);
		reserved.state.docking.set(TRADE, { berthId: "one" });
		reserved.tick();
		for (const ask of reserved.asks)
			expect(ask.occupied).toEqual({ [TRADE]: ["one"] });
	});

	test("the same berth name at two stations is two berths", () => {
		const game = scripted(([a, b]) => [
			cruising(a, berthed(TRADE, "deck-deep")),
			cruising(b, berthed(REFINERY, "deck-deep")),
		]);
		game.state.docking.set("station-shipyard", { berthId: "deck-deep" });
		game.tick();
		expect(occupiedFor(game, game.keys[0])[1]).toEqual({
			"station-shipyard": ["deck-deep"],
			[TRADE]: [],
			[REFINERY]: ["deck-deep"],
		});
	});

	test("a berth is claimed where the carrier stands, else at home when parked, else where it is bound", () => {
		const game = scripted(([a, b]) => [
			cruising(a, {
				phase: "parked-home",
				berthId: "h",
				destinationStationId: "x",
			}),
			cruising(b, { berthId: "d", destinationStationId: "bound" }),
			cruising("9:station-gone/traffic-00" as CarrierKey, {
				phase: "parked-home",
				berthId: "n",
				destinationStationId: "x",
			}),
			cruising("9:station-gone/traffic-01" as CarrierKey, {
				...berthed(TRADE, "t"),
				destinationStationId: "x",
			}),
		]);
		game.tick();
		const home = game.traffic.actors[0].homeStationId;
		const all = new Map<string, Set<string>>();
		for (const { occupied } of game.asks.slice(0, 2))
			for (const [id, berths] of Object.entries(occupied))
				for (const berth of berths)
					all.set(id, (all.get(id) ?? new Set()).add(berth));
		expect(all.get(home)).toContain("h");
		expect([...all.get("bound")!]).toEqual(["d"]);
		expect(all.get(TRADE)).toContain("t");
		expect([...all.keys()].sort()).toEqual(
			[...new Set(["bound", TRADE, home])].sort(),
		);
	});

	test("a berth nobody else holds stands as dealt, and one already dealt has its grant revoked", () => {
		const game = scripted(
			() => [],
			(ask, turn) =>
				berthed(
					TRADE,
					turn > 1 && ask.actor === game.traffic.actors[1] ? "two" : "one",
				),
		);
		const [a, b] = game.keys;
		const cache = game.traffic.berthCache;
		const touch = (ask: Ask) => {
			for (const key of cache.keys()) ask.berthCacheTouched?.add(key);
		};
		cache.set(`r|${a}|x|y|1|p|0`, "one");
		cache.set(`r|${b}|x|y|1|p|0`, "one");
		cache.set(`r|${b}|x|y|2|p|0`, "other");
		const seen: string[][] = [];
		game.hook = (ask) => {
			touch(ask);
			seen.push([...cache.keys()]);
		};
		game.tick();
		expect(game.live()).toHaveLength(3);
		expect(seen.at(-1)).toEqual([`r|${a}|x|y|1|p|0`, `r|${b}|x|y|2|p|0`]);
		expect(held(game)).toEqual([`${TRADE}/one`, `${TRADE}/two`]);
	});

	test("a settled carrier's grant is rewritten on its own touched key at that station alone", () => {
		const prior = {
			phase: "docked-away",
			...berthed(TRADE, "stood-in"),
		} as const;
		const game = scripted(
			([a]) => [cruising(a, prior)],
			(_ask, turn) => ({
				phase: "docked-away",
				...berthed(TRADE, turn > 1 ? "stood-in" : "moved"),
			}),
		);
		const [a, b] = game.keys;
		const cache = game.traffic.berthCache;
		const grants: [string, string][] = [
			[`r|${a}|x|${TRADE}|1|p|0`, "moved"],
			[`r|${a}|x|${TRADE}|2|p|0`, "older"],
			[`r|${a}|x|${REFINERY}|1|p|0`, "moved"],
			[`r|${b}|x|${TRADE}|1|p|0`, "moved"],
		];
		for (const [key, berth] of grants) cache.set(key, berth);
		cache.set("untouched", "moved");
		const seen: string[][] = [];
		game.hook = (ask) => {
			for (const [key] of grants) ask.berthCacheTouched?.add(key);
			if (ask.actor.key === a) seen.push([...cache.values()]);
		};
		game.tick();
		expect(seen.at(-1)).toEqual([
			"stood-in",
			"older",
			"moved",
			"moved",
			"moved",
		]);
		expect(cache.has("untouched")).toBe(false);
		expect(cache.size).toBeGreaterThan(0);
	});

	test("only a settled carrier at the same station is pinned to its berth", () => {
		const asked = (prior: Partial<Route>, now: Partial<Route>) => {
			const game = scripted(
				([a]) => [cruising(a, prior)],
				() => now,
				1,
			);
			game.tick();
			return game.live().length;
		};
		const phases = ["parked-home", "docked-away", "launch-queued"] as const;
		for (const phase of phases) {
			const stood = { phase, ...berthed(TRADE, "one") };
			expect(asked(stood, { phase, ...berthed(TRADE, "two") })).toBe(2);
			expect(asked(stood, stood)).toBe(1);
			expect(asked(stood, { phase, ...berthed(REFINERY, "two") })).toBe(1);
			expect(asked(stood, { phase, terminalStationId: TRADE })).toBe(1);
			expect(
				asked({ ...stood, berthId: null }, { phase, ...berthed(TRADE, "two") }),
			).toBe(1);
			expect(
				asked(
					{ ...stood, phase: "arriving" },
					{ phase, ...berthed(TRADE, "two") },
				),
			).toBe(1);
			expect(
				asked(stood, { phase: "arriving", ...berthed(TRADE, "two") }),
			).toBe(1);
		}
		expect(asked({}, berthed(TRADE, "two"))).toBe(1);
	});

	test("a struck carrier's home berth stays claimed while the carrier that stood there takes its turn (#387)", () => {
		const game = scripted(() => []);
		const [struck, visitor] = game.keys;
		game.state.conditions.set(struck, STRUCK);
		game.tick();
		const { terminalStationId, berthId } = game.route(struck)!;
		const again = scripted(([, b]) => [
			cruising(b, {
				phase: "docked-away",
				...berthed(terminalStationId!, berthId!),
			}),
		]);
		again.state.conditions.set(struck, STRUCK);
		again.tick();
		expect(again.asks.map((a) => a.actor.key)).toEqual([visitor, visitor]);
		for (const ask of again.asks)
			expect(ask.occupied).toEqual({ [terminalStationId!]: [berthId!] });
		expect(again.traffic.routes[0].phase).toBe("parked-home");
	});
});

describe("whose turn a lane is", () => {
	test("the player's requests, the turn a ship on rails holds and both timelines reach every carrier", () => {
		const game = scripted(() => []);
		game.traffic.openPlayerEvent(TRADE, "clearance", 1);
		const player = { kind: "player" } as const;
		const carried = {
			stationId: TRADE,
			kind: "lane",
			fromS: 400,
			toS: 499,
			participant: { kind: "carrier", key: game.keys[0] },
		} as const;
		game.traffic.carrierTimeline.push(carried);
		game.state.requests.set(REFINERY, { readyAt: 7, movement: "launch" });
		const toS = AT_S + 0.1;
		const expected = (dock: object[]) => [
			game.traffic.playerTimeline[0],
			...dock,
			carried,
			{
				stationId: REFINERY,
				kind: "lane",
				fromS: 7,
				toS,
				participant: player,
				movement: "launch",
			},
		];
		const rails = (movement: string) => ({
			stationId: TRADE,
			kind: "lane",
			fromS: AT_S,
			toS,
			participant: player,
			movement,
			committed: true,
			priority: true,
		});
		for (const [phase, stationId, dock] of [
			["flying", TRADE, []],
			["docked", TRADE, []],
			["arriving", null, []],
			["arriving", TRADE, [rails("arrival")]],
			["launching", TRADE, [rails("launch")]],
		] as const) {
			game.asks.length = 0;
			game.traffic.playerTimeline.length = 1;
			game.state.dock = { phase, stationId };
			game.traffic.tick = Number.NaN;
			game.tick();
			expect(game.asks).toHaveLength(4);
			for (const ask of game.asks)
				expect(ask.lanes).toStrictEqual(expected([...dock]) as any);
		}
	});

	test("a turn with priority is one window on the timeline, open while the request stands (#1672)", () => {
		const game = scripted(() => []);
		const { traffic, state } = game;
		const window = (fromS: number, toS: number, over = {}) => ({
			stationId: TRADE,
			kind: "lane",
			fromS,
			toS,
			participant: { kind: "player" },
			movement: "arrival",
			committed: true,
			priority: true,
			...over,
		});
		const now = (n: number) => (TICK + n) / 10;
		state.requests.set(TRADE, {
			readyAt: 7,
			movement: "arrival",
			priority: true,
		});
		game.tick();
		for (const ask of game.asks)
			expect(ask.lanes).toStrictEqual([window(AT_S, AT_S + 0.1)] as any);
		game.at(TICK + 1);
		expect(traffic.playerTimeline).toStrictEqual([
			window(AT_S, Number.POSITIVE_INFINITY),
		] as any);
		traffic.openPlayerEvent(TRADE, "lane", now(1), "arrival");
		expect(traffic.playerTimeline).toHaveLength(2);
		traffic.closePlayerEvent(TRADE, "lane");
		expect(traffic.playerTimeline.map((e) => e.toS)).toEqual([
			Number.POSITIVE_INFINITY,
			now(1),
		]);
		traffic.playerTimeline.pop();

		state.requests.set(REFINERY, {
			readyAt: 8,
			movement: "arrival",
			priority: true,
		});
		state.requests.set(TRADE, {
			readyAt: 9,
			movement: "launch",
			priority: true,
		});
		game.at(TICK + 2);
		const swapped = [
			window(AT_S, now(2)),
			window(now(2), Number.POSITIVE_INFINITY, { movement: "launch" }),
			window(now(2), Number.POSITIVE_INFINITY, { stationId: REFINERY }),
		];
		expect(new Set(traffic.playerTimeline)).toEqual(new Set(swapped) as any);
		state.requests.set(TRADE, { readyAt: 9, movement: "launch" });
		state.requests.delete(REFINERY);
		game.at(TICK + 3);
		expect(traffic.playerTimeline.map((e) => e.toS).sort()).toEqual([
			now(2),
			now(3),
			now(3),
		]);
		game.at(TICK + 4);
		expect(traffic.playerTimeline).toHaveLength(3);
		expect(
			game.asks
				.at(-1)!
				.lanes!.map((e) => e.toS)
				.sort(),
		).toEqual([now(2), now(3), now(3), now(4) + 0.1]);
		const turn = { readyAt: 9, movement: "arrival", priority: true } as const;
		state.requests.set(TRADE, turn);
		game.at(TICK + 5);
		state.requests.set(REFINERY, turn);
		game.at(TICK + 6);
		expect(
			traffic.playerTimeline
				.slice(3)
				.map(({ stationId, fromS }) => ({ stationId, fromS })),
		).toEqual([
			{ stationId: TRADE, fromS: now(5) },
			{ stationId: REFINERY, fromS: now(6) },
		]);
	});

	test("a ship in the lane keeps its claim ahead of every other turn, until its traversal ends", () => {
		const inLane = (key: CarrierKey, laneEndsAtS: number) =>
			cruising(key, {
				phase: "arriving",
				terminalStationId: TRADE,
				laneStartedAtS: 480,
				laneEndsAtS,
			});
		const seen = (laneEndsAtS: number) => {
			const game = scripted(([a]) => [inLane(a, laneEndsAtS)]);
			game.tick();
			return game.asks[0].lanes!.map(({ fromS, toS }) => ({ fromS, toS }));
		};
		expect(seen(AT_S + 5)).toEqual([{ fromS: 480, toS: AT_S + 0.1 }]);
		expect(seen(AT_S)).toEqual([]);
	});

	test("a ship going on after it gave way keeps the start it set out from", () => {
		const promoted = (over: Partial<Route>) => {
			const game = scripted(
				([a]) => [cruising(a, { phase: "lane-queued", ...VISIT, ...over })],
				() => ({ phase: "arriving" }),
				1,
			);
			game.tick();
			return game.asks.map((ask) => ask.activeVisit?.outboundArrivalAtS);
		};
		expect(promoted({ destinationStationId: "elsewhere" })).toContain(AT_S);
		expect(
			promoted({ destinationStationId: "elsewhere", arrivalStartedAtS: 480 }),
		).not.toContain(AT_S);
	});

	test("a carrier is dealt as queued only when it stood in a queue a tick ago", () => {
		const queuedFor = (phase: Route["phase"]) => {
			const game = scripted(([a]) => [cruising(a, { phase })], undefined, 1);
			game.tick();
			return game.live()[0].queuedFor;
		};
		expect(queuedFor("launch-queued")).toBe("launch");
		for (const phase of [
			"clearance-queued",
			"lane-queued",
			"yielding",
		] as const)
			expect(queuedFor(phase)).toBe("arrival");
		for (const phase of ["cruise", "arriving", "parked-home"] as const)
			expect(queuedFor(phase)).toBeUndefined();
		const fresh = scripted(() => []);
		fresh.tick();
		expect(fresh.live()[0].queuedFor).toBeUndefined();
	});

	test("turns go to the longest waiting, a lane by its request and a queue by its readiness", () => {
		const lane = (key: CarrierKey, readyAt: number): Partial<Route> => ({
			laneRequest: {
				participant: { kind: "carrier", key },
				readyAt,
				kind: "arrival",
			} as Route["laneRequest"],
		});
		const queue = (readyAt: number) =>
			({ queueRequest: { readyAt } }) as Partial<Route>;
		const order = (answers: (keys: CarrierKey[]) => Partial<Route>[]) => {
			const game = scripted(
				() => [],
				(ask) => answers(game.keys)[game.keys.indexOf(ask.actor.key)],
				3,
			);
			game.tick();
			return game.live().map((a) => game.keys.indexOf(a.actor.key));
		};
		expect(order(() => [{}, {}, {}])).toEqual([0, 1, 2]);
		expect(order(([a, b, c]) => [lane(a, 9), lane(b, 3), lane(c, 6)])).toEqual([
			1, 2, 0,
		]);
		expect(order(([, b]) => [{}, lane(b, 9), queue(4)])).toEqual([2, 1, 0]);
		expect(order(([, b]) => [queue(4), lane(b, 4), {}])).toEqual([1, 0, 2]);
		const clearance = (key: CarrierKey): Partial<Route> => ({
			laneRequest: {
				...lane(key, 4).laneRequest,
				kind: "clearance",
			} as unknown as Route["laneRequest"],
		});
		expect(
			order(([, , c]) => [
				clearance(`${c}9` as CarrierKey),
				queue(4),
				queue(4),
			]),
		).toEqual([1, 2, 0]);
	});

	test("a carrier in a lane holds it for whoever is asked after it, once, and longer each tick", () => {
		const moving = (over: Partial<Route>) => ({
			phase: "arriving" as const,
			terminalStationId: TRADE,
			laneStartedAtS: 480,
			...over,
		});
		let answer: (ask: Ask) => Partial<Route> = () => moving({});
		const game = scripted(
			() => [],
			(ask) => answer(ask),
		);
		const [a, b] = game.keys;
		game.tick();
		const row = (key: CarrierKey, over = {}) => ({
			stationId: TRADE,
			kind: "lane",
			fromS: 480,
			toS: AT_S + 0.1,
			participant: { kind: "carrier", key },
			movement: "arrival",
			committed: true,
			...over,
		});
		const timeline = game.traffic.carrierTimeline;
		expect(timeline).toStrictEqual([row(a), row(b)] as any);
		expect(game.live()[1].lanes).toStrictEqual([row(a)] as any);
		game.asks.length = 0;
		game.at(TICK + 1);
		const toS = (TICK + 1) / 10 + 0.1;
		expect(timeline).toStrictEqual([row(a, { toS }), row(b, { toS })] as any);
		expect(game.asks.at(-1)!.lanes).toHaveLength(2);
		game.traffic.tick = Number.NaN;
		game.at(TICK - 1);
		expect(timeline.map((e) => e.toS)).toEqual([toS, toS]);
		for (const over of [
			{ terminalStationId: REFINERY },
			{ laneStartedAtS: 481 },
			{ phase: "departing" as const },
		]) {
			timeline.length = 0;
			timeline.push(row(a) as any);
			answer = (ask) => (ask.actor.key === a ? moving(over) : {});
			game.traffic.tick = Number.NaN;
			game.tick();
			expect(timeline).toHaveLength(2);
		}
		expect(timeline[1].movement).toBe("launch");
		timeline.length = 0;
		answer = (ask) =>
			ask.actor.key === a ? moving({ phase: "yielding" }) : {};
		game.traffic.tick = Number.NaN;
		game.tick();
		expect(timeline).toStrictEqual([row(a)] as any);
		for (const over of [
			{ terminalStationId: null },
			{ laneStartedAtS: null },
			{ phase: "cruise" as const },
		]) {
			timeline.length = 0;
			answer = () => moving(over);
			game.traffic.tick = Number.NaN;
			game.tick();
			expect(timeline).toEqual([]);
		}
		timeline.length = 0;
		timeline.push(row(a, { participant: { kind: "player", key: a } }) as any);
		answer = (ask) => (ask.actor.key === a ? moving({}) : {});
		game.traffic.tick = Number.NaN;
		game.tick();
		expect(timeline).toHaveLength(2);
	});
});

describe("what a tick leaves behind", () => {
	test("ready needs a tick, a finished warm-up and a route for everyone drawn", () => {
		const game = scripted(() => []);
		const { traffic } = game;
		expect(traffic.ready()).toBe(false);
		game.tick();
		expect(traffic.ready()).toBe(true);
		const route = traffic.routes.pop()!;
		expect(traffic.ready()).toBe(false);
		traffic.routes.push(route);
		traffic.warmIndex = 1;
		expect(traffic.ready()).toBe(false);
		traffic.warmIndex = 2;
		traffic.tick = Number.NaN;
		expect(traffic.ready()).toBe(false);
		traffic.tick = TICK;
		game.state.conditions.set(game.keys[0], STRUCK);
		expect(traffic.ready()).toBe(true);
	});

	test("warming drops the routes and berths of before, and clear drops the lane points", () => {
		const game = scripted(([a]) => [cruising(a)]);
		const { traffic } = game;
		game.hook = (ask) => {
			expect(ask.lanePointArrivalCache!.size).toBe(0);
			ask.lanePointArrivalCache!.set("k", {} as any);
		};
		traffic.warmIndex = 1;
		traffic.heldBerths.set("stale", new Set(["one"]));
		traffic.previousRoutes.set(game.keys[0], cruising(game.keys[0]));
		game.tick();
		expect(traffic.warmIndex).toBe(2);
		expect(traffic.heldBerths.has("stale")).toBe(false);
		expect(traffic.previousRoutes.size).toBe(0);
		expect(traffic.routes).toEqual([]);
		traffic.clear();
		traffic.warmIndex = 1;
		game.tick();
		expect(game.asks).toHaveLength(2);
	});

	test("only the last tick's routes are previous, and only this tick's berths are held", () => {
		const game = scripted(([a]) => [cruising(a)]);
		game.traffic.previousRoutes.set(
			"9:station-gone/traffic-00" as CarrierKey,
			cruising("9:station-gone/traffic-00" as CarrierKey, berthed("gone", "x")),
		);
		game.traffic.heldBerths.set("stale", new Set(["one"]));
		game.tick();
		expect([...game.traffic.previousRoutes.keys()]).toEqual([game.keys[0]]);
		expect(held(game)).toEqual([]);
	});

	test("the replay horizon is one cycle before the oldest visit's departure", () => {
		const game = scripted(() => [], undefined, 1);
		const [actor] = game.traffic.actors;
		const { departureAtS, awayS, cycleS } = actor.schedule;
		const lane = (toS: number) => ({
			stationId: TRADE,
			kind: "lane" as const,
			fromS: -1e6,
			toS,
			participant: { kind: "player" as const },
		});
		for (const [cycles, into, kept] of [
			[3, awayS / 2, 0],
			[3, (awayS + cycleS) / 2, 0.01],
		]) {
			const departure = departureAtS + cycles * cycleS;
			const tick = Math.floor((departure + into) * 10);
			const horizon = departure - cycleS;
			game.traffic.playerTimeline.length = 0;
			game.traffic.playerTimeline.push(
				lane(horizon - 0.01),
				lane(horizon + kept),
			);
			game.at(tick);
			expect(game.traffic.playerTimeline.map((e) => e.toS)).toEqual([
				horizon + kept,
			]);
		}
	});
});

test("the module reaches neither Three.js nor main.ts, and builds the visit once", () => {
	const seen = new Set<string>();
	const visit = (file: string) => {
		if (seen.has(file)) return;
		seen.add(file);
		const text = readFileSync(repoPath(`src/${file}.ts`), "utf8");
		for (const [, spec] of text.matchAll(
			/^(?:import(?! type)|export|\}) [^;]*?from "([^"]+)";/gm,
		)) {
			expect(spec).not.toMatch(/^three|\/main$/);
			if (spec.startsWith("./") && !spec.includes("?")) visit(spec.slice(2));
		}
	};
	visit("traffic-authority");
	expect(seen.size).toBeGreaterThan(20);
	const own = readFileSync(repoPath("src/traffic-authority.ts"), "utf8");
	expect(own.match(/awayOrdinal:/g)).toHaveLength(1);
});
