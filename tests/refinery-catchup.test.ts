import { expect, spyOn, test } from "bun:test";
import { carrierKey } from "../src/carrier-key";
import {
	FreighterIncident,
	REFINERY_BATCH,
	REFINERY_SLICE_MS,
} from "../src/freighter-incident";
import { freightLoadId } from "../src/freight-state";
import { dispatchFreight } from "../src/load-freight";
import { MARKET_PERIOD_MIN } from "../src/market";
import { scheduleRefining, refineryInputs } from "../src/refinery-output";
import { generateContents } from "../src/system";
import {
	advanceTo,
	freightStockNow,
	commitFreight,
	parseWorld,
	serializeWorld,
	type WorldState,
} from "../src/world-state";
import { freightVoyage, industrialIncident } from "./helpers/freight-voyage";
import { gameWith } from "./lib/game-methods";

const f = freightVoyage(1);
const period = MARKET_PERIOD_MIN * 60;
const start = dispatchFreight(
	f.before,
	f.galaxy,
	{ freight: true, manufacture: true, recovery: true },
	[f.voyage],
).world;
const end = start.gameTime + 30 * 86400;
function clock(world: WorldState, now = end) {
	const game = gameWith([
		"worldAtClock",
		"freightPending",
		"settleFreight",
		"advanceShipmentClock",
		"updateTrafficAuthority",
		"dockedStationContext",
		"transactStation",
		"actOnRequest",
	]);
	Object.assign(game, {
		world: { gameTime: now },
		commerceWorld: world,
		leg: {},
		dock: { phase: "docked", stationId: "station-refinery" },
		freighterIncident: new FreighterIncident({} as never, {} as never),
		lossFacts: () => ({
			world: game.commerceWorld,
			now: game.world.gameTime,
			record: f.record,
			lazyFreight: true,
		}),
		adoptWorld: (next: WorldState) => {
			game.commerceWorld = next;
		},
		ensureTrafficActors() {},
		traffic: { advance() {} },
	});
	return game;
}
function finish(game: ReturnType<typeof clock>) {
	let steps = 1;
	while (!game.updateTrafficAuthority()) {
		expect(game.dockedStationContext()).toBeNull();
		if (++steps > 10000) throw Error("no progress");
	}
	expect(game.freightPending()).toBeFalsy();
	return steps;
}

test("a month settles privately, survives a reload, and cannot pay twice", () => {
	const game = clock(start);
	const saved = serializeWorld(start);
	expect(game.updateTrafficAuthority()).toBe(false);
	expect(game.transactStation({})).toBe(false);
	expect(game.actOnRequest("noop", "")).toBe(false);
	expect(game.commerceWorld).toBe(start);
	expect(game.dockedStationContext()).toBeNull();
	expect(serializeWorld(start)).toEqual(saved);
	const flushed = parseWorld(serializeWorld(game.worldAtClock()));
	expect(game.commerceWorld).toBe(start);
	expect(flushed.gameTime).toBe(end);
	const loaded = clock(flushed);
	expect(finish(loaded)).toBe(1);
	const restored = clock(parseWorld(saved));
	expect(finish(restored)).toBeGreaterThan(1);
	const expected = advanceTo(start, end);
	expect(restored.commerceWorld).toEqual(expected);
	expect(loaded.commerceWorld).toEqual(expected);
	const completed = restored.commerceWorld;
	expect(finish(restored)).toBe(1);
	expect(restored.commerceWorld).toBe(completed);
	expect(finish(game)).toBeGreaterThan(1);
	expect(game.commerceWorld).toEqual(expected);
});

test("a new source or target discards a suspended run, including coincident refinery deadlines", () => {
	const game = clock(start);
	expect(game.updateTrafficAuthority()).toBe(false);
	const booked = commitFreight(start, 0, undefined, {
		kind: "book-unload",
		station: f.voyage.to,
		id: freightLoadId(start.galaxies[0].freight!.loads[0]),
		completedAtS: start.gameTime + period,
	}).world;
	const state = booked.galaxies[0].freight!;
	for (const record of f.galaxy.systems) {
		const other = generateContents(record).stations.find(
			(s) => s.type === "refinery" && record.index !== f.record.index,
		);
		if (!other) continue;
		scheduleRefining(
			state,
			carrierKey(record.index, other.localCarrierId),
			start.gameTime,
		);
		break;
	}
	expect(Object.values(state.stations).filter((s) => s.refining)).toHaveLength(
		2,
	);
	game.commerceWorld = booked;
	expect(game.updateTrafficAuthority()).toBe(false);
	finish(game);
	expect(game.commerceWorld).toEqual(advanceTo(booked, end));
	const moved = clock(booked);
	expect(moved.updateTrafficAuthority()).toBe(false);
	moved.world.gameTime = start.gameTime + period * 80;
	finish(moved);
	let expected = booked;
	for (let i = 1; i <= 80; i++)
		expected = advanceTo(expected, start.gameTime + i * period);
	expect(moved.commerceWorld).toEqual(expected);
	expect(parseWorld(serializeWorld(expected))).toEqual(expected);
});

test("the run limit and elapsed time independently bound each slice", () => {
	const game = clock(start, start.gameTime + period * REFINERY_BATCH);
	const timer = spyOn(performance, "now").mockReturnValue(0);
	try {
		expect(game.updateTrafficAuthority()).toBe(false);
		expect(timer).toHaveBeenCalledTimes(1 + REFINERY_BATCH);
		expect(game.transactStation({})).toBe(false);
		expect(game.actOnRequest("noop", "")).toBe(false);
		expect(game.commerceWorld).toBe(start);
		expect(game.updateTrafficAuthority()).toBe(true);
		const slow = clock(start, start.gameTime + period);
		timer.mockReturnValueOnce(0).mockReturnValue(REFINERY_SLICE_MS);
		expect(slow.updateTrafficAuthority()).toBe(false);
		expect(slow.updateTrafficAuthority()).toBe(true);
	} finally {
		timer.mockRestore();
	}
});

test("the four recipe quantities agree with the dock market across changing epochs and marks", () => {
	const world = structuredClone(start);
	const freight = world.galaxies[0].freight!;
	const station = f.voyage.to;
	const row = freight.stations[station];
	row.goods = { Machinery: 4, "Metallic ore STD": -63 };
	const deficits = (freight.stockDeficits = {
		[station]: {
			updatedAt: world.gameTime / 60,
			goods: { Machinery: 8, "Metallic ore RICH": -6 },
		},
	});
	for (let i = 0; i < 16; i++) {
		const stocks = freightStockNow(world, f.record).ports[station].goods;
		const expected = Object.fromEntries(
			[
				"Machinery",
				"Metallic ore POOR",
				"Metallic ore STD",
				"Metallic ore RICH",
			].map((g) => [g, stocks[g].stock]),
		);
		expect(
			refineryInputs(
				{ seed: world.seed, record: f.record },
				station,
				deficits,
				world.gameTime,
				row,
			),
		).toEqual(expected);
		world.gameTime += period;
	}
});

test("the loss guard and recovering shelves still wake independently of production", () => {
	const { world, binding } = industrialIncident();
	const incident = new FreighterIncident({} as never, {} as never);
	const facts = {
		record: f.galaxy.systems[0],
		world,
		now: Math.max(binding.lossAtS, world.gameTime + period),
		lazyFreight: true,
		actors: [],
		shipPos: { x: 0, y: 0, z: 0 },
		engaged: new Set<never>(),
	};
	scheduleRefining(world.galaxies[0].freight!, f.voyage.to, world.gameTime);
	let result = incident.advance(facts);
	for (let i = 0; incident.refining && i < 10; i++)
		result = incident.advance(facts);
	const expected = advanceTo(world, facts.now);
	expect(expected.galaxies[0].missingShipments).toHaveLength(1);
	expect(result).toEqual(expected);
	const recovering = dispatchFreight(
		f.before,
		f.galaxy,
		{ freight: true, manufacture: false, recovery: true },
		[f.voyage],
	).world;
	expect(
		incident.advance({
			...facts,
			world: recovering,
			now: recovering.gameTime + period,
		}),
	).toEqual(advanceTo(recovering, recovering.gameTime + period));
});
test("production reuses the generated market across changing epochs", () => {
	let reads = 0;
	const record = {
		...f.record,
		get seed() {
			reads++;
			return f.record.seed;
		},
	};
	const station = f.voyage.to;
	const row = start.galaxies[0].freight!.stations[station];
	refineryInputs(
		{ seed: start.seed, record },
		station,
		{},
		start.gameTime,
		row,
	);
	const once = reads;
	expect(once).toBeGreaterThan(0);
	refineryInputs({ seed: start.seed, record }, station, {}, end, row);
	expect(reads).toBe(once);
});

test("physical deficits take precedence over price marks when selecting a production batch", () => {
	const world = structuredClone(start);
	const station = f.voyage.to;
	const freight = world.galaxies[0].freight!;
	const at = world.gameTime + period;
	const ordinary = advanceTo(world, at).galaxies[0].freight!.stations[station];
	freight.stockDeficits = {
		[station]: { goods: { Machinery: 63 }, updatedAt: world.gameTime / 60 },
	};
	const shortage = advanceTo(world, at).galaxies[0].freight!.stations[station];
	expect(ordinary.goods.Machinery).toBe(-1);
	expect(shortage.goods.Machinery).toBeUndefined();
	expect(shortage.remainder?.Alloys).toBe(0.5);
});
