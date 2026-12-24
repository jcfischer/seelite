import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { carrierKey } from "../src/carrier-key";
import { jumpRefusalText } from "../src/cockpit";
import { generateGalaxy } from "../src/galaxy";
import { type HullId, PURCHASABLE_HULL_IDS } from "../src/hull";
import { planJump } from "../src/hyperspace";
import { GATES, type Rungs, TOP_RUNGS } from "../src/ladder";
import {
	carriedModule,
	fittedCapacity,
	fittingValue,
	freeSlot,
	type Loadout,
	makeModule,
	moduleRow,
	moduleRows,
	parseLoadout,
	stockLoadout,
} from "../src/loadout";
import { EQUIPMENT, marketStationOf, UNIVERSAL_ITEMS } from "../src/market";
import { GRADES, SIZES } from "../src/module-catalog";
import { moduleKey, moduleStock } from "../src/module-stock";
import { moduleLabel, outfittingScreen } from "../src/outfitting";
import { outfittingBody } from "../src/outfitting-view";
import { fnv1a } from "../src/rng";
import { unlockedBy } from "../src/rung-up";
import {
	newCommanderRecord,
	parseSave,
	serializeSave,
} from "../src/save-envelope";
import {
	refusalSentence,
	stationEquipmentScreen,
} from "../src/station-console";
import {
	type CommanderState,
	commanderFuelCapacityLy,
	commanderJumpRangeLy,
	hullOffer,
	newCommander,
	type StationAction,
	type StationCommerceInput,
	transactAtStation,
} from "../src/station-commerce";
import { newWorld } from "../src/world-state";

const HYPERDRIVE = "Galactic Hyperdrive";
const NAME = "Long-Range Tank";
const TANK = makeModule("long-range-tank", 1);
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

const at = (seed: number) =>
	marketStationOf(
		{ type: "trade", localCarrierId: "station-trade", blackMarket: false },
		seed,
	);
const stocks = (seed: number) =>
	moduleStock({
		station: at(seed),
		displayTL: 10,
		economy: 3,
		gameTimeMin: 0,
	}).some((r) => r.kind === "long-range-tank");
const SEEDS = Array.from({ length: 50 }, (_, i) => i);
const SELLING = at(SEEDS.find(stocks) ?? -1);

const withTank = (hull: HullId): CommanderState => {
	const c = newCommander(hull);
	const slot = freeSlot(c.loadout, hull, TANK);
	if (!slot) throw new Error(`${hull} has no slot for a fuel tank`);
	const loadout: Loadout = { ...c.loadout, [slot.key]: TANK };
	return { ...c, credits: 50_000, loadout };
};
const input = (
	commander: CommanderState,
	action: StationAction,
	rungs: Rungs = TOP_RUNGS,
): StationCommerceInput => ({
	commander,
	deficits: {},
	station: SELLING,
	stationKey: carrierKey(0, "station-trade"),
	economy: 3,
	gameTimeMin: 0,
	displayTL: 10,
	entrustedT: 0,
	rungs,
	hullReach: () => ({ ok: true, systems: 1 }) as const,
	action,
});
const rich = (): CommanderState => ({
	...newCommander("courier"),
	credits: 50_000,
});
const buyInto = (slot: string): StationAction => ({
	type: "buy-module",
	slot,
	module: TANK,
});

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

	test("the chart refuses another galaxy without naming a drive", () => {
		expect(jumpRefusalText("other-galaxy", "Lave")).toBe(
			"Lave is in another galaxy",
		);
	});
});

describe("a version-12 save that holds the hyperdrive", () => {
	const raw = () =>
		JSON.parse(
			readFileSync(
				new URL(
					"./fixtures/save-v12-galactic-hyperdrive.json",
					import.meta.url,
				),
				"utf8",
			),
		);

	test("the fixture lists it as equipment, as a recovered fitting and in a wreck", () => {
		const save = raw();
		expect(save.saveSchemaVersion).toBe(12);
		expect(save.commander.state.ownedEquipment).toEqual([
			"Fuel Scoops",
			HYPERDRIVE,
		]);
		expect(save.commander.state.recoveredFittings).toEqual([
			{ id: HYPERDRIVE, tonnes: 1 },
		]);
		expect(save.commander.state.credits).toBe(1234);
	});

	test("it loads and the fitted one refunds 5,000 Cr", () => {
		const { state } = parseSave(raw()).commander;
		expect(state.credits).toBe(1234 + 5000);
		expect(Object.values(state.loadout).map((m) => m.module)).toContain(
			"fuel-scoop",
		);
	});

	test("the recovered one keeps its value, sells for 90% and cannot be fitted", () => {
		const { state } = parseSave(raw()).commander;
		expect(state.recoveredFittings).toEqual([{ id: HYPERDRIVE, tonnes: 1 }]);
		expect(fittingValue(state.recoveredFittings![0])).toBe(5000);
		const sold = transactAtStation(
			input(state, { type: "sell-recovered", index: 0 }),
		);
		expect(sold.accepted).toBe(true);
		expect(sold.commander.credits).toBe(6234 + 4500);
		for (const slot of [undefined, "flex"])
			expect(
				transactAtStation(
					input(state, { type: "fit-recovered", index: 0, slot }),
				).reason,
			).toBe("equipment-unavailable");
	});

	test("the wreck that carries it loads, and the save round-trips", () => {
		const save = parseSave(raw());
		expect(
			save.world.galaxies[0].deathWreck?.containers.map((c) => c.id),
		).toEqual([HYPERDRIVE, HYPERDRIVE]);
		expect(parseSave(serializeSave(save))).toEqual(save);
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

describe("a ship carries at most one", () => {
	const fitted = (): CommanderState => {
		const c = rich();
		return { ...c, loadout: { ...c.loadout, i1: TANK } };
	};
	const inHold = (): CommanderState => ({
		...rich(),
		recoveredFittings: [carriedModule(TANK)],
	});

	test("a second is refused with one fitted, in another slot or the same one", () => {
		for (const slot of ["flex", "i1"]) {
			const out = transactAtStation(input(fitted(), buyInto(slot)));
			expect(out.reason).toBe("one-per-ship");
		}
		expect(
			refusalSentence("one-per-ship", {
				freeT: 0,
				capacityT: 0,
				entrustedT: 0,
			}),
		).toBe("A ship carries only one of these.");
	});

	test("a second is refused with one in the hold, by either till", () => {
		expect(transactAtStation(input(inHold(), buyInto("flex"))).reason).toBe(
			"one-per-ship",
		);
		expect(
			transactAtStation(
				input(inHold(), { type: "buy-equipment", equipment: NAME }),
			).reason,
		).toBe("one-per-ship");
	});

	test("the one in the hold can be fitted, and a salvaged second cannot", () => {
		const fit: StationAction = {
			type: "fit-recovered",
			index: 0,
			slot: "flex",
		};
		expect(transactAtStation(input(inHold(), fit)).accepted).toBe(true);
		const both = { ...fitted(), recoveredFittings: [carriedModule(TANK)] };
		expect(transactAtStation(input(both, fit)).reason).toBe("one-per-ship");
	});

	test("a save with two fitted loads, and only one adds fuel", () => {
		const loadout = parseLoadout(
			{ ...stockLoadout("courier"), i1: TANK, flex: TANK },
			"courier",
		);
		expect(fittedCapacity("courier", loadout).fuelCapacityLy).toBe(17.5);
	});
});

describe("losing the tank clamps the fuel", () => {
	test("removing it from a full courier leaves 7 LY", () => {
		const c = { ...withTank("courier"), fuelLy: 17.5 };
		const slot = Object.keys(c.loadout).find(
			(k) => c.loadout[k].module === "long-range-tank",
		)!;
		const out = transactAtStation(input(c, { type: "remove-module", slot }));
		expect(out.accepted).toBe(true);
		expect(out.commander.fuelLy).toBe(7);
	});

	test("moving to a smaller hull keeps the tank and clamps to that hull's 12.5 LY", () => {
		const c = { ...withTank("courier"), fuelLy: 17.5 };
		const offer = hullOffer(
			{
				...input(c, { type: "buy-hull", hull: "interceptor" }),
				station: marketStationOf(
					{
						type: "shipyard",
						localCarrierId: "station-shipyard",
						blackMarket: false,
					},
					1,
				),
			},
			"interceptor",
		);
		expect(offer.accepted).toBe(true);
		expect(commanderFuelCapacityLy(offer.commander)).toBe(12.5);
		expect(offer.commander.fuelLy).toBe(12.5);
	});

	test("a save keeps the tank and the fuel in it", () => {
		const record = newCommanderRecord("courier");
		const save = {
			world: newWorld(47),
			commander: {
				...record,
				state: {
					...record.state,
					loadout: { ...record.state.loadout, i1: TANK },
					fuelLy: 17.5,
				},
			},
		};
		const back = parseSave(JSON.parse(JSON.stringify(serializeSave(save))));
		expect(back.commander.state.loadout.i1).toEqual(TANK);
		expect(back.commander.state.fuelLy).toBe(17.5);
	});
});
