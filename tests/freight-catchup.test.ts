import { freightLoadId } from "../src/freight-state";
import { expect, test } from "bun:test";
import {
	FREIGHT_BATCH,
	FreightCatchup,
	FreightVisit,
} from "../src/freight-catchup";
import {
	advanceTo,
	commitFreight,
	freightStockNow,
	newWorld,
	parseWorld,
	serializeWorld,
} from "../src/world-state";
import { projectedDocking } from "../src/settle-freight";
import { systemIndexOfKey } from "../src/carrier-key";
import { industrialIncident, freightVoyage } from "./helpers/freight-voyage";
import {
	sampleFlights,
	catchupReport,
} from "../scripts/measure-freight-catchup";
import { generateGalaxy } from "../src/galaxy";
import { dispatchFreight } from "../src/load-freight";

test("touching the origin settles a connected arrival before a quote on the other side", () => {
	const f = freightVoyage();
	const world = advanceTo(f.world, f.voyage.departureAtS + 30 * 86400);
	const catchup = new FreightCatchup();
	const touched = catchup.step(world, { galaxy: 0, stations: [f.voyage.from] });
	expect(touched.ready).toBe(true);
	const line = world.galaxies[0].freight!.loads[0].lines[0];
	const quantity = (w: typeof world) =>
		freightStockNow(w, f.record).ports[f.voyage.to].goods[line.good].stock;
	expect(quantity(touched.world)).toBe(quantity(world) + line.units);
	expect(touched.world.galaxies[0].freight!.loads).toEqual([]);
	expect(
		catchup.step(touched.world, { galaxy: 0, stations: [f.voyage.to] }).world,
	).toBe(touched.world);
});

const flights = sampleFlights(47).filter((v) => v.direction === "outbound");
const galaxy = generateGalaxy(47, 0);
const ON = { freight: true, manufacture: false };
const allPorts = flights.map((v) => v.from);
const touch = { galaxy: 0, stations: allPorts };
function launches() {
	const voyages = flights.map((v) => ({
		...v,
		departureAtS: 400,
		arrivalAtS: 700,
	}));
	return dispatchFreight(advanceTo(newWorld(47), 400), galaxy, ON, voyages)
		.world;
}

test("the pending queue drains across advancing clocks with six future loads, also after a cold restore", () => {
	const run = (queue: FreightCatchup, world: ReturnType<typeof launches>) => {
		const first = queue.step(world, touch);
		expect(first.work).toBe(FREIGHT_BATCH);
		expect(first.forecasts).toBe(4);
		expect(first.ready).toBe(false);
		expect(first.world.galaxies[0].freight!.loads.length).toBe(6);
		const second = queue.step(
			advanceTo(first.world, world.gameTime + 0.01),
			touch,
		);
		expect(second.ready).toBe(true);
		expect(second.work).toBe(6 - FREIGHT_BATCH);
		expect(second.world.galaxies[0].freight!.loads.length).toBe(6);
		return second;
	};
	const source = launches();
	const partial = new FreightCatchup().step(source, touch);
	const restored = parseWorld(serializeWorld(partial.world));
	expect(run(new FreightCatchup(), restored)).toEqual(
		run(new FreightCatchup(), source),
	);
});

test("a month away, both directions, saved departures and reverse-order visits match independent eager docking", () => {
	const [trace] = catchupReport([47]);
	expect(trace.departures).toBe(12);
	expect(trace.deliveredCarriers).toBe(6);
	expect(trace.outboundT).toBeGreaterThan(0);
	expect(trace.inboundT).toBeGreaterThan(0);
	expect(trace.batchMax).toBe(FREIGHT_BATCH);
	expect(trace.sparseBytes).toBe(trace.eagerBytes);
});
test("a partial month-end batch serializes completed receipts, without truncating or double charging the rest", () => {
	const source = advanceTo(launches(), 30 * 86400);
	const stepper = new FreightCatchup();
	const first = stepper.step(source, touch);
	expect(first.indexed).toBe(6);
	expect(first.work).toBe(4);
	expect(first.forecasts).toBe(0);
	expect(first.ready).toBe(false);
	const remaining = first.world.galaxies[0].freight!.loads;
	expect(remaining.map((l) => l.carrier).sort()).toEqual(
		flights
			.map((v) => v.key)
			.sort()
			.slice(4),
	);
	const next = stepper.step(first.world, touch);
	expect(next.ready).toBe(true);
	expect(next.indexed).toBe(0);
	expect(next.world.galaxies[0].freight!.loads).toEqual([]);
	const restored = parseWorld(serializeWorld(first.world));
	const resumed = new FreightCatchup().step(restored, {
		galaxy: 0,
		stations: flights.map((v) => v.to).reverse(),
	});
	expect(resumed.work).toBe(2);
	expect(serializeWorld(resumed.world)).toEqual(serializeWorld(next.world));
});
test("only the connected component is replayed, even after switching galaxies or changing live ownership", () => {
	const source = advanceTo(launches(), 30 * 86400);
	const queue = new FreightCatchup();
	const stations = [flights[0].to];
	const liveSystem = systemIndexOfKey(stations[0]);
	expect(queue.step(source, { galaxy: 0, stations, liveSystem }).work).toBe(0);
	expect(queue.step(source, { galaxy: 1, stations }).world).toBe(source);
	const fresh = queue.step(source, { galaxy: 0, stations });
	expect(fresh.work).toBe(1);
	expect(fresh.world.galaxies[0].freight!.loads.length).toBe(5);
	const second = queue.step(fresh.world, {
		galaxy: 0,
		stations: [flights[1].from],
	});
	expect(second.world.galaxies[0].freight!.loads.length).toBe(4);
});
test("quiet time drops only fully recovered touched deficit rows and leaves physical stock alone", () => {
	const { world, voyage } = freightVoyage();
	const source = advanceTo(world, 30 * 86400);
	const env = source.galaxies[0];
	const fresh = {
		goods: { Food: 2, Water: 0.25 },
		updatedAt: source.gameTime / 60 - 1,
	};
	const old = { goods: { Food: 3 }, updatedAt: 0 };
	env.deficits = { [voyage.from]: old, [voyage.to]: fresh, [allPorts[0]]: old };
	env.freight!.stockDeficits = { [voyage.to]: old, [voyage.from]: old };
	const result = new FreightCatchup().step(source, {
		galaxy: 0,
		stations: [voyage.from],
		liveSystem: 2,
	});
	const after = result.world.galaxies[0];
	expect(result.world.galaxies[1]).toBe(source.galaxies[1]);
	expect(after.deficits).toEqual({ [voyage.to]: fresh, [allPorts[0]]: old });
	expect(after.freight!.stockDeficits).toEqual({});
	expect(after.freight!.stations).toBe(env.freight!.stations);
	expect(env.deficits[voyage.from]).toEqual(old);
	expect(env.freight!.stockDeficits[voyage.to]).toEqual(old);
	const plain = newWorld(47);
	plain.galaxies[0].deficits = { [voyage.from]: old };
	expect(
		new FreightCatchup().step(advanceTo(plain, 30 * 86400), {
			galaxy: 0,
			stations: [voyage.from],
		}).world.galaxies[0].deficits,
	).toEqual({});
});
test("entry defers once, wakes exactly on a future physical receipt, then leaves observed ships to Traffic", () => {
	const { record, world, leg } = freightVoyage();
	const visit = new FreightVisit();
	expect(visit.ready(world, world.gameTime)).toBe(false);
	visit.enter(record, []);
	const first = visit.advance(world, record, []);
	expect(first.arrived).toBe(true);
	expect(first.nextAt).toBe(leg.completedAtS);
	expect(visit.ready(world, first.nextAt - 1)).toBe(true);
	expect(visit.ready(world, first.nextAt)).toBe(false);
	const later = advanceTo(world, first.nextAt);
	const live = visit.advance(later, record, []);
	expect(live.arrived).toBe(false);
	expect(live.work).toBe(0);
	expect(live.world).toBe(later);
	visit.enter(record, []);
	expect(visit.ready(later, later.gameTime)).toBe(false);
	const landed = visit.advance(later, record, []);
	expect(landed.work).toBe(1);
	expect(landed.world.galaxies[0].freight!.loads).toEqual([]);
	expect(visit.ready(later, later.gameTime)).toBe(false);
	expect(visit.ready(landed.world, later.gameTime)).toBe(true);
});
test("connected port lookup includes a predecessor behind a shared source, with chronological order before identity", () => {
	const world = advanceTo(launches(), 30 * 86400);
	const loads = world.galaxies[0].freight!.loads;
	for (const load of loads) load.from = load.owner = flights[0].from;
	loads[5].arrivalAtS = 650;
	const first = new FreightCatchup().step(world, {
		galaxy: 0,
		stations: [flights[0].to],
	});
	expect(first.work).toBe(4);
	expect(
		first.world.galaxies[0].freight!.loads.map((l) => l.carrier).sort(),
	).toEqual(
		flights
			.slice(0, -1)
			.map((v) => v.key)
			.sort()
			.slice(3),
	);
});
test("expired marks compact independently of the price history, retaining other galaxy envelopes", () => {
	const { world, voyage } = freightVoyage();
	const env = world.galaxies[0];
	env.freight!.stockDeficits = {
		[voyage.to]: { goods: { Food: 0.1 }, updatedAt: 0 },
	};
	const onlyPrices = new FreightCatchup().step(world, {
		galaxy: 0,
		stations: [voyage.to],
	});
	expect(onlyPrices.world.galaxies[0].freight!.stockDeficits).toEqual({});
	expect(onlyPrices.world.galaxies[0].deficits).toBe(env.deficits);
	delete env.freight!.stockDeficits;
	env.deficits[voyage.to] = { goods: { Food: 0.1 }, updatedAt: 0 };
	const step = new FreightCatchup().step(world, {
		galaxy: 0,
		stations: [voyage.from],
	});
	expect(step.world.galaxies[0].deficits).toEqual({});
	expect(step.world.galaxies[0].freight).toBe(env.freight);
	const empty = new FreightCatchup().step(newWorld(47), touch);
	expect(empty.indexed).toBe(0);
	expect(empty.world.galaxies[0].freight).toBeUndefined();
});
test("new route sets, extra endpoints, clock rollback, a changed manifest and the exact deadline invalidate the cached visit", () => {
	const { world, voyage, leg } = freightVoyage();
	const port = { galaxy: 0, stations: [voyage.from] };
	const q = new FreightCatchup();
	expect(q.step(world, port).work).toBe(1);
	expect(q.step(world, port).indexed).toBe(0);
	expect(
		q.step(world, { ...port, stations: [voyage.from, allPorts[0]] }).indexed,
	).toBe(1);
	expect(q.step(world, { ...port, routes: new Set([1]) }).indexed).toBe(1);
	const near = advanceTo(world, leg.completedAtS - 1);
	expect(q.step(near, port).indexed).toBe(1);
	expect(q.step(world, port).indexed).toBe(1);
	const restored = parseWorld(serializeWorld(world));
	const resumed = q.step(restored, port);
	expect(resumed.indexed).toBe(1);
	expect(resumed.nextAt).toBe(leg.completedAtS);
	const final = q.step(advanceTo(restored, resumed.nextAt), port);
	expect(final.work).toBe(1);
	expect(final.world.galaxies[0].freight!.loads).toEqual([]);
	const live = q.step(world, { ...port, liveSystem: 2 });
	expect(live.work).toBe(0);
	expect(q.step(world, port).work).toBe(1);
});
test("booked landings set a deadline without replay and a lost load stays recoverable", () => {
	const world = launches();
	const [a, b, c] = world.galaxies[0].freight!.loads;
	a.unload = { station: a.to, completedAtS: 890 };
	b.unload = { station: b.to, completedAtS: 900 };
	c.loss = {
		atS: 400,
		cause: {
			causeKind: "interrupted-voyage",
			actorId: c.carrier,
			playerRole: "none",
		},
	};
	const result = new FreightCatchup().step(world, {
		galaxy: 0,
		stations: [a.to, b.to, c.to],
	});
	expect(result.nextAt).toBe(890);
	expect(result.work).toBe(0);
	expect(result.world).toBe(world);
});
test("an outstanding incident at the physical deadline never spins or receives the same cargo", () => {
	const { world, voyage } = industrialIncident();
	const due = projectedDocking(
		{ seed: world.seed, gameTime: world.gameTime + 3600 },
		0,
		world.galaxies[0].freight!.loads[0],
	)!;
	expect(due).toBeGreaterThan(world.gameTime);
	for (const now of [due, due + 1]) {
		const current = { ...world, gameTime: now };
		const result = new FreightCatchup().step(current, {
			galaxy: 0,
			stations: [voyage.to],
		});
		expect(result.nextAt).toBe(now + 3600);
		expect(result.world).toBe(current);
	}
});
test("an arriving roster includes home and away load endpoints and cannot enter on a partial batch", () => {
	const world = advanceTo(launches(), 30 * 86400);
	const record = galaxy.systems[2];
	const plans = [
		{
			homeRecord: record,
			eligible: flights
				.slice(0, 4)
				.map((v) => ({ systemIndex: systemIndexOfKey(v.from) })),
		},
		...flights.slice(4).map((v) => ({
			homeRecord: galaxy.systems[systemIndexOfKey(v.from)],
			eligible: [],
		})),
	];
	const visit = new FreightVisit();
	visit.enter(record, plans);
	const first = visit.advance(world, record, plans);
	expect(first.arrived).toBe(false);
	expect(first.ready).toBe(false);
	expect(visit.ready(first.world, world.gameTime)).toBe(false);
	const second = visit.advance(first.world, record, plans);
	expect(second.arrived).toBe(true);
	expect(second.indexed).toBe(0);
	expect(second.work).toBe(2);
	expect(second.world.galaxies[0].freight!.loads).toEqual([]);
});
test("a late policy switch preserves live ownership and local deficit recovery", () => {
	const { world, voyage, record } = freightVoyage();
	const later = advanceTo(world, 86400);
	const station = voyage.from;
	const empty = newWorld(47);
	empty.galaxies[0].deficits[station] = { goods: { Food: 1 }, updatedAt: 0 };
	const visit = new FreightVisit();
	const switched = visit.advance(later, record, []);
	expect(switched.arrived).toBe(false);
	expect(switched.world).toBe(later);
	expect(
		visit.advance(advanceTo(empty, 86400), record, []).world.galaxies[0]
			.deficits,
	).toEqual({});
});
test("trading without changing the load roster preserves the queue, and interruptions invalidate it", () => {
	const { world, record, voyage } = freightVoyage();
	const port = { galaxy: 0, stations: [voyage.to] };
	const market = {
		kind: "trade",
		station: voyage.to,
		good: "Food",
		units: 1,
	} as const;
	const empty = newWorld(47);
	const visit = new FreightVisit();
	visit.enter(record, []);
	visit.advance(empty, record, []);
	expect(visit.ready(empty, 0)).toBe(true);
	expect(
		commitFreight(empty, 0, undefined, market).world.galaxies[0].freight!.loads,
	).toEqual([]);
	const queue = new FreightCatchup();
	queue.step(empty, port);
	expect(queue.step(empty, port).work).toBe(0);
	const first = queue.step(world, port);
	const after = commitFreight(first.world, 0, undefined, market).world;
	expect(after.galaxies[0].freight!.loads).toBe(
		world.galaxies[0].freight!.loads,
	);
	const repeated = queue.step(after, port);
	expect(repeated.indexed).toBe(0);
	expect(repeated.forecasts).toBe(0);
	expect(repeated.nextAt).toBe(first.nextAt);
	const id = freightLoadId(after.galaxies[0].freight!.loads[0]);
	const interrupted = commitFreight(after, 0, undefined, {
		kind: "interrupt",
		id,
	}).world;
	expect(interrupted.galaxies[0].freight!.loads[0].interruptedAtS).toBe(
		after.gameTime,
	);
	expect(queue.step(interrupted, port).work).toBe(1);
});
