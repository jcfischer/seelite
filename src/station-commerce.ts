import type { CapabilityService } from "./capability-slots";
/**
 * The atomic boundary between a docked commander and a station market.
 *
 * Rendering supplies actions; `Game` owns applying an accepted result.  This
 * module only calculates a complete next state, so a refusal cannot leave
 * credits, cargo, or the station's deficit half-updated.
 *
 * **It is where §5.6's bid cut is charged.** The screen prints a quote and the
 * till spends one, and both call the same `marketQuote` — the defect this split
 * invites (#193's `0 Cr` Food row) is a screen formatting a figure the till
 * never agreed to, so the two go through one function rather than one rule each.
 */
import type { CarrierKey } from "./carrier-key";
import {
	accountOf,
	acquire,
	type CommodityAccount,
	changeCash,
	displayAmount,
	nativeGrams,
	remove,
	sell,
	walletChange,
	withAccount,
} from "./commodity-pools";
import { type DeficitMap, readDeficit, recordTrade } from "./deficits";
import {
	ExactAmountError,
	massFromNative,
	money,
	quoteFromNumber,
	quoteMass,
	signedMoney,
} from "./exact-amount";
import { HULL_SPECS, type HullId, PURCHASABLE_HULL_IDS } from "./hull";
import type { HullReach } from "./hull-reach";
import { type GateRefusal, gateRefusal, type Rungs } from "./ladder";
import {
	boughtModule,
	carriedModule,
	type FittedModule,
	fitted,
	fittedCapacity,
	fittedMassT,
	fittingCost,
	fittingSaleValue,
	freeSlot,
	LEGACY_MODULES,
	type Loadout,
	legacyModule,
	makeModule,
	moduleFits,
	moduleRow,
	parseModule,
	repeatableEquipment,
	stockLoadout,
	transferLoadout,
} from "./loadout";
import {
	type Commodity,
	commodity,
	commodityStockResponse,
	EQUIPMENT,
	FUEL_CR_PER_LY,
	listsCommodity,
	type MarketStation,
	marketStationOf,
	marketQuote,
	marketRow,
	type QuoteFn,
	SAVED_EQUIPMENT,
	shelfQuantity,
} from "./market";
import { hasOreBay, miningHold } from "./mining-capacity";
import { materialOrder, moduleOrder, moduleTicket } from "./module-order";
import { moduleLocked, moduleStock } from "./module-stock";
import { oreGood, oreTonnes } from "./ore-goods";
import type { RaiderCash } from "./raider-cash";
import { stationEquipmentScreen } from "./station-console";
import {
	type YardItem,
	type YardQuote,
	yardBill,
	yardQuote,
} from "./yard-terms";

import {
	cancelYard,
	switchYard,
	awaitingCollection,
	yardDecision,
	startYard,
	yardAddress,
	depositYard,
	realYard,
	reclaimYard,
	supplyYard,
	yardUnits,
	encodeYardProjects,
	yardProjectAt,
	type YardLocation,
	type YardProject,
} from "./yard-custody";

export const FIRST_ORE_NOTICE =
	"First ore sold. A dedicated mining ship like the Longwall earns far more per hour.";

export interface RecoveredFitting extends Partial<FittedModule> {
	id: string;
	tonnes: number;
}
export const recoveredModule = (
	item: RecoveredFitting,
	hull: HullId,
): FittedModule => {
	if (!item.module)
		return {
			...legacyModule(hull, item.id),
			purchaseCostCr: item.purchaseCostCr ?? 0,
		};
	const { id, tonnes, ...module } = item;
	return parseModule(module);
};
export const recoveredTonnes = (commander: CommanderState): number =>
	(commander.recoveredFittings ?? []).reduce(
		(sum, item) => sum + item.tonnes,
		0,
	);
/** Only an explicit paid cost proves prior purchase. The conservative resale
 * basis for an unknown legacy fitting does not confer fitting permission. */
export const recoveredLocked = (
	item: RecoveredFitting,
	hull: HullId,
	rungs: Rungs,
): GateRefusal | null =>
	(item.purchaseCostCr ?? 0) > 0
		? null
		: moduleLocked(recoveredModule(item, hull), rungs);

export interface CommanderState {
	accounting?: CommodityAccount;
	yardProjects?: readonly YardProject[];
	firstOreNoticeSeen?: true;
	raiderCash?: RaiderCash;
	credits: number;
	/** Quantities remain in the commodity's native unit. */
	cargo: Readonly<Record<string, number>>;
	loadout: Loadout;
	/** Unfitted salvage items; omitted when empty to preserve older save integrity. */
	recoveredFittings?: readonly RecoveredFitting[];
	/**
	 * The hyperspace tank, light years (#187).
	 *
	 * On the commander beside credits and cargo, because it is bought here and
	 * spent by the ship — the same shape as the drive charge being session
	 * state on the renderer. It is **not** the drive charge: §7 of
	 * `in-system-travel.md` gives cruise its own reserve — the hull's `chargeAu`
	 * — with free refills, and a jump does not touch it. Its capacity is
	 * `commanderFuelCapacityLy`: the hull's `tankLy` (#554) plus any fitted
	 * tank (#926). The jump range stays the hull's `tankLy`.
	 */
	fuelLy: number;
	/**
	 * The hull being flown, which is what decides the hold (#181).
	 *
	 * On the commander rather than looked up, for the reason every other input
	 * to this module is: a pure calculator that reached for a renderer's notion
	 * of "the player's ship" would be a second place the roster is read.
	 */
	hull: HullId;
}

export const STARTING_CREDITS = 100;
/**
 * The longest single jump: the flown hull's `tankLy`, which a fitted tank does
 * not raise (#873 R1). The galaxy finder, the route planner, the jump chart and
 * the job board read this one.
 */
export const commanderJumpRangeLy = (
	commander: Pick<CommanderState, "hull">,
): number => HULL_SPECS[commander.hull].tankLy;

/**
 * The fuel the ship buys, carries and shows: the hull's `tankLy` plus every
 * fitted tank, through `fittedCapacity` (#926). Never the range check — that is
 * `commanderJumpRangeLy`.
 */
export const commanderFuelCapacityLy = (
	commander: Pick<CommanderState, "hull" | "loadout">,
): number => fittedCapacity(commander.hull, commander.loadout).fuelCapacityLy;

/** Fuel clamped to the commander's capacity, after a loadout or hull change
 *  that may have lowered it (#873: a tank's removal clamps fuel). */
const withFuelClamped = (commander: CommanderState): CommanderState => {
	const capacity = commanderFuelCapacityLy(commander);
	return commander.fuelLy > capacity
		? { ...commander, fuelLy: capacity }
		: commander;
};
const slotFor = (c: CommanderState, m: FittedModule) =>
	freeSlot(c.loadout, c.hull, m) ??
	HULL_SPECS[c.hull].slots.find(
		(s) =>
			s.key === "h1" &&
			c.loadout.h1?.module === "pulse-laser" &&
			["beam-laser", "military-laser", "mining-laser"].includes(m.module) &&
			moduleFits(m, s),
	);
const fitOne = (c: CommanderState, m: FittedModule): CommanderState => {
	const slot = slotFor(c, m);
	if (!slot) throw Error("No compatible free slot");
	const old = c.loadout[slot.key];
	return {
		...c,
		loadout: { ...c.loadout, [slot.key]: m },
		...(old
			? {
					recoveredFittings: [
						...(c.recoveredFittings ?? []),
						carriedModule(old),
					],
				}
			: {}),
	};
};
export const LARGE_CARGO_BAY_BONUS_T = 15;

/** **The hull is required, not defaulted.** Same rule as `FlightPerformance`
 *  and for the same reason: a caller that forgot to name one would silently get
 *  the courier's 20 t hold, and the two are indistinguishable in a diff. */
export const newCommander = (hull: HullId): CommanderState => ({
	credits: STARTING_CREDITS,
	cargo: {},
	loadout: stockLoadout(hull),
	// A full tank of the hull's own `tankLy` (#554), which is Elite's opening
	// position — the courier's full tank is 14 Cr.
	fuelLy: HULL_SPECS[hull].tankLy,
	hull,
});

export type YardAction =
	| { type: "yard-start"; hull: HullId; yard: string }
	| {
			type: "yard-deposit";
			hull: HullId;
			good: string;
			quantity: number;
			ticket?: string;
	  }
	| { type: "yard-reclaim"; good: string; quantity: number; ticket: string }
	| { type: "yard-switch"; hull: HullId; ticket: string }
	| { type: "yard-cancel"; ticket: string };

const YARD_ACTION_TYPES: ReadonlySet<unknown> = new Set<YardAction["type"]>([
	"yard-switch",
	"yard-deposit",
	"yard-start",
	"yard-reclaim",
	"yard-cancel",
]);

export const isYardActionType = (type: unknown): type is YardAction["type"] =>
	YARD_ACTION_TYPES.has(type);

const isYardAction = (action: StationAction): action is YardAction =>
	isYardActionType(action.type);

export type StationAction =
	| YardAction
	| { type: "buy-module"; slot: string; module: FittedModule; ticket?: string }
	| { type: "buy-missiles"; slot: string }
	| { type: "remove-module"; slot: string }
	| { type: "buy-commodity"; commodity: string; quantity?: number }
	| { type: "sell-commodity"; commodity: string; quantity?: number }
	| { type: "buy-equipment"; equipment: string }
	| { type: "fit-recovered"; index: number; slot?: string }
	| { type: "sell-recovered"; index: number }
	/**
	 * Fill the hyperspace tank (#187).
	 *
	 * **No quantity.** §6.1 prices fuel per light year and the tank has one
	 * capacity, so the only decision is how much of the shortfall the
	 * commander can pay for — which is arithmetic, not a choice. A partial fill
	 * is what happens when the credits run out, and it is accepted rather than
	 * refused: a pilot with 3 Cr and an empty tank needs the 1.5 LY those buy
	 * more than they need a refusal.
	 */
	| { type: "buy-fuel" }
	/**
	 * Buy a hull at a shipyard, trading in the flown one (#556, #583).
	 *
	 * `hullOffer` prices it, and the row the Shipyard tab prints is that same
	 * offer — so the refusal on a row is the refusal a press gets.
	 */
	| { type: "buy-hull"; hull: HullId; ticket?: string; useHold?: boolean };

export interface StationCommerceInput {
	manufacture?: boolean;
	yardLocation?: YardLocation;
	stockMovements?: Readonly<Record<string, number>>;
	stockDeficits?: DeficitMap;
	occupiedRescueBerths?: readonly string[];
	services?: Partial<Record<CapabilityService, boolean>>;
	commander: CommanderState;
	deficits: DeficitMap;
	station: MarketStation;
	stationKey: CarrierKey;
	economy: number;
	gameTimeMin: number;
	displayTL: number;
	/**
	 * Tonnes of entrusted request cargo aboard (`missions-and-requests.md` §4).
	 *
	 * **Required rather than defaulted**, for `holdT`'s reason (#182): the lot
	 * lives in the request journal and never in `CommanderState.cargo`, so a
	 * caller that forgot it would sell a hold the ship does not have — and a
	 * zero is indistinguishable from an omission in a diff. §4 says in as many
	 * words that a display-only deduction is insufficient.
	 */
	entrustedT: number;
	/**
	 * The pilot's three rungs, which the equipment gate reads (#183 D6).
	 * Required for `entrustedT`'s reason; `TOP_RUNGS` is the open gate.
	 */
	rungs: Rungs;
	/**
	 * How far each hull reaches from this system (#185 D3) — `hullReachFrom`
	 * bound to the galaxy and the system the ship is docked in.
	 *
	 * A function rather than the galaxy, so this module stays off the galaxy's
	 * import graph. **Required**, because a caller that forgot it would sell a
	 * hull that can never leave, and no default can know the galaxy.
	 */
	hullReach: (hull: HullId) => HullReach;
	/**
	 * True while a durable commit is unsettled or uncertain (a refinery
	 * submission or collection): the till refuses every action, because the
	 * commit's adoption replaces the commander it was taken from, and a trade
	 * made in between would be undone (https://github.com/jcfischer/seelite/issues/1370).
	 */
	commitPending?: boolean;
	action: StationAction;
}

/** Everything the till reads but the action — what a screen prices rows on. */
export type ConsoleInput = Omit<StationCommerceInput, "action">;

/**
 * Every way the till says no, as a closed set (#443).
 *
 * They were bare strings on `StationCommerceResult.reason`, computed and then
 * dropped by the caller — `main.ts` did `if (!result.accepted) return;`, so a
 * refusal to sell reached the player as nothing happening. A union rather than
 * `string` is what lets `station-console.ts` own one sentence per member and
 * have the *type* insist the map is complete: a twelfth refusal added here
 * fails to compile there rather than shipping silently.
 *
 * `tests/station-console.test.ts` reads this module's own `rejected(` calls
 * back off the source. **Not because a stray literal could get past `tsc`** —
 * `rejected` takes a `CommerceRefusal`, so it could not, and that half of the
 * scan is redundant with the typechecker. What the scan adds is the *other*
 * direction: a member of the union that nothing here can produce is a sentence
 * nobody will ever read, and no type says so.
 */
export type CommerceRefusal =
	| "yard-project"
	| "commit-pending"
	| "market-damaged"
	| "equipment-damaged"
	| "exclusive-damaged"
	| "module-slot"
	| "missiles-full"
	| "core-required"
	| "berth-occupied"
	| "fuel-full"
	| "insufficient-credits"
	| "accounting-overflow"
	| "equipment-unavailable"
	| "offer-changed"
	| "equipment-owned"
	| "equipment-locked"
	| "one-per-ship"
	| "invalid-quantity"
	| "unknown-commodity"
	| "commodity-unavailable"
	| "commodity-sell-only"
	| "insufficient-shelf"
	| "cargo-full"
	| "cargo-missing"
	| "hull-unavailable"
	| "hull-owned"
	| "hull-locked"
	| "no-reach"
	| "hull-mounts"
	| "hull-hold";

/**
 * One transaction's outcome, **discriminated on `accepted`** (#443).
 *
 * It was `{ accepted: boolean; reason: CommerceRefusal | null }`, where nothing
 * tied the two fields together — so the caller that finally read the reason had
 * to invent a value for the null the type permitted, and the first version of
 * that fallback printed *"That is not a quantity."* over a full hold. A refusal
 * carries a reason and an acceptance carries none, which is what was true all
 * along and is now what the type says.
 */
export type StationCommerceResult = (
	| {
			accepted: true;
			reason: null;
			commander: CommanderState;
			deficits: DeficitMap;
			notice?: string;
			stockTrades?: readonly {
				station: CarrierKey;
				good: string;
				units: number;
			}[];
			/** A hull purchase's auto-sale (#556 D6), for the ladder to bank;
			 *  absent on every other action. */
			sold?: readonly SoldLot[];
	  }
	| {
			accepted: false;
			reason: CommerceRefusal;
			commander: CommanderState;
			deficits: DeficitMap;
	  }
) & { manufacture?: YardQuote; shortages?: string[] };

const rejected = (
	input: Pick<StationCommerceInput, "commander" | "deficits">,
	reason: CommerceRefusal,
): StationCommerceResult => ({
	accepted: false as const,
	reason,
	commander: input.commander,
	deficits: input.deficits,
});

const longRangeTankInHold = (
	commander: CommanderState,
	kind: string,
): boolean =>
	kind === "long-range-tank" &&
	(commander.recoveredFittings?.some((item) => item.module === kind) ?? false);

/** One fit operation for both purchases and fittings carried aboard. */
function fitModuleAt(
	input: ConsoleInput,
	module: FittedModule,
	slotKey: string,
): StationCommerceResult {
	const spec = HULL_SPECS[input.commander.hull];
	const slot = spec.slots.find((s) => s.key === slotKey);
	const fits =
		slotKey === "plant"
			? module.module === "power-plant" && module.size <= spec.plantSize
			: !!slot && moduleFits(module, slot);
	if (!fits) return rejected(input, "module-slot");
	if (
		module.module === "long-range-tank" &&
		fitted(input.commander.loadout, module.module)
	)
		return rejected(input, "one-per-ship");
	if (input.occupiedRescueBerths?.includes(slotKey))
		return rejected(input, "berth-occupied");
	const previous = input.commander.loadout[slotKey];
	const commander: CommanderState = {
		...input.commander,
		loadout: { ...input.commander.loadout, [slotKey]: module },
		...(previous
			? {
					recoveredFittings: [
						...(input.commander.recoveredFittings ?? []),
						carriedModule(previous),
					],
				}
			: {}),
	};
	const hold = commanderHold(commander, input.entrustedT);
	if (hold.usedT > hold.capacityT) return rejected(input, "cargo-full");
	return {
		accepted: true,
		reason: null,
		commander: withFuelClamped(commander),
		deficits: input.deficits,
	};
}

const quantityOf = (action: StationAction): number =>
	"quantity" in action ? (action.quantity ?? 1) : 1;

/** The hull's hold plus whatever the commander has bolted into it, read off the
 *  one capacity projection (#928). **`STARTING_HOLD_T` is gone** (#181): it was
 *  a second copy of the courier's 20 t, and a constant named for the *start* of
 *  a game cannot answer for a hold that changes when a shipyard sells you a
 *  freighter. */
const holdCapacityT = (commander: CommanderState): number =>
	fittedCapacity(commander.hull, commander.loadout).holdT;

const heldTonnes = (cargo: Readonly<Record<string, number>>): number =>
	Object.entries(cargo).reduce((sum, [name, amount]) => {
		const good = commodity(name);
		return sum + (good.unit === "t" ? amount : 0);
	}, 0);

/**
 * Take what fits of a scooped canister into the hold (#324 part d), or refuse
 * it when the hold has no room. Tonne goods only. A raider's canister is a
 * tonne; an ordinary carrier's holds a whole manifest line (civilian-combat H11),
 * so this takes whole tonnes up to the room left and returns how many.
 */
export function scoopCargo(
	commander: CommanderState,
	commodityName: string,
	tonnes: number,
	/** Entrusted tonnes aboard — see `StationCommerceInput.entrustedT`. */
	entrustedT: number,
): { accepted: boolean; tonnes: number; commander: CommanderState } {
	const good = commodity(commodityName);
	if (good.unit !== "t") return { accepted: false, tonnes: 0, commander };
	if (oreGood(good.name) && (!Number.isSafeInteger(tonnes) || tonnes < 0))
		return { accepted: false, tonnes: 0, commander };
	// What fits, in whole tonnes: a canister of a manifest line can hold more
	// than the hold has room for, and the rest stays in it (civilian-combat H11).
	const hold = cargoHold(commander, entrustedT, good.name);
	const room = Math.floor(hold.capacityT - hold.usedT);
	const took = Math.max(0, Math.min(tonnes, room));
	if (took <= 0) return { accepted: false, tonnes: 0, commander };
	return {
		accepted: true,
		tonnes: took,
		commander: withAccount(
			commander,
			acquire(accountOf(commander), good.name, took),
		),
	};
}

/** Wreck cargo retains its native quantity. Kg/g goods spend no tonne space;
 * ordinary canisters still use the tonne-only `scoopCargo` rule. */
export function recoverWreckCargo(
	commander: CommanderState,
	commodityName: string,
	amount: number,
	entrustedT: number,
): { accepted: boolean; tonnes: number; commander: CommanderState } {
	const good = commodity(commodityName);
	if (good.unit === "t")
		return scoopCargo(commander, commodityName, amount, entrustedT);
	const took = Math.max(0, amount);
	if (took <= 0) return { accepted: false, tonnes: 0, commander };
	return {
		accepted: true,
		tonnes: took,
		commander: withAccount(
			commander,
			acquire(accountOf(commander), good.name, took),
		),
	};
}

const equipmentList = (input: ConsoleInput) =>
	stationEquipmentScreen({
		type: input.station.type,
		hull: input.commander.hull,
		loadout: input.commander.loadout,
		displayTL: input.displayTL,
		rungs: input.rungs,
	});

export function equipmentScreen(input: ConsoleInput) {
	const screen = equipmentList(input);
	return {
		...screen,
		available: screen.available.map((entry) => {
			if (!LEGACY_MODULES[entry.name]) return entry;
			const module = boughtModule(
				input.commander.hull,
				input.commander.loadout,
				entry.name,
			);
			const manufacture = fittingQuote(input, module, entry.priceCr);
			return manufacture
				? { ...entry, priceCr: manufacture.payCr, manufacture }
				: entry;
		}),
	};
}

export function fittingQuote(
	input: ConsoleInput,
	module: FittedModule,
	listCr: number,
	quote: QuoteFn = marketQuote,
): YardQuote | undefined {
	return manufactureQuote(
		input,
		{ module },
		{ listCr, resaleCr: fittingSaleValue(carriedModule(module)) },
		quote,
	);
}

export function manufactureQuote(
	input: ConsoleInput,
	item: YardItem,
	prices: { listCr: number; resaleCr: number },
	quote: QuoteFn = marketQuote,
	useHold = true,
): YardQuote | undefined {
	if (!input.manufacture || prices.listCr <= 0) return undefined;
	const bill = yardBill(item);
	if (!bill) return undefined;
	return yardQuote({
		bill,
		...prices,
		cargo: yardSupply(input, item, useHold),
		referenceCr: {
			Alloys: priceAt(input, commodity("Alloys"), quote).q.buyCr,
			Machinery: priceAt(input, commodity("Machinery"), quote).q.buyCr,
			Computers: priceAt(input, commodity("Computers"), quote).q.buyCr,
		},
	});
}

function yardSupply(
	input: ConsoleInput,
	item: YardItem,
	useHold: boolean,
): Readonly<Record<string, number>> {
	const p =
		"hull" in item && input.yardLocation
			? yardProjectAt(
					input.commander,
					input.yardLocation.galaxyIndex,
					input.stationKey,
				)
			: undefined;
	const cargo: Record<string, number> = useHold
		? { ...input.commander.cargo }
		: {};
	if (!p || !("hull" in item) || p.hull !== item.hull) return cargo;
	for (const [g, share] of Object.entries(p.deposited))
		cargo[g] = Number(
			((useHold ? (accountOf(input.commander).basis[g]?.heldMass ?? 0n) : 0n) +
				share.totalMass) /
				massFromNative(1, nativeGrams(g)),
		);
	return cargo;
}

function contribute(
	commander: CommanderState,
	terms?: YardQuote,
): CommanderState {
	if (!terms) return commander;
	let account = accountOf(commander);
	for (const component of terms.components.filter((c) => c.suppliedT)) {
		account = remove(account, component.good, component.suppliedT).account;
	}
	return withAccount(commander, account);
}

/** Existing type-scoped modules use exclusive service; unscoped kinds use equipment. */
export function purchaseService(kind: string): CapabilityService {
	const legacy = EQUIPMENT.find((entry) => LEGACY_MODULES[entry.name] === kind);
	return legacy && legacy.scope !== "universal" ? "exclusive" : "equipment";
}

function damagedPurchase(
	input: ConsoleInput,
	service: CapabilityService,
): StationCommerceResult | null {
	if (input.services?.[service] !== false) return null;
	switch (service) {
		case "market":
			return rejected(input, "market-damaged");
		case "equipment":
			return rejected(input, "equipment-damaged");
		case "exclusive":
			return rejected(input, "exclusive-damaged");
	}
}

/**
 * One transaction at one console, priced end to end. Returns either untouched
 * input references or one complete replacement.
 *
 * **`quote` is the second parameter and the game never passes it**, for the same
 * reason `marketRowAt` takes a `ByteClose` and §8.6's screen takes a `MarketRowFn`:
 * the law #7 ratified — no wedge, one price, both directions — was *ratified*, and
 * a rejected arm that cannot be flown is a claim rather than a measurement. The
 * control row in `tests/station-commerce.test.ts` flies this same sweep with
 * `NO_WEDGE` and must still net a profit, or the closure row above it reports the
 * shape of its own instrument.
 */
export function transactAtStation(
	input: StationCommerceInput,
	quote: QuoteFn = marketQuote,
): StationCommerceResult {
	if (input.commitPending) return rejected(input, "commit-pending");
	let result: StationCommerceResult;
	try {
		result = stationTransaction(input, quote);
	} catch (error) {
		if (error instanceof ExactAmountError)
			return rejected(input, "accounting-overflow");
		throw error;
	}
	if (!result.accepted) return result;
	const hold = miningHold(
		result.commander.hull,
		commanderHold(result.commander, input.entrustedT),
		hasOreBay(result.commander.hull) ? oreTonnes(result.commander.cargo) : 0,
	);
	return hold.usedT > hold.capacityT ? rejected(input, "cargo-full") : result;
}

function orderedFitting(
	input: StationCommerceInput,
	module: FittedModule,
	confirmation: Extract<StationAction, { type: "buy-module" }> | null,
	result: Extract<StationCommerceResult, { accepted: true }>,
): StationCommerceResult {
	const terms = result.manufacture;
	if (!terms) return result;
	const order = moduleOrder(input, module, terms);
	if (
		input.yardLocation &&
		(!confirmation ||
			confirmation.ticket !==
				moduleTicket(input, confirmation.slot, module, terms, order))
	)
		return rejected(input, "offer-changed");
	const { stockTrades, shortages } = order;
	if (shortages.length)
		return { ...rejected(input, "insufficient-shelf"), shortages };
	return { ...result, stockTrades };
}

function stationTransaction(
	input: StationCommerceInput,
	quote: QuoteFn,
): StationCommerceResult {
	const { action } = input;
	if (isYardAction(action)) return yardTransaction(input, action);
	if (action.type === "buy-module") {
		const row = moduleStock(input).find(
			(r) =>
				r.kind === action.module.module &&
				r.size === action.module.size &&
				r.grade === action.module.grade,
		);
		if (!row) return rejected(input, "equipment-unavailable");
		const module = {
			...makeModule(row.kind, row.size, row.grade),
			purchaseCostCr: row.priceCr,
		};
		const manufacture = fittingQuote(input, module, row.priceCr, quote);
		const priceCr = manufacture?.payCr ?? row.priceCr;
		if (moduleLocked(module, input.rungs))
			return rejected(input, "equipment-locked");
		if (longRangeTankInHold(input.commander, module.module))
			return rejected(input, "one-per-ship");
		const damage = damagedPurchase(input, purchaseService(module.module));
		if (damage) return damage;
		if (accountOf(input.commander).cash < money.fromNumber(priceCr))
			return rejected(input, "insufficient-credits");
		const out = fitModuleAt(
			{ ...input, commander: contribute(input.commander, manufacture) },
			module,
			action.slot,
		);
		return out.accepted
			? orderedFitting(input, module, action, {
					...out,
					...(manufacture ? { manufacture } : {}),
					commander: {
						...changeCash(out.commander, -priceCr),
					},
				})
			: rejected(input, out.reason);
	}
	if (action.type === "buy-missiles") {
		const damage = damagedPurchase(input, "equipment");
		if (damage) return damage;
		const rack = input.commander.loadout[action.slot];
		if (!rack || rack.module !== "missile-rack")
			return rejected(input, "module-slot");
		const space = moduleRow(rack).output.missiles - (rack.ammo ?? 0);
		if (space <= 0) return rejected(input, "missiles-full");
		const price = EQUIPMENT.find((e) => e.name === "Missile")!.priceCr;
		const count = Math.min(
			space,
			Number(
				accountOf(input.commander).cash > 0n
					? accountOf(input.commander).cash / money.fromNumber(price)
					: 0n,
			),
		);
		if (!count) return rejected(input, "insufficient-credits");
		return {
			accepted: true,
			reason: null,
			deficits: input.deficits,
			commander: {
				...changeCash(input.commander, -count * price),
				loadout: {
					...input.commander.loadout,
					[action.slot]: { ...rack, ammo: (rack.ammo ?? 0) + count },
				},
			},
		};
	}
	if (action.type === "remove-module") {
		if (action.slot === "plant") return rejected(input, "core-required");
		if (input.occupiedRescueBerths?.includes(action.slot))
			return rejected(input, "berth-occupied");
		const module = Object.hasOwn(input.commander.loadout, action.slot)
			? input.commander.loadout[action.slot]
			: undefined;
		if (!module) return rejected(input, "equipment-unavailable");
		const loadout = { ...input.commander.loadout };
		delete loadout[action.slot];
		const commander = {
			...input.commander,
			loadout,
			recoveredFittings: [
				...(input.commander.recoveredFittings ?? []),
				carriedModule(module),
			],
		};
		const hold = commanderHold(commander, input.entrustedT);
		if (hold.usedT > hold.capacityT) return rejected(input, "cargo-full");
		return {
			accepted: true,
			reason: null,
			commander: withFuelClamped(commander),
			deficits: input.deficits,
		};
	}
	if (action.type === "buy-hull") {
		const offer = hullOffer(input, action.hull, quote, action.useHold);
		if (!offer.accepted)
			return {
				...rejected(input, offer.reason),
				...(offer.shortages ? { shortages: offer.shortages } : {}),
			};
		if (offer.ticket !== action.ticket) return rejected(input, "offer-changed");
		if (offer.ticket && !validYard(input))
			return rejected(input, "hull-unavailable");
		const stockTrades =
			input.stockDeficits || offer.stockTrades
				? [
						...(offer.stockTrades ?? []),
						...offer.sold.map((lot) => ({
							station: input.stationKey,
							good: lot.good,
							units: lot.units,
						})),
					]
				: undefined;
		return {
			accepted: true,
			reason: null,
			commander: offer.commander,
			deficits: offer.deficits,
			...(offer.manufacture ? { manufacture: offer.manufacture } : {}),
			sold: offer.sold,
			...(stockTrades ? { stockTrades } : {}),
			...(offer.notice ? { notice: offer.notice } : {}),
		};
	}
	if (action.type === "buy-fuel") {
		// To the fitted capacity: the hull's tank plus any fitted tank (#926).
		const wanted =
			commanderFuelCapacityLy(input.commander) - input.commander.fuelLy;
		const cash = accountOf(input.commander).cash;
		const affordable = displayAmount(cash) / FUEL_CR_PER_LY;
		// **Neither figure is rounded, and the first version rounded both.** A
		// jump costs the distance flown, which is not a multiple of anything, so
		// flooring the shortfall to the tenth §6.1 *prices* in left a residue the
		// tank could never take back — and the next fill then asked for less than
		// 0.1 LY, got zero, and was refused as a money problem on a full purse.
		// The price is per light year; a fraction of one costs its fraction.
		let ly = Math.min(wanted, affordable);
		const costOf = (amount: number) =>
			quoteMass(quoteFromNumber(FUEL_CR_PER_LY), massFromNative(amount, 1), 1);
		if (ly > 0 && costOf(ly) > cash) {
			const view = new DataView(new ArrayBuffer(8));
			view.setFloat64(0, ly);
			view.setBigUint64(0, view.getBigUint64(0) - 1n);
			ly = view.getFloat64(0);
		}
		// Two refusals rather than one, because they send the player to
		// different places — and each is read off the quantity it is about
		// rather than off the minimum of the two.
		if (wanted <= 0) return rejected(input, "fuel-full");
		if (affordable <= 0) return rejected(input, "insufficient-credits");
		return {
			accepted: true,
			reason: null,
			commander: {
				...withAccount(input.commander, {
					...accountOf(input.commander),
					cash: signedMoney.subtract(cash, costOf(ly)),
				}),
				fuelLy: input.commander.fuelLy + ly,
			},
			deficits: input.deficits,
		};
	}
	if (action.type === "fit-recovered" || action.type === "sell-recovered") {
		const item = Number.isInteger(action.index)
			? input.commander.recoveredFittings?.[action.index]
			: undefined;
		const entry = item && SAVED_EQUIPMENT.find((e) => e.name === item.id);
		if (!item || (!entry && !item.module))
			return rejected(input, "equipment-unavailable");
		if (action.type === "fit-recovered" && action.slot !== undefined) {
			if (!item.module && !LEGACY_MODULES[item.id])
				return rejected(input, "equipment-unavailable");
			const m = recoveredModule(item, input.commander.hull);
			if (recoveredLocked(item, input.commander.hull, input.rungs))
				return rejected(input, "equipment-locked");
			const commander = {
				...input.commander,
				recoveredFittings: input.commander.recoveredFittings!.filter(
					(_, index) => index !== action.index,
				),
			};
			if (!commander.recoveredFittings.length)
				delete (commander as CommanderState).recoveredFittings;
			const out = fitModuleAt({ ...input, commander }, m, action.slot);
			return out.accepted ? out : rejected(input, out.reason);
		}
		if (action.type === "fit-recovered") {
			if (!item.module && !LEGACY_MODULES[item.id])
				return rejected(input, "equipment-unavailable");
			if (
				fitted(input.commander.loadout, item.id) &&
				(!repeatableEquipment(item.id) ||
					!freeSlot(
						input.commander.loadout,
						input.commander.hull,
						recoveredModule(item, input.commander.hull),
					))
			)
				return rejected(input, "equipment-owned");
			if (recoveredLocked(item, input.commander.hull, input.rungs))
				return rejected(input, "equipment-locked");
			if (
				!slotFor(input.commander, recoveredModule(item, input.commander.hull))
			)
				return rejected(input, "hull-mounts");
		}
		const kept = input.commander.recoveredFittings!.filter(
			(_, i) => i !== action.index,
		);
		const commander = { ...input.commander };
		if (kept.length) commander.recoveredFittings = kept;
		else delete commander.recoveredFittings;
		const proceeds = money.fromNumber(fittingSaleValue(item));
		const paid = money.fromNumber(fittingCost(item));
		const margin =
			proceeds > paid ? money.subtract(proceeds, paid) : money.fromTicks(0n);
		const next =
			action.type === "fit-recovered"
				? fitOne(commander, recoveredModule(item, commander.hull))
				: withAccount(
						commander,
						walletChange(accountOf(commander), proceeds, margin),
					);
		if (
			action.type === "fit-recovered" &&
			commanderHold(next, input.entrustedT).usedT >
				commanderHold(next, input.entrustedT).capacityT
		)
			return rejected(input, "hull-hold");
		return {
			accepted: true,
			reason: null,
			commander: next,
			deficits: input.deficits,
		};
	}
	if (action.type === "buy-equipment") {
		const entry = equipmentList(input).available.find(
			(item) => item.name === action.equipment,
		);
		if (!entry || !LEGACY_MODULES[entry.name])
			return rejected(input, "equipment-unavailable");
		// Owned before locked: a gate blocks only new purchases (#183 D9), so an
		// item a v6 commander already fitted is "already fitted", not locked.
		if (
			fitted(input.commander.loadout, entry.name) &&
			(!repeatableEquipment(entry.name) ||
				!freeSlot(
					input.commander.loadout,
					input.commander.hull,
					legacyModule(input.commander.hull, entry.name),
				))
		)
			return rejected(input, "equipment-owned");
		if (entry.locked) return rejected(input, "equipment-locked");
		if (longRangeTankInHold(input.commander, LEGACY_MODULES[entry.name]))
			return rejected(input, "one-per-ship");
		const damage = damagedPurchase(
			input,
			purchaseService(LEGACY_MODULES[entry.name]),
		);
		if (damage) return damage;
		const module = {
			...boughtModule(
				input.commander.hull,
				input.commander.loadout,
				entry.name,
			),
			purchaseCostCr: entry.priceCr,
		};
		const manufacture = fittingQuote(input, module, entry.priceCr, quote);
		const priceCr = manufacture?.payCr ?? entry.priceCr;
		if (!slotFor(input.commander, module))
			return rejected(input, "hull-mounts");
		const next = fitOne(contribute(input.commander, manufacture), module);
		if (
			commanderHold(next, input.entrustedT).usedT >
			commanderHold(next, input.entrustedT).capacityT
		)
			return rejected(input, "hull-hold");
		if (accountOf(input.commander).cash < money.fromNumber(priceCr))
			return rejected(input, "insufficient-credits");
		return orderedFitting(input, module, null, {
			accepted: true,
			reason: null,
			...(manufacture ? { manufacture } : {}),
			commander: {
				...changeCash(next, -priceCr),
			},
			deficits: input.deficits,
		});
	}

	const quantity = quantityOf(action);
	if (!Number.isInteger(quantity) || quantity <= 0)
		return rejected(input, "invalid-quantity");
	let good: Commodity;
	try {
		good = commodity(action.commodity);
	} catch {
		return rejected(input, "unknown-commodity");
	}
	if (!listsCommodity(good, input.station))
		return rejected(input, "commodity-unavailable");
	const damage = damagedPurchase(input, "market");
	if (damage) return damage;
	const { base, deficit, holdT, q } = priceAt(input, good, quote);
	// **The two directions are two prices now**, and picking between them here —
	// rather than letting each branch read the figure it wants — is what keeps a
	// sale from being charged the ask by a caller that took the wrong field.
	const priceCr = action.type === "buy-commodity" ? q.buyCr : q.sellCr;
	const shelf = shelfQuantity(
		base.quantity,
		input.stockDeficits
			? readDeficit(
					input.stockDeficits,
					input.stationKey,
					good.name,
					input.gameTimeMin,
				)
			: deficit,
		input.stockMovements?.[good.name],
	);
	if (action.type === "buy-commodity") {
		if (good.sellOnly) return rejected(input, "commodity-sell-only");
		if (shelf < quantity) return rejected(input, "insufficient-shelf");
		if (
			accountOf(input.commander).cash <
			quoteMass(
				quoteFromNumber(priceCr),
				massFromNative(quantity, nativeGrams(good.name)),
				nativeGrams(good.name),
			)
		)
			return rejected(input, "insufficient-credits");
		const hold = cargoHold(input.commander, input.entrustedT, good.name);
		if (good.unit === "t" && hold.usedT + quantity > hold.capacityT)
			return rejected(input, "cargo-full");
		return {
			accepted: true,
			reason: null,
			commander: {
				...withAccount(
					input.commander,
					acquire(
						accountOf(input.commander),
						good.name,
						quantity,
						quoteMass(
							quoteFromNumber(priceCr),
							massFromNative(quantity, nativeGrams(good.name)),
							nativeGrams(good.name),
						),
					),
				),
			},
			...(input.stockDeficits
				? {
						stockTrades: [
							{
								station: input.stationKey,
								good: good.name,
								units: -quantity,
							},
						],
					}
				: {}),
			deficits: recordTrade(input.deficits, input.stationKey, {
				goodName: good.name,
				units: quantity,
				gameTimeMin: input.gameTimeMin,
				holdT,
			}),
		};
	}
	if (
		(accountOf(input.commander).basis[good.name]?.heldMass ?? 0n) <
		massFromNative(quantity, nativeGrams(good.name))
	)
		return rejected(input, "cargo-missing");
	const firstOreNotice =
		oreGood(good.name) &&
		input.commander.hull !== "miner" &&
		!input.commander.firstOreNoticeSeen;
	return {
		accepted: true,
		reason: null,
		...(firstOreNotice
			? {
					notice: FIRST_ORE_NOTICE,
				}
			: {}),
		commander: {
			...withAccount(
				input.commander,
				sell(
					accountOf(input.commander),
					good.name,
					quantity,
					quoteFromNumber(priceCr),
				),
			),
			...(firstOreNotice ? { firstOreNoticeSeen: true as const } : {}),
		},
		...(input.stockDeficits
			? {
					stockTrades: [
						{
							station: input.stationKey,
							good: good.name,
							units: quantity,
						},
					],
				}
			: {}),
		deficits: recordTrade(input.deficits, input.stationKey, {
			goodName: good.name,
			units: -quantity,
			gameTimeMin: input.gameTimeMin,
			holdT,
		}),
	};
}

/**
 * Kept exported so UI and headless coverage share the actual capacity rule.
 *
 * `entrustedT` is required here too: a readout that showed only ordinary cargo
 * would tell a pilot they have room the till will refuse to sell them.
 */
export const commanderHold = (
	commander: CommanderState,
	entrustedT: number,
) => ({
	usedT:
		heldTonnes(commander.cargo) -
		(hasOreBay(commander.hull) ? oreTonnes(commander.cargo) : 0) +
		recoveredTonnes(commander) +
		entrustedT,
	capacityT: holdCapacityT(commander),
});

/** Dedicated raw ore capacity and occupancy, when the hull has ore skips. */
export const commanderOreBay = (commander: CommanderState) =>
	hasOreBay(commander.hull)
		? {
				usedT: oreTonnes(commander.cargo),
				capacityT: HULL_SPECS[commander.hull].oreHoldT!,
			}
		: undefined;

/** The compartment admitting this good, shared by mining, markets and recovery. */
export const cargoHold = (
	commander: CommanderState,
	entrustedT: number,
	good: string,
) =>
	(oreGood(good) ? commanderOreBay(commander) : undefined) ??
	commanderHold(commander, entrustedT);

/** Tonnes in one unit of each `CommodityUnit`. */
const TONNES_PER_UNIT = { t: 1, kg: 1e-3, g: 1e-6 } as const;

/**
 * What the ship weighs as flown, tonnes (#865): the hull, its fit and its hold.
 *
 * Outfitting's D4 turns this into handling through #181's law
 * (`flightPerformance`'s third argument). Three things about it:
 *
 * - **The hull is named, not read off the commander.** A hull bought where
 *   no berth fits waits for launch (#556 D10), so the commander owns one hull
 *   and flies another, and the cargo is aboard the one being flown.
 * - **Cargo weighs what it is, which is not what it occupies.** A kilogram
 *   good takes no hold (`heldTonnes`, Elite's rule) but its mass is real, so
 *   this sums by unit rather than reusing `commanderHold`'s `usedT`.
 *   Recovered fittings and entrusted lots are tonnes on both sides.
 * - The fitted mass reads the shared catalogue row for each slot. Carried
 *   fittings occupy and weigh 1 t; the fitted module has its catalogue mass.
 */
export const flownMassT = (
	hull: HullId,
	commander: CommanderState,
	entrustedT: number,
): number => {
	if (!(entrustedT >= 0))
		throw new RangeError(`entrusted tonnes ${entrustedT} is not a mass`);
	const cargoT = Object.entries(commander.cargo).reduce(
		(sum, [name, amount]) =>
			sum + amount * TONNES_PER_UNIT[commodity(name).unit],
		0,
	);
	return (
		fittedMassT(hull, commander.loadout) +
		cargoT +
		recoveredTonnes(commander) +
		entrustedT
	);
};

// ---------------------------------------------------------------------------
// The shipyard's hull sale (#556, #583)
// ---------------------------------------------------------------------------

export const HULL_TRADE_IN_FRACTION = 0.9;

/** One lot the offer sells to make the cargo fit the new hold (#556 D6). */
export interface SoldLot {
	good: string;
	units: number;
	proceedsCr: number;
}

/**
 * One hull, priced for one commander at one shipyard: the row and the till.
 *
 * On a refusal `commander` and `deficits` are the inputs untouched, as every
 * refusal of the till leaves them; the price fields are still filled where
 * they could be computed, so a refused row can still print its figures.
 */
export type HullOffer = StationCommerceResult & {
	ticket?: string;
	fromHold?: string[];
	withoutHold?: HullOffer;
	hull: HullId;
	/** The new hull's list price. */
	listCr: number;
	/** What the flown hull fetches, `HULL_TRADE_IN_FRACTION` of its list. */
	tradeInCr: number;
	netCr: number;
	/** How far the hull reaches from here, or `null` when not yet read. */
	reach: HullReach | null;
	/** The ladder gate the row fails, on a `hull-locked` refusal. */
	locked?: GateRefusal;
	/** The lots D6 sells, cheapest bid first, and what they fetch. */
	sold: readonly SoldLot[];
	saleCr: number;
};

/**
 * #556 in one function: the trade-in (D5), the slot transfer (#876), the cargo
 * over the new hold sold through this till (D6), and the refusal order D9
 * rules — lock, reach, fit, credits, first match wins.
 *
 * D6's order, by the principal's rulings on #583: legal tonne goods are sold
 * **cheapest bid first**, in whole tonnes, at the flown hull's `holdT` — the
 * price a manual sale at that moment gets. Contraband is always kept (no
 * shipyard has a black market today, `STATION_FENCE_ELIGIBLE`, but the rule
 * does not lean on that), and so is the entrusted lot; if those alone overflow
 * the new hold, the sale is refused.
 */
export function hullOffer(
	input: ConsoleInput,
	hull: HullId,
	quote: QuoteFn = marketQuote,
	useHold = true,
): HullOffer {
	const { commander } = input;
	const listCr = HULL_SPECS[hull].priceCr ?? 0;
	const manufacture = manufactureQuote(
		input,
		{ hull },
		{
			listCr,
			resaleCr: Math.round(listCr * HULL_TRADE_IN_FRACTION),
		},
		quote,
		useHold,
	);
	const tradeInCr = Math.round(
		(HULL_SPECS[commander.hull].priceCr ?? 0) * HULL_TRADE_IN_FRACTION,
	);
	const base = {
		hull,
		listCr,
		...(manufacture ? { manufacture } : {}),
		tradeInCr,
		netCr: (manufacture?.payCr ?? listCr) - tradeInCr,
		reach: null as HullReach | null,
		sold: [] as readonly SoldLot[],
		saleCr: 0,
	};
	const priced = HULL_SPECS[hull].priceCr !== null;
	if (
		input.station.type !== "shipyard" ||
		!priced ||
		!(PURCHASABLE_HULL_IDS as readonly HullId[]).includes(hull)
	)
		return { ...rejected(input, "hull-unavailable"), ...base };
	if (hull === commander.hull)
		return { ...rejected(input, "hull-owned"), ...base };
	const locked = gateRefusal(hull, input.rungs);
	if (locked) return { ...rejected(input, "hull-locked"), ...base, locked };
	const damage = damagedPurchase(input, "exclusive");
	if (damage) return { ...damage, ...base };
	const reach = input.hullReach(hull);
	if (!reach.ok) return { ...rejected(input, "no-reach"), ...base, reach };
	const reached = { ...base, reach };
	if (input.occupiedRescueBerths?.length)
		return { ...rejected(input, "berth-occupied"), ...reached };

	const project =
		input.manufacture && input.yardLocation
			? yardProjectAt(
					commander,
					input.yardLocation.galaxyIndex,
					input.stationKey,
				)
			: undefined;
	if (project && awaitingCollection(project))
		return { ...rejected(input, "yard-project"), ...reached };
	const matching =
		project?.status === "open" && project.hull === hull ? project : undefined;
	const contributed =
		matching && manufacture
			? supplyYard(commander, matching, manufacture)
			: contribute(commander, manufacture);
	const moved = transferLoadout(commander.loadout, hull);
	const transferred: CommanderState = {
		...contributed,
		loadout: moved.loadout,
		recoveredFittings: [
			...(commander.recoveredFittings ?? []),
			...moved.overflow,
		],
	};
	const hold = commanderHold({ ...transferred, hull }, input.entrustedT);
	const { capacityT, usedT } = hold;
	const dedicated = hasOreBay(hull);
	const rawOreT = oreTonnes(contributed.cargo);
	const oreHold = miningHold(hull, hold, rawOreT);
	if (dedicated && oreHold.usedT > oreHold.capacityT)
		return { ...rejected(input, "hull-hold"), ...reached };
	let overflowT = Math.ceil(usedT - capacityT);
	const sellable = Object.entries(contributed.cargo)
		.map(([name, units]) => ({ good: commodity(name), units }))
		// Contraband is never auto-sold (the principal's ruling): legal goods go
		// first, and only if what stays aboard overflows is the sale refused.
		// Every legal good is listed everywhere (`listsCommodity`), so a legal
		// lot always has a bid here.
		.filter(
			({ good, units }) =>
				good.unit === "t" &&
				units > 0 &&
				!good.illegal &&
				(!oreGood(good.name) || !dedicated),
		)
		.map((lot) => ({
			...lot,
			bidCr: priceAt(input, lot.good, quote).q.sellCr,
		}))
		.sort((a, b) => a.bidCr - b.bidCr);
	const sellableT = sellable.reduce((sum, lot) => sum + lot.units, 0);
	if (overflowT > sellableT)
		return { ...rejected(input, "hull-hold"), ...reached };
	if (overflowT > 0) {
		const damage = damagedPurchase(input, "market");
		if (damage) return { ...damage, ...reached };
	}

	let state = { commander: contributed, deficits: input.deficits };
	let notice: string | undefined;
	const lots: SoldLot[] = [];
	for (const lot of sellable) {
		if (overflowT <= 0) break;
		const units = Math.min(lot.units, overflowT);
		const out = transactAtStation(
			{
				...input,
				commitPending: false,
				commander: state.commander,
				deficits: state.deficits,
				action: {
					type: "sell-commodity",
					commodity: lot.good.name,
					quantity: units,
				},
			},
			quote,
		);
		// A listed good the commander holds sells; a refusal here is a defect in
		// this function, not a state the pilot can reach.
		if (!out.accepted)
			throw new Error(`auto-sale of ${lot.good.name} refused: ${out.reason}`);
		if (out.notice) notice = out.notice;
		lots.push({
			good: lot.good.name,
			units,
			proceedsCr: out.commander.credits - state.commander.credits,
		});
		state = { commander: out.commander, deficits: out.deficits };
		overflowT -= units;
	}
	const saleCr = lots.reduce((sum, lot) => sum + lot.proceedsCr, 0);
	const offer = { ...reached, sold: lots, saleCr };
	if (accountOf(state.commander).cash < signedMoney.fromNumber(offer.netCr))
		return { ...rejected(input, "insufficient-credits"), ...offer };
	let order;
	if (manufacture && input.yardLocation) {
		const { stockTrades, shortages } = materialOrder(input, manufacture);
		if (shortages.length)
			return { ...rejected(input, "insufficient-shelf"), ...offer, shortages };
		const fromHold = manufacture.components.flatMap((c) => {
			const units = c.suppliedT - yardUnits(matching?.deposited[c.good]);
			return units > 0 ? [units + " t " + c.good] : [];
		});
		const ticket = JSON.stringify([
			input.yardLocation,
			input.stationKey,
			commander.hull,
			hull,
			commander.loadout,
			commander.recoveredFittings,
			commander.cargo,
			input.entrustedT,
			matching && encodeYardProjects([matching]),
			manufacture,
			tradeInCr,
			lots,
			fromHold,
		]);
		order = { stockTrades, fromHold, ticket };
	}
	const nextCommander = {
		...changeCash(state.commander, -offer.netCr),
		loadout: moved.loadout,
		recoveredFittings: transferred.recoveredFittings,
		hull,
	};
	if (!nextCommander.recoveredFittings?.length)
		delete nextCommander.recoveredFittings;
	return {
		accepted: true,
		reason: null,
		// The new hull's capacity, with whatever tank moved across (#926).
		commander: withFuelClamped(nextCommander),
		deficits: state.deficits,
		...offer,
		...order,
		...(notice ? { notice } : {}),
	};
}

/**
 * One good at this console now: its market row, the deficit, the flown hold
 * and both quoted prices. **The one derivation** the till charges from and the
 * hull sale's auto-sale sorts by, so the order lots are sold in cannot drift
 * from the price they are sold at.
 */
const priceAt = (input: ConsoleInput, good: Commodity, quote: QuoteFn) => {
	const base = marketRow(good, input.economy, input.station, input.gameTimeMin);
	const deficit = readDeficit(
		input.deficits,
		input.stationKey,
		good.name,
		input.gameTimeMin,
	);
	const holdT = holdCapacityT(input.commander);
	const q = quote(
		commodityStockResponse(good, base.priceCr, deficit, holdT),
		input.displayTL,
	);
	return { base, deficit, holdT, q };
};

/**
 * The Shipyard tab (#556 D1, D8): one offer per purchasable hull, in roster
 * order, at shipyards only — the tab is absent elsewhere, so a non-shipyard
 * gets no rows rather than seven refusals.
 */
export const shipyardScreen = (input: ConsoleInput): readonly HullOffer[] =>
	input.station.type === "shipyard"
		? PURCHASABLE_HULL_IDS.map((hull) => {
				const offer = hullOffer(input, hull);
				return offer.fromHold?.length
					? {
							...offer,
							withoutHold: hullOffer(input, hull, marketQuote, false),
						}
					: offer;
			})
		: [];

type ReservableHullRefusal =
	| "insufficient-shelf"
	| "insufficient-credits"
	| "hull-hold"
	| "berth-occupied";

const RESERVABLE_HULL_REFUSALS: ReadonlySet<string> =
	new Set<ReservableHullRefusal>([
		"insufficient-shelf",
		"insufficient-credits",
		"hull-hold",
		"berth-occupied",
	]);

export type ReservableHullOffer =
	| Extract<HullOffer, { accepted: true }>
	| (Extract<HullOffer, { accepted: false }> & {
			reason: ReservableHullRefusal;
	  });

export const canReserveFor = (offer: HullOffer): offer is ReservableHullOffer =>
	!offer.reason || RESERVABLE_HULL_REFUSALS.has(offer.reason);

export function yardSpace(input: ConsoleInput) {
	const hold = commanderHold(input.commander, input.entrustedT);
	return Math.max(0, Math.floor(hold.capacityT - hold.usedT));
}
export function switchTicket(
	input: ConsoleInput,
	p: YardProject,
	hull: HullId,
) {
	return yardDecision(p, `${hull}/${yardSpace(input)}`);
}
function validYard(input: ConsoleInput) {
	const location = input.yardLocation;
	const station = location && realYard(location, input.stationKey);
	return (
		station &&
		JSON.stringify(marketStationOf(station, location.seed)) ===
			JSON.stringify(input.station)
	);
}
function yardTransaction(
	input: ConsoleInput,
	action: YardAction,
): StationCommerceResult {
	const location = input.yardLocation;
	if (!input.manufacture || !location)
		return rejected(input, "hull-unavailable");
	if (!validYard(input)) return rejected(input, "hull-unavailable");
	const project = yardProjectAt(
		input.commander,
		location.galaxyIndex,
		input.stationKey,
	);
	let commander: CommanderState | null = null;
	if (action.type === "yard-switch") {
		if (
			!project ||
			project.hull === action.hull ||
			awaitingCollection(project) ||
			!(PURCHASABLE_HULL_IDS as readonly string[]).includes(action.hull) ||
			action.ticket !== switchTicket(input, project, action.hull)
		)
			return rejected(input, "yard-project");
		const offer = hullOffer(input, action.hull);
		if (!canReserveFor(offer)) return rejected(input, offer.reason);
		commander = switchYard(
			input.commander,
			project,
			action.hull,
			yardSpace(input),
		);
	} else if (action.type === "yard-deposit" || action.type === "yard-start") {
		if (project && (project.hull !== action.hull || project.status !== "open"))
			return rejected(input, "yard-project");
		if (!(PURCHASABLE_HULL_IDS as readonly string[]).includes(action.hull))
			return rejected(input, "hull-unavailable");
		const offer = hullOffer(input, action.hull);
		if (!canReserveFor(offer)) return rejected(input, offer.reason);
		if (action.type === "yard-start") {
			if (
				project ||
				action.yard !== yardAddress(location.galaxyIndex, input.stationKey)
			)
				return rejected(input, "yard-project");
			commander = startYard(
				input.commander,
				location.galaxyIndex,
				input.stationKey,
				action.hull,
			);
		} else
			commander = depositYard(input.commander, {
				...action,
				galaxyIndex: location.galaxyIndex,
				station: input.stationKey,
			});
	} else {
		if (!project) return rejected(input, "yard-project");
		if (action.type === "yard-cancel") {
			if (project.status !== "open") return rejected(input, "invalid-quantity");
			if (
				project.returnFrom ||
				action.ticket !== yardDecision(project, "cancel")
			)
				return rejected(input, "yard-project");
			commander = cancelYard(input.commander, project);
		} else {
			if (action.ticket !== yardDecision(project, action.good))
				return rejected(input, "invalid-quantity");
			commander = reclaimYard(
				input.commander,
				project,
				action.good,
				action.quantity,
			);
			if (commander) {
				const hold = commanderHold(commander, input.entrustedT);
				if (hold.usedT > hold.capacityT) return rejected(input, "cargo-full");
			}
		}
	}
	if (!commander) return rejected(input, "invalid-quantity");
	return { accepted: true, reason: null, commander, deficits: input.deficits };
}
