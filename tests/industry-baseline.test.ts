import { describe, expect, test } from "bun:test";
import { carrierKey } from "../src/carrier-key";
import { accountOf } from "../src/commodity-pools";
import { dispatchFreight } from "../src/load-freight";
import { emptyLadderRecord, rungsOf } from "../src/ladder";
import {
	marketRow,
	marketStationOf,
	QUANTITY_CAP,
	stationCommodities,
} from "../src/market";
import { newCommanderRecord } from "../src/save-envelope";
import { transactAtStation, type ConsoleInput } from "../src/station-commerce";
import { recoveryDue, RECOVERY_HALF_LIFE_S } from "../src/stock-recovery";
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
const P = RECOVERY_HALF_LIFE_S;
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
