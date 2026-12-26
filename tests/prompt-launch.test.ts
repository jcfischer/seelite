import { describe, expect, test } from "bun:test";
import { length, sub } from "../src/vec3";
import { newDockSession } from "../src/dock-session";
import type { SystemTrafficProjection } from "../src/station-route";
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
	for (let i = 0; i < 300; i++) {
		world.pilot.rangeKm -= 0.006;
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
		const newBerthWhileParked =
			now.phase === "launch-queued" && now.berthId !== was.berthId;
		if (newBerthWhileParked) continue;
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
			while (started.size < 2 && world.now() - parkedAt < 200) {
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

	const held = () => {
		const world = parked({
			seed: 54,
			systemIndex: 3,
			stationId: TRADE,
			atS: 700,
		});
		until(world, () =>
			world.here().some((r) => (r.apertureBusyUntilS ?? 0) > world.now() + 3),
		);
		world.launch();
		world.step();
		expect(world.visit.launchHold).not.toBeNull();
		return world;
	};
	const openTurns = (world: World) =>
		world.traffic.playerTimeline.filter(
			(e) =>
				e.priority &&
				e.movement === "launch" &&
				e.toS === Number.POSITIVE_INFINITY,
		);

	test("a held launch ended by leaving the dock some other way keeps no launch turn open", () => {
		const world = held();
		world.visit.dock = newDockSession();
		world.step();
		world.step();
		expect(world.visit.launchHold).toBeNull();
		expect(openTurns(world)).toEqual([]);
	});

	test("a launch lost on its way out keeps no launch turn open", () => {
		const world = held();
		until(world, () => phase(world) === "launching");
		world.step();
		expect(openTurns(world)).toHaveLength(1);
		world.visit.dock = newDockSession();
		world.step();
		expect(openTurns(world)).toEqual([]);
	});

	test("a save restored in the dock, or a new life, starts with no turn", () => {
		const world = held();
		world.traffic.clear();
		world.visit.clearLane();
		expect(openTurns(world)).toEqual([]);
		expect(world.visit.hasPriority(TRADE, "launch")).toBe(false);
	});

	test("a replay puts a ship that gave way to a launch where live Traffic had it", () => {
		const world = parked({
			seed: 54,
			systemIndex: 3,
			stationId: TRADE,
			atS: 700,
		});
		until(world, () =>
			flyingIn(world).some((r) => world.now() - r.laneStartedAtS! > 30),
		);
		const { key } = flyingIn(world)[0];
		const flown: [number, SystemTrafficProjection][] = [];
		world.launch();
		until(world, () => {
			flown.push([world.now(), world.route(key)!]);
			return world.route(key)?.phase === "docked-away";
		});
		expect(flown.some(([, r]) => r.phase === "yielding")).toBe(true);
		for (const [atS, live] of flown.filter((_, n) => n % 25 === 2)) {
			const again = world.replay(key, atS);
			expect(again.phase).toBe(live.phase);
			expect(length(sub(again.pos, live.pos))).toBeLessThan(1e-3);
		}
	});

	test("a pilot who docks and launches without a pause keeps no carrier out, and undoes no visit", () => {
		const world = parked({
			seed: 54,
			systemIndex: 3,
			stationId: TRADE,
			atS: 3_000,
		});
		const last = new Map<string, string>();
		const docked = new Set<string>();
		const watch = () => {
			steadily(world, world.step);
			for (const { key, phase: now } of world.here()) {
				const was = last.get(key);
				last.set(key, now);
				if (was === now) continue;
				if (was === "launch-queued") expect(now).toBe("departing");
				if (was !== "arriving") continue;
				expect(now).toMatch(/^(yielding|docked-away|parked-home)$/);
				if (now !== "yielding") docked.add(key);
			}
		};
		const fly = (seconds: number) => {
			for (let i = 0; i < seconds * 10; i++) watch();
		};
		const wait = (met: () => boolean) => {
			while (!met()) watch();
		};
		wait(() => flyingIn(world).length > 0);
		const { key } = flyingIn(world)[0];
		let rounds = 0;
		while (!docked.has(key) && rounds < 4) {
			rounds++;
			fly(20);
			world.launch();
			wait(() => phase(world) === "flying");
			fly(30);
			world.pilot.rangeKm = 6;
			expect(world.request()).toBe("granted");
			for (let i = 0; i < 40; i++) {
				world.pilot.rangeKm -= 0.05;
				fly(1);
			}
			wait(() => world.cross());
			wait(() => phase(world) === "docked");
		}
		expect(rounds).toBeGreaterThan(1);
		expect(docked).toContain(key);
	});

	test("a visiting hauler remembers when it flew in until it has left", () => {
		const world = approachWorld({
			seed: 54,
			systemIndex: 3,
			stationId: TRADE,
			atS: 3_480,
		});
		const visitor = (r: SystemTrafficProjection) => !r.key.startsWith("3:");
		const flewInAt = new Map<string, number>();
		let left = 0;
		until(
			world,
			() => {
				for (const r of world.here().filter(visitor)) {
					if (r.phase === "docked-away")
						flewInAt.set(r.key, r.visitOutboundArrivalAtS!);
					if (!flewInAt.has(r.key)) continue;
					if (r.phase !== "launch-queued" && r.phase !== "departing") continue;
					expect(r.visitOutboundArrivalAtS).toBe(flewInAt.get(r.key)!);
					if (r.phase === "departing") left++;
				}
				return left > 0;
			},
			1_800,
		);
	});
});
