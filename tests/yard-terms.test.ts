import { expect, test } from "bun:test";
import { carrierKey } from "../src/carrier-key";
import { money } from "../src/exact-amount";
import { accountOf } from "../src/commodity-pools";
import { HULL_SPECS, PURCHASABLE_HULL_IDS } from "../src/hull";
import { TOP_RUNGS } from "../src/ladder";
import { type FittedModule, makeModule, moduleRows } from "../src/loadout";
import { marketStationOf } from "../src/market";
import { outfittingScreen } from "../src/outfitting";
import { outfittingBody } from "../src/outfitting-view";
import {
	newCommanderRecord,
	parseSave,
	serializeSave,
} from "../src/save-envelope";
import {
	SaveStore,
	memorySaveBackend,
	memorySlotLocks,
} from "../src/save-store";
import {
	type ConsoleInput,
	type StationAction,
	equipmentScreen,
	hullOffer,
	manufactureQuote,
	newCommander,
	transactAtStation,
} from "../src/station-commerce";
import { newWorld } from "../src/world-state";
import { yardBill, yardQuote, yardTermsText } from "../src/yard-terms";
import { compareYard } from "../scripts/lib/yard-comparison";

const input = (): ConsoleInput => ({
	manufacture: true,
	commander: {
		...newCommander("courier"),
		credits: 100_000,
		loadout: { plant: newCommander("courier").loadout.plant },
	},
	deficits: {},
	station: marketStationOf(
		{
			type: "shipyard",
			localCarrierId: "station-shipyard",
			blackMarket: false,
		},
		47,
	),
	stationKey: carrierKey(0, "station-shipyard"),
	economy: 3,
	displayTL: 14,
	gameTimeMin: 0,
	entrustedT: 0,
	rungs: TOP_RUNGS,
	hullReach: () => ({ ok: true, systems: 5 }),
});
const costs = { Alloys: 30, Machinery: 50, Computers: 100 };
const bill = () => yardBill({ hull: "courier" })!;

test("an empty contribution preserves the exact legacy purchase state and save", () => {
	const actions: StationAction[] = [
		{ type: "buy-module", slot: "h1", module: makeModule("pulse-laser", 1) },
		{ type: "buy-equipment", equipment: "Docking Computer" },
		{ type: "buy-hull", hull: "freighter" },
	];
	for (const action of actions) {
		const i = input();
		const legacy = transactAtStation({ ...i, manufacture: false, action });
		const quoted = transactAtStation({ ...i, action });
		expect(legacy.accepted).toBe(true);
		expect(quoted.accepted).toBe(true);
		expect(quoted.commander).toEqual(legacy.commander);
		const record = newCommanderRecord(quoted.commander.hull, {
			systemIndex: 0,
		});
		const world = newWorld(47);
		expect(
			JSON.stringify(
				serializeSave({
					world,
					commander: { ...record, state: quoted.commander },
				}),
			),
		).toBe(
			JSON.stringify(
				serializeSave({
					world,
					commander: { ...record, state: legacy.commander },
				}),
			),
		);
	}
});

test("unsupported fittings and nonpositive price sources keep legacy terms", () => {
	const base = makeModule("pulse-laser", 1);
	const unsupported: FittedModule[] = [
		{ ...base, module: "unlisted" as FittedModule["module"] },
		{ ...makeModule("long-range-tank", 1), size: 2 },
		{ ...makeModule("long-range-tank", 1), grade: "A" },
		{ ...base, variant: "overcharged" },
	];
	for (const module of unsupported) {
		expect(yardBill({ module })).toBeNull();
		expect(
			manufactureQuote(input(), { module }, { listCr: 1000, resaleCr: 900 }),
		).toBeUndefined();
	}
	expect(
		manufactureQuote(
			input(),
			{ hull: "voyager" },
			{ listCr: 1000, resaleCr: 900 },
		),
	).toBeUndefined();
	for (const listCr of [0, -1])
		expect(
			manufactureQuote(input(), { module: base }, { listCr, resaleCr: 0 }),
		).toBeUndefined();
});

test("zero-valued components receive no remainder, and the exact spread boundary is disclosed", () => {
	const q = yardQuote({
		bill: bill(),
		listCr: 1000,
		resaleCr: 973,
		referenceCr: { Alloys: 0, Machinery: 2, Computers: 1 },
		cargo: { Alloys: 6 },
	});
	expect(q.components.map((c) => c.unitCr)).toEqual([
		[0, 0, 0, 0, 0, 0],
		[1, 1],
		[0],
	]);
	expect(q.payCr).toBe(1000);
	expect([q.serviceCr, q.labourCr, q.marginCr]).toEqual([998, 799, 199]);
	const atQuantum = yardQuote({
		bill: bill(),
		listCr: 1000,
		resaleCr: 975,
		referenceCr: costs,
		cargo: {},
	});
	expect(atQuantum.narrowSpread).toBe(false);
	const tied = yardQuote({
		bill: bill(),
		listCr: 1000,
		resaleCr: 595,
		referenceCr: costs,
		cargo: {},
	});
	expect(tied.allocationCr).toBe(380);
	expect(tied.narrowSpread).toBe(false);
});

test("the glass prints each allocated tonne, the missing charge and both service parts", () => {
	const q = yardQuote({
		bill: bill(),
		listCr: 1000,
		resaleCr: 900,
		referenceCr: costs,
		cargo: { Alloys: 2, Machinery: 1 },
	});
	expect(yardTermsText(q)).toBe(
		"Alloys: 2/6 t supplied, 4 t missing (6/6/6/6/6/6 Cr/t; 24 Cr) · Machinery: 1/2 t supplied, 1 t missing (10/10 Cr/t; 10 Cr) · Computers: 0/1 t supplied, 1 t missing (19 Cr/t; 19 Cr) · Labour 740 Cr · Margin 185 Cr",
	);
	const narrow = yardQuote({
		bill: bill(),
		listCr: 10,
		resaleCr: 9,
		referenceCr: costs,
		cargo: {},
	});
	expect(yardTermsText(narrow)).toEndWith(
		" · List price retained: narrow resale spread",
	);
});

test("stock controls name the chosen and locked rows and display the shared price", () => {
	for (const manufacture of [false, true]) {
		const i = {
			...input(),
			manufacture,
			rungs: { combat: 1, trade: 0, exploration: 0 },
		};
		i.commander = { ...i.commander, cargo: { Alloys: 1 } };
		const screen = outfittingScreen(i, "h1", "stock:pulse-laser/1/E");
		const html = outfittingBody(
			screen,
			{ freeT: 19, capacityT: 20, entrustedT: 0 },
			{ ly: 7, capacityLy: 7 },
		);
		const buttons = html.match(
			/<button[^>]*class="lc-outfit-pick lc-outfit-stock"[\s\S]*?<\/button>/g,
		)!;
		expect(buttons.length).toBe(screen.stock.length);
		expect(buttons.length).toBeGreaterThan(1);
		expect(screen.stock.some((c) => c.locked)).toBe(true);
		for (const c of screen.stock) {
			const row = buttons.find((b) =>
				b.includes(`data-outfit-candidate="${c.id}"`),
			)!;
			const selected = c.id === "stock:pulse-laser/1/E";
			expect(row).toContain(`data-selected="${selected}"`);
			expect(row).toContain(`aria-pressed="${selected}"`);
			if (c.locked)
				expect(row).toContain(
					`LOCKED · ${c.locked.ladder.toUpperCase()} ${c.locked.rung} · ${c.locked.name}`,
				);
			if (selected) {
				const text = row.replace(/<[^>]*>/g, "");
				const price = (c.manufacture?.payCr ?? c.row.priceCr).toLocaleString(
					"en-US",
				);
				expect(text).toBe(
					`Pulse laser · 1E${price} Cr${c.row.massT.toFixed(2)} t · ${c.row.drawPerS.toFixed(1)} E/s${c.manufacture ? yardTermsText(c.manufacture) : ""}`,
				);
			}
		}
	}
});

test("both fitting purchase interfaces accept exact cash and refuse one credit short", () => {
	for (const action of [
		{ type: "buy-module", slot: "h1", module: makeModule("pulse-laser", 1) },
		{ type: "buy-equipment", equipment: "Docking Computer" },
	] as const) {
		const i = input();
		i.commander = { ...i.commander, cargo: { Alloys: 1 } };
		const quoted = transactAtStation({ ...i, action });
		const fee = quoted.manufacture!.payCr;
		const exact = transactAtStation({
			...i,
			commander: { ...i.commander, credits: fee },
			action,
		});
		expect(exact.accepted).toBe(true);
		expect(exact.commander.credits).toBe(0);
		const before = { ...i.commander, credits: fee - 1 };
		const short = transactAtStation({ ...i, commander: before, action });
		expect(short.reason).toBe("insufficient-credits");
		expect(short.commander).toBe(before);
	}
});

test("allocation never rounds reference costs up across an exact credit boundary", () => {
	const q = yardQuote({
		bill: bill(),
		listCr: 23_000,
		resaleCr: 20_700,
		referenceCr: { Alloys: 38.4, Machinery: 43.6, Computers: 50.4 },
		cargo: {},
	});
	expect(q.allocationCr).toBe(367);
	expect(q.serviceCr).toBe(22_633);
});

test("market and list repricing recompute allocation without weakening the resale floor", () => {
	const low = yardQuote({
		bill: bill(),
		listCr: 10_000,
		resaleCr: 9000,
		referenceCr: costs,
		cargo: {},
	});
	expect(low.allocationCr).toBe(380);
	expect(low.serviceCr).toBe(9620);
	const high = yardQuote({
		bill: bill(),
		listCr: 10_000,
		resaleCr: 9000,
		referenceCr: { Alloys: 300, Machinery: 500, Computers: 1000 },
		cargo: {},
	});
	expect(high.allocationCr).toBe(975);
	expect(high.serviceCr).toBe(9025);
	const i = input();
	i.commander = { ...i.commander, cargo: { Alloys: 1 } };
	const action = {
		type: "buy-module" as const,
		slot: "h1",
		module: makeModule("pulse-laser", 1),
	};
	const cheaper = transactAtStation({ ...i, action }, () => ({
		buyCr: 10,
		sellCr: 9,
	}));
	const dearer = transactAtStation({ ...i, action }, () => ({
		buyCr: 20,
		sellCr: 18,
	}));
	expect(cheaper.manufacture?.allocationCr).toBe(10);
	expect(dearer.manufacture?.allocationCr).toBe(20);
	expect(dearer.commander.credits - cheaper.commander.credits).toBe(10);
	for (const price of [0, -1]) {
		const unchanged = transactAtStation({ ...i, action }, () => ({
			buyCr: price,
			sellCr: price,
		}));
		expect(unchanged.commander.cargo).toEqual(i.commander.cargo);
		expect(unchanged.manufacture?.allocationCr).toBe(0);
	}
});

test("a full contribution cannot bypass a module lock or a late refusal", () => {
	const i = input();
	i.commander = { ...i.commander, cargo: { Alloys: 3, Computers: 1 } };
	const lockedInput = { ...i, rungs: { combat: 0, trade: 0, exploration: 0 } };
	const candidate = outfittingScreen(lockedInput, "h1").stock.find(
		(c) => c.locked,
	)!;
	expect(candidate).toBeDefined();
	const lock = transactAtStation({
		...lockedInput,
		action: { type: "buy-module", slot: "h1", module: candidate.module },
	});
	expect(lock.reason).toBe("equipment-locked");
	expect(lock.commander).toBe(i.commander);
	const module = makeModule("pulse-laser", 1);
	for (const [over, slot, reason] of [
		[{}, "missing", "module-slot"],
		[{ commitPending: true }, "h1", "commit-pending"],
		[{ services: { equipment: false } }, "h1", "equipment-damaged"],
		[
			{ commander: { ...i.commander, credits: 0 } },
			"h1",
			"insufficient-credits",
		],
	] as const) {
		const before = { ...i, ...over };
		const out = transactAtStation({
			...before,
			action: { type: "buy-module", slot, module },
		});
		expect(out.reason).toBe(reason);
		expect(out.commander).toBe(before.commander);
		expect(out.deficits).toBe(before.deficits);
	}
});

test("legacy equipment offers share the same terms and retain repeat refusal", () => {
	const i = input();
	i.commander = { ...i.commander, cargo: { Alloys: 1 } };
	const row = equipmentScreen(i).available.find(
		(e) => e.name === "Docking Computer",
	)!;
	const out = transactAtStation({
		...i,
		action: { type: "buy-equipment", equipment: row.name },
	});
	expect(out.accepted).toBe(true);
	expect(out.manufacture).toEqual(row.manufacture);
	expect(out.commander.credits).toBe(i.commander.credits - row.priceCr);
	expect(out.commander.cargo).toEqual({});
	const again = transactAtStation({
		...i,
		commander: out.commander,
		action: { type: "buy-equipment", equipment: row.name },
	});
	expect(again.reason).toBe("equipment-owned");
	expect(again.commander).toBe(out.commander);
});

test("a contribution cannot also be sold as hull overflow", () => {
	const i = input();
	i.commander = {
		...i.commander,
		cargo: { Alloys: 5, Machinery: 1, Computers: 1, Food: 8 },
	};
	const out = hullOffer(i, "interceptor");
	expect(out.accepted).toBe(true);
	expect(out.commander.cargo).toEqual({ Food: 8 });
	expect(out.sold).toEqual([]);
	expect(out.saleCr).toBe(0);
	expect(out.deficits).toBe(i.deficits);
});

test("a seeded station corpus buys and immediately resells every supported item with all supply levels", () => {
	const measured = compareYard();
	expect(measured.hulls.map((h) => h.hull)).toEqual([...PURCHASABLE_HULL_IDS]);
	expect(measured.modules).toHaveLength(moduleRows().length);
	for (const item of [...measured.hulls, ...measured.modules]) {
		expect(item.arms.map((a) => a.supply)).toEqual([
			"empty",
			"partial",
			"full",
		]);
		for (const arm of item.arms)
			expect(arm.cycleCashDeltaCr).toBeLessThanOrEqual(0);
	}
});

test("every purchasable hull and catalogue fitting has a whole-tonne bill", () => {
	expect(bill()).toEqual([
		{ good: "Alloys", tonnes: 6 },
		{ good: "Machinery", tonnes: 2 },
		{ good: "Computers", tonnes: 1 },
	]);
	for (const hull of PURCHASABLE_HULL_IDS) {
		const alloys = Math.ceil(HULL_SPECS[hull].massT / 10);
		expect(yardBill({ hull })).toEqual([
			{ good: "Alloys", tonnes: alloys },
			{ good: "Machinery", tonnes: Math.ceil(alloys / 5) },
			{ good: "Computers", tonnes: 1 },
		]);
	}
	for (const row of moduleRows()) {
		const module = makeModule(row.kind, row.size, row.grade);
		expect(yardBill({ module })).toEqual([
			{ good: "Alloys", tonnes: row.size },
			...(row.grade === "A" ? [{ good: "Computers" as const, tonnes: 1 }] : []),
		]);
	}
	expect(yardBill({ hull: "voyager" })).toBeNull();
});

test("full, partial and empty supply price the same allocated tonnes", () => {
	const quote = (cargo: Record<string, number>) =>
		yardQuote({
			bill: bill(),
			listCr: 1000,
			resaleCr: 900,
			referenceCr: costs,
			cargo,
		});
	const empty = quote({});
	expect(empty.allocationCr).toBe(75);
	expect(empty.serviceCr).toBe(925);
	expect([empty.labourCr, empty.marginCr, empty.payCr]).toEqual([
		740, 185, 1000,
	]);
	expect(empty.components.map((c) => c.unitCr)).toEqual([
		[6, 6, 6, 6, 6, 6],
		[10, 10],
		[19],
	]);
	expect(empty.components.map((c) => c.missingT)).toEqual([6, 2, 1]);
	const full = quote({ Alloys: 6, Machinery: 2, Computers: 1 });
	expect(full.payCr).toBe(925);
	expect(full.components.map((c) => c.missingT)).toEqual([0, 0, 0]);
	const partial = quote({ Alloys: 2, Machinery: 1 });
	expect(partial.payCr).toBe(978);
	expect(partial.components.map((c) => [c.suppliedT, c.missingT])).toEqual([
		[2, 4],
		[1, 1],
		[0, 1],
	]);
	expect(quote({ Alloys: -2, Machinery: 0.5 }).payCr).toBe(1000);
});

test("nonpositive and narrow offers keep list and consume nothing", () => {
	for (const listCr of [-100, 0, 10, 25]) {
		const q = yardQuote({
			bill: bill(),
			listCr,
			resaleCr: Math.max(0, listCr * 0.9),
			referenceCr: costs,
			cargo: { Alloys: 6, Machinery: 2, Computers: 1 },
		});
		expect(q.payCr).toBe(Math.max(0, listCr));
		expect(q.allocationCr).toBe(0);
		expect(q.narrowSpread).toBe(true);
		expect(q.components.every((c) => c.suppliedT === 0)).toBe(true);
	}
});

test("shipyard quote consumes once before overflow, preserves refusals and default play", () => {
	const i = input();
	i.commander = {
		...i.commander,
		cargo: { Alloys: 10, Machinery: 2, Computers: 1 },
	};
	const offer = hullOffer(i, "freighter");
	expect(offer.accepted).toBe(true);
	expect(offer.manufacture?.components.map((c) => c.missingT)).toEqual([
		0, 0, 0,
	]);
	expect(offer.commander.cargo).toEqual({});
	expect(offer.commander.credits).toBe(i.commander.credits - offer.netCr);
	expect(offer.deficits).toBe(i.deficits);
	const bought = transactAtStation({
		...i,
		action: { type: "buy-hull", hull: "freighter" },
	});
	expect(bought.commander).toEqual(offer.commander);
	expect(bought.manufacture).toEqual(offer.manufacture);
	const repeat = hullOffer({ ...i, commander: offer.commander }, "freighter");
	expect(repeat.reason).toBe("hull-owned");
	expect(repeat.commander).toBe(offer.commander);
	const locked = hullOffer(
		{ ...i, rungs: { combat: 0, trade: 0, exploration: 0 } },
		"freighter",
	);
	expect(locked.reason).toBe("hull-locked");
	expect(locked.commander).toBe(i.commander);
	const legacy = hullOffer({ ...i, manufacture: undefined }, "freighter");
	expect(legacy.manufacture).toBeUndefined();
	expect(legacy.netCr).toBe(48_300);
	expect(legacy.commander.cargo).toEqual(i.commander.cargo);
	expect(hullOffer(i, "voyager")).toEqual(
		hullOffer({ ...i, manufacture: false }, "voyager"),
	);
});

test("visible module offer and transaction share contributions; reload keeps consumption", async () => {
	const i = input();
	i.commander = { ...i.commander, cargo: { Alloys: 1 } };
	const screen = outfittingScreen(i, "h1", "stock:pulse-laser/1/E");
	expect(screen.offer?.accepted).toBe(true);
	const terms = screen.offer!.manufacture!;
	expect(terms.payCr).toBeLessThan(screen.candidate!.row.priceCr);
	const html = outfittingBody(
		screen,
		{ freeT: 19, capacityT: 20, entrustedT: 0 },
		{ ly: 7, capacityLy: 7 },
	);
	expect(html).toContain(
		`BUY & FIT · ${terms.payCr.toLocaleString("en-US")} Cr`,
	);
	expect(html).toContain("Alloys: 1/1 t supplied, 0 t missing");
	expect(html).toContain(`Labour ${terms.labourCr} Cr`);
	const bought = transactAtStation({ ...i, action: screen.action! });
	expect(bought).toEqual(screen.offer!);
	expect(bought.commander.cargo).toEqual({});
	expect(bought.commander.credits).toBe(i.commander.credits - terms.payCr);
	expect(accountOf(bought.commander).bankedTrade).toBe(money.fromTicks(0n));
	const commander = {
		...newCommanderRecord("courier", { systemIndex: 0 }),
		state: bought.commander,
	};
	const envelope = { world: newWorld(47), commander };
	const wireReplay = parseSave(
		JSON.parse(JSON.stringify(serializeSave(envelope))),
	);
	const backend = memorySaveBackend();
	const store = new SaveStore({
		backend,
		locks: memorySlotLocks(),
		schedule: () => () => undefined,
		current: () => envelope,
	});
	await store.flush("quit");
	const reloaded = new SaveStore({
		backend,
		locks: memorySlotLocks(),
		schedule: () => () => undefined,
		current: () => envelope,
	});
	const save = await reloaded.load("default");
	expect(save).toEqual(wireReplay);
	expect(backend.writes).toBeGreaterThan(0);
	expect(save.commander.state).toEqual(bought.commander);
	const resumed = { ...i, commander: save.commander.state };
	const removed = transactAtStation({
		...resumed,
		action: { type: "remove-module", slot: "h1" },
	});
	const sold = transactAtStation({
		...resumed,
		commander: removed.commander,
		action: { type: "sell-recovered", index: 0 },
	});
	expect(sold.accepted).toBe(true);
	expect(sold.commander.credits).toBeLessThan(i.commander.credits);
	expect(accountOf(sold.commander).bankedTrade).toBe(money.fromTicks(0n));
	const again = transactAtStation({
		...resumed,
		commander: sold.commander,
		action: { type: "sell-recovered", index: 0 },
	});
	expect(again.reason).toBe("equipment-unavailable");
	expect(again.commander).toBe(sold.commander);
});
