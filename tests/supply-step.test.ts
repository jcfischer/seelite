import { expect, test } from "bun:test";
import { supplyChain, supplyStepReport } from "../scripts/measure-supply-step";
import { carrierKey } from "../src/carrier-key";
import {
	type FreightState,
	type FreightEvent,
	freightLoadId,
	reduceFreight,
} from "../src/freight-state";
import { dispatchFreight, loseFreight } from "../src/load-freight";
import {
	refine,
	REFINERY_POLICY,
	validateSupplyLinks,
} from "../src/refinery-output";
import { advanceTo, parseWorld, serializeWorld } from "../src/world-state";
const chain = supplyChain();

test("one missed Machinery shipment cuts real Alloys receipts once and only the receiving yard reports it", () => {
	const { intact, missed, replaced, local } = supplyStepReport();
	expect(intact.receivedT).toBeGreaterThan(missed.receivedT);
	expect(missed.receivedT).toBeGreaterThan(0);
	expect(missed.availableT).toBe(
		intact.availableT - (intact.receivedT - missed.receivedT),
	);
	expect(missed.notices).toEqual([
		{
			text: "Alloys delivery short after a missed Machinery shipment.",
			source: missed.refinery,
			atS: missed.arrival,
		},
	]);
	expect(missed.ageS).toBe(60);
	expect(missed.afterReplacementT).toBe(intact.availableT);
	expect(missed.afterReplacement).toEqual([]);
	expect(local.receivedT).toBe(missed.receivedT);
	expect(replaced.receivedT).toBe(intact.receivedT);
	for (const result of [local, intact, replaced])
		expect(result.notices).toEqual([]);
	for (const result of [missed, local, intact, replaced]) {
		expect(result.before).toEqual([]);
		expect(result.unconnected).toEqual([]);
		expect(result.returned).toEqual([]);
		expect(result.second).toEqual([]);
		expect(result.replay).toBe(true);
	}
});

test("absent, capped, diverted and lost routes never give a yard stock or a bulletin", () => {
	const { prepare, yard, source, galaxy, trade, sail } = chain;
	const ready = prepare("missed");
	const state = ready.galaxies[0].freight!;
	expect(state.stations[source].shortOutputT).toBe(4);
	expect(state.stations[source].missedMachineryDue).toBeUndefined();
	expect(state.stations[yard.voyage.to]).toBeUndefined();
	expect(dispatchFreight(ready, galaxy, REFINERY_POLICY, []).world).toBe(ready);
	expect(dispatchFreight(ready, galaxy, undefined, [yard.voyage]).world).toBe(
		ready,
	);
	for (const voyage of [
		{ ...yard.voyage, holdT: 1 },
		{ ...yard.voyage, to: carrierKey(59, "station-trade") },
	]) {
		const freight = dispatchFreight(ready, galaxy, REFINERY_POLICY, [voyage])
			.world.galaxies[0].freight!;
		expect(freight.loads.at(-1)?.shortAlloysT).toBeUndefined();
		expect(freight.stations[source].shortOutputT).toBe(4);
	}
	const supplied = trade(ready, "Alloys", 4);
	expect(
		supplied.galaxies[0].freight!.stations[source].shortOutputT,
	).toBeUndefined();
	const loaded = sail(ready, yard);
	const freight = loaded.galaxies[0].freight!;
	expect(freight.stations[source].shortOutputT).toBeUndefined();
	const hold = freight.loads.at(-1)!;
	expect(hold.shortAlloysT).toBe(4);
	const diverted = apply(
		freight,
		{ kind: "receive", id: freightLoadId(hold), station: source },
		yard.at,
	);
	expect(diverted.stations[source].yardNotice).toBeUndefined();
	const sunk = loseFreight(loaded, 0, yard.voyage, {
		causeKind: "weapons",
		actorId: "raider",
		playerRole: "none",
	}).world;
	expect(
		yard.arrive(advanceTo(sunk, yard.at)).galaxies[0].freight!.stations[
			hold.to
		],
	).toBeUndefined();
	const empty = trade(ready, "Alloys", -28);
	const reduced = sail(empty, yard).galaxies[0].freight!.loads.at(-1)!;
	expect(reduced.lines.some((l) => l.good === "Alloys")).toBe(false);
	expect(reduced.shortAlloysT).toBe(4);
	expect(reduced.lines.map((l) => l.good)).toEqual(["Computers"]);
	const zero = yard.arrive(advanceTo(sail(empty, yard), yard.at)).galaxies[0]
		.freight!.stations[yard.voyage.to];
	expect(zero.goods.Alloys).toBeUndefined();
	expect(zero.yardNotice?.missingT).toBe(4);
});

function apply(freight: FreightState, event: FreightEvent, now: number) {
	const out = reduceFreight(freight, event, now);
	if ("refused" in out) throw Error(out.refused);
	return out.state;
}

test("earliest receipt wins even out of order, ties use the source and a later replacement covers only its own tonnes", () => {
	const { prepare, yard, sail, source } = chain;
	const freight = sail(prepare("missed"), yard).galaxies[0].freight!;
	const port = yard.voyage.to;
	const hold = freight.loads.at(-1)!;
	const id = freightLoadId(hold);
	const alloys = hold.lines.find((line) => line.good === "Alloys")!.units;
	expect(alloys).toBeGreaterThan(5);
	const early = carrierKey(42, "station-refinery");
	const late = carrierKey(79, "station-refinery");
	for (const [origin, offset, remaining] of [
		[early, 0, 5],
		[carrierKey(126, "station-refinery"), 0, 0],
		[source, 0, 5],
		[late, 0, 0],
		[late, -1, 0],
		[late, -2, 2],
		[early, 1, 0],
	] as const) {
		const previous = {
			source: origin,
			atS: yard.at + offset,
			missingT: offset === -2 ? alloys + 2 : 5,
		};
		freight.stations[port] = { goods: {}, yardNotice: previous };
		const delivered = apply(
			freight,
			{ kind: "receive", id, completedAtS: yard.at },
			yard.at + 2,
		);
		expect(delivered.stations[port].yardNotice).toEqual(
			remaining
				? { ...previous, missingT: remaining }
				: { source, atS: yard.at, missingT: 4 },
		);
	}
	freight.stations[port] = {
		goods: {},
		yardNotice: { source, atS: yard.at, missingT: 1 },
	};
	expect(
		apply(freight, { kind: "receive", id }, yard.at).stations[port].yardNotice
			?.missingT,
	).toBe(4);
	delete freight.stations[port];
	const delivered = apply(freight, { kind: "receive", id }, yard.at);
	const trade = (f: FreightState, units: number, good = "Alloys") =>
		apply(f, { kind: "trade", station: port, good, units }, yard.at);
	const empty = trade(delivered, -alloys);
	expect(empty.stations[port].yardNotice?.missingT).toBe(4);
	const partial = trade(trade(empty, 4, "Computers"), 3);
	expect(partial.stations[port].yardNotice?.missingT).toBe(1);
	expect(trade(partial, 1).stations[port].yardNotice).toBeUndefined();
	expect(trade(partial, 2).stations[port].yardNotice).toBeUndefined();
});

test("only a missed input that would have changed this batch gets a tag", () => {
	const available = {
		"Metallic ore POOR": 0,
		"Metallic ore STD": 0,
		"Metallic ore RICH": 5,
		Machinery: 0,
	};
	const run = (due: number, goods = available) =>
		refine({ goods: {}, missedMachineryDue: due, nextEventAtS: 10 }, goods);
	expect(run(11)).not.toHaveProperty("shortOutputT");
	expect(run(10)).toHaveProperty("shortOutputT", 4);
	expect(run(9, { ...available, Machinery: 2 })).toHaveProperty(
		"shortOutputT",
		0,
	);
	expect(run(9, { ...available, "Metallic ore RICH": 0 })).toHaveProperty(
		"shortOutputT",
		0,
	);
});

test("supply provenance must survive reload and name real endpoints", () => {
	const { prepare, yard, sail, source } = chain;
	const ready = prepare("missed");
	const loaded = sail(ready, yard);
	const delivered = yard.arrive(advanceTo(loaded, yard.at));
	const port = yard.voyage.to;
	const edit = (world: typeof ready, change: (f: FreightState) => void) => {
		const copy = structuredClone(world);
		change(copy.galaxies[0].freight!);
		return () => parseWorld(serializeWorld(copy));
	};
	expect(edit(ready, (f) => (f.stations[source].shortOutputT = 0))).toThrow(
		"short output",
	);
	expect(
		edit(ready, (f) => (f.stations[source].missedMachineryDue = -1)),
	).toThrow("missed Machinery");
	expect(edit(loaded, (f) => (f.loads.at(-1)!.shortAlloysT = 0))).toThrow(
		"short Alloys",
	);
	expect(
		edit(loaded, (f) => (f.loads.at(-1)!.to = carrierKey(59, "station-trade"))),
	).toThrow("invalid refinery supply link");
	expect(
		edit(delivered, (f) => (f.stations[port].yardNotice!.atS = yard.at + 1)),
	).toThrow("yard receipt");
	expect(
		edit(delivered, (f) => (f.stations[port].yardNotice!.missingT = 0)),
	).toThrow("short receipt");
	expect(
		edit(delivered, (f) => (f.stations[port].yardNotice!.source = port)),
	).toThrow("invalid refinery supply link");
	expect(
		edit(delivered, (f) =>
			Object.assign(f.stations[port].yardNotice!, { extra: true }),
		),
	).toThrow("yard notice");
	expect(
		edit(
			delivered,
			(f) => (f.stations[port].yardNotice!.source = "bad" as typeof source),
		),
	).toThrow("refinery");
	const state = structuredClone(ready.galaxies[0].freight!);
	for (const invalid of [{ shortOutputT: 1 }, { missedMachineryDue: 0 }]) {
		state.stations[port] = { goods: {}, ...invalid };
		expect(() => validateSupplyLinks(47, 0, state)).toThrow(
			"missing refinery clock for supply link",
		);
	}
});

test("the first restored batch retires the missed input before a later local stockout", () => {
	const { prepare, trade, stock, source } = chain;
	const restored = prepare("replaced");
	const row = restored.galaxies[0].freight!.stations[source];
	expect(row.missedMachineryDue).toBeUndefined();
	expect(row.goods.Alloys).toBe(4);
	const next = advanceTo(restored, row.nextEventAtS! - 1);
	const depleted = trade(next, "Machinery", -stock(next, "Machinery"));
	const ore = trade(depleted, "Metallic ore RICH", 5);
	const later = advanceTo(parseWorld(serializeWorld(ore)), row.nextEventAtS!);
	expect(
		later.galaxies[0].freight!.stations[source].shortOutputT,
	).toBeUndefined();
	expect(later.galaxies[0].freight!.stations[source].goods.Alloys).toBe(4);
});

test("the next intact shipment supplies the yard without a second penalty", () => {
	const { prepare, sail, yard, back, second, resupply, trade } = chain;
	const finish = (w: ReturnType<typeof prepare>, step: typeof yard) =>
		step.arrive(advanceTo(sail(w, step), step.at));
	const delivered = finish(prepare("missed"), yard);
	const loop = finish(finish(delivered, back), second);
	const ready = trade(
		advanceTo(loop, resupply.voyage.departureAtS),
		"Alloys",
		10,
	);
	const onboard = sail(ready, resupply);
	const hold = onboard.galaxies[0].freight!.loads.at(-1)!;
	expect(hold.shortAlloysT).toBeUndefined();
	const tonnes = hold.lines.find((l) => l.good === "Alloys")!.units;
	expect(tonnes).toBeGreaterThanOrEqual(4);
	const restored = resupply.arrive(advanceTo(onboard, resupply.at));
	const before = loop.galaxies[0].freight!.stations[hold.to];
	expect(before.yardNotice?.missingT).toBe(4);
	expect(restored.galaxies[0].freight!.stations[hold.to].goods.Alloys).toBe(
		before.goods.Alloys + tonnes,
	);
	expect(
		restored.galaxies[0].freight!.stations[hold.to].yardNotice,
	).toBeUndefined();
});

test("a non-yard Alloys deficit still gets only real freight, even if the refinery has missed a batch", () => {
	const { prepare, trade, yard, galaxy, source, stock } = chain;
	const to = carrierKey(59, "station-trade");
	const ready = prepare("missed");
	let world = trade(ready, "Alloys", 1 - stock(ready, "Alloys"));
	world = trade(world, "Alloys", -6, to);
	const after = dispatchFreight(world, galaxy, REFINERY_POLICY, [
		{ ...yard.voyage, to },
	]).world.galaxies[0].freight!;
	const hold = after.loads.at(-1)!;
	expect(hold.lines.find((l) => l.good === "Alloys")?.units).toBe(1);
	expect(hold.shortAlloysT).toBeUndefined();
	expect(after.stations[source].shortOutputT).toBe(4);
	const partial = trade(world, "Alloys", 1);
	expect(partial.galaxies[0].freight!.stations[source].shortOutputT).toBe(3);
});

test("a refinery remembers only the earliest missing Machinery load and clears it on replacement", () => {
	const { start, input, source, trade } = chain;
	const base = start.galaxies[0].freight!;
	const id = freightLoadId(base.loads[0]);
	const due = input.voyage.arrivalAtS;
	const lose = (state: FreightState) =>
		apply(
			state,
			{
				kind: "lose",
				id,
				cause: { causeKind: "weapons", actorId: "raider", playerRole: "none" },
			},
			start.gameTime + 1,
		);
	for (const previous of [due - 1, due + 1, undefined]) {
		const first = structuredClone(base);
		first.stations[source].missedMachineryDue = previous;
		const row = lose(first).stations[source];
		expect(row.missedMachineryDue).toBe(Math.min(due, previous ?? Infinity));
	}
	const lost = loseFreight(start, 0, input.voyage, {
		causeKind: "weapons",
		actorId: "raider",
		playerRole: "none",
	}).world;
	expect(
		trade(lost, "Machinery", 1).galaxies[0].freight!.stations[source]
			.missedMachineryDue,
	).toBeUndefined();
	expect(
		trade(lost, "Alloys", 1).galaxies[0].freight!.stations[source]
			.missedMachineryDue,
	).toBe(due);
	const other = structuredClone(base);
	other.loads[0].lines = [{ good: "Food", units: 2, unit: "t", recovered: 0 }];
	expect(lose(other).stations[source].missedMachineryDue).toBeUndefined();
	const ordinary = structuredClone(base);
	ordinary.stations[source] = { goods: { Food: 1 } };
	expect(lose(ordinary).stations[source].missedMachineryDue).toBeUndefined();
});

test("short output expires at the next batch even with no outbound route", () => {
	const { prepare, source, trade } = chain;
	const ready = prepare("missed");
	const row = ready.galaxies[0].freight!.stations[source];
	const next = advanceTo(ready, row.nextEventAtS!);
	expect(
		next.galaxies[0].freight!.stations[source].shortOutputT,
	).toBeUndefined();
	expect(
		trade(ready, "Alloys", 5).galaxies[0].freight!.stations[source]
			.shortOutputT,
	).toBeUndefined();
});

test("zero movements and premature batches leave a future missed input pending, an unaffected due batch consumes it", () => {
	const { start, input, source } = chain;
	const world = loseFreight(start, 0, input.voyage, {
		causeKind: "weapons",
		actorId: "raider",
		playerRole: "none",
	}).world;
	const state = world.galaxies[0].freight!;
	const noop = apply(
		state,
		{ kind: "trade", station: source, good: "Machinery", units: 0 },
		world.gameTime,
	);
	expect(noop.stations[source].missedMachineryDue).toBe(
		input.voyage.arrivalAtS,
	);
	const batch = {
		kind: "produce",
		station: source,
		goods: {},
		available: {},
	} as const;
	const early = apply(noop, batch, world.gameTime);
	expect(early.stations[source].missedMachineryDue).toBe(
		input.voyage.arrivalAtS,
	);
	const due = apply(
		early,
		{ ...batch, shortOutputT: 0 },
		input.voyage.arrivalAtS,
	);
	expect(due.stations[source]).not.toHaveProperty("missedMachineryDue");
	expect(due.stations[source]).not.toHaveProperty("shortOutputT");
});
