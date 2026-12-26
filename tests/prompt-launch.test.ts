import { describe, expect, test } from "bun:test";
import { length, sub } from "../src/vec3";
import { approachWorld } from "./helpers/granted-approach";

const TRADE = "station-trade";
const REFINERY = "station-refinery";
const LONGEST_WAIT_S = 10;

type World = ReturnType<typeof approachWorld>;

const until = (world: World, met: () => boolean, limitS = 900) => {
	const limit = world.now() + limitS;
	while (!met()) {
		if (world.now() >= limit) throw new Error(`not met by ${world.now()} s`);
		world.step();
	}
};
const phase = (world: World) => world.visit.dock.phase;
const flyingIn = (world: World) =>
	world.here().filter((r) => r.phase === "arriving");

const parked = (input: Parameters<typeof approachWorld>[0]) => {
	const world = approachWorld(input);
	world.pilot.rangeKm = 6;
	until(world, () => flyingIn(world).length > 0);
	expect(world.request()).toBe("granted");
	for (let i = 0; i < 900; i++) {
		world.pilot.rangeKm -= 0.002;
		world.step();
	}
	until(world, () => world.cross());
	until(world, () => phase(world) === "docked");
	return world;
};

const steadily = (world: World, step: () => void) => {
	const before = new Map(world.here().map((r) => [r.key, r]));
	step();
	for (const now of world.here()) {
		const was = before.get(now.key);
		if (was?.terminalStationId !== now.terminalStationId) continue;
		const moved = sub(now.pos, was.pos);
		const flown = { x: now.vel.x / 10, y: now.vel.y / 10, z: now.vel.z / 10 };
		expect(length(sub(moved, flown))).toBeLessThan(0.02);
	}
};

const pressWhen = (world: World, met: () => boolean) => {
	until(world, met);
	const pressedAt = world.now();
	world.launch();
	while (phase(world) === "docked") {
		steadily(world, world.step);
		expect(world.now() - pressedAt).toBeLessThanOrEqual(LONGEST_WAIT_S);
	}
	return world.now() - pressedAt;
};

describe("a launch goes before every carrier outside the aperture (#1672)", () => {
	test("straight after docking, with ships held back by the docking", () => {
		const world = parked({
			seed: 54,
			systemIndex: 3,
			stationId: TRADE,
			atS: 1_500,
		});
		for (let i = 0; i < 60; i++) world.step();
		pressWhen(world, () => true);
	});

	test("a ship on its way in backs out, though the launch was never held", () => {
		const world = parked({
			seed: 54,
			systemIndex: 3,
			stationId: TRADE,
			atS: 700,
		});
		until(world, () =>
			flyingIn(world).some((r) => world.now() - r.laneStartedAtS! > 30),
		);
		const key = flyingIn(world)[0].key;
		expect(pressWhen(world, () => true)).toBe(0);
		world.step();
		expect(world.route(key)?.phase).toBe("yielding");
		while (phase(world) === "launching") {
			expect(world.route(key)?.phase).not.toBe("arriving");
			steadily(world, world.step);
		}
		until(world, () => world.route(key)?.phase === "docked-away");
	});

	test("a ship about to cross holds the launch only until it is clear", () => {
		const world = parked({
			seed: 54,
			systemIndex: 3,
			stationId: TRADE,
			atS: 700,
		});
		const atTheGate = () =>
			flyingIn(world).find((r) => {
				const leftS = r.laneEndsAtS! - world.now();
				return leftS > 9 && leftS < 14 && r.apertureBusyUntilS !== undefined;
			});
		const waitS = pressWhen(world, () => atTheGate() !== undefined);
		expect(waitS).toBeGreaterThan(0);
	});

	for (const [report, input] of [
		["trade", { seed: 54, systemIndex: 3, stationId: TRADE, atS: 4_000 }],
		["refinery", { seed: 54, systemIndex: 3, stationId: REFINERY, atS: 2_600 }],
	] as const)
		test(`after a docking the ships held back at a ${report} start in one at a time, from now`, () => {
			const world = parked(input);
			const parkedAt = world.now();
			const started = new Map<string, number>();
			while (world.now() - parkedAt < 200) {
				steadily(world, world.step);
				for (const r of flyingIn(world))
					if (!started.has(r.key) && r.laneStartedAtS! > parkedAt - 60)
						started.set(r.key, r.laneStartedAtS!);
			}
			const starts = [...started.values()].sort((a, b) => a - b);
			expect(starts.length).toBeGreaterThan(1);
			expect(starts[0]).toBeGreaterThanOrEqual(parkedAt - 0.11);
			for (let i = 1; i < starts.length; i++)
				expect(starts[i] - starts[i - 1]).toBeGreaterThan(30);
		});

	test("a cancelled launch, and one that has left, keep no turn open", () => {
		const world = parked({
			seed: 54,
			systemIndex: 3,
			stationId: TRADE,
			atS: 700,
		});
		const openTurns = () =>
			world.traffic.playerTimeline.filter(
				(e) => e.toS === Number.POSITIVE_INFINITY,
			);
		until(world, () =>
			world.here().some((r) => (r.apertureBusyUntilS ?? 0) > world.now() + 3),
		);
		world.launch();
		world.step();
		expect(world.visit.launchHold).not.toBeNull();
		expect(openTurns()).toHaveLength(1);
		world.visit.cancelLaunch();
		world.step();
		expect(openTurns()).toEqual([]);
		world.launch();
		until(world, () => phase(world) === "flying");
		world.step();
		expect(openTurns()).toEqual([]);
	});
});
