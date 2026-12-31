import { expect, test } from "bun:test";
import { carrierKey } from "../src/carrier-key";
import { generateGalaxy } from "../src/galaxy";
import { generateContents } from "../src/system";
import { TOP_RUNGS, emptyPending } from "../src/ladder";
import { marketStationOf } from "../src/market";
import { outfittingScreen } from "../src/outfitting";
import { outfittingBody } from "../src/outfitting-view";
import {
	transactAtStation,
	newCommander,
	type ConsoleInput,
	type StationAction,
} from "../src/station-commerce";
import { accountOf, acquire, withAccount } from "../src/commodity-pools";
import { money } from "../src/exact-amount";
import { yardCommerceEnvelope, adoptYardCommerce } from "../src/holdings";
import { makeModule, stepFuelScoop } from "../src/loadout";
import { moduleOrder, moduleTicket } from "../src/module-order";
import { guaranteedModule } from "../src/module-stock";
import {
	newCommanderRecord,
	serializeSave,
	parseSave,
	type SaveEnvelope,
} from "../src/save-envelope";
import {
	SAVE_COMMIT_TIMEOUT_MS,
	SaveStore,
	memorySaveBackend,
	memorySlotLocks,
} from "../src/save-store";
import { refusalSentence } from "../src/station-console";
import { newWorld, commitFreight } from "../src/world-state";

const record = generateGalaxy(27, 0).systems[25];
const refinery = generateContents(record).stations.find(
	(s) => s.type === "refinery",
)!;
const stationKey = carrierKey(record.index, refinery.localCarrierId);
const input = (): ConsoleInput => ({
	manufacture: true,
	yardLocation: { seed: 27, galaxyIndex: 0 },
	commander: { ...newCommander("courier"), credits: 100000 },
	deficits: {},
	station: marketStationOf(refinery, 27),
	stationKey,
	stockMovements: { Alloys: -63, Computers: -63 },
	economy: record.economy,
	displayTL: record.displayTL,
	gameTimeMin: 0,
	entrustedT: 0,
	rungs: TOP_RUNGS,
	hullReach: () => ({ ok: true, systems: 1 }),
});
const upgrade = (i: ConsoleInput) =>
	outfittingScreen(i, "u1", "stock:docking-computer/1/A");
test("an exhausted refinery quotes its missing inputs and cannot manufacture a grade A fitting", () => {
	const i = input();
	const screen = upgrade(i);
	expect(screen.offer?.accepted).toBe(false);
	expect(screen.offer?.commander).toBe(i.commander);
	const html = outfittingBody(
		screen,
		{ freeT: 20, capacityT: 20, entrustedT: 0 },
		{ ly: 7, capacityLy: 7 },
	);
	expect(html).toContain("Station short 1 t Alloys, 1 t Computers");
	expect(html).toContain("1 t Alloys");
	expect(html).toContain("1 t Computers");
	expect(html).not.toContain("BUY & FIT");
});

function supply(alloys: number, computers: number) {
	const i = input();
	let account = accountOf(i.commander);
	if (alloys)
		account = acquire(account, "Alloys", alloys, money.fromNumber(17));
	if (computers)
		account = acquire(account, "Computers", computers, money.fromNumber(31));
	return { ...i, commander: withAccount(i.commander, account) };
}
function envelope(i: ConsoleInput): SaveEnvelope {
	let world = newWorld(27);
	for (const [good, units] of Object.entries(i.stockMovements ?? {}))
		world = commitFreight(world, 0, undefined, {
			kind: "trade",
			station: stationKey,
			good,
			units,
		}).world;
	return {
		world,
		commander: {
			...newCommanderRecord("courier", {
				systemIndex: record.index,
				galaxyIndex: 0,
			}),
			dockedAt: stationKey,
			state: i.commander,
		},
	};
}
const act = (i: ConsoleInput, action: StationAction) =>
	transactAtStation({ ...i, action });
const buy = (i: ConsoleInput, slot: string, id: string) =>
	outfittingScreen(i, slot, "stock:" + id).offer!;

test("full personal supply needs a current confirmation, consumes exact shares and cannot pay on refit or resale", () => {
	const i = supply(1, 1);
	const { action, offer } = upgrade(i);
	if (!offer?.accepted || action?.type !== "buy-module")
		throw Error("upgrade missing");
	expect(offer.stockTrades).toEqual([]);
	expect(offer.commander.cargo).toEqual({});
	expect(offer.commander.loadout.u1).toMatchObject({
		module: "docking-computer",
		grade: "A",
	});
	expect<bigint>(accountOf(offer.commander).cash).toBe(
		accountOf(i.commander).cash -
			money.fromNumber(offer.manufacture!.serviceCr),
	);
	expect(accountOf(offer.commander).bankedTrade).toBe(money.fromNumber(0));
	const html = outfittingBody(
		upgrade(i),
		{ freeT: 18, capacityT: 20, entrustedT: 0 },
		{ ly: 7, capacityLy: 7 },
	);
	expect(html).toContain("BUY & FIT");
	expect(html).toContain("Alloys: 1/1 t supplied");
	expect(html).toContain("ticket");
	for (const changed of [
		{ ...i, commander: offer.commander },
		supply(1, 0),
		{ ...i, stationKey: carrierKey(3, refinery.localCarrierId) },
	]) {
		expect(act(changed, action).reason).toBe("offer-changed");
	}
	expect(act(i, { ...action, ticket: undefined }).accepted).toBe(false);
	const removed = act(
		{ ...i, commander: offer.commander },
		{ type: "remove-module", slot: "u1" },
	);
	expect(removed.accepted).toBe(true);
	const carried = { ...i, commander: removed.commander };
	const refit = act(carried, { type: "fit-recovered", index: 0, slot: "u1" });
	expect(refit.accepted).toBe(true);
	expect(refit.manufacture).toBeUndefined();
	expect(refit.commander.credits).toBe(offer.commander.credits);
	const sold = act(carried, { type: "sell-recovered", index: 0 });
	expect(sold.accepted).toBe(true);
	expect(sold.commander.credits).toBeLessThan(i.commander.credits);
});

test("the switch, stock, slot, ladder and full-hold refusals precede any charge", () => {
	const i = input();
	const action = upgrade(i).action!;
	if (action.type !== "buy-module") throw Error("missing module");
	const control = upgrade({ ...i, manufacture: false }).offer!;
	expect(control.accepted).toBe(true);
	expect(control.manufacture).toBeUndefined();
	expect(act(i, { ...action, slot: "h1" }).reason).toBe("module-slot");
	expect(
		act(i, { ...action, module: makeModule("power-plant", 1, "A") }).reason,
	).toBe("equipment-unavailable");
	expect(
		act({ ...i, rungs: { ...TOP_RUNGS, exploration: 0 } }, action).reason,
	).toBe("equipment-locked");
	expect(buy({ ...i, entrustedT: 20 }, "h1", "pulse-laser/1/E").reason).toBe(
		"cargo-full",
	);
	expect(i.commander.credits).toBe(100000);
	const partial = supply(1, 0);
	expect(upgrade(partial).offer).toMatchObject({
		accepted: false,
		reason: "insufficient-shelf",
		shortages: ["1 t Computers"],
		commander: partial.commander,
	});
});

test("basic service reserve does not create tradable stock, credit, or a resale profit", () => {
	const i = { ...input(), rungs: { combat: 0, trade: 0, exploration: 0 } };
	for (const kind of [
		"pulse-laser",
		"cargo-rack",
		"cargo-scoop",
		"rescue-berth",
		"fuel-tank",
		"power-plant",
	] as const)
		expect(guaranteedModule(makeModule(kind, 1))).toBe(true);
	expect(guaranteedModule(makeModule("cargo-rack", 2))).toBe(false);
	expect(guaranteedModule(makeModule("cargo-rack", 1, "D"))).toBe(false);
	expect(guaranteedModule(makeModule("shield-booster", 1))).toBe(false);
	for (const [slot, id] of [
		["i2", "cargo-scoop/1/E"],
		["u1", "docking-computer/1/E"],
		["u1", "rescue-berth/1/E"],
	]) {
		const fitted = buy(i, slot, id);
		if (!fitted.accepted) throw Error(fitted.reason);
		expect(fitted.stockTrades).toEqual([]);
		expect(accountOf(fitted.commander).bankedTrade).toBe(money.fromNumber(0));
		const removed = act(
			{ ...i, commander: fitted.commander },
			{ type: "remove-module", slot },
		);
		const sold = act(
			{ ...i, commander: removed.commander },
			{ type: "sell-recovered", index: 0 },
		);
		expect(sold.accepted).toBe(true);
		expect(sold.commander.credits).toBeLessThan(i.commander.credits);
	}
	const terms = buy(i, "i2", "cargo-scoop/1/E").manufacture!;
	expect(
		moduleOrder(i, makeModule("long-range-scanner", 1), terms).shortages,
	).toEqual([]);
	expect(
		moduleOrder(i, makeModule("shield-booster", 1), terms).shortages,
	).toEqual(["1 t Alloys"]);
	expect(
		buy({ ...i, stockMovements: undefined }, "i2", "cargo-scoop/1/E"),
	).toMatchObject({
		stockTrades: [{ station: stationKey, good: "Alloys", units: -1 }],
	});
	expect(
		act(
			{ ...i, commander: { ...i.commander, fuelLy: 1 } },
			{ type: "buy-fuel" },
		).commander.fuelLy,
	).toBe(7);
});

test("an installed scoop still needs power for a skim", () => {
	const i = supply(1, 0);
	for (const rec of generateGalaxy(27, 0).systems) {
		const yard = generateContents(rec).stations.find(
			(s) => s.type === "refinery",
		);
		if (!yard) continue;
		const offer = buy(
			{
				...i,
				station: marketStationOf(yard, 27),
				stationKey: carrierKey(rec.index, yard.localCarrierId),
				economy: rec.economy,
				displayTL: rec.displayTL,
			},
			"i1",
			"fuel-scoop/1/E",
		);
		if (!offer?.accepted) continue;
		const skim = {
			hull: offer.commander.hull,
			loadout: offer.commander.loadout,
			fuelLy: 1,
			rOverR: 1.2,
			cruising: true,
			dt: 1,
		};
		expect(stepFuelScoop({ ...skim, energy: 0 })).toEqual({
			filling: false,
			fuelLy: 1,
			energy: 0,
		});
		expect(stepFuelScoop({ ...skim, energy: 50 }).filling).toBe(true);
		return;
	}
	throw Error("No scoop sold");
});

test("the committed shelf, cash and personal share survive one failed save, retry, duplicate and reload", async () => {
	const i = { ...supply(1, 0), stockMovements: { Alloys: -30, Computers: 1 } };
	const screen = upgrade(i);
	const action = screen.action!;
	expect(screen.offer).toMatchObject({
		accepted: true,
		stockTrades: [{ station: stationKey, good: "Computers", units: -1 }],
	});
	expect(() => yardCommerceEnvelope(envelope(supply(1, 0)), i, action)).toThrow(
		"offer-changed",
	);
	let live = envelope(i);
	const original = live;
	const backend = memorySaveBackend();
	const timers: (() => void)[] = [];
	const store = new SaveStore({
		backend,
		locks: memorySlotLocks(),
		schedule: (fn, ms) => {
			if (ms === SAVE_COMMIT_TIMEOUT_MS) timers.push(fn);
			return () => {};
		},
		current: () => live,
	});
	await store.flush("dock");
	if (!screen.offer?.accepted) throw Error("no purchase");
	const { stockTrades } = screen.offer;
	let adoptions = 0;
	const op = {
		txSeq: 0,
		checkpoint: true,
		apply: (e: SaveEnvelope) => yardCommerceEnvelope(e, i, action),
		adopt: (e: SaveEnvelope) => {
			const c = live.commander;
			const adopted = adoptYardCommerce(
				{
					commander: c.state,
					ladders: c.ladders,
					requests: c.requests,
					ladderPending: emptyPending(),
				},
				live.world,
				e,
				0,
				{ action, stockTrades },
			);
			adoptions++;
			live = {
				commander: { ...e.commander, state: adopted.holdings.commander },
				world: adopted.world,
			};
		},
	};
	backend.failNextWrite();
	expect(await store.commit(op)).toBe("failed");
	expect(live).toBe(original);
	backend.hangNextWriteApplied();
	backend.failNextRead();
	const uncertain = store.commit(op);
	await Bun.sleep(0);
	for (const fire of timers.splice(0)) fire();
	expect(await uncertain).toBe("uncertain");
	expect(
		act({ ...i, commitPending: store.commitUnsettled }, action).reason,
	).toBe("commit-pending");
	expect(live).toBe(original);
	backend.release();
	await store.settled();
	expect(adoptions).toBe(1);
	expect(await store.commit(op)).toBe("stale");
	const saved = parseSave(JSON.parse(JSON.stringify(serializeSave(live))));
	expect(saved.commander.state.loadout.u1?.grade).toBe("A");
	expect(saved.commander.state.cargo).toEqual({});
	expect(saved.commander.state.credits).toBe(
		i.commander.credits - screen.offer!.manufacture!.payCr,
	);
	expect(saved.world.galaxies[0].freight?.stations[stationKey].goods).toEqual({
		Alloys: -30,
	});
	const durable = await store.load("default");
	expect(durable.world.galaxies[0].freight).toEqual(
		saved.world.galaxies[0].freight,
	);
	expect(durable.commander.state).toEqual(saved.commander.state);
});

test("confirmed shares and the actual remainder are checked independently of price", () => {
	const i = supply(1, 1);
	const { action, offer } = upgrade(i);
	if (action?.type !== "buy-module") throw Error("missing upgrade");
	const terms = offer!.manufacture!;
	const ticket = moduleTicket(i, action.slot, action.module, {
		...terms,
		components: terms.components.map((c) => ({ ...c, suppliedT: 0 })),
	});
	expect(act(i, { ...action, ticket }).reason).toBe("offer-changed");
	expect(
		refusalSentence("offer-changed", {
			capacityT: 20,
			freeT: 18,
			entrustedT: 0,
		}),
	).toContain("review the quote");
	expect(
		act(
			{ ...i, displayTL: 15 },
			{ type: "buy-equipment", equipment: "Docking Computer" },
		).reason,
	).toBe("offer-changed");
	expect(
		act({ ...i, yardLocation: undefined }, { ...action, ticket: undefined })
			.accepted,
	).toBe(true);
	expect(
		act(
			{ ...i, displayTL: 15, yardLocation: undefined },
			{ type: "buy-equipment", equipment: "Docking Computer" },
		).accepted,
	).toBe(true);
	const larger = makeModule("fuel-tank", 2, "D");
	const twoTonnes = {
		...terms,
		components: [
			{ ...terms.components[0], tonnes: 2, suppliedT: 0, missingT: 2 },
		],
	};
	expect(
		moduleOrder({ ...i, stockMovements: { Alloys: -29 } }, larger, twoTonnes),
	).toEqual({
		shortages: ["1 t Alloys"],
		stockTrades: [{ station: stationKey, good: "Alloys", units: -1 }],
	});
	const elsewhere = commitFreight(newWorld(27), 0, undefined, {
		kind: "trade",
		station: carrierKey(3, refinery.localCarrierId),
		good: "Alloys",
		units: 1,
	}).world;
	expect(
		yardCommerceEnvelope({ ...envelope(i), world: elsewhere }, i, action)
			.commander.state.loadout.u1?.grade,
	).toBe("A");
});

test("an in-flight reserve order cannot silently change to public stock at the same price", () => {
	const i = input();
	const starter = outfittingScreen(i, "i2", "stock:cargo-scoop/1/E").action!;
	const stocked = { ...i, stockMovements: undefined };
	expect(act(i, starter)).toMatchObject({ accepted: true, stockTrades: [] });
	expect(act(stocked, starter).reason).toBe("offer-changed");
	expect(() => yardCommerceEnvelope(envelope(stocked), i, starter)).toThrow(
		"offer-changed",
	);
});
