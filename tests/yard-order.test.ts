import { encodeHullPress, hullPressNamed } from "../src/yard-order";
import { accountOf } from "../src/commodity-pools";
import { money } from "../src/exact-amount";
import { yardCommerceEnvelope } from "../src/holdings";
import type { SaveEnvelope } from "../src/save-envelope";
import {
	SaveStore,
	memorySaveBackend,
	memorySlotLocks,
	SAVE_COMMIT_TIMEOUT_MS,
} from "../src/save-store";
import {
	hullOffer,
	manufactureQuote,
	FIRST_ORE_NOTICE,
	canReserveFor,
	shipyardScreen,
	transactAtStation,
	type HullOffer,
} from "../src/station-commerce";
import { act, click, funded, reload, html, dock, input } from "./helpers/yard";
import { expect, test } from "bun:test";

test("the yard reports stock shortages without making a hull purchase", () => {
	const e = dock();
	e.commander.state.credits = 500000;
	const i = {
		...input(e),
		stockMovements: { Alloys: -1000, Machinery: -1000, Computers: -1000 },
	};
	const refused = hullOffer(i, "freighter");
	expect(refused.reason).toBe("insufficient-shelf");
	expect(canReserveFor(refused)).toBe(true);
	expect(refused.shortages).toEqual([
		"10 t Alloys",
		"2 t Machinery",
		"1 t Computers",
	]);
	expect(refused.commander).toBe(i.commander);
});

function rich() {
	const e = dock();
	e.commander.state.credits = 500000;
	return e;
}
function order(o: HullOffer, useHold = true) {
	return { type: "buy-hull", hull: o.hull, ticket: o.ticket, useHold } as const;
}
function staged(cost = 31.25) {
	const e = funded(rich(), 3, "Alloys", cost);
	const started = act(e, click(e, "START PROJECT · FREIGHTER"));
	const first = reload(
		act(started, click(started, "DEPOSIT 1 t Alloys · FREIGHTER")),
	);
	return reload(act(first, click(first, "DEPOSIT 2 t Alloys · FREIGHTER")));
}
test("both purchase choices spend reservations first and leave unselected basis afloat", () => {
	const e = funded(staged(), 8, "Alloys", 800);
	const i = input(e);
	const o = shipyardScreen(i).find((o) => o.hull === "freighter")!;
	expect(o.fromHold).toEqual(["7 t Alloys"]);
	const other = o.withoutHold!;
	expect(other.fromHold).toEqual([]);
	expect(other.netCr).toBeGreaterThan(o.netCr);
	expect(transactAtStation({ ...i, action: order(o, false) }).reason).toBe(
		"offer-changed",
	);
	for (const [offer, useHold] of [
		[o, true],
		[other, false],
	] as const) {
		const bought = reload(act(e, order(offer, useHold)));
		const c = bought.commander.state;
		expect(c.cargo).toEqual({ Alloys: useHold ? 1 : 8 });
		expect(accountOf(c).basis.Alloys.cost).toBe(
			money.fromNumber(useHold ? 100 : 800),
		);
		expect(c.credits).toBe(i.commander.credits - offer.netCr);
		expect(c.hull).toBe("freighter");
		expect(c.yardProjects).toBeUndefined();
		expect(
			bought.world.galaxies[0].freight?.stations[i.stationKey].goods,
		).toEqual({
			Machinery: -2,
			Computers: -1,
			...(useHold ? {} : { Alloys: -7 }),
		});
		expect(() => act(bought, order(offer, useHold))).toThrow("hull-owned");
	}
});
test("complete personal supply needs no shelf and pays only labour and margin less trade-in", () => {
	const i = {
		...input(
			funded(funded(funded(rich(), 10), 2, "Machinery"), 1, "Computers"),
		),
		stockMovements: { Alloys: -63, Machinery: -63, Computers: -63 },
	};
	const o = hullOffer(i, "freighter");
	const terms = o.manufacture!;
	expect(
		manufactureQuote(
			i,
			{ hull: o.hull },
			{ listCr: o.listCr, resaleCr: terms.resaleCr },
		),
	).toEqual(terms);
	expect(o.netCr).toBe(terms.labourCr + terms.marginCr - o.tradeInCr);
	expect(transactAtStation({ ...i, action: order(o) })).toMatchObject({
		accepted: true,
		manufacture: terms,
		stockTrades: [],
		commander: { credits: i.commander.credits - o.netCr, cargo: {} },
	});
	expect(o.commander.cargo).toEqual({});
	expect(
		shipyardScreen(i).find((o) => o.hull === "freighter")!.withoutHold?.reason,
	).toBe("insufficient-shelf");
});
test("a cheaper hull pays the difference once with no project and preserves an unrelated order", () => {
	for (const e of [rich(), staged()]) {
		const i = input(e);
		const o = hullOffer(i, "interceptor");
		expect(o.netCr).toBe(-11500);
		const bought = reload(act(e, order(o)));
		expect(bought.commander.state.credits).toBe(i.commander.credits + 11500);
		expect(bought.commander.state.yardProjects).toEqual(
			i.commander.yardProjects,
		);
		expect(
			bought.world.galaxies[0].freight?.stations[i.stationKey].goods,
		).toEqual({ Alloys: -6, Machinery: -2, Computers: -1 });
		expect(() => act(bought, order(o))).toThrow("hull-owned");
	}
});
test("stale orders and service, berth, reach, gate and shelf refusals preserve the ship and project", () => {
	const e = staged();
	const i = input(e);
	const before = reload(e);
	const o = hullOffer(i, "freighter");
	const action = order(o);
	const refused = (changed: Partial<typeof i>, reason: HullOffer["reason"]) => {
		const result = transactAtStation({ ...i, ...changed, action });
		expect(result.reason).toBe(reason);
		expect(result.commander).toBe(changed.commander ?? i.commander);
		return result;
	};
	refused({ commander: funded(e, 1).commander.state }, "offer-changed");
	refused({ commander: staged(12).commander.state }, "offer-changed");
	refused({ stationKey: input(dock(1)).stationKey }, "offer-changed");
	refused({ services: { exclusive: false } }, "exclusive-damaged");
	refused({ occupiedRescueBerths: ["u1"] }, "berth-occupied");
	refused(
		{ hullReach: () => ({ ok: false, refusal: "no-reach" }) },
		"no-reach",
	);
	refused({ rungs: { trade: 0, combat: 0, exploration: 0 } }, "hull-locked");
	refused({ entrustedT: 1000 }, "hull-hold");
	expect(
		refused({ stockMovements: { Alloys: -63 } }, "insufficient-shelf")
			.shortages,
	).toEqual(["7 t Alloys"]);
	expect(
		transactAtStation({ ...i, action: { ...action, ticket: undefined } })
			.reason,
	).toBe("offer-changed");
	expect(html(e)).toContain("CANCEL");
	expect(e).toEqual(before);
});
test("an uncertain purchase adopts one hull and stock write, including the launch checkpoint after death", async () => {
	let live = staged();
	const original = live;
	const i = input(live);
	const o = hullOffer(i, "freighter");
	const action = order(o);
	const backend = memorySaveBackend();
	const timers: (() => void)[] = [];
	const store = new SaveStore({
		backend,
		locks: memorySlotLocks(),
		current: () => live,
		schedule: (fn, ms) => {
			if (ms === SAVE_COMMIT_TIMEOUT_MS) timers.push(fn);
			return () => {};
		},
	});
	await store.flush("dock");
	let adopted = 0;
	const op = {
		txSeq: 0,
		checkpoint: true,
		apply: (e: SaveEnvelope) => yardCommerceEnvelope(e, i, action),
		adopt: (e: SaveEnvelope) => {
			adopted++;
			live = e;
		},
	};
	backend.failNextWrite();
	expect(await store.commit(op)).toBe("failed");
	backend.hangNextWriteApplied();
	backend.failNextRead();
	const saving = store.commit(op);
	await Bun.sleep(0);
	for (const fire of timers.splice(0)) fire();
	expect(await saving).toBe("uncertain");
	expect(
		transactAtStation({ ...i, commitPending: store.commitUnsettled, action })
			.reason,
	).toBe("commit-pending");
	expect(live).toBe(original);
	backend.release();
	await store.settled();
	expect(adopted).toBe(1);
	expect(await store.commit(op)).toBe("stale");
	const durable = await store.load("default");
	const restored = await store.revertToLastDocked(live.commander, "eject");
	for (const e of [durable, restored!]) {
		expect(e.commander.state.hull).toBe("freighter");
		expect(e.commander.state.yardProjects).toBeUndefined();
		expect(e.commander.state.credits).toBe(i.commander.credits - o.netCr);
		expect(e.world.galaxies[0].freight?.stations[i.stationKey].goods).toEqual({
			Alloys: -7,
			Machinery: -2,
			Computers: -1,
		});
	}
});
test("a project opened since the quote requires a fresh order even at the same price", () => {
	const e = rich();
	const i = input(e);
	const o = hullOffer(i, "freighter");
	const now = input(act(e, click(e, "START PROJECT · FREIGHTER")));
	expect(hullOffer(now, "freighter").netCr).toBe(o.netCr);
	expect(transactAtStation({ ...now, action: order(o) }).reason).toBe(
		"offer-changed",
	);
	const misplaced = {
		...i,
		station: { ...i.station, phaseMin: i.station.phaseMin + 1 },
	};
	expect(
		transactAtStation({
			...misplaced,
			action: order(hullOffer(misplaced, "freighter")),
		}).reason,
	).toBe("hull-unavailable");
});
test("ore overflow keeps its notice and adds back stock alongside the hull materials", () => {
	const good = "Silicate ore POOR";
	const i = input(funded(dock(), 19, good));
	for (const options of [
		{ manufacture: false },
		{ manufacture: false, stockDeficits: {} },
		{ manufacture: true },
	]) {
		const station = { ...i, ...options };
		const o = hullOffer(station, "interceptor");
		const bought = transactAtStation({ ...station, action: order(o) });
		if (!bought.accepted) throw Error(bought.reason);
		expect(bought.notice).toBe(FIRST_ORE_NOTICE);
		const sale = { station: i.stationKey, good, units: 11 };
		if (options.manufacture)
			expect(bought.stockTrades).toEqual([
				{ station: i.stationKey, good: "Alloys", units: -6 },
				{ station: i.stationKey, good: "Machinery", units: -2 },
				{ station: i.stationKey, good: "Computers", units: -1 },
				sale,
			]);
		else
			expect(bought.stockTrades).toEqual(
				options.stockDeficits ? [sale] : undefined,
			);
	}
});

test("the button sends only recognised plain hulls or complete signed-off choices", () => {
	const offer = hullOffer(input(funded(rich(), 1)), "freighter");
	for (const useHold of [true, false]) {
		const encoded = encodeHullPress(offer, useHold);
		expect(hullPressNamed(encoded)).toEqual(order(offer, useHold));
	}
	const legacy = hullOffer(
		{ ...input(rich()), manufacture: false },
		"freighter",
	);
	expect(encodeHullPress(legacy, true)).toBe("freighter");
	expect(hullPressNamed("freighter")).toEqual({
		type: "buy-hull",
		hull: "freighter",
	});
	for (const raw of [
		"{",
		"null",
		"patrol",
		JSON.stringify({ hull: "patrol", ticket: "t", useHold: true }),
		JSON.stringify({ hull: "miner", ticket: 7, useHold: true }),
		JSON.stringify({ hull: "miner", ticket: "t", useHold: 0 }),
	])
		expect(hullPressNamed(raw)).toBeUndefined();
});
