import { expect, test } from "bun:test";
import { AttitudeFollower } from "../src/attitude-hold";
import { apertureFrame } from "../src/docking";
import { DockingComputer } from "../src/docking-computer";
import { flightPerformance, speedDemand } from "../src/sim";
import { length, v3 } from "../src/vec3";
import { gameMethods } from "./lib/game-methods";

const STOP = new Error("world step captured");

test("Game passes the computer's direct braking demand through to the world", () => {
	const demand = { surge: -1, sway: 1, heave: -1 };
	let captured: unknown;
	const Game = gameMethods(
		["stepDockingComputer", "translation", "advanceNormalFlight"],
		{
			flyComputer: () => ({
				engaged: true,
				phase: "line-up",
				stick: { pitch: 0, yaw: 0, roll: 0 },
				throttle: 0,
				demand,
				assist: false,
			}),
			stationObstacles: () => ({}),
			speedDemand,
			length,
			collisionExempt: () => false,
			stepWorld: (_world: unknown, _attitude: unknown, control: unknown) => {
				captured = control;
				throw STOP;
			},
		},
	);
	const frame = apertureFrame("shipyard", v3(0, 0, 1), 0, v3(1, 0, 0));
	const pose = {
		rel: v3(1, 0, 0),
		vRel: v3(-0.5, 0, 0),
		nose: v3(0, 0, -1),
		up: v3(0, 1, 0),
	};
	const game = Object.assign(Object.create(Game), {
		assist: true,
		dockedAt: null,
		dock: { phase: "flying" },
		dockingComputer: new DockingComputer(),
		computerFollower: new AttitudeFollower(),
		world: { gameTime: 0, system: {}, ship: { pos: pose.rel } },
		leg: { throttle: 1, rates: { pitch: 0, yaw: 0, roll: 0 } },
		flownPerformance: flightPerformance("explorer"),
		flownSolid: [],
		stationActivity: { drawnSolids: () => [] },
		dockingStateOf: () => ({}),
		fleetOf: () => [],
		nose: () => pose.nose,
		shipUp: () => pose.up,
		planesOf: () => [],
		additionalSolids: () => [],
		assistFrameMotion: () => ({ start: v3(30, 0, 0), end: v3(30, 0.001, 0) }),
	});
	game.dockingComputer.engage();
	const approaches = new Map([["yard", { frame, pose }]]);
	const hands = game.stepDockingComputer(0.05, approaches);
	expect(hands.demand).toEqual(demand);
	expect(hands.assist).toBe(false);
	expect(() =>
		game.advanceNormalFlight(
			0.05,
			approaches,
			hands,
			hands.demand,
			hands.assist,
		),
	).toThrow(STOP);
	expect(captured).toMatchObject({
		turnAssist: true,
		translation: { demand, assist: false, frame: game.assistFrameMotion() },
	});
	expect(game.assist).toBe(true);
});
