import { describe, expect, test } from "bun:test";
import { ApproachRoute, type RouteAsk } from "../src/approach-route";
import { AttitudeFollower } from "../src/attitude-hold";
import { reachKm } from "../src/collision";
import {
	COMPUTER_STANDOFF_KM,
	type DockingState,
	type Leg,
	apertureFrame,
	dockingComputerStep,
} from "../src/docking";
import {
	type ComputerFlightInput,
	DockingComputer,
	flyComputer,
	brakingDemand,
} from "../src/docking-computer";
import { flightPerformance, speedDemand } from "../src/sim";
import type { StationProxy } from "../src/station-proxy";
import { type Vec3, add, length, scale, sub, v3 } from "../src/vec3";
import { hullSolid } from "./helpers/hull-solid";

class Asked extends ApproachRoute {
	asks: RouteAsk[] = [];
	constructor(readonly answer: (ask: RouteAsk) => Leg | null) {
		super();
	}
	override leg(ask: RouteAsk) {
		this.asks.push(ask);
		return this.answer(ask);
	}
}
const GRANTED: DockingState = {
	clearance: { kind: "granted", expiresAtS: 1e9 },
	hostile: false,
	hostileUntilS: null,
	berthId: "overhead-near",
};
const FRAME = apertureFrame("trade", v3(0, 0, 1), 0, v3(1, 0, 0));
const ENTRY_KM = FRAME.planeKm + COMPUTER_STANDOFF_KM;
const unit = (a: Vec3) => scale(a, 1 / length(a));
const input = (
	answer: (ask: RouteAsk) => Leg | null,
	state = GRANTED,
	rel = v3(4, 0, 0),
) => {
	const route = new Asked(answer);
	const given: ComputerFlightInput = {
		frame: FRAME,
		pose: { rel, vRel: v3(), nose: v3(0, 0, 1), up: v3(1, 0, 0) },
		state,
		gameTime: 7,
		previousPhase: "line-up",
		follower: new AttitudeFollower(),
		perf: flightPerformance("courier"),
		dt: 0.05,
		runInHeld: () => false,
		route,
		obstacles: {
			proxy: { spinning: [], static: [] } as unknown as StationProxy,
			staged: [],
			spinRpm: 1,
			swing: v3(),
			coreRadiusKm: 0.5,
		},
		hull: hullSolid("courier"),
		rates: { pitch: 0, yaw: 0, roll: 0 },
	};
	return { route, given };
};
const ahead = ({ rel, nose }: RouteAsk): Leg => ({
	aim: add(rel, nose),
	pathKm: 3,
});

describe("the computer flies the leg its route names (node #1753)", () => {
	test("the route is asked with the flight as it stands", () => {
		const { route, given } = input(ahead);
		const flight = flyComputer(given);
		expect(flight).toMatchObject({ engaged: true, phase: "line-up" });
		expect(route.asks).toHaveLength(1);
		const { rehearse, ...asked } = route.asks[0];
		expect(asked).toEqual({
			frame: given.frame,
			rel: given.pose.rel,
			vRel: given.pose.vRel,
			driftS: given.perf.assistLateralTauS,
			nose: given.pose.nose,
			up: given.pose.up,
			gameTime: 7,
			dt: 0.05,
			obstacles: given.obstacles,
			hullReachKm: reachKm(given.hull),
		});
		const { roomKm, seconds } = rehearse(
			(_, rel) => ({ aim: add(rel, v3(0, 0, 1)), pathKm: 3 }),
			(rel) => rel.z > 0.5,
			[0.01, 0],
		);
		expect(roomKm).toBe(0.01);
		expect(seconds).toBeGreaterThan(0.5);
		expect(seconds).toBeLessThan(2);
	});

	test("a leg with no way left gives no thrust, and one that has gives some", () => {
		const throttle = (pathKm: number) => {
			const flight = flyComputer(
				input((ask) => ({ ...ahead(ask), pathKm })).given,
			);
			return flight.engaged ? flight.throttle : null;
		};
		expect(throttle(0)).toBe(0);
		expect(throttle(3)).toBeGreaterThan(0.4);
	});

	test("a ship that holds its own way up is not rolled to the slot", () => {
		const roll = (up?: Leg["up"]) => {
			const flight = flyComputer(input((ask) => ({ ...ahead(ask), up })).given);
			return flight.engaged ? Math.abs(flight.stick.roll) : null;
		};
		expect(roll(v3(1, 0, 0))).toBeLessThan(1e-9);
		expect(roll()).toBeGreaterThan(0.01);
	});

	test("with no way out it lets go and says so", () => {
		expect(flyComputer(input(() => null).given)).toEqual({
			engaged: false,
			refused: "no-route",
			phase: "idle",
		});
	});

	test("a ship that waits for a berth is flown to the corridor as well", () => {
		const { route, given } = input(ahead, {
			...GRANTED,
			clearance: { kind: "queued", position: 1 },
		} as DockingState);
		expect(flyComputer(given).engaged).toBe(true);
		expect(route.asks).toHaveLength(1);
		const { roomKm } = route.asks[0].rehearse(
			(_, rel) => ({ aim: add(rel, v3(0, 0, 1)), pathKm: 3 }),
			(rel) => rel.z > 0.5,
			[0],
		);
		expect(roomKm).toBe(0);
	});

	test("a ship at the very point it aims for keeps its nose", () => {
		const { given } = input(({ rel, up }) => ({ aim: rel, pathKm: 0, up }));
		const flight = flyComputer(given);
		if (!flight.engaged) throw new Error("it let go");
		expect(flight.throttle).toBe(0);
		const { pitch, yaw, roll } = flight.stick;
		expect(Math.hypot(pitch, yaw, roll)).toBe(0);
	});

	test("a braking leg holds the stick and uses direct translation with a reset follower", () => {
		const { given } = input((ask) => ({ ...ahead(ask), brake: true }));
		given.pose.vRel = v3(-0.3, 0.2, 0.1);
		let resets = 0;
		given.follower.reset = () => {
			resets++;
		};
		const flight = flyComputer(given);
		expect(flight).toEqual({
			engaged: true,
			phase: "line-up",
			stick: { pitch: 0, yaw: 0, roll: 0 },
			throttle: 0,
			demand: brakingDemand(given),
			assist: false,
		});
		expect(resets).toBe(1);
	});

	test("at a pad the ship keeps its own way up", () => {
		const { given } = input(ahead);
		const pad = apertureFrame("refinery", v3(0, 0, 1), 0, v3(1, 0, 0));
		const flight = flyComputer({
			...given,
			frame: pad,
			pose: { ...given.pose, up: unit(v3(3, 4, 0)) },
		});
		expect(flight.engaged && Math.abs(flight.stick.roll)).toBeLessThan(1e-9);
	});

	test("with no route at all the law aims at the corridor entry", () => {
		const { given } = input(ahead);
		const command = dockingComputerStep({
			...given,
			maxSpeedKms: 1,
			pose: { ...given.pose, nose: unit(v3(-4, 0, ENTRY_KM)) },
		});
		expect(length(sub(command.nose, unit(v3(-4, 0, ENTRY_KM))))).toBeLessThan(
			1e-9,
		);
		expect(command.speedKms).toBeGreaterThan(0.1);
	});

	test("the run-in does not ask", () => {
		const { route, given } = input(() => null, GRANTED, scale(FRAME.axis, 2));
		expect(flyComputer(given)).toMatchObject({
			engaged: true,
			phase: "run-in",
		});
		expect(route.asks).toHaveLength(0);
	});

	test("a run-in does not inherit a previous line-up's braking flag", () => {
		const { route, given } = input(
			(ask) => ({ ...ahead(ask), brake: true }),
			GRANTED,
			scale(FRAME.axis, 2),
		);
		const flight = flyComputer({
			...given,
			pose: { ...given.pose, nose: scale(FRAME.axis, -1) },
		});
		if (!flight.engaged) throw new Error("run-in refused");
		expect(flight.phase).toBe("run-in");
		expect(flight.throttle).toBeGreaterThan(0);
		expect(flight.demand).toEqual(speedDemand(flight.throttle));
		expect(flight.assist).toBe(true);
		expect(route.asks).toHaveLength(0);
	});

	test.each(["queued", "lane-held"] as const)(
		"a %s run-in returns assisted zero-speed translation",
		(held) => {
			const { given } = input(ahead, GRANTED, scale(FRAME.axis, 2));
			if (held === "queued")
				given.state = {
					...GRANTED,
					clearance: { kind: "queued", position: 1 },
				};
			given.runInHeld = () => held === "lane-held";
			given.pose.nose = scale(FRAME.axis, -1);
			expect(flyComputer(given)).toMatchObject({
				engaged: true,
				phase: "run-in",
				throttle: 0,
				demand: speedDemand(0),
				assist: true,
			});
		},
	);

	test("a new engage starts the route afresh", () => {
		const computer = new DockingComputer();
		let resets = 0;
		computer.route.reset = () => {
			resets++;
		};
		computer.engage();
		expect(resets).toBe(1);
	});
});
