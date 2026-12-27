import { expect, test } from "bun:test";
import { advanceTo, newWorld, parseWorld } from "../src/world-state";
import { parseSave } from "../src/save-envelope";
import { compareIndustry, verifyIndustry } from "../scripts/measure-industry";

test("an empty market corpus fails before reporting a baseline", () => {
	expect(() => compareIndustry([])).toThrow(/empty/);
});

test("a guided trading day and a lost freighter replay unchanged under both switches", () => {
	const { control, candidate } = compareIndustry([2654435761]);
	expect(control).toEqual(candidate);
	const [sample] = control;
	expect(sample.stations).toBeGreaterThan(0);
	expect(sample.stockouts).toBeGreaterThan(0);
	expect(sample.eligibleVoyages).toBeGreaterThan(0);
	expect(sample.shortage).toBe(19);
	expect(
		parseWorld(JSON.parse(sample.lossSave)).galaxies[0].deficits[
			sample.destination
		].goods[sample.lostGood],
	).toBe(19);
	expect(sample.existing.trades[0].held).toBe(2);
	expect(sample.existing.trades[3].held).toBe(1);
	expect(sample.recoveryMinutes).toBeGreaterThan(0);
	expect(sample.afterRevisit).toBe(0);
	const [buy, sale, jumpBuy, jumpSale] = sample.trades;
	expect(buy.held).toBe(1);
	expect(buy.cashCr).toBeCloseTo(100 - buy.askCr);
	const loaded = parseSave(JSON.parse(sample.saves[0]));
	expect(loaded.commander.state.cargo[buy.commodity]).toBe(1);
	expect(
		loaded.world.galaxies[0].deficits[buy.station].goods[buy.commodity],
	).toBe(1);
	expect(
		parseSave(JSON.parse(sample.saves[1])).world.galaxies[0].deficits[
			sale.station
		].goods[sale.commodity],
	).toBe(-1);
	expect(sale.held).toBe(0);
	expect(sale.system).toBe(buy.system);
	expect(jumpSale.system).not.toBe(jumpBuy.system);
	expect(jumpSale.cashCr).toBeCloseTo(100 + sample.profitPerGameHourCr * 8);
	expect(jumpSale.saveBytes).toBeGreaterThan(0);
});

test("each arm requires its own complete census, finite quotes and both pilot histories", () => {
	const { control } = compareIndustry([2654435761]);
	const [day] = control;
	for (const patch of [
		{ stations: day.stations - 1 },
		{ quotes: 0 },
		{ stockouts: NaN },
		{ eligibleVoyages: 0 },
		{ existing: { ...day.existing, trades: [] } },
		{ trades: day.trades.slice(1) },
	]) {
		const incomplete = [{ ...day, ...patch }];
		expect(() =>
			verifyIndustry([2654435761], incomplete, incomplete),
		).toThrow();
	}
	expect(() => verifyIndustry([2654435761], control, [])).toThrow();
	expect(() => verifyIndustry([2654435761], [], [])).toThrow();
	expect(() =>
		verifyIndustry([2654435761], control, [
			{ ...day, saves: ["different", ...day.saves.slice(1)] },
		]),
	).toThrow();
});

test("the production clock dispatches only selected industry steps, with no economic effects", () => {
	const world = newWorld(1);
	const live = advanceTo(world, 1);
	for (const [policy, steps] of [
		[undefined, ["clock"]],
		[{ freight: true, manufacture: false }, ["clock", "freight"]],
		[{ freight: false, manufacture: true }, ["clock", "manufacture"]],
		[{ freight: true, manufacture: true }, ["clock", "freight", "manufacture"]],
	] as const) {
		const seen: unknown[] = [];
		const result = advanceTo(world, 1, undefined, undefined, {
			policy,
			onStep: (time, step) => seen.push([time, step]),
		});
		expect(seen).toEqual(steps.map((step) => [1, step]));
		expect(result).toEqual(live);
	}
});
