import { describe, expect, test } from "bun:test";
import { generateGalaxy } from "../src/galaxy";
import {
	buildHaulerPlans,
	haulerVoyage,
	inboundCandidates,
	routeVoyages,
} from "../src/inter-system-traffic";
import {
	START_GALAXY,
	bodyVelocity,
	makeSystem,
	stationOf,
	stationPose,
} from "../src/sim";
import {
	type TrafficArbitrationEvent,
	projectSystemTrafficAuthority,
	trafficCollisionClass,
} from "../src/station-route";
import { trafficHoldProjection } from "../src/station-traffic";
import { apertureFrame, slotBasis } from "../src/docking";
import { approachFrom, beginYield } from "../src/traffic-yield";
import { generateContents } from "../src/system";
import { type Vec3, dot, length, scale, sub } from "../src/vec3";

const galaxy = generateGalaxy(47, START_GALAXY);
const record = galaxy.systems[2];
const HOME = "station-trade";
const { actor } = buildHaulerPlans(galaxy, 2, (index) =>
	generateContents(galaxy.systems[index]),
).find((plan) => plan.actor.key === "2:station-trade/traffic-00")!;
const cruiseCache = new Map();

type Input = Parameters<typeof projectSystemTrafficAuthority>[0];

const at = (
	gameTime: number,
	playerTimeline: readonly TrafficArbitrationEvent[] = [],
	over: Partial<Input> = {},
) =>
	projectSystemTrafficAuthority({
		record,
		actor,
		gameTime,
		playerTimeline,
		cruiseCache,
		...over,
	});

const window = (
	fromS: number,
	toS: number,
	over: Partial<TrafficArbitrationEvent> = {},
): TrafficArbitrationEvent => ({
	stationId: there,
	kind: "lane",
	fromS,
	toS,
	participant: { kind: "player" },
	movement: "arrival",
	committed: true,
	priority: true,
	...over,
});

const launchAtS = actor.schedule.departureAtS;
let probeS = launchAtS;
while (at(probeS).phase !== "arriving") probeS += 5;
const free = at(probeS);
const there = free.terminalStationId as string;
const startS = free.arrivalStartedAtS as number;
const endS = free.laneEndsAtS as number;
let entryS = startS;
while (at(entryS).apertureBusyUntilS !== endS) entryS += 0.5;

const offStation = (gameTime: number, pos: Vec3) =>
	sub(pos, makeSystem(record, gameTime).byId.get(there)!.pos);
const speedKms = (route: ReturnType<typeof at>, gameTime: number) =>
	length(
		sub(route.vel, bodyVelocity(makeSystem(record, gameTime), there, gameTime)),
	);

describe("a carrier on its way in when a turn with priority opens (#1672)", () => {
	test("the undisturbed route goes in, and is in the way once it could not back clear at once", () => {
		expect(there).not.toBe(HOME);
		expect(entryS - startS).toBeGreaterThan(40);
		const gateS = entryS - 1;
		const turnS = gateS + 0.1;
		const turnedS = at(turnS, [window(turnS, gateS + 300)]).apertureBusyUntilS!;
		expect(at(gateS).apertureBusyUntilS).toBeCloseTo(turnedS, 6);
		expect(turnedS - gateS).toBeLessThan(10);
		expect(at(startS + 40).apertureBusyUntilS).toBeUndefined();
		let lastTickS = entryS - 1;
		while (Math.abs(at(lastTickS).apertureBusyUntilS! - endS) > 1e-6)
			lastTickS += 0.01;
		const crossingS = lastTickS + 0.05;
		expect(at(crossingS, [window(crossingS, crossingS + 300)]).phase).toBe(
			"yielding",
		);
		expect(at(entryS).apertureBusyUntilS).toBe(endS);
		expect(at(endS + 1).phase).toBe("docked-away");
	});

	test("slows from where it was, waits there clear of the aperture, and goes in after the turn on the same berth", () => {
		const fromS = startS + 50;
		const turn = [window(fromS, fromS + 300)];
		const opened = at(fromS, turn);
		expect(opened.phase).toBe("yielding");
		expect(trafficCollisionClass(opened.phase)).toBe("exempt");
		expect(opened.berthId).toBe(free.berthId);
		expect(opened.arrivalStartedAtS).toBeCloseTo(startS, 6);
		expect(opened.laneStartedAtS).toBeCloseTo(startS, 6);
		const asWas = at(fromS);
		expect(length(sub(opened.pos, asWas.pos))).toBeLessThan(1e-9);
		expect(length(sub(opened.vel, asWas.vel))).toBeLessThan(1e-9);
		expect(dot(opened.nose!, asWas.nose!)).toBeCloseTo(1, 12);
		expect(at(fromS - 0.1, turn).phase).toBe("arriving");

		let restS = fromS;
		while (at(restS, turn).phase === "yielding") {
			expect(speedKms(at(restS, turn), restS)).toBeLessThan(0.1001);
			restS += 1;
		}
		const held = at(restS, turn);
		expect(held.phase).toBe("lane-queued");
		expect(held.laneStartedAtS).toBeNull();
		expect(held.arrivalStartedAtS).toBeCloseTo(startS, 6);
		const outKm = (atS: number) =>
			length(offStation(atS, at(atS, turn).pos)) -
			length(offStation(entryS, at(entryS).pos));
		expect(speedKms(held, restS)).toBeLessThan(1e-9);
		expect(outKm(restS)).toBeGreaterThan(0.5);
		expect(outKm(restS)).toBeLessThan(outKm(fromS));
		expect(outKm(fromS + 299)).toBeCloseTo(outKm(restS), 6);

		expect(at(fromS + 299.9, turn).phase).toBe("lane-queued");
		const again = at(fromS + 300, turn);
		expect(
			length(
				sub(
					offStation(fromS + 300, again.pos),
					offStation(fromS + 299.9, at(fromS + 299.9, turn).pos),
				),
			),
		).toBeLessThan(1e-3);
		expect((again.laneEndsAtS as number) - fromS - 300).toBeLessThan(
			(endS - startS) / 2,
		);
		expect(again.phase).toBe("arriving");
		expect(again.laneStartedAtS).toBe(fromS + 300);
		expect(again.arrivalStartedAtS).toBeCloseTo(startS, 6);
		const docked = at((again.laneEndsAtS as number) + 1, turn);
		expect(docked.phase).toBe("docked-away");
		expect(docked.berthId).toBe(free.berthId);
	});

	test("at a turning station it leaves its hold level with the hold and rolls to the slot on the way", () => {
		const bound = buildHaulerPlans(galaxy, 2, (index) =>
			generateContents(galaxy.systems[index]),
		).find((plan) => plan.actor.key === "2:station-refinery/traffic-00")!.actor;
		const cache = new Map();
		const route = (gameTime: number) =>
			at(gameTime, [], { actor: bound, cruiseCache: cache });
		let t = bound.schedule.departureAtS;
		while (route(t).phase !== "arriving") t += 5;
		const leftS = (route(t).arrivalStartedAtS as number) + 0.1;
		const system = makeSystem(record, leftS);
		expect(route(leftS).terminalStationId).toBe(HOME);
		const hold = trafficHoldProjection(system, HOME, bound.key, leftS);
		const pose = stationPose(system, HOME, leftS);
		const slot = slotBasis(
			apertureFrame(
				stationOf(system, HOME).type,
				pose.axis,
				pose.phaseRad,
				pose.reference,
			),
		);
		expect(dot(slot.up, hold.up!)).toBeLessThan(0.99);
		expect(dot(route(leftS).up!, hold.up!)).toBeGreaterThan(0.99999);
	});

	test("the hour of the turn decides at its edges", () => {
		const enterS = Math.ceil(startS);
		const system = makeSystem(record, enterS);
		const pose = stationPose(system, there, enterS);
		const { axis, planeKm } = apertureFrame(
			stationOf(system, there).type,
			pose.axis,
			pose.phaseRad,
			pose.reference,
		);
		const hold = trafficHoldProjection(system, there, actor.key, enterS);
		const km = length(
			sub(
				scale(axis, planeKm + 1e-6),
				sub(hold.pos, system.byId.get(there)!.pos),
			),
		);
		const approach = approachFrom(enterS, km, 0);
		const gateS = enterS + approach.durationS;
		const committed = {
			activeVisit: {
				departureAtS: launchAtS,
				launchReadyAtS: launchAtS,
				awayOrdinal: 0,
				outboundDepartureAtS: free.departureStartedAtS,
				outboundArrivalAtS: enterS,
			},
		};
		const phase = (gameTime: number, fromS: number) =>
			at(gameTime, [window(fromS, gateS + 300)], committed).phase;
		expect(phase(enterS + 5, enterS)).toBe("arriving");
		expect(phase(enterS + 1.01, enterS + 1)).toBe("yielding");
		expect(phase(gateS + 1, gateS)).toBe("arriving");
		expect(phase(gateS + 1, gateS - 0.01)).toBe("yielding");
		const { endS: restS } = beginYield(approach, enterS + 41);
		expect(phase(restS - 0.01, enterS + 41)).toBe("yielding");
		expect(phase(restS, enterS + 41)).toBe("lane-queued");
	});

	test("near the aperture it is in the way for a few seconds; further out it never is", () => {
		const near = at(entryS - 1, [window(entryS - 1, entryS + 300)]);
		expect(near.apertureBusyUntilS! - (entryS - 1)).toBeGreaterThan(5);
		expect(near.apertureBusyUntilS! - (entryS - 1)).toBeLessThan(10);
		const far = at(startS + 20, [window(startS + 20, entryS + 300)]);
		expect(far.phase).toBe("yielding");
		expect(far.apertureBusyUntilS).toBeUndefined();
	});

	test("a turn over before the ship has stopped still lets it stop before it goes on", () => {
		const fromS = startS + 50;
		const turn = [window(fromS, fromS + 1)];
		let t = fromS;
		while (at(t, turn).phase === "yielding") t += 0.1;
		expect(t - fromS).toBeGreaterThan(3);
		expect(at(t, turn).phase).toBe("arriving");
		expect(speedKms(at(t, turn), t)).toBeLessThan(0.002);
	});

	test("it goes on when its own lane event says it did, not when the lane looks free", () => {
		const fromS = startS + 30;
		const own = window(fromS + 60, fromS + 61, {
			participant: { kind: "carrier", key: actor.key },
			priority: undefined,
		});
		const turn = window(fromS, fromS + 20);
		const others = [
			{ ...own, fromS: fromS + 30, stationId: HOME },
			{ ...own, fromS: fromS + 31, kind: "clearance" as const },
			{
				...own,
				fromS: fromS + 32,
				toS: fromS + 32,
				participant: {
					kind: "carrier" as const,
					key: "2:x/traffic-09" as never,
				},
			},
			{ ...own, fromS: startS, toS: fromS + 5 },
		];
		expect(at(fromS + 65, [turn]).laneStartedAtS).toBe(fromS + 20);
		const stopped = window(fromS, fromS + 1);
		let restS = fromS;
		while (at(restS, [stopped]).phase === "yielding") restS += 0.1;
		const startsAtS = at(restS, [stopped]).laneStartedAtS as number;
		expect(
			at(fromS + 65, [stopped, { ...own, fromS: startsAtS }, own])
				.laneStartedAtS,
		).toBe(startsAtS);
		expect(at(fromS + 65, [turn, ...others, own]).laneStartedAtS).toBe(
			fromS + 60,
		);
	});

	const queuedAfterStart: Partial<Input> = {
		queuedFor: "arrival",
		activeVisit: {
			departureAtS: launchAtS,
			launchReadyAtS: launchAtS,
			awayOrdinal: 0,
			outboundDepartureAtS: free.departureStartedAtS,
			outboundArrivalAtS: startS,
		},
	};

	test("a ship still braking when the turn is over does not start again before it has stopped", () => {
		const fromS = startS + 30;
		const turn = [window(fromS, fromS + 1)];
		expect(at(fromS + 2, turn, queuedAfterStart).phase).toBe("yielding");
	});

	test("a ship still waiting after the turn goes on from now, not from when the turn ended", () => {
		const fromS = startS + 30;
		const turn = [window(fromS, fromS + 60)];
		const nowS = fromS + 65;
		expect(at(nowS, turn).laneStartedAtS).toBe(fromS + 60);
		const waiting = at(nowS, turn, queuedAfterStart);
		expect(waiting.arrivalStartedAtS).toBe(startS);
		expect(waiting.phase).toBe("arriving");
		expect(waiting.laneStartedAtS).toBe(nowS);
	});

	test("a second turn turns it round a second time", () => {
		const first = window(startS + 30, startS + 200);
		const second = window(startS + 230, startS + 500);
		expect(at(startS + 229, [first, second]).phase).toBe("arriving");
		expect(at(startS + 230.1, [first, second]).phase).toBe("yielding");
		expect(at(startS + 499, [first, second]).phase).toBe("lane-queued");
		expect(at(startS + 501, [first, second]).laneStartedAtS).toBeCloseTo(
			startS + 500,
			9,
		);
	});

	test("a turn at another station, one without priority, or one after it is inside changes nothing", () => {
		const t = startS + 60;
		for (const other of [
			window(startS + 30, t + 300, { stationId: HOME }),
			window(startS + 30, t + 300, { priority: undefined }),
		])
			expect(at(t, [other])).toEqual(at(t));
		const inside = [window(entryS + 1, entryS + 300)];
		expect(at(entryS + 2, inside)).toEqual(at(entryS + 2));
	});

	test("a launch waits the turn out in its berth", () => {
		const turn = [window(launchAtS - 5, launchAtS + 40, { stationId: HOME })];
		expect(at(launchAtS + 39, turn).phase).toBe("launch-queued");
		const leaving = at(launchAtS + 41, turn);
		expect(leaving.phase).toBe("departing");
		expect(leaving.apertureBusyUntilS).toBe(leaving.laneEndsAtS!);
	});

	test("a ship still queued when the turn opened waits, whichever way it is going and however old its request", () => {
		const nowS = startS + 10;
		const turn = [window(nowS - 5, nowS + 0.1)];
		const visit = {
			departureAtS: launchAtS,
			launchReadyAtS: launchAtS,
			awayOrdinal: 0,
			outboundDepartureAtS: free.departureStartedAtS,
		};
		const queued = (
			queuedFor: Input["queuedFor"],
			events: TrafficArbitrationEvent[] = turn,
		) => at(nowS, events, { activeVisit: visit, queuedFor }).phase;
		expect(queued("arrival")).toBe("lane-queued");
		expect(queued("arrival", [])).toBe("arriving");
		expect(
			queued("arrival", [window(nowS - 5, nowS + 0.1, { stationId: HOME })]),
		).toBe("arriving");
		const launching = (queuedFor: Input["queuedFor"]) =>
			at(
				launchAtS + 3,
				[window(launchAtS + 1, launchAtS + 3.1, { stationId: HOME })],
				{
					queuedFor,
				},
			).phase;
		expect(launching("launch")).toBe("launch-queued");
		expect(launching("arrival")).toBe("departing");
		const rival = (fromS: number) =>
			window(fromS, nowS + 0.1, {
				participant: { kind: "carrier", key: "2:x/traffic-09" as never },
				priority: undefined,
			});
		const before = window(nowS - 40, nowS - 0.1, { priority: undefined });
		expect(queued("arrival", [before, rival(nowS)])).toBe("lane-queued");
		expect(queued(undefined, [before, rival(nowS)])).toBe("arriving");
		expect(launching(undefined)).toBe("departing");
	});
});

test("a visiting hauler on its way out still says when it flew in (#1672)", () => {
	const contentsFor = (index: number) =>
		generateContents(galaxy.systems[index]);
	const plan = inboundCandidates(galaxy, 2, contentsFor)[0];
	const voyage = haulerVoyage(plan, 0);
	const leavesFromS = voyage.parkedBoundaryS;
	const visiting = (gameTime: number, activeVisit?: Input["activeVisit"]) =>
		projectSystemTrafficAuthority({
			record,
			actor: plan.actor,
			gameTime,
			cruiseCache,
			haulerVoyages: routeVoyages(galaxy, plan, 2, gameTime, contentsFor, 0),
			activeVisit,
		});
	const flewInAtS = visiting(leavesFromS - 1).arrivalStartedAtS as number;
	const visit = {
		departureAtS: voyage.awayBoundaryS,
		launchReadyAtS: voyage.awayBoundaryS,
		awayOrdinal: 0,
		outboundArrivalAtS: flewInAtS,
	};
	let atS = leavesFromS;
	while (visiting(atS, visit).phase !== "departing") atS += 1;
	expect(visiting(atS, visit).visitOutboundArrivalAtS).toBe(flewInAtS);
});
