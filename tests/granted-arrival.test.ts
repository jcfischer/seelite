import { describe, expect, test } from "bun:test";
import type { SystemTrafficProjection } from "../src/station-route";
import { length, sub } from "../src/vec3";
import { approachWorld } from "./helpers/granted-approach";

type World = ReturnType<typeof approachWorld>;

const GATE_KM = 3.4;
const LONGEST_WAIT_S = 10;
const TRADE = "station-trade";

const flyIn = (world: World, sinceS: number) => {
	world.pilot.rangeKm =
		sinceS < 100
			? 1_000 - 9.6 * sinceS
			: Math.max(GATE_KM, 40 - (sinceS - 100) * 0.61);
};

const cleared = (input: Parameters<typeof approachWorld>[0]) => {
	const world = approachWorld(input);
	expect(world.request()).toBe("granted");
	return world;
};

const outsideTheAperture = (world: World) =>
	new Set(
		world.traffic.routes.flatMap((r) =>
			r.phase === "departing" || r.phase === "docked-away" ? [] : [r.key],
		),
	);

describe("a granted docking keeps its turn (#1672)", () => {
	for (const [report, input] of [
		[
			"a ship that starts for the lane after the grant",
			{ seed: 54, systemIndex: 0, stationId: TRADE, atS: 7_000 },
		],
		[
			"ships let in one after another, each asked for longer ago",
			{ seed: 47, systemIndex: 2, stationId: TRADE, atS: 4_200 },
		],
		[
			"a ship that waited eighteen minutes for a berth",
			{ seed: 1984, systemIndex: 0, stationId: "station-refinery", atS: 7_000 },
		],
	] as const)
		test(`${report} does not make the pilot wait at the gate`, () => {
			const world = cleared(input);
			const grantedAt = world.now();
			let gateAt: number | null = null;
			let waitS: number | null = null;
			const entered = new Set<string>();
			while (waitS === null && world.now() - grantedAt < 500) {
				flyIn(world, world.now() - grantedAt);
				world.step();
				for (const r of world.here())
					if (r.arrivalStartedAtS !== undefined && r.phase === "arriving")
						entered.add(r.key);
				if (gateAt === null && world.pilot.rangeKm <= GATE_KM)
					gateAt = world.now();
				if (gateAt !== null && world.wins()) waitS = world.now() - gateAt;
			}
			expect(waitS).toBeLessThanOrEqual(LONGEST_WAIT_S);
			expect([...entered]).toEqual([]);
			expect(world.cross()).toBe(true);
		});

	test("a ship on its way in backs out to its hold, keeps its berth, and docks once the pilot has", () => {
		const world = approachWorld({
			seed: 47,
			systemIndex: 2,
			stationId: TRADE,
			atS: 4_200,
		});
		const approaching = () =>
			world.here().find((r) => r.phase === "arriving")?.key;
		while (!approaching()) world.step();
		const key = approaching() as string;
		for (let i = 0; i < 400; i++) world.step();
		const berthId = world.route(key)?.berthId;
		expect(world.route(key)?.phase).toBe("arriving");
		expect(world.request()).toBe("granted");
		world.pilot.rangeKm = 30;
		let before = world.route(key)!;
		let docked = false;
		const flown: SystemTrafficProjection[] = [];
		const phases = new Set<string>();
		for (let i = 0; i < 4_000; i++) {
			world.pilot.rangeKm = Math.max(GATE_KM, world.pilot.rangeKm - 0.02);
			world.step();
			const now = world.route(key)!;
			phases.add(now.phase);
			if (i % 50 === 0) flown.push({ ...now, atS: world.now() } as never);
			expect(
				length(
					sub(sub(now.pos, before.pos), {
						x: now.vel.x * 0.1,
						y: now.vel.y * 0.1,
						z: now.vel.z * 0.1,
					}),
				),
			).toBeLessThan(0.005);
			expect(now.berthId).toBe(berthId!);
			before = now;
			if (!docked && world.pilot.rangeKm <= GATE_KM) {
				expect(now.phase).toBe("lane-queued");
				docked = world.cross();
				expect(docked).toBe(true);
				world.visit.dock = {
					...world.visit.dock,
					phase: "docked",
					law: null,
				};
			}
			if (now.phase === "docked-away" || now.phase === "parked-home") break;
		}
		expect(docked).toBe(true);
		expect([...phases].slice(0, 3)).toEqual([
			"yielding",
			"lane-queued",
			"arriving",
		]);
		expect(["docked-away", "parked-home"]).toContain(before.phase);
		for (const then of flown as (SystemTrafficProjection & {
			atS: number;
		})[]) {
			const again = world.replay(key, then.atS);
			expect(again.phase).toBe(then.phase);
			expect(length(sub(again.pos, then.pos))).toBeLessThan(1e-3);
		}
	});

	test("a ship let into a berth after the grant waits, though it asked long before", () => {
		const REFINERY = "station-refinery";
		const world = approachWorld({
			seed: 1984,
			systemIndex: 0,
			stationId: REFINERY,
			atS: 7_000,
		});
		const waiting = () =>
			world.traffic.routes.find(
				(r) =>
					r.phase === "clearance-queued" && r.destinationStationId === REFINERY,
			)?.key;
		const leaving = () => world.here().some((r) => r.phase === "departing");
		for (let i = 0; i < 3_000 && !(waiting() && leaving()); i++) world.step();
		const key = waiting() as string;
		expect(world.request()).toBe("granted");
		world.pilot.rangeKm = 30;
		const phases = new Set<string>();
		for (let i = 0; i < 600; i++) {
			world.pilot.rangeKm -= 0.04;
			world.step();
			phases.add(world.route(key)?.phase ?? "absent");
		}
		expect([...phases]).toEqual(["clearance-queued", "lane-queued"]);
		expect(world.wins()).toBe(true);
	});

	test("a pilot who idles far out does not close the station", () => {
		const world = cleared({
			seed: 47,
			systemIndex: 2,
			stationId: TRADE,
			atS: 4_200,
		});
		const waiting = outsideTheAperture(world);
		let firstAheadS: number | null = null;
		for (let i = 0; i < 2_500 && firstAheadS === null; i++) {
			world.step();
			if (
				world.here().some((r) => r.phase === "arriving" && waiting.has(r.key))
			)
				firstAheadS = i / 10;
		}
		expect(firstAheadS).toBeGreaterThan(100);
		expect(firstAheadS).toBeLessThan(140);
		expect(world.live()).toBe(true);
	});
});
