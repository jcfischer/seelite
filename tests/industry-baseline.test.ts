import { describe, expect, test } from "bun:test";
import { carrierKey } from "../src/carrier-key";
import { accountOf } from "../src/commodity-pools";
import { dispatchFreight, loseFreight } from "../src/load-freight";
import { freightLoadId, type FreightState } from "../src/freight-state";
import { emptyLadderRecord, rungsOf } from "../src/ladder";
import {
	MARKET_PERIOD_MIN,
	marketRow,
	marketStationOf,
	QUANTITY_CAP,
	stationCommodities,
} from "../src/market";
import { newCommanderRecord } from "../src/save-envelope";
import { transactAtStation, type ConsoleInput } from "../src/station-commerce";
import { recoveryDue, wholeDifference } from "../src/stock-recovery";
import { FreighterIncident } from "../src/freighter-incident";
import { generateContents } from "../src/system";
import {
	advanceTo,
	commitFreight,
	freightStock,
	parseWorld,
	recordMarketStock,
	serializeWorld,
	type IndustryPolicy,
	type WorldState,
} from "../src/world-state";
import { recoveryReport } from "../scripts/measure-industry";
import { freightVoyage } from "./helpers/freight-voyage";

const off = { freight: true, manufacture: false };
const on = { ...off, recovery: true };
const yard = { ...on, manufacture: true };
const P = MARKET_PERIOD_MIN * 60;
const fixture = freightVoyage();
const { record, galaxy, voyage, before } = fixture;
const port = voyage.from;

const dispatched = (policy: IndustryPolicy) =>
	dispatchFreight(before, galaxy, policy, [voyage]).world;
const row = (world: WorldState, key = port) =>
	world.galaxies[0].freight?.stations[key];
const later = (world: WorldState, periods: number) =>
	advanceTo(world, world.gameTime + periods * P);
const stocked = (units: Record<string, number>, key = port) =>
	commitFreight(before, 0, yard, {
		kind: "produce",
		station: key,
		goods: units,
		available: Object.fromEntries(
			Object.keys(units).map((g) => [g, QUANTITY_CAP]),
		),
	}).world;
const reload = (world: WorldState) =>
	parseWorld(JSON.parse(JSON.stringify(serializeWorld(world))));

const [good, shipped] = Object.entries(row(dispatched(off))!.goods).sort(
	(a, b) => a[1] - b[1],
)[0];

test("a shipped-out shortfall halves each market period and the control keeps it", () => {
	expect(shipped).toBeLessThan(-3);
	const start = dispatched(on);
	expect(row(start)!.goods[good]).toBe(shipped);
	let previous = shipped;
	for (const periods of [1, 2, 3, 4]) {
		const at = later(start, periods);
		const now = row(at)?.goods[good] ?? 0;
		expect(now).toBe(Math.ceil(shipped / 2 ** periods - 0.5) + 0);
		expect(now).toBeGreaterThanOrEqual(previous);
		expect(freightStock(at, 0, port, good, QUANTITY_CAP)).toBe(
			QUANTITY_CAP + now,
		);
		previous = now;
	}
	expect(row(later(dispatched(off), 4))!.goods[good]).toBe(shipped);
});

test("disabled freight writes the same bytes as before", () => {
	const wire = serializeWorld(dispatched(off));
	expect(JSON.stringify(wire)).not.toMatch(/"recover(ing|y)"/);
});

test("the live clock hands on a recovery only once a whole unit has moved", () => {
	const world = dispatched(on);
	const incident = new FreighterIncident(
		{ isSaving: () => false, run: () => null },
		{ adopt: () => {}, say: () => {}, repaint: () => {} },
	);
	const advance = (from: WorldState, now: number) =>
		incident.advance({
			world: from,
			now,
			record,
			lazyFreight: true,
			shipPos: { x: 1e12, y: 0, z: 0 },
			engaged: new Set(),
			actors: [],
		});
	expect(advance(world, world.gameTime)).toBeNull();
	expect(advance(world, world.gameTime + 2)).toBeNull();
	const firstUnitS = P * Math.log2(-shipped / (-shipped - 0.5));
	const brink = advanceTo(world, world.gameTime + firstUnitS - 0.5);
	expect(advance(brink, brink.gameTime + 0.75)).toBeNull();
	expect(row(advance(brink, brink.gameTime + 1)!)!.goods[good]).toBe(
		shipped + 1,
	);
	expect(row(advance(world, world.gameTime + P)!)!.goods[good]).toBe(
		Math.ceil(shipped / 2 - 0.5),
	);
});

test("a later movement adds to what is left of the earlier one", () => {
	const traded = commitFreight(later(dispatched(on), 1), 0, undefined, {
		kind: "trade",
		station: port,
		good,
		units: 4,
	}).world;
	expect(row(traded)!.goods[good]).toBe(Math.ceil(shipped / 2 + 4 - 0.5));
	expect(row(later(traded, 1))!.goods[good]).toBe(
		Math.ceil(shipped / 4 + 2 - 0.5),
	);
});

test("one port can settle while another still recovers", () => {
	const both = commitFreight(dispatched(on), 0, undefined, {
		kind: "trade",
		station: voyage.to,
		good: "Food",
		units: 1,
	}).world;
	const after = later(both, 1.5);
	expect(row(after, voyage.to)?.goods.Food).toBeUndefined();
	expect(row(after)!.goods[good]).toBeLessThan(0);
});

test("a half unit reads as the lower stock and never as negative zero", () => {
	expect(wholeDifference(2.5)).toBe(2);
	expect(wholeDifference(-2.5)).toBe(-3);
	expect(wholeDifference(-0.3)).toBe(0);
});

const step = (world: WorldState, periods: number, policy?: IndustryPolicy) =>
	advanceTo(world, world.gameTime + periods * P, undefined, undefined, {
		policy,
		onStep: () => {},
	});

test("a step with the switch on keeps the anchor and opens no other galaxy", () => {
	const world = dispatched(on);
	const stepped = step(world, 1, on);
	expect(row(stepped)!.recovery![good].atS).toBe(world.gameTime);
	expect(stepped.galaxies[1].freight).toBeUndefined();
	expect(step(dispatched(off), 1, on).galaxies[1].freight).toBeUndefined();
	expect(step(world, 1).galaxies[0].freight!.recovering).toBe(true);
	expect(step(world, 0).galaxies[0]).toBe(world.galaxies[0]);
});

test("one moved good is enough to be due, and settled ports are left alone", () => {
	const world = commitFreight(stocked({ Food: 60, Textiles: 1 }), 0, yard, {
		kind: "trade",
		station: voyage.to,
		good: "Food",
		units: 1,
	}).world;
	const soon = world.gameTime + 60;
	expect(recoveryDue(world.galaxies[0].freight, soon)).toBe(true);
	expect(row(advanceTo(world, soon), voyage.to)).toBe(row(world, voyage.to));
});

test("a spent difference leaves the save only once nothing remains of it", () => {
	const faded = later(stocked({ Food: 2 * QUANTITY_CAP }), 12);
	expect(row(faded)!.goods).toEqual({});
	expect(row(faded)!.recovery!.Food.units).toBeGreaterThan(0);
	expect(row(reload(faded))!.recovery!.Food).toBeDefined();
	expect(row(later(faded, 30))).toBeUndefined();
});

test("a row with a production event pending outlives its difference", () => {
	const booked = commitFreight(before, 0, yard, {
		kind: "produce",
		station: port,
		goods: { Food: 1 },
		available: { Food: QUANTITY_CAP },
		nextEventAtS: 1e9,
	}).world;
	expect(row(later(booked, 40))).toEqual({ goods: {}, nextEventAtS: 1e9 });
});

test("a movement is judged against the stock at its own time", () => {
	const emptied = stocked({ Food: -QUANTITY_CAP });
	const unread = { ...emptied, gameTime: emptied.gameTime + P };
	const taken = commitFreight(unread, 0, yard, {
		kind: "produce",
		station: port,
		goods: { Food: -1 },
		available: { Food: QUANTITY_CAP },
	});
	expect(taken.refused).toBeUndefined();
	expect(row(taken.world)!.goods.Food).toBe(-33);
});

test("enabling leaves contraband already in a save unanchored", () => {
	const held = commitFreight(
		before,
		0,
		{ ...off, manufacture: true },
		{
			kind: "produce",
			station: port,
			goods: { Narcotics: 10, Food: 10 },
			available: {},
		},
	).world;
	const enabled = step(held, 0, on);
	expect(Object.keys(row(enabled)!.recovery!)).toEqual(["Food"]);
});

test("reads, small ticks and reloads agree with one long step", () => {
	const start = dispatched(on);
	const end = start.gameTime + 3 * P;
	let ticked = start;
	for (let at = start.gameTime; at < end; at += 7.3) {
		ticked = advanceTo(ticked, at);
		ticked = advanceTo(ticked, at);
		if (Math.floor(at) % 11 === 0) ticked = reload(ticked);
	}
	expect(serializeWorld(advanceTo(ticked, end))).toEqual(
		serializeWorld(advanceTo(start, end)),
	);
	const half = advanceTo(start, start.gameTime + P);
	expect(advanceTo(half, half.gameTime).galaxies[0].freight).toBe(
		half.galaxies[0].freight!,
	);
	expect(recoveryDue(half.galaxies[0].freight, half.gameTime)).toBe(false);
	expect(recoveryDue(half.galaxies[0].freight, end)).toBe(true);
});

test("a clock step with the switch off never turns recovery on", () => {
	const world = dispatched(off);
	const stepped = advanceTo(world, world.gameTime + P, undefined, undefined, {
		policy: off,
		onStep: () => {},
	});
	expect(stepped.galaxies[0].freight).toBe(world.galaxies[0].freight!);
});

test("a save made before recovery was enabled recovers from then, not from the shipment", () => {
	const idle = later(reload(dispatched(off)), 4);
	const enabled = advanceTo(idle, idle.gameTime, undefined, undefined, {
		policy: on,
		onStep: () => {},
	});
	expect(row(enabled)!.goods[good]).toBe(shipped);
	expect(row(later(enabled, 1))!.goods[good]).toBe(
		Math.ceil(shipped / 2 - 0.5),
	);
});

describe("a port with no traffic", () => {
	test("a prolonged blockade refills to the baseline and no further", () => {
		const gone = later(dispatched(on), 200);
		expect(row(gone)?.goods[good]).toBeUndefined();
		expect(row(gone)?.recovery?.[good]).toBeUndefined();
		expect(freightStock(gone, 0, port, good, 20)).toBe(20);
		expect(gone.galaxies[0].freight!.loads).toHaveLength(1);
	});

	test("a full station's surplus and a good with no demand are both consumed", () => {
		const full = stocked({ Food: 2 * QUANTITY_CAP, "Alien Items": 8 });
		expect(freightStock(full, 0, port, "Food", 0)).toBe(2 * QUANTITY_CAP);
		expect(row(later(full, 1))!.goods).toEqual({
			Food: QUANTITY_CAP,
			"Alien Items": 4,
		});
		expect(row(later(full, 30))).toBeUndefined();
	});

	test("contraband stays where the law and the pilot left it", () => {
		const held = stocked({ Narcotics: 10, Food: 10 });
		expect(row(later(held, 2))!.goods).toEqual({ Narcotics: 10, Food: 2 });
	});

	test("an impossible negative stock is refused at the till and at the save", () => {
		const emptied = stocked({ Food: -QUANTITY_CAP });
		const refused = commitFreight(emptied, 0, yard, {
			kind: "produce",
			station: port,
			goods: { Food: -1 },
			available: { Food: QUANTITY_CAP },
		});
		expect(refused).toEqual({ world: emptied, refused: "short-stock" });
		expect(freightStock(emptied, 0, port, "Food", 0)).toBe(0);
		const wire = JSON.parse(JSON.stringify(serializeWorld(emptied)));
		wire.galaxies[0].freight.stations[port].recovery.Food.units = -65;
		expect(() => parseWorld(wire)).toThrow(/out of order or range/);
	});
});

const load = () => dispatched(on).galaxies[0].freight!.loads[0];
const receive = (world: WorldState) =>
	commitFreight(world, 0, undefined, {
		kind: "receive",
		id: freightLoadId(load()),
		station: voyage.to,
		completedAtS: voyage.arrivalAtS,
	}).world;

test("a delivery booked late matches one booked on docking", () => {
	const eager = receive(advanceTo(dispatched(on), voyage.arrivalAtS));
	const at = voyage.arrivalAtS + 2 * P;
	const late = receive(advanceTo(dispatched(on), at));
	const delivered = row(late, voyage.to)!.goods;
	expect(delivered).toEqual(row(advanceTo(eager, at), voyage.to)!.goods);
	expect(delivered[good]).toBe(Math.ceil(-shipped / 4 - 0.5));
});

test("recovered cargo joins the port's surplus and drains from then", () => {
	const lost = loseFreight(dispatched(on), 0, voyage, {
		causeKind: "weapons",
		actorId: "raider",
		playerRole: "none",
	}).world;
	const returned = commitFreight(lost, 0, undefined, {
		kind: "recover",
		id: freightLoadId(load()),
		good,
		units: 8,
		station: voyage.to,
	}).world;
	expect(row(returned, voyage.to)!.goods[good]).toBe(8);
	expect(row(reload(later(returned, 1)), voyage.to)!.goods[good]).toBe(4);
});

const difference = "difference disagrees with its recovery anchor";
const damages: [string, (freight: FreightState) => void, string][] = [
	[
		"a switch that is not true",
		(f) => Object.assign(f, { recovering: false }),
		"recovering is not a switch",
	],
	[
		"an unknown good",
		(f) => {
			f.stations[port].recovery!.Unobtainium = f.stations[port].recovery![good];
		},
		"Unobtainium is not a commodity",
	],
	[
		"a time in the future",
		(f) => {
			f.stations[port].recovery![good].atS = 1e12;
		},
		"recovery time",
	],
	[
		"a record that is no object",
		(f) => Object.assign(f.stations[port], { recovery: 5 }),
		"recovery is not an object",
	],
	[
		"an undeclared field",
		(f) => Object.assign(f.stations[port].recovery![good], { extra: 1 }),
		"recovery anchor: extra is not a declared field",
	],
	[
		"an impossible shortfall",
		(f) => {
			f.stations[port].recovery![good].units = -100;
		},
		`${good} recovery is out of order or range`,
	],
	[
		"a record with recovery off",
		(f) => {
			delete f.recovering;
		},
		"recovery needs a recovering galaxy",
	],
	[
		"a difference without a record",
		(f) => {
			delete f.stations[port].recovery;
		},
		`${good} difference has no recovery anchor`,
	],
	[
		"a record for contraband",
		(f) => {
			f.stations[port].recovery!.Narcotics = f.stations[port].recovery![good];
		},
		"Narcotics does not recover",
	],
	[
		"a record turned into a surplus",
		(f) => {
			f.stations[port].recovery![good].units *= -1;
		},
		`${good} ${difference}`,
	],
	[
		"an altered difference",
		(f) => {
			f.stations[port].goods[good] += 1;
		},
		`${good} ${difference}`,
	],
	[
		"a missing difference",
		(f) => {
			delete f.stations[port].goods[good];
		},
		`${good} ${difference}`,
	],
];

test.each(damages)("a save with %s is refused", (_, damage, message) => {
	const world = JSON.parse(JSON.stringify(serializeWorld(dispatched(on))));
	damage(world.galaxies[0].freight);
	expect(() => parseWorld(world)).toThrow(message);
});

test("a saved half unit loads as the lower stock", () => {
	const halved = later(stocked({ Food: -33 }), 1);
	expect(row(halved)!.goods.Food).toBe(-17);
	expect(row(reload(halved))!.goods.Food).toBe(-17);
	const wire = JSON.parse(JSON.stringify(serializeWorld(halved)));
	wire.galaxies[0].freight.stations[port].goods.Food = -16;
	expect(() => parseWorld(wire)).toThrow(`Food ${difference}`);
});

test("an immediate buy and sell pays the ordinary spread and leaves no goods behind", () => {
	const station = generateContents(record).stations.find(
		(s) => carrierKey(record.index, s.localCarrierId) === port,
	)!;
	const market = marketStationOf(station, record.seed);
	const trip = (policy: IndustryPolicy) => {
		let world = dispatched(policy);
		let commander = newCommanderRecord("courier").state;
		const trade = stationCommodities(market).find(
			(g) =>
				!g.illegal &&
				!g.sellOnly &&
				freightStock(
					world,
					0,
					port,
					g.name,
					marketRow(g, record.economy, market, world.gameTime / 60).quantity,
				) > 0,
		)!;
		for (const type of ["buy-commodity", "sell-commodity"] as const) {
			const env = world.galaxies[0];
			const input: ConsoleInput = {
				commander,
				stationKey: port,
				station: market,
				economy: record.economy,
				displayTL: record.displayTL,
				gameTimeMin: world.gameTime / 60,
				deficits: env.deficits,
				stockDeficits: env.freight!.stockDeficits,
				stockMovements: env.freight!.stations[port]?.goods,
				rungs: rungsOf(emptyLadderRecord()),
				entrustedT: 0,
				hullReach: () => {
					throw new Error("no hull is quoted here");
				},
			};
			const result = transactAtStation({
				...input,
				action: { type, commodity: trade.name, quantity: 1 },
			});
			if (!result.accepted) throw new Error(result.reason);
			commander = result.commander;
			world = recordMarketStock(world, 0, {
				deficits: result.deficits,
				at: world.gameTime,
				movements: result.stockTrades,
			});
		}
		return {
			cash: accountOf(commander).cash,
			goods: row(world)!.goods,
		};
	};
	const candidate = trip(on);
	expect(candidate).toEqual(trip(off));
	expect(candidate.cash).toBeLessThan(
		accountOf(newCommanderRecord("courier").state).cash,
	);
});

test("the matched shock reconciles every unit against the disabled control", () => {
	const report = recoveryReport();
	expect(report.samples.map((s) => s.periods)).toEqual([0, 1, 2, 3, 4]);
	for (const s of report.samples) {
		expect(s.control.overlay).toBe(report.shock);
		expect(s.control.supplied).toBe(0);
		expect(s.candidate.overlay - s.candidate.supplied).toBe(report.shock);
	}
	expect(report.samples[4].candidate.supplied).toBeGreaterThan(0);
});
