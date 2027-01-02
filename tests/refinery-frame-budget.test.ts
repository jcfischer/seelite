import { expect, spyOn, test } from "bun:test";
import {
	FreighterIncident,
	REFINERY_BATCH,
	REFINERY_SLICE_MS,
} from "../src/freighter-incident";
import {
	advanceTo,
	advanceWorldSteps,
	serializeWorld,
} from "../src/world-state";
import { refineryFrameWorld } from "./helpers/refinery-frame-world";
import { gameWith } from "./lib/game-methods";

function checkBudget(slice: { steps: number; ms: number }, costs: number[]) {
	expect(slice.steps).toBeGreaterThan(0);
	expect(slice.steps).toBeLessThanOrEqual(REFINERY_BATCH);
	const beforeLast = slice.ms - costs[slice.steps - 1];
	expect(beforeLast).toBeLessThan(REFINERY_SLICE_MS);
}

for (const refineries of [1, 4]) {
	test(`${refineries} refineries: an expensive step yields, resumes and finishes without starvation`, () => {
		const { world, record, target: now } = refineryFrameWorld(refineries);
		const saved = JSON.stringify(serializeWorld(world));
		const expected = JSON.stringify(serializeWorld(advanceTo(world, now)));
		const incident = new FreighterIncident({} as never, {} as never);
		const clock = advanceWorldSteps(world, now);
		let elapsed = 0;
		let steps = 0;
		let costs: number[] = [];
		const expensive = REFINERY_SLICE_MS * 3;
		const timer = spyOn(performance, "now").mockImplementation(() => elapsed);
		const measured = {
			next() {
				const result = clock.next();
				const cost = steps++ === 2 ? expensive : REFINERY_SLICE_MS / 4;
				costs.push(cost);
				elapsed += cost;
				return result;
			},
		};
		Object.assign(incident, { replay: { world, now, clock: measured } });
		const facts = {
			world,
			now,
			record,
			lazyFreight: true,
			shipPos: { x: 0, y: 0, z: 0 },
			engaged: new Set<never>(),
			actors: [],
		};
		try {
			let frames = 0;
			let result;
			do {
				const began = elapsed;
				costs = [];
				result = incident.advance(facts);
				checkBudget({ steps: costs.length, ms: elapsed - began }, costs);
				if (frames++ === 0) {
					expect(costs).toEqual([
						REFINERY_SLICE_MS / 4,
						REFINERY_SLICE_MS / 4,
						expensive,
					]);
					expect(result).toBeNull();
					expect(incident.refining).toBe(true);
				}
				if (incident.refining) expect(result).toBeNull();
				expect(frames).toBeLessThanOrEqual(30 * 48 * refineries + 1);
			} while (incident.refining);
			expect(frames).toBeGreaterThan(2);
			expect(steps).toBe(30 * 48 * refineries + 1);
			expect(JSON.stringify(serializeWorld(result!))).toBe(expected);
			expect(JSON.stringify(serializeWorld(world))).toBe(saved);
		} finally {
			timer.mockRestore();
		}
	});
}

test("a frozen-clock control exposes work continuing after an expensive step", () => {
	const { world, record, target: now } = refineryFrameWorld(1);
	const clock = advanceWorldSteps(world, now);
	const costs: number[] = [];
	const measured = {
		next() {
			const result = clock.next();
			costs.push(
				costs.length === 2 ? REFINERY_SLICE_MS * 3 : REFINERY_SLICE_MS / 4,
			);
			return result;
		},
	};
	const incident = new FreighterIncident({} as never, {} as never);
	Object.assign(incident, { replay: { world, now, clock: measured } });
	const timer = spyOn(performance, "now").mockReturnValue(0);
	try {
		expect(
			incident.advance({
				world,
				now,
				record,
				lazyFreight: true,
				shipPos: { x: 0, y: 0, z: 0 },
				engaged: new Set(),
				actors: [],
			}),
		).toBeNull();
		expect(costs).toHaveLength(REFINERY_BATCH);
		expect(() =>
			checkBudget(
				{ steps: costs.length, ms: costs.reduce((a, b) => a + b, 0) },
				costs,
			),
		).toThrow();
	} finally {
		timer.mockRestore();
	}
});

test("an expensive live step keeps the clock and quotes suspended until replay resumes", () => {
	const { world, record, target: now } = refineryFrameWorld(1);
	const expected = JSON.stringify(serializeWorld(advanceTo(world, now)));
	const game = gameWith(
		[
			"step",
			"advanceShipmentClock",
			"updateTrafficAuthority",
			"freightPending",
			"dockedStationContext",
		],
		{
			stepSaturationCue: () => ({}),
			stationOf: () => ({}),
			marketStationOf: () => ({}),
		},
	);
	const resumed = new Error("resumed flight step");
	Object.assign(game, {
		world: { gameTime: now, system: { record } },
		requests: { byId: {} },
		commerceWorld: world,
		leg: {},
		dock: { phase: "docked", stationId: "station-refinery" },
		freighterIncident: new FreighterIncident({} as never, {} as never),
		lossFacts: () => ({
			world: game.commerceWorld,
			now: game.world.gameTime,
			record,
			lazyFreight: true,
		}),
		adoptWorld: (next: typeof world) => {
			game.commerceWorld = next;
		},
		ensureTrafficActors() {},
		traffic: { advance() {} },
		stationKey: () => "2:station-refinery",
		stepHeldLaunch() {
			throw resumed;
		},
	});
	let elapsed = 0;
	const timer = spyOn(performance, "now").mockImplementation(() => elapsed);
	const clock = advanceWorldSteps(world, now);
	Object.assign(game.freighterIncident, {
		replay: {
			world,
			now,
			clock: {
				next() {
					elapsed += REFINERY_SLICE_MS * 3;
					return clock.next();
				},
			},
		},
	});
	try {
		game.step(1 / 60);
		expect(game.world.gameTime).toBe(now);
		expect(game.commerceWorld).toBe(world);
		expect(game.dockedStationContext()).toBeNull();
		let resumedStep = false;
		for (let i = 0; i < 30 * 48 + 1; i++) {
			try {
				game.step(1 / 60);
			} catch (error) {
				if (error !== resumed) throw error;
				resumedStep = true;
				break;
			}
			expect(game.world.gameTime).toBe(now);
			expect(game.dockedStationContext()).toBeNull();
		}
		expect(resumedStep).toBe(true);
		expect(game.dockedStationContext()).not.toBeNull();
		expect(JSON.stringify(serializeWorld(game.commerceWorld))).toBe(expected);
	} finally {
		timer.mockRestore();
	}
});
