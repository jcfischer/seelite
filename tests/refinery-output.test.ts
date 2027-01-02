import { carrierKey } from "../src/carrier-key";
import { refineryOutputReport } from "../scripts/measure-refinery-output";
import {
	refine,
	scheduleRefining,
	nextRefineryAt,
} from "../src/refinery-output";
import { FreighterIncident } from "../src/freighter-incident";
import { accountOf, acquire, withAccount } from "../src/commodity-pools";
import { money } from "../src/exact-amount";
import {
	newCommanderRecord,
	parseSave,
	serializeSave,
} from "../src/save-envelope";
import {
	refineryQuoteAt,
	submitRefineryEnvelope,
} from "../src/refinery-pricing";
import {
	freightLoadId,
	parseFreight,
	type FreightState,
} from "../src/freight-state";
import { moveRecovering } from "../src/stock-recovery";
import { expect, test } from "bun:test";
import { dispatchFreight } from "../src/load-freight";
import { MARKET_PERIOD_MIN } from "../src/market";
import {
	advanceTo,
	commitFreight,
	freightStockNow,
	parseWorld,
	serializeWorld,
} from "../src/world-state";
import { freightVoyage } from "./helpers/freight-voyage";

const f = freightVoyage();
const policy = { freight: true, manufacture: true };
const station = f.voyage.to;
const period = MARKET_PERIOD_MIN * 60;
const start = dispatchFreight(f.before, f.galaxy, policy, [f.voyage]).world;

function trade(world: typeof start, good: string, units: number) {
	return commitFreight(world, 0, undefined, {
		kind: "trade",
		station,
		good,
		units,
	}).world;
}

function bookUnload(world: typeof start, completedAtS: number) {
	const id = freightLoadId(world.galaxies[0].freight!.loads[0]);
	return commitFreight(world, 0, undefined, {
		kind: "book-unload",
		id,
		station,
		completedAtS,
	}).world;
}

test("a loaded refinery route schedules one run per period on the station clock", () => {
	const end = start.gameTime + period;
	const row = start.galaxies[0].freight!.stations[station];
	expect(
		start.galaxies[0].freight!.stations[f.voyage.from].refining,
	).toBeUndefined();
	expect(row?.nextEventAtS).toBe(end);
	const later = advanceTo(start, end);
	const stock = freightStockNow(later, f.record).ports[station].goods;
	expect(stock["Metallic ore POOR"].stock).toBe(
		stock["Metallic ore POOR"].baseline - 5,
	);
	expect(stock.Machinery.stock).toBe(stock.Machinery.baseline - 1);
	expect(stock.Alloys.stock).toBe(stock.Alloys.baseline + 1);
	expect(advanceTo(later, end)).toEqual(later);
});

test("recipe replaces generic Alloys production but leaves other goods and positive consumption recovering", () => {
	const onboard = dispatchFreight(
		f.before,
		f.galaxy,
		{ ...policy, recovery: true },
		[f.voyage],
	).world;
	const missing = trade(onboard, "Alloys", -8);
	const tick = advanceTo(missing, missing.gameTime + period);
	expect(tick.galaxies[0].freight!.stations[station].goods.Alloys).toBe(-7);
});

test("missed Machinery leaves a half tonne. Resupply converts the three grades and carries exactly 100 kg", () => {
	const result = refineryOutputReport();
	expect(result).toMatchObject({
		stockRecovery: false,
		missedMachineryT: 5,
		restoredMachineryT: 13,
		withoutResupply: 0,
		stockedAlloysT: 3,
		remainderT: 0.1,
	});
	expect(result.runs[0]).toMatchObject({
		station,
		galaxy: 0,
		atS: freightVoyage(1).before.gameTime + period,
		backgroundG: 500000,
		outputG: 500000,
		machineryT: 0,
	});
	expect(result.runs[1]).toMatchObject({
		station,
		galaxy: 0,
		backgroundG: 0,
		outputG: 2600000,
		machineryT: 1,
		grades: [
			{ good: "Metallic ore POOR", tonnes: 1, outputG: 200000 },
			{ good: "Metallic ore STD", tonnes: 2, outputG: 800000 },
			{ good: "Metallic ore RICH", tonnes: 2, outputG: 1600000 },
		],
	});
});
test("partial ore remains untouched, unrelated fractions survive, five tonnes use lowest grade first", () => {
	const row = {
		goods: {},
		remainder: { Alloys: 0.8, Machinery: 0.25 },
		nextEventAtS: period,
	};
	const available = {
		Machinery: 1,
		"Metallic ore POOR": 1,
		"Metallic ore STD": 2,
		"Metallic ore RICH": 1,
		"Silicate ore RICH": 10,
	};
	const partial = refine(row, available);
	expect(refine({ goods: {}, nextEventAtS: period }, available).goods).toEqual(
		{},
	);
	expect(partial.goods).toEqual({ Alloys: 1 });
	expect<Record<string, number>>(partial.remainder).toEqual({
		Alloys: 0.3,
		Machinery: 0.25,
	});
	expect(partial.report.grades.map((g) => g.tonnes)).toEqual([0, 0, 0]);
	const full = refine(row, { ...available, "Metallic ore RICH": 10 });
	expect(full.goods).toEqual({
		"Metallic ore POOR": -1,
		"Metallic ore STD": -2,
		"Metallic ore RICH": -2,
		Machinery: -1,
		Alloys: 3,
	});
	expect<Record<string, number>>(full.remainder).toEqual({
		Alloys: 0.4,
		Machinery: 0.25,
	});
	expect(full.nextEventAtS).toBe(2 * period);
});
test("one catch-up agrees with incremental production and a save replay, including recovery", () => {
	const initial = dispatchFreight(
		f.before,
		f.galaxy,
		{ ...policy, recovery: true },
		[f.voyage],
	).world;
	let stepped = initial;
	for (let i = 1; i <= 24; i++) {
		stepped = advanceTo(stepped, initial.gameTime + (period * i) / 2);
		if (i === 9)
			stepped = parseWorld(JSON.parse(JSON.stringify(serializeWorld(stepped))));
	}
	expect(advanceTo(initial, stepped.gameTime)).toEqual(stepped);
	expect(stepped.galaxies[0].freight!.stations[station].nextEventAtS).toBe(
		initial.gameTime + period * 13,
	);
	expect(
		JSON.stringify(serializeWorld(advanceTo(f.world, stepped.gameTime))),
	).not.toContain("refining");
});
test("player refinery custody and reserved output survive a production period without supplying it", () => {
	const commander = {
		...newCommanderRecord("courier", { systemIndex: 2 }),
		dockedAt: station,
	};
	commander.state = withAccount(
		commander.state,
		acquire(
			accountOf(commander.state),
			"Metallic ore STD",
			5,
			money.fromNumber(3),
		),
	);
	const e = { world: start, commander };
	const quote = refineryQuoteAt(e, 0, station, "Metallic ore STD", 5);
	if (!quote.ok) throw Error(quote.reason);
	const submitted = submitRefineryEnvelope(e, 0, quote.quote);
	if (!submitted.ok) throw Error(submitted.reason);
	const saved = parseSave(serializeSave(submitted.envelope));
	const tick = advanceTo(saved.world, start.gameTime + period);
	expect(tick.galaxies[0].freight).toEqual(
		advanceTo(start, tick.gameTime).galaxies[0].freight,
	);
	expect(parseSave(serializeSave({ ...saved, world: tick })).commander).toEqual(
		saved.commander,
	);
	const control = advanceTo(
		{
			...saved.world,
			galaxies: f.world.galaxies.map((env, i) => ({
				...saved.world.galaxies[i],
				freight: env.freight,
			})),
		},
		tick.gameTime,
	);
	expect(tick.galaxies[0].refineries[station]).toEqual(
		control.galaxies[0].refineries[station],
	);
});
test("an active port inherits the recovered balance once and cannot postpone a run", () => {
	const state: FreightState = {
		activatedAtS: 0,
		cursors: {},
		loads: [],
		stations: { [station]: { goods: {} } },
	};
	const row = state.stations[station];
	moveRecovering(row, "Alloys", -8, { atS: 0, now: 0 });
	moveRecovering(row, "Machinery", -8, { atS: 0, now: 0 });
	scheduleRefining(state, station, period);
	scheduleRefining(state, station, period + 10);
	expect(row.goods.Alloys).toBe(-4);
	expect(row.nextEventAtS).toBe(period * 2);
	moveRecovering(row, "Alloys", 12, { atS: period * 2, now: period * 2 });
	moveRecovering(row, "Alloys", 0, { atS: period * 3, now: period * 3 });
	moveRecovering(row, "Machinery", 0, { atS: period * 3, now: period * 3 });
	expect(row.goods).toEqual({ Alloys: 4, Machinery: -1 });
});
function lazyClock(world: typeof start) {
	const incident = new FreighterIncident(
		{ isSaving: () => false, run: () => null },
		{ adopt: () => {}, say: () => {}, repaint: () => {} },
	);
	return (now: number) =>
		incident.advance({
			world,
			now,
			record: f.record,
			lazyFreight: true,
			shipPos: { x: 1e12, y: 0, z: 0 },
			engaged: new Set(),
			actors: [],
		});
}
test("the live clock wakes for an active refinery at its deadline", () => {
	const advance = lazyClock(start);
	const due = start.gameTime + period;
	expect(nextRefineryAt(undefined)).toBe(Infinity);
	expect(nextRefineryAt(f.world.galaxies[0].freight)).toBe(Infinity);
	expect(advance(due - 1)).toBeNull();
	expect(
		advance(due)?.galaxies[0].freight!.stations[station].nextEventAtS,
	).toBe(due + period);
});
test("rejects forged production clocks and locations", () => {
	const bad = structuredClone(start);
	const state = bad.galaxies[0].freight!;
	const row = state.stations[station];
	state.stations[f.voyage.from] = { ...row };
	expect(() => parseWorld(serializeWorld(bad))).toThrow(
		"invalid industrial refinery",
	);
	delete state.stations[f.voyage.from];
	row.nextEventAtS = start.gameTime;
	expect(() => parseWorld(serializeWorld(bad))).toThrow(
		"invalid industrial refinery",
	);
	delete row.nextEventAtS;
	expect(() =>
		parseFreight(state, start.gameTime, () => {
			throw Error();
		}),
	).toThrow("invalid refinery clock");
	Object.assign(row, { nextEventAtS: period, refining: false });
	expect(() =>
		parseFreight(state, start.gameTime, () => {
			throw Error();
		}),
	).toThrow("invalid refinery clock");
});
test("a booked delivery at a run's exact deadline is available to that run", () => {
	const route = freightVoyage(1);
	const loaded = dispatchFreight(route.before, route.galaxy, policy, [
		route.voyage,
	]).world;
	const due = loaded.gameTime + period;

	const booked = bookUnload(loaded, due);
	const before = advanceTo(booked, due - 1);
	const empty = trade(
		before,
		"Machinery",
		-freightStockNow(before, route.record).ports[station].goods.Machinery.stock,
	);
	const settled = advanceTo(empty, due);
	expect(settled.galaxies[0].freight!.loads).toHaveLength(0);
	expect(
		freightStockNow(settled, route.record).ports[station].goods.Machinery.stock,
	).toBe(4);
	expect(settled.galaxies[0].freight!.stations[station].goods.Alloys).toBe(1);
});
test("live clock reads reuse the earliest committed deadline and ignore legacy production events", () => {
	let reads = 0;
	const state: FreightState = {
		activatedAtS: 0,
		loads: [],
		cursors: {},
		stations: {
			[f.voyage.from]: { goods: {}, nextEventAtS: 10 },
			[station]: {
				goods: {},
				refining: true,
				get nextEventAtS() {
					reads++;
					return period * 3;
				},
			},
		},
	};
	expect(nextRefineryAt(state)).toBe(period * 3);
	expect(nextRefineryAt(state)).toBe(period * 3);
	expect(reads).toBe(1);
	scheduleRefining(state, f.voyage.from, period);
	expect(nextRefineryAt(state)).toBe(period * 2);
	expect(() =>
		scheduleRefining({ ...state, stations: {} }, station, Number.MAX_VALUE),
	).toThrow("refinery clock precision");
});
test("a legacy production event survives a scheduled run at the same time", () => {
	const held = structuredClone(start);
	const other = held.galaxies[0].freight!.stations[f.voyage.from];
	other.nextEventAtS = held.gameTime + period;
	const later = advanceTo(parseWorld(serializeWorld(held)), other.nextEventAtS);
	expect(later.galaxies[0].freight!.stations[f.voyage.from]).toEqual(other);
});
test("a three-period jump runs three times and does not manufacture at the extra inspection boundary", () => {
	const times: number[] = [];
	const end = start.gameTime + period * 3 + 1;
	const later = advanceTo(start, end, undefined, undefined, {
		onStep: () => {},
		onRefinery: (r) => times.push(r.atS),
	});
	expect(times).toEqual([1, 2, 3].map((i) => start.gameTime + period * i));
	expect(later.gameTime).toBe(end);
	expect(later.galaxies[0].freight!.stations[station].nextEventAtS).toBe(
		start.gameTime + period * 4,
	);
});
test("starting a clock in a non-recovering port keeps its physical stock", () => {
	const state = structuredClone(start.galaxies[0].freight!);
	state.stations[station] = { goods: { Alloys: -2 } };
	scheduleRefining(state, station, period);
	expect(state.stations[station]).toEqual({
		goods: { Alloys: -2 },
		refining: true,
		nextEventAtS: period * 2,
	});
	Object.assign(state.stations[station], { forged: 1 });
	expect(() =>
		parseFreight(state, period, () => {
			throw Error();
		}),
	).toThrow("station: forged is not a declared field");
});
test("a stock recovery still wakes the lazy flight clock without any manufacturing", () => {
	const world = dispatchFreight(
		f.before,
		f.galaxy,
		{ freight: true, manufacture: false, recovery: true },
		[f.voyage],
	).world;
	const now = world.gameTime + period;
	const tick = lazyClock(world)(now);
	expect(tick?.gameTime).toBe(now);
});

test("a backdated withdrawal cannot regenerate missing Alloys", () => {
	const row = { refining: true as const, goods: {} };
	moveRecovering(row, "Alloys", -8, { atS: 0, now: period });
	expect(row.goods).toEqual({ Alloys: -8 });
});
test("a booked load filling a refinery Alloys shortfall produces the same result across a long jump", () => {
	const { manifest: _manifest, ...source } =
		start.galaxies[0].freight!.loads[0];
	const load = {
		...source,
		lines: [{ good: "Alloys", units: 4, unit: "t" as const }],
	};
	const loaded = commitFreight(
		f.before,
		0,
		{ ...policy, recovery: true },
		{ kind: "load", load, available: { Alloys: 4 } },
	).world;
	const arrival = loaded.gameTime + period / 2;
	const due = loaded.gameTime + period;
	const booked = bookUnload(loaded, arrival);
	const missing = trade(booked, "Alloys", -8);
	const stepped = advanceTo(advanceTo(missing, arrival), due);
	const sparse = advanceTo(missing, due);
	expect(stepped.galaxies[0].freight!.stations[station].goods.Alloys).toBe(-3);
	expect(sparse.galaxies[0].freight!.stations[station].goods.Alloys).toBe(-3);
	expect(sparse).toEqual(stepped);
});

test("only booked refinery deliveries in the advanced interval create a boundary", () => {
	const times = (initial: typeof start, arrival: number, end: number) => {
		const booked = bookUnload(initial, arrival);
		const clock: number[] = [];
		advanceTo(
			{ ...booked, gameTime: initial.gameTime + 500 },
			end,
			undefined,
			undefined,
			{ onStep: (at) => clock.push(at) },
		);
		return clock;
	};
	const t = start.gameTime;
	expect(times(f.world, t + 700, t + 1000)).toEqual([t + 1000]);
	expect(times(start, t + 700, t + 1000)).toEqual([t + 700, t + 1000]);
	expect(times(start, t + 700, t + 600)).toEqual([t + 600]);
	expect(times(start, t + 700, t + 500)).toEqual([t + 500]);
	expect(times(start, t + 400, t + 600)).toEqual([t + 600]);
});
test("separate deadlines in one galaxy advance just the due refinery", () => {
	const world = structuredClone(start);
	const other = carrierKey(103, "station-refinery");
	scheduleRefining(world.galaxies[0].freight!, other, start.gameTime + 10);
	const calls: string[] = [];
	const tick = advanceTo(
		parseWorld(serializeWorld(world)),
		world.gameTime + period + 12,
		undefined,
		undefined,
		{ onStep: () => {}, onRefinery: (r) => calls.push(r.station) },
	);
	expect(calls).toEqual([station, other]);
	expect(tick.galaxies[0].freight!.stations[other].nextEventAtS).toBe(
		world.gameTime + period * 2 + 10,
	);
});

test("two booked refinery deliveries are settled in time order before production", () => {
	const world = structuredClone(start);
	const loads = world.galaxies[0].freight!.loads;
	const first = world.gameTime + period / 2;
	const second = first + 20;
	loads[0].unload = { station, completedAtS: first };
	loads.push({
		...loads[0],
		carrier: carrierKey(2, "station-trade/traffic-99"),
		unload: { station, completedAtS: second },
	});
	const times: number[] = [];
	const end = world.gameTime + period;
	const final = advanceTo(
		parseWorld(serializeWorld(world)),
		end,
		undefined,
		undefined,
		{ onStep: (at) => times.push(at) },
	);
	expect(times).toEqual([first, second, end]);
	expect(final.galaxies[0].freight!.loads).toHaveLength(0);
});
