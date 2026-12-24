import { describe, expect, test } from "bun:test";
import { generateGalaxy } from "../src/galaxy";
import { HULL_SPECS, PURCHASABLE_HULL_IDS } from "../src/hull";
import { planJump } from "../src/hyperspace";
import { GATES, type Rungs, TOP_RUNGS } from "../src/ladder";
import {
	fittedCapacity,
	makeModule,
	moduleFits,
	moduleRow,
	moduleRows,
	stockLoadout,
} from "../src/loadout";
import { EQUIPMENT, marketStationOf, UNIVERSAL_ITEMS } from "../src/market";
import { GRADES, SIZES } from "../src/module-catalog";
import { moduleKey, moduleStock } from "../src/module-stock";
import { moduleLabel, outfittingScreen } from "../src/outfitting";
import { outfittingBody } from "../src/outfitting-view";
import { fnv1a } from "../src/rng";
import { unlockedBy } from "../src/rung-up";
import { stationEquipmentScreen } from "../src/station-console";
import {
	commanderFuelCapacityLy,
	commanderJumpRangeLy,
	newCommander,
	transactAtStation,
} from "../src/station-commerce";
import {
	buyInto,
	input,
	rich,
	SEEDS,
	TANK,
	withTank,
} from "./helpers/long-range-tank";

const HYPERDRIVE = "Galactic Hyperdrive";
const NAME = "Long-Range Tank";
const PRICE_CR = 5000;

const FULL_TANK_LY: Record<string, { stock: number; fitted: number }> = {
	courier: { stock: 7, fitted: 17.5 },
	interceptor: { stock: 5, fitted: 12.5 },
	freighter: { stock: 7, fitted: 17.5 },
	miner: { stock: 6, fitted: 15 },
	explorer: { stock: 9, fitted: 22.5 },
	tug: { stock: 6, fitted: 15 },
	prospector: { stock: 6, fitted: 15 },
};

describe("the Galactic Hyperdrive is gone from the game", () => {
	test("no list, gate or shelf at any station and any rung names it", () => {
		expect(EQUIPMENT.map((e) => e.name)).not.toContain(HYPERDRIVE);
		expect(UNIVERSAL_ITEMS.map((e) => e.name)).not.toContain(HYPERDRIVE);
		expect(Object.keys(GATES)).not.toContain(HYPERDRIVE);
		for (const type of ["trade", "refinery", "shipyard"] as const)
			for (let displayTL = 0; displayTL <= 15; displayTL++)
				for (let rung = 0; rung <= 8; rung++)
					expect(
						JSON.stringify(
							stationEquipmentScreen({
								type,
								displayTL,
								rungs: { combat: rung, trade: rung, exploration: rung },
							}),
						),
					).not.toContain(HYPERDRIVE);
	});
});

describe("one long-range tank is worth two to three full-range jumps", () => {
	test("on every hull a shipyard sells, from one free slot of the stock fit", () => {
		expect(Object.keys(FULL_TANK_LY).sort()).toEqual(
			[...PURCHASABLE_HULL_IDS].sort(),
		);
		for (const hull of PURCHASABLE_HULL_IDS) {
			const { stock, fitted } = FULL_TANK_LY[hull];
			const c = withTank(hull);
			expect([hull, commanderFuelCapacityLy(newCommander(hull))]).toEqual([
				hull,
				stock,
			]);
			expect([hull, commanderFuelCapacityLy(c)]).toEqual([hull, fitted]);
			const jumps = fitted / commanderJumpRangeLy(c);
			expect(jumps).toBeGreaterThanOrEqual(2);
			expect(jumps).toBeLessThanOrEqual(3);
		}
	});

	test("it adds fuel and not range: a full tank reaches no system the bare hull cannot", () => {
		const { systems } = generateGalaxy(0x5ee11e, 0);
		for (const hull of PURCHASABLE_HULL_IDS) {
			const { stock, fitted } = FULL_TANK_LY[hull];
			expect(commanderJumpRangeLy(withTank(hull))).toBe(stock);
			const reach = (fuelLy: number) =>
				systems
					.slice(0, 16)
					.flatMap((from) =>
						systems.filter((to) => planJump(from, to, fuelLy, hull).ok),
					).length;
			expect(reach(stock)).toBeGreaterThan(0);
			expect(reach(fitted)).toBe(reach(stock));
		}
	});

	test("an ordinary tank beside it still adds its own 2 LY", () => {
		const loadout = {
			...stockLoadout("courier"),
			i1: TANK,
			flex: makeModule("fuel-tank", 1),
		};
		expect(fittedCapacity("courier", loadout).fuelCapacityLy).toBe(19.5);
	});

	test("the catalogue holds one: size 1, grade E, at the listed price", () => {
		const rows = moduleRows().filter((r) => r.kind === "long-range-tank");
		expect(rows.map((r) => [r.size, r.grade, r.priceCr])).toEqual([
			[1, "E", PRICE_CR],
		]);
		expect(EQUIPMENT.find((e) => e.name === NAME)?.priceCr).toBe(PRICE_CR);
		for (const size of SIZES)
			for (const grade of GRADES)
				if (size !== 1 || grade !== "E")
					expect(() => makeModule("long-range-tank", size, grade)).toThrow();
	});

	test("it fits the slots an ordinary size 1 tank fits, and no others", () => {
		const ordinary = makeModule("fuel-tank", 1);
		for (const hull of PURCHASABLE_HULL_IDS)
			for (const slot of HULL_SPECS[hull].slots)
				expect([hull, slot.key, moduleFits(TANK, slot)]).toEqual([
					hull,
					slot.key,
					moduleFits(ordinary, slot),
				]);
		expect(
			HULL_SPECS.courier.slots
				.filter((s) => moduleFits(TANK, s))
				.map((s) => s.key),
		).toEqual(["i1", "flex"]);
	});

	test("it weighs as much as the five ordinary E tanks that hold about its fuel", () => {
		expect(moduleRow(TANK).massT).toBeCloseTo(
			5 * moduleRow(makeModule("fuel-tank", 1)).massT,
			10,
		);
	});
});

describe("its row moves nothing that was already drawn or priced", () => {
	const hash = (rows: unknown[]) => fnv1a(JSON.stringify(rows));

	test("catalogue rows and station stock are the ones from before it", () => {
		const others = <T extends { kind: string }>(rows: readonly T[]) =>
			rows.filter((r) => r.kind !== "long-range-tank");
		expect(hash(others(moduleRows()))).toBe(3705337498);
		const shelves = (["trade", "refinery", "shipyard"] as const).flatMap(
			(type) =>
				SEEDS.map((seed) =>
					others(
						moduleStock({
							station: marketStationOf(
								{
									type,
									localCarrierId: `station-${type}`,
									blackMarket: false,
								},
								seed,
							),
							displayTL: seed % 13,
							economy: seed % 8,
							gameTimeMin: seed * 31,
						}),
					).map(moduleKey),
				),
		);
		expect(hash(shelves)).toBe(994313514);
	});
});

describe("exploration rung 5 opens it", () => {
	const below: Rungs = { ...TOP_RUNGS, exploration: 4 };
	const rung5: Rungs = { combat: 0, trade: 0, exploration: 5 };

	test("below rung 5 the row is listed, locked with its reason and unsold", () => {
		const i = input(rich(), buyInto("flex"), below);
		const row = outfittingScreen(i, "flex").stock.find(
			(c) => c.module.module === "long-range-tank",
		);
		expect(row?.locked).toEqual({
			ladder: "exploration",
			rung: 5,
			name: "Navigator",
		});
		expect(transactAtStation(i).reason).toBe("equipment-locked");
	});

	test("at rung 5 it is bought, fitted and charged, and fuel fills to 17.5 LY", () => {
		const out = transactAtStation(input(rich(), buyInto("flex"), rung5));
		if (!out.accepted) throw new Error(out.reason);
		expect(out.commander.loadout.flex).toEqual({
			...TANK,
			purchaseCostCr: PRICE_CR,
		});
		expect(out.commander.credits).toBe(50_000 - PRICE_CR);
		const filled = transactAtStation(
			input(out.commander, { type: "buy-fuel" }, rung5),
		);
		expect(filled.commander.fuelLy).toBe(17.5);
	});

	test("the rung-up notice names it", () => {
		expect(unlockedBy({ ladder: "exploration", from: 4, to: 5 })).toEqual([
			NAME,
		]);
	});

	test("the outfitting tab names it and shows the tank it gives", () => {
		const i = input(rich(), buyInto("flex"), rung5);
		const screen = outfittingScreen(i, "flex", "stock:long-range-tank/1/E");
		expect(moduleLabel(TANK)).toBe("Long-range tank · 1E");
		const body = outfittingBody(
			screen,
			{ freeT: 20, capacityT: 20, entrustedT: 0 },
			{ ly: 7, capacityLy: 7 },
		);
		expect(body).toContain("Long-range tank · 1E");
		expect(body).toContain("7.0 → 17.5");
		expect(body).not.toContain('data-outfit-delta="JUMP"');
	});
});
