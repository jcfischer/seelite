import { carrierKey } from "../../src/carrier-key";
import { accountOf } from "../../src/commodity-pools";
import { money } from "../../src/exact-amount";
import { generateGalaxy, type SystemRecord } from "../../src/galaxy";
import { HULL_SPECS, PURCHASABLE_HULL_IDS, type HullId } from "../../src/hull";
import { hullReachFrom } from "../../src/hull-reach";
import { TOP_RUNGS } from "../../src/ladder";
import {
	makeModule,
	moduleFits,
	moduleRows,
	type FittedModule,
} from "../../src/loadout";
import { hasMarket, marketStationOf } from "../../src/market";
import { moduleOrder } from "../../src/module-order";
import { moduleKey, moduleStock } from "../../src/module-stock";
import { outfittingScreen } from "../../src/outfitting";
import {
	fittingQuote,
	hullOffer,
	newCommander,
	transactAtStation,
	type ConsoleInput,
	type StationAction,
	type StationCommerceResult,
} from "../../src/station-commerce";
import { generateContents, type Station } from "../../src/system";
import { yardBill, type YardItem, type YardQuote } from "../../src/yard-terms";

function requireSafe(ok: unknown, message: string): asserts ok {
	if (!ok) throw new Error(`unsafe yard comparison: ${message}`);
}

function contributionTonnes(supply: string, tonnes: number): number {
	if (supply === "full") return tonnes;
	if (supply === "partial") return Math.floor(tonnes / 2);
	return 0;
}

function refusedArm({
	i,
	item,
	control,
	result,
	supported,
	supply,
}: {
	i: ConsoleInput;
	item: YardItem;
	control: StationCommerceResult;
	result: StationCommerceResult;
	supported: boolean;
	supply: string;
}) {
	requireSafe(
		!supported,
		`supported purchase refused: ${JSON.stringify(item)} ${result.reason}`,
	);
	requireSafe(
		!control.accepted &&
			control.reason === "module-slot" &&
			result.reason === "module-slot",
		`purchase ${JSON.stringify(item)}: ${control.reason}/${result.reason}`,
	);
	requireSafe(
		result.commander === i.commander && result.deficits === i.deficits,
		"unsupported item changed",
	);
	requireSafe("module" in item, "unsupported hull");
	const row = moduleRows().find(
		(r) =>
			moduleKey(r) ===
			`${item.module.module}/${item.module.size}/${item.module.grade}`,
	)!;
	const terms = fittingQuote(i, item.module, row.priceCr)!;
	return {
		supply,
		...terms,
		tradeInCr: terms.resaleCr,
		cycleCashDeltaCr: 0,
		controlPayCr: 0,
		refusal: result.reason,
	};
}

function checkTerms(
	terms: YardQuote,
	result: StationCommerceResult,
	cargo: Record<string, number>,
) {
	const referenceCost = terms.components.reduce(
		(sum, c) =>
			sum + money.fromNumber(Math.max(0, c.referenceCr)) * BigInt(c.tonnes),
		0n,
	);
	requireSafe(
		money.fromNumber(terms.allocationCr) <= referenceCost,
		"reference cost budget",
	);
	requireSafe(
		terms.serviceCr >= 0 && terms.payCr >= terms.resaleCr,
		"resale floor",
	);
	requireSafe(
		terms.payCr ===
			terms.serviceCr +
				terms.components.reduce((sum, c) => sum + c.missingCr, 0),
		"component sum",
	);
	for (const c of terms.components)
		requireSafe(
			(result.commander.cargo[c.good] ?? 0) === cargo[c.good] - c.suppliedT,
			"contribution consumption",
		);
}

function resaleCycle(
	i: ConsoleInput,
	action: StationAction,
	result: StationCommerceResult,
) {
	const terms = result.manufacture!;
	if (action.type === "buy-hull") {
		const offer = hullOffer(i, action.hull);
		requireSafe(offer.manufacture?.payCr === terms.payCr, "hull display");
		return {
			tradeInCr: offer.tradeInCr,
			cycled: transactAtStation({
				...i,
				commander: result.commander,
				action: { type: "buy-hull", hull: i.commander.hull },
			}),
		};
	}
	if (action.type === "buy-module") {
		const screen = outfittingScreen(
			i,
			action.slot,
			`stock:${action.module.module}/${action.module.size}/${action.module.grade}`,
		);
		requireSafe(
			screen.offer?.manufacture?.payCr === terms.payCr,
			"module display",
		);
		const old =
			result.commander.recoveredFittings?.findIndex(
				(c) => c.module === "power-plant",
			) ?? -1;
		const removed = transactAtStation({
			...i,
			commander: result.commander,
			action:
				action.slot === "plant"
					? { type: "fit-recovered", index: old, slot: "plant" }
					: { type: "remove-module", slot: action.slot },
		});
		requireSafe(removed.accepted, "remove fitting");
		const index = removed.commander.recoveredFittings!.length - 1;
		return {
			tradeInCr: terms.resaleCr,
			cycled: transactAtStation({
				...i,
				commander: removed.commander,
				action: { type: "sell-recovered", index },
			}),
		};
	}
	return { cycled: result, tradeInCr: terms.resaleCr };
}

export function compareYard(seed = 47) {
	const galaxy = generateGalaxy(seed, 0);
	const fixtures = galaxy.systems.flatMap((record) =>
		generateContents(record)
			.stations.filter(hasMarket)
			.map((station) => ({ record, station })),
	);
	function at(
		record: SystemRecord,
		station: Station,
		hull: HullId,
	): ConsoleInput {
		const stock = newCommander(hull);
		return {
			manufacture: true,
			commander: {
				...stock,
				credits: 1_000_000,
				loadout: { plant: stock.loadout.plant },
			},
			station: marketStationOf(station, record.seed),
			stationKey: carrierKey(record.index, station.localCarrierId),
			economy: record.economy,
			displayTL: record.displayTL,
			gameTimeMin: 0,
			deficits: {},
			entrustedT: 0,
			rungs: TOP_RUNGS,
			hullReach: (h) => hullReachFrom(galaxy.systems, record, h),
		};
	}
	const stock = new Map<string, ConsoleInput>();
	for (const { record, station } of fixtures) {
		const input = at(record, station, "freighter");
		for (const row of moduleStock(input)) {
			if (stock.has(moduleKey(row))) continue;
			const module = makeModule(row.kind, row.size, row.grade);
			const terms = fittingQuote(input, module, row.priceCr)!;
			if (!moduleOrder(input, module, terms).shortages.length)
				stock.set(moduleKey(row), input);
		}
	}
	function arms(
		input: ConsoleInput,
		item: YardItem,
		action: StationAction,
		supported = true,
	) {
		const bill = yardBill(item);
		requireSafe(bill, "missing bill");
		return ["empty", "partial", "full"].map((supply) => {
			const cargo = Object.fromEntries(
				bill.map((c) => [c.good, contributionTonnes(supply, c.tonnes)]),
			);
			const i = { ...input, commander: { ...input.commander, cargo } };
			const control = transactAtStation({
				...i,
				manufacture: undefined,
				action,
			});
			const result = transactAtStation({ ...i, action });
			if (!result.accepted)
				return refusedArm({ i, item, control, result, supported, supply });
			requireSafe(control.accepted, "legacy control refused");
			const terms = result.manufacture;
			requireSafe(terms, "missing production quote");
			checkTerms(terms, result, cargo);
			const { cycled, tradeInCr } = resaleCycle(i, action, result);
			requireSafe(cycled.accepted, "resale/trade-in refused");
			const controlNetCr = i.commander.credits - control.commander.credits;
			const controlSaleCr =
				control.sold?.reduce((sum, c) => sum + c.proceedsCr, 0) ?? 0;
			const controlPayCr =
				action.type === "buy-hull"
					? controlNetCr + tradeInCr + controlSaleCr
					: controlNetCr;
			requireSafe(controlPayCr === terms.listCr, "control list price");
			requireSafe(
				accountOf(cycled.commander).cash <= accountOf(i.commander).cash,
				"cash profit from contribution cycle",
			);
			requireSafe(
				accountOf(cycled.commander).bankedTrade === 0n,
				"unearned trade credit",
			);
			return {
				supply,
				...terms,
				tradeInCr,
				cycleCashDeltaCr: cycled.commander.credits - i.commander.credits,
				controlPayCr,
				refusal: null,
			};
		});
	}
	const hulls = PURCHASABLE_HULL_IDS.map((hull) => {
		const flown = hull === "freighter" ? "courier" : "freighter";
		const fixture = fixtures.find(
			({ record, station }) =>
				station.type === "shipyard" &&
				hullReachFrom(galaxy.systems, record, hull).ok &&
				hullReachFrom(galaxy.systems, record, flown).ok,
		);
		requireSafe(fixture, `no reachable shipyard for ${hull}`);
		const { record, station } = fixture;
		const input = at(record, station, flown);
		return {
			hull,
			system: record.index,
			station: input.stationKey,
			arms: arms(input, { hull }, { type: "buy-hull", hull }),
		};
	});
	const modules = moduleRows().map((row) => {
		const module: FittedModule = makeModule(row.kind, row.size, row.grade);
		const base = stock.get(moduleKey(row));
		requireSafe(base, `no stock for ${moduleKey(row)}`);
		const compatible = PURCHASABLE_HULL_IDS.find((h) =>
			row.slotKind === "core"
				? HULL_SPECS[h].plantSize >= row.size
				: HULL_SPECS[h].slots.some((s) => moduleFits(module, s)),
		);
		const hull = compatible ?? "freighter";
		const commander = newCommander(hull);
		const input = {
			...base,
			commander: {
				...commander,
				credits: 1_000_000,
				loadout: { plant: commander.loadout.plant },
			},
		};
		const slot =
			row.slotKind === "core"
				? "plant"
				: (HULL_SPECS[hull].slots.find((s) => moduleFits(module, s))?.key ??
					"u1");
		return {
			module: moduleKey(row),
			station: input.stationKey,
			hull,
			slot,
			arms: arms(
				input,
				{ module },
				{ type: "buy-module", module, slot },
				!!compatible,
			),
		};
	});
	return { fixture: { seed, galaxy: 0, gameTimeMin: 0 }, hulls, modules };
}
