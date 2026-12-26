import { describe, expect, test } from "bun:test";
import { generateGalaxy } from "../src/galaxy";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import { START_GALAXY, bodyVelocity, makeSystem } from "../src/sim";
import {
	type TrafficArbitrationEvent,
	projectSystemTrafficAuthority,
	trafficCollides,
} from "../src/station-route";
import { trafficHoldProjection } from "../src/station-traffic";
import { generateContents } from "../src/system";
import { type Vec3, dot, length, sub } from "../src/vec3";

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
while (at(entryS).apertureBusyUntilS === undefined) entryS += 0.5;

const offStation = (gameTime: number, pos: Vec3) =>
	sub(pos, makeSystem(record, gameTime).byId.get(there)!.pos);
const speedKms = (route: ReturnType<typeof at>, gameTime: number) =>
	length(
		sub(route.vel, bodyVelocity(makeSystem(record, gameTime), there, gameTime)),
	);

describe("a carrier on its way in when a turn with priority opens (#1672)", () => {
	test("the undisturbed route goes in, and is in the way only from the aperture on", () => {
		expect(there).not.toBe(HOME);
		expect(entryS - startS).toBeGreaterThan(40);
		expect(at(entryS - 1).apertureBusyUntilS).toBeUndefined();
		expect(at(entryS).apertureBusyUntilS).toBe(endS);
		expect(at(endS + 1).phase).toBe("docked-away");
	});

	test("backs out to its hold from where it was, and goes in after the turn on the same berth", () => {
		const fromS = startS + 50;
		const turn = [window(fromS, fromS + 300)];
		const opened = at(fromS, turn);
		expect(opened.phase).toBe("yielding");
		expect(trafficCollides(opened.phase)).toBe(false);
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
		const hold = trafficHoldProjection(
			makeSystem(record, restS),
			there,
			actor.key,
			restS,
		);
		expect(length(sub(held.pos, hold.pos))).toBeLessThan(1e-9);

		expect(at(fromS + 299.9, turn).phase).toBe("lane-queued");
		const again = at(fromS + 300, turn);
		expect(again.phase).toBe("arriving");
		expect(again.arrivalStartedAtS).toBe(fromS + 300);
		const docked = at((again.laneEndsAtS as number) + 1, turn);
		expect(docked.phase).toBe("docked-away");
		expect(docked.berthId).toBe(free.berthId);
	});

	test("near the aperture it is in the way for a few seconds; further out it never is", () => {
		const near = at(entryS - 1, [window(entryS - 1, entryS + 300)]);
		expect(near.apertureBusyUntilS! - (entryS - 1)).toBeGreaterThan(5);
		expect(near.apertureBusyUntilS! - (entryS - 1)).toBeLessThan(10);
		const far = at(startS + 20, [window(startS + 20, entryS + 300)]);
		expect(far.phase).toBe("yielding");
		expect(far.apertureBusyUntilS).toBeUndefined();
	});

	test("a short turn still sends it all the way back before it starts again", () => {
		const fromS = startS + 50;
		const turn = [window(fromS, fromS + 1)];
		let t = fromS;
		while (at(t, turn).phase === "yielding") t += 0.1;
		expect(t - fromS).toBeGreaterThan(20);
		expect(at(t, turn).phase).toBe("arriving");
		expect(length(offStation(t, at(t, turn).pos))).toBeGreaterThan(5);
	});

	test("a second turn turns it round a second time", () => {
		const first = window(startS + 30, startS + 200);
		const second = window(startS + 230, startS + 500);
		expect(at(startS + 229, [first, second]).phase).toBe("arriving");
		expect(at(startS + 240, [first, second]).phase).toBe("yielding");
		expect(at(startS + 499, [first, second]).phase).toBe("lane-queued");
		expect(at(startS + 501, [first, second]).arrivalStartedAtS).toBeCloseTo(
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
		const queued = (queuedFor: Input["queuedFor"], events = turn) =>
			at(nowS, events, { activeVisit: visit, queuedFor }).phase;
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
		expect(launching(undefined)).toBe("departing");
	});
});
