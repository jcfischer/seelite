import { describe, expect, test } from "bun:test";
import {
	ApproachRoute,
	EXIT_ROOMS_KM,
	type Rehearsal,
	type RouteAsk,
} from "../src/approach-route";
import { AttitudeFollower } from "../src/attitude-hold";
import { type Primitive, SEPARATION_KM } from "../src/collision";
import { type DockingState, type Leg, apertureFrame } from "../src/docking";
import {
	type RehearsedFlight,
	rehearseLeg,
	steer,
} from "../src/exit-rehearsal";
import type { HullId } from "../src/hull";
import { ASSIST_CAP_KMS, flightPerformance } from "../src/sim";
import type { StationType } from "../src/station";
import type { StationProxy } from "../src/station-proxy";
import { type Vec3, add, dot, scale, v3 } from "../src/vec3";
import {
	NOTHING,
	box,
	carried,
	direction,
	obstaclesOf,
} from "./helpers/route-fixtures";
import {
	type ComputerTraceStep,
	FIXTURE_AXIS,
	FIXTURE_REFERENCE,
	flyTheComputer,
} from "./helpers/fly-the-computer";

const FRAME = apertureFrame("trade", v3(0, 0, 1), 0, v3(1, 0, 0));
const { world, local } = carried(FRAME);
const STATE: DockingState = {
	clearance: { kind: "granted", expiresAtS: 1e9 },
	hostile: false,
	hostileUntilS: null,
	berthId: "overhead-near",
};
const HALF: [number, number, number] = [0.02, 0.01, 0.03];

const flight = (
	from: Vec3,
	nose: Vec3,
	staged: readonly Primitive[],
	more: Partial<RehearsedFlight> = {},
): RehearsedFlight => ({
	frame: FRAME,
	pose: {
		rel: world(from),
		vRel: v3(),
		nose: world(nose),
		up: world(Math.abs(nose.x) > 0.5 ? v3(0, 0, 1) : v3(1, 0, 0)),
	},
	rates: { pitch: 0, yaw: 0, roll: 0 },
	state: STATE,
	previousPhase: "line-up",
	gameTime: 0,
	dt: 0.05,
	follower: new AttitudeFollower(),
	perf: flightPerformance("courier"),
	hull: [box(v3(), HALF)],
	obstacles: obstaclesOf({ staged }),
	...more,
});
const straight =
	(way: Vec3) =>
	(_: unknown, rel: Vec3): Leg => ({
		aim: add(rel, world(way)),
		pathKm: 5,
		up: world(v3(1, 0, 0)),
	});

describe("an exit rehearsed past a wall", () => {
	const DOWN = v3(0, 0, -1);
	const FROM = v3(3, 0, -0.5);
	const past = (hull: readonly Primitive[], wall: Primitive) =>
		rehearseLeg(
			flight(FROM, DOWN, [wall], { hull }),
			straight(DOWN),
			(rel) => local(rel).z < -1.5,
			EXIT_ROOMS_KM,
		).roomKm;
	const wide = Math.hypot(HALF[0], HALF[1]);
	const beside = (gapKm: number) => box(v3(4 + gapKm, 0, -1), [1, 1, 0.1]);

	test.each([
		[0.026, 0.025],
		[0.024, 0.01],
		[0.011, 0.01],
		[0.009, 0],
	])("%f km past the hull at any roll leaves %f km of room", (gap, room) => {
		expect(past([box(v3(), HALF)], beside(wide + gap))).toBe(room);
	});

	test("with less than the least room the hull's own box decides", () => {
		const rooms = [0.001, -0.001].map((gap) =>
			past([box(v3(), HALF)], beside(HALF[1] + gap)),
		);
		expect(rooms).toEqual([0, null]);
	});

	test("room is kept ahead of the bow as well", () => {
		const stopKm = 0.02;
		const reach = (gapKm: number) =>
			rehearseLeg(
				flight(
					FROM,
					DOWN,
					[box(v3(3, 0, -0.5 - stopKm - HALF[2] - gapKm - 0.1), [1, 1, 0.1])],
					{ dt: 1 / 960 },
				),
				straight(DOWN),
				(rel) => local(rel).z < -0.5 - stopKm,
				EXIT_ROOMS_KM,
			).roomKm;
		expect(reach(0.05)).toBe(0.025);
		expect(reach(0.015)).toBe(0.01);
	});

	test("a touch that only holds the hull back uses the room up", () => {
		const press = (roomKm: number) =>
			rehearseLeg(
				flight(FROM, DOWN, [
					box(
						v3(3, 0, -0.5 - HALF[2] - roomKm - SEPARATION_KM - 0.1),
						[1, 1, 0.1],
					),
				]),
				straight(DOWN),
				(rel) => local(rel).z < -0.5 - 0.001,
				EXIT_ROOMS_KM,
			).roomKm;
		expect(press(0.025)).toBe(0.01);
		expect(press(0)).toBe(0);
	});

	test("a wall in the way fails it, and one the hull starts beside does not", () => {
		const across = box(v3(3, 0, -1), [1, 1, 0.1]);
		expect(past([box(v3(), HALF)], across)).toBeNull();
		const behind = box(v3(3, 0, -0.5 + HALF[2] + 0.115), [1, 1, 0.1]);
		expect(past([box(v3(), HALF)], behind)).toBe(0.025);
	});

	test("room it starts without does not hide the wall itself", () => {
		const ahead = box(v3(3, 0, -0.5 - HALF[2] - 0.115), [1, 1, 0.1]);
		expect(past([box(v3(), HALF)], ahead)).toBeNull();
	});
});

test.each([
	{ share: 0, throttle: 0 },
	{ share: 0.25, throttle: 0.25 },
	{ share: 2, throttle: 1 },
])(
	"a commanded $share of the assist's cap is throttle $throttle",
	({ share, throttle }) => {
		const from = flight(v3(), v3(0, 0, -1), []);
		const { nose, up } = from.pose;
		const command = {
			engaged: true,
			refused: null,
			nose,
			up,
			speedKms: share * ASSIST_CAP_KMS,
			phase: "line-up" as const,
		};
		expect(steer(command, from).throttle).toBeCloseTo(throttle, 12);
	},
);

describe("how a rehearsal ends", () => {
	const OUT = v3(0, 0, 1);

	test("when it takes too long", () => {
		const hover = rehearseLeg(
			flight(v3(3, 0, 0), OUT, []),
			(_, rel) => ({ aim: add(rel, world(OUT)), pathKm: 0 }),
			() => false,
			EXIT_ROOMS_KM,
		);
		expect(hover.roomKm).toBeNull();
		expect(hover.seconds).toBeGreaterThan(10);
		expect(hover.seconds).toBeLessThan(20);
	});

	test("when it is over for the station as it stands at that moment", () => {
		const swing = 0.02;
		const turnedRad = 0.1;
		const over = rehearseLeg(
			flight(v3(3, 0, 0), OUT, [], {
				obstacles: obstaclesOf({ swing: world(v3(0, swing, 0)) }),
			}),
			(_, rel) => ({ aim: add(rel, world(OUT)), pathKm: 0 }),
			(_rel, _vRel, frame) => dot(frame.axis, FRAME.axis) < Math.cos(turnedRad),
			EXIT_ROOMS_KM,
		);
		expect(over.roomKm).toBe(0.025);
		expect(Math.abs(over.seconds - turnedRad / swing)).toBeLessThan(0.11);
	});

	test("in failure, when it drops through the aperture plane beside the corridor", () => {
		const IN = v3(0, 0, -1);
		const drop = (x: number, coreRadiusKm: number) =>
			rehearseLeg(
				flight(v3(x, 0, FRAME.planeKm + 0.1), IN, [], {
					obstacles: obstaclesOf({ coreRadiusKm }),
				}),
				straight(IN),
				(rel) => local(rel).z < FRAME.planeKm - 0.1,
				EXIT_ROOMS_KM,
			).roomKm;
		expect(drop(0.2, 0.5)).toBeNull();
		expect(drop(0.2, 0.1)).toBe(0.025);
		expect(drop(0.4, 0.5)).toBe(0.025);
	});

	test("in success, when it comes into the corridor", () => {
		const ACROSS = v3(-1, 0, 0);
		const beyond = box(v3(-0.5, 0, 2), [0.1, 1, 1]);
		const into = rehearseLeg(
			flight(v3(1, 0, 2), ACROSS, [beyond]),
			straight(ACROSS),
			() => false,
			EXIT_ROOMS_KM,
		);
		expect(into.roomKm).toBe(0.025);
	});
});

test("a wheel is met where it will have turned to", () => {
	const arm = box(v3(0, 0.6, 0), [0.1, 0.4, 0.05]);
	const proxy = {
		...NOTHING,
		wheels: [{ x: 3, z: 0, rate: 0.5, solids: [arm], reachKm: 1 }],
	} as unknown as StationProxy;
	const HELD = v3(1, 0, 0);
	const wait = (gameTime: number) =>
		rehearseLeg(
			flight(v3(3, 0, 0.6), HELD, [], {
				gameTime,
				obstacles: obstaclesOf({ proxy }),
			}),
			(_, rel) => ({
				aim: add(rel, world(HELD)),
				pathKm: 0,
				up: world(v3(1, 0, 0)),
			}),
			() => false,
			[0],
		).seconds;
	const quarterS = Math.PI / 2 / 0.5;
	expect(wait(quarterS - 1.5)).toBeLessThan(1.5);
	expect(wait(quarterS + 1.5)).toBeGreaterThan(5);
});

describe("a rehearsal says what the flight then does", () => {
	class Told extends ApproachRoute {
		said: Rehearsal | null = null;
		outAtS: number | null = null;
		constructor(
			readonly aim: Vec3,
			readonly outKm: number,
			readonly atS: number,
		) {
			super();
		}
		override leg(ask: RouteAsk): Leg {
			const to = (_: unknown, rel: Vec3): Leg => ({
				aim: add(rel, this.aim),
				pathKm: 3,
			});
			const out = (rel: Vec3) => Math.sqrt(dot(rel, rel)) > this.outKm;
			if (!this.said && ask.gameTime >= this.atS - 1e-9) {
				this.said = ask.rehearse(to, out, [0]);
				this.said.seconds += ask.gameTime;
			}
			if (out(ask.rel)) this.outAtS ??= ask.gameTime;
			return to(null, ask.rel);
		}
	}
	const STATIONS: [StationType, string, HullId, number, number][] = [
		["trade", "a", "courier", 3, 0],
		["trade", "b", "tug", 3, 0.05],
		["trade", "c", "miner", 1.8, 0.05],
		["trade", "d", "raider", 3, 0.05],
		["trade", "e", "freighter", 3, 0.05],
		["trade", "f", "explorer", 3, 0.05],
		["shipyard", "b", "patrol", 3, 0.05],
		["refinery", "d", "prospector", 0, 0.05],
	];

	test.each(STATIONS)("%s %s, %s", (type, formId, hull, spinRpm, swing) => {
		const N = 40;
		let clear = 0;
		let struck = 0;
		for (let i = 0; i < N; i++) {
			const from = scale(direction(i, N), 0.5 + 0.1 * (i % 5));
			const route = new Told(direction((i * 7) % N, N), 1.6, (i % 3) * 0.4);
			const trace: ComputerTraceStep[] = [];
			const run = flyTheComputer({
				type,
				hull,
				axis: FIXTURE_AXIS,
				reference: FIXTURE_REFERENCE,
				spinRpm,
				axisSwingRadPerS: swing,
				stationPlan: { type, formId, berthSeed: 1, assemblySeed: 0 } as never,
				from,
				limitS: 14,
				dt: 1 / 60,
				route,
				trace,
			});
			if (!route.said) continue;
			const said = route.said;
			const ranIn = trace.find(
				({ phase, gameTime }) => phase === "run-in" && gameTime >= route.atS,
			);
			if (ranIn && Math.abs(ranIn.gameTime - said.seconds) < 1e-6) continue;
			const hitAtS = run.impacts.length ? run.gameTime : null;
			if (route.outAtS !== null) {
				clear++;
				expect({ i, room: said.roomKm }).toEqual({ i, room: 0 });
				expect(said.seconds).toBeCloseTo(route.outAtS, 6);
			} else if (hitAtS !== null) {
				struck++;
				expect({ i, room: said.roomKm }).toEqual({ i, room: null });
				expect(said.seconds).toBeCloseTo(hitAtS, 6);
			}
		}
		expect(clear).toBeGreaterThan(3);
		expect(struck).toBeGreaterThan(3);
	});
});
