import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { shipPose, sweepShip } from "../src/collision";
import {
	archetypePieces,
	fieldRockSolids,
	prebuildRockPieces,
	rockSolid,
	setRockShapeSource,
} from "../src/field-collision";
import { rockArchetype } from "../src/field-lod";
import { decodeRockHeightfields } from "../src/rock-heightfields";
import { buildRockPieces } from "../src/rock-pieces";
import { rockPiecesThread } from "../src/rock-pieces-thread";
import { add, scale, type Vec3, v3 } from "../src/vec3";
import {
	attitude,
	biggest,
	DT,
	fieldWorld,
	fly,
	HULL_REACH_KM,
	hull,
	placeOnFace,
} from "./lib/field-rock-fixtures";

const REFERENCE_STEPS = 1200;

const referenceWork = (): number => {
	const buckets = new Map<string, Vec3>();
	let total = 0;
	for (let i = 0; i < REFERENCE_STEPS; i++) {
		const key = `${i % 8},${i % 5},${i % 3}`;
		const sum = add(buckets.get(key) ?? v3(), scale(v3(i, 1, 2), DT));
		buckets.set(key, sum);
		total += Math.hypot(sum.x, sum.y, sum.z);
	}
	return total > 0 ? 1 : 0;
};

describe("the flown ship against field rocks (node #969)", () => {
	test("pieces built on a worker match the main thread's, stall it less than half as long as an inline build, and leave a tick nothing to build", async () => {
		const decoded = decodeRockHeightfields(
			new Uint8Array(readFileSync("src/models/rock-heightfields.bin")),
		);
		let reads = 0;
		const countingSource = () => {
			reads++;
			return decoded;
		};
		const longestStallMs = async (work: () => Promise<void>) => {
			let last = performance.now();
			let longest = 0;
			const beat = setInterval(() => {
				const now = performance.now();
				longest = Math.max(longest, now - last);
				last = now;
			}, 2);
			await work();
			clearInterval(beat);
			return Math.max(longest, performance.now() - last);
		};
		try {
			setRockShapeSource(countingSource);
			const inline = await longestStallMs(() =>
				prebuildRockPieces(async (archetype, field) => {
					if (archetype >= 2) throw new Error("control arm stops at two");
					return buildRockPieces(field);
				}).catch(() => {}),
			);
			setRockShapeSource(countingSource);
			const { world, plan, rocks } = fieldWorld();
			const rock = biggest(rocks);
			const thread = rockPiecesThread();
			const offThread = await longestStallMs(() =>
				prebuildRockPieces(thread.build).finally(thread.close),
			);
			console.log(
				`longest main-thread stall: ${inline.toFixed(0)} ms building inline, ${offThread.toFixed(0)} ms on the worker`,
			);
			expect(inline).toBeGreaterThan(100);
			expect(offThread).toBeLessThan(inline / 2);
			const before = reads;
			const archetype = rockArchetype(rock);
			expect(archetypePieces(archetype)).toEqual(
				buildRockPieces(decoded.fields[archetype], {
					label: `archetype ${archetype}`,
				}),
			);
			placeOnFace(world, plan, rock, 0.3, 0.5);
			world.rockPlacement = { placed: false, rocks: new Set() };
			let impacts = 0;
			for (let i = 0; i < 40 && impacts === 0; i++)
				impacts = fly(world).impacts.length;
			expect([impacts > 0, reads - before]).toEqual([true, 0]);
		} finally {
			setRockShapeSource(() => decoded);
		}
	}, 30_000);

	test("collision cost stays within #956's 0.71 ms per rock in reach, and the reach set adds almost none", () => {
		if (process.env.SEELITE_FIELD_COST_RUN !== "isolated") {
			const measured = spawnSync(
				process.execPath,
				[
					"test",
					import.meta.path,
					"--test-name-pattern",
					"collision cost stays",
				],
				{
					env: { ...process.env, SEELITE_FIELD_COST_RUN: "isolated" },
					encoding: "utf8",
					timeout: 25_000,
				},
			);
			process.stdout.write(measured.stdout);
			process.stderr.write(measured.stderr);
			if (measured.error) throw measured.error;
			expect(measured.status).toBe(0);
			return;
		}
		const { world, plan, rocks } = fieldWorld();
		const rock = biggest(rocks);
		const t = world.gameTime;
		const clock = { fromTime: t, toTime: t + DT };
		placeOnFace(world, plan, rock, 0.15, 2);
		const start = { ...world.ship.pos };
		const vel = { ...world.ship.vel };
		const end = add(start, scale(vel, DT));
		const ship = { start, end, reachKm: HULL_REACH_KM };
		const reached = fieldRockSolids(world.system, ship, clock).owner.length;
		expect(reached).toBe(1);
		const solid = rockSolid(plan, rock, clock);
		const motion = {
			primitives: hull,
			start: shipPose(start, attitude.nose, attitude.up),
			end: shipPose(end, attitude.nose, attitude.up),
			velStart: vel,
			velEnd: vel,
		};
		expect(sweepShip(motion, [solid], DT).impacts.length).toBeGreaterThan(0);
		const tick = (offset: Vec3) => () => {
			world.gameTime = t;
			world.ship.pos = add(start, offset);
			world.ship.vel = { ...vel };
			world.rockPlacement = { placed: false, rocks: new Set() };
			return fly(world);
		};
		const inFieldTick = tick(v3());
		const awayTick = tick(v3(1e6, 0, 0));
		const workloads = {
			query: () => fieldRockSolids(world.system, ship, clock).owner.length,
			sweep: () => sweepShip(motion, [solid], DT).impacts.length,
			inField: () => inFieldTick().impacts.length,
			away: () => awayTick().impacts.length,
			reference: referenceWork,
		};
		const times: Record<keyof typeof workloads, number[]> = {
			query: [],
			sweep: [],
			inField: [],
			away: [],
			reference: [],
		};
		const names = ["query", "sweep", "inField", "away", "reference"] as const;
		for (const name of names) for (let i = 0; i < 20; i++) workloads[name]();
		for (let batch = 0; batch < 7; batch++)
			for (const name of names) {
				let work = 0;
				const t0 = performance.now();
				for (let i = 0; i < 50; i++) work += workloads[name]();
				times[name].push((performance.now() - t0) / 50);
				expect(work).toBe(name === "away" ? 0 : 50);
			}
		const fastestMs = (name: keyof typeof workloads): number => {
			const sorted = [...times[name]].sort((a, b) => a - b);
			console.log(
				`host CPU ${name}, ${name === "away" ? 0 : reached} rock in reach: fastest batch ${sorted[0].toFixed(3)} ms/tick, median ${sorted[3].toFixed(3)}, slowest ${sorted[6].toFixed(3)}, 7 interleaved batches × 50 ticks`,
			);
			return sorted[0];
		};
		const query = fastestMs("query");
		const sweep = fastestMs("sweep");
		const inField = fastestMs("inField");
		const away = fastestMs("away");
		const reference = fastestMs("reference");
		expect(query).toBeLessThan(reference);
		expect(inField - away).toBeLessThanOrEqual(2 * sweep + 0.15);
		const perRock = (inField - away) / reached;
		if (process.env.CI)
			console.log(
				`CI runner: ${perRock.toFixed(3)} ms per rock in reach, logged; #956's 0.71 ms budget is a figure of the hardware machine and is held only there`,
			);
		else expect(perRock).toBeLessThanOrEqual(0.71);
	}, 30_000);
});
