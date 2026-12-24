import { carrierKey } from "../../src/carrier-key";
import type { HullId } from "../../src/hull";
import { type Rungs, TOP_RUNGS } from "../../src/ladder";
import { freeSlot, type Loadout, makeModule } from "../../src/loadout";
import { marketStationOf } from "../../src/market";
import { moduleStock } from "../../src/module-stock";
import {
	type CommanderState,
	newCommander,
	type StationAction,
	type StationCommerceInput,
} from "../../src/station-commerce";

export const TANK = makeModule("long-range-tank", 1);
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
export const SEEDS = Array.from({ length: 50 }, (_, i) => i);
const SELLING = at(SEEDS.find(stocks) ?? -1);

export const withTank = (hull: HullId): CommanderState => {
	const c = newCommander(hull);
	const slot = freeSlot(c.loadout, hull, TANK);
	if (!slot) throw new Error(`${hull} has no slot for a fuel tank`);
	const loadout: Loadout = { ...c.loadout, [slot.key]: TANK };
	return { ...c, credits: 50_000, loadout };
};
export const input = (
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
export const rich = (): CommanderState => ({
	...newCommander("courier"),
	credits: 50_000,
});
export const buyInto = (slot: string): StationAction => ({
	type: "buy-module",
	slot,
	module: TANK,
});
