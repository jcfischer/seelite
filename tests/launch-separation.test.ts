import { describe, expect, test } from "bun:test";
import type { HullId } from "../src/hull";
import { trafficCollides } from "../src/station-route";
import { TRAFFIC_STATION_EXCLUSION_KM } from "../src/station-traffic";
import { length, sub } from "../src/vec3";
import { launchWorld } from "./helpers/launch-gap";

const TRADE = "station-trade";
const REFINERY = "station-refinery";
const SHIPYARD = "station-shipyard";
const OUTPOST = "station-outpost";
const LONGEST_WAIT_S = 10;
const PASSED_KM = TRAFFIC_STATION_EXCLUSION_KM + 1.5;

type World = ReturnType<typeof launchWorld>;

const until = (world: World, met: () => boolean, limitS = 900) => {
	const limit = world.now() + limitS;
	while (!met()) {
		if (world.now() >= limit) throw new Error(`not met by ${world.now()} s`);
		world.step();
	}
};
const phase = (world: World) => world.visit.dock.phase;
const leaving = (world: World) =>
	world.here().find((r) => r.phase === "departing");

const launchBehind = (input: {
	seed: number;
	systemIndex: number;
	stationId: string;
	atS: number;
	hull: HullId;
}) => {
	const world = launchWorld(input);
	world.park();
	until(world, () => leaving(world) !== undefined);
	const ahead = leaving(world)!.key;
	const pressedAt = world.now();
	world.launch();
	return { world, ahead, pressedAt };
};

const cases: [string, HullId, number, number, number][] = [
	[TRADE, "courier", 54, 0, 1_300],
	[TRADE, "freighter", 7, 8, 1_260],
	[SHIPYARD, "miner", 54, 6, 1_300],
	[REFINERY, "interceptor", 1984, 24, 1_000],
	[REFINERY, "explorer", 7, 3, 1_190],
	[TRADE, "miner", 66, 137, 1_300],
];

describe("a launching pilot never meets the ship that left just before (#1673)", () => {
	for (const [stationId, hull, seed, systemIndex, atS] of cases)
		test(`${hull} out of ${stationId}, seed ${seed}`, () => {
			const { world, ahead, pressedAt } = launchBehind({
				seed,
				systemIndex,
				stationId,
				atS,
				hull,
			});
			let launchedAt: number | null = null;
			for (;;) {
				const { gapKm, rangeKm } = world.nearest();
				if (rangeKm > PASSED_KM) break;
				expect(gapKm).toBeGreaterThan(0);
				if (phase(world) !== "docked") launchedAt ??= world.now();
				if (phase(world) === "flying" && rangeKm < 1)
					expect(trafficCollides(world.route(ahead)!.phase)).toBe(true);
				world.step();
			}
			expect(launchedAt! - pressedAt).toBeLessThanOrEqual(LONGEST_WAIT_S);
		});

	test("skipping the launch waits until the ship ahead has gone, and no longer", () => {
		const { world, ahead } = launchBehind({
			seed: 54,
			systemIndex: 6,
			stationId: REFINERY,
			atS: 1_000,
			hull: "miner",
		});
		until(world, () => phase(world) === "launching");
		const launchedAt = world.now();
		for (let i = 0; i < 15; i++) world.step();
		expect(world.visit.skip()).toBeNull();
		while (phase(world) !== "flying" || world.nearest().rangeKm < 1) {
			const { gapKm } = world.nearest();
			expect(gapKm).toBeGreaterThan(0);
			if (phase(world) === "launching")
				expect(world.now() - launchedAt).toBeLessThan(5.2);
			world.step();
		}
		expect(world.route(ahead)?.phase).toBe("local-departure");
	});

	test("a replay puts the ship ahead where live Traffic had it", () => {
		const { world, ahead } = launchBehind({
			seed: 54,
			systemIndex: 6,
			stationId: REFINERY,
			atS: 1_000,
			hull: "courier",
		});
		for (let i = 0; i < 600; i++) {
			world.step();
			if (i % 60 !== 0) continue;
			const live = world.route(ahead)!;
			const again = world.replay(ahead, world.now());
			expect(again.phase).toBe(live.phase);
			expect(length(sub(again.pos, live.pos))).toBeLessThan(1e-6);
		}
	});
});

describe("a ship with nowhere to go comes home only to a free berth (#1673)", () => {
	const home = "8:station-outpost/traffic-00";
	const away = { seed: 7, systemIndex: 8, stationId: OUTPOST, atS: 1_100 };

	test("it stays away while the pilot is parked there, and returns after", () => {
		const world = launchWorld({ ...away, hull: "freighter" });
		world.park();
		const { berthId } = world.visit.dock;
		for (let i = 0; i < 1_000; i++) {
			world.step();
			expect(world.route(home)?.berthId ?? null).not.toBe(berthId);
		}
		world.launch();
		until(world, () => phase(world) === "flying");
		until(world, () => world.route(home)?.phase === "parked-home", 5);
		expect(world.route(home)?.berthId).toBe(berthId);
	});

	test("it comes home on time to a berth nobody took", () => {
		const world = launchWorld({ ...away, hull: "freighter" });
		until(world, () => world.route(home)?.phase === "parked-home", 60);
		for (let i = 0; i < 100; i++) {
			world.step();
			expect(world.route(home)?.phase).toBe("parked-home");
		}
	});
});

describe("a pilot who loads a docked save (#1675)", () => {
	const restored = (
		input: Omit<Parameters<typeof launchWorld>[0], "cold" | "atS">,
	) => {
		const world = launchWorld({ ...input, atS: 700, cold: true });
		world.pilot.rangeKm = 6;
		expect(world.request()).toBe("granted");
		const { berthId } = world.visit.stateOf(input.stationId);
		until(world, () => world.cross());
		until(world, () => {
			if (phase(world) === "arriving") world.visit.skip();
			return phase(world) === "docked";
		});
		return { world, berthId };
	};

	const saves: [string, HullId, number, number][] = [
		[REFINERY, "explorer", 54, 0],
		[TRADE, "courier", 1984, 52],
		[TRADE, "freighter", 66, 137],
	];
	for (const [stationId, hull, seed, systemIndex] of saves)
		test(`${hull} at ${stationId}, seed ${seed}: launches at once, out of a berth no carrier stands in`, () => {
			const { world, berthId } = restored({
				seed,
				systemIndex,
				stationId,
				hull,
			});
			expect(world.traffic.ready()).toBe(true);
			expect(world.here().filter((r) => r.berthId === berthId)).toEqual([]);
			const pressedAt = world.now();
			world.launch();
			until(world, () => {
				const { gapKm, rangeKm } = world.nearest();
				if (rangeKm > TRAFFIC_STATION_EXCLUSION_KM) return true;
				expect(gapKm).toBeGreaterThan(0);
				expect(world.visit.launchHold?.refusal).not.toBe("traffic-starting");
				if (phase(world) === "docked")
					expect(world.now() - pressedAt).toBeLessThanOrEqual(LONGEST_WAIT_S);
				return false;
			});
		});
});
