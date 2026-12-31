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
	shipyardScreen,
	transactAtStation,
	type HullOffer,
} from "../src/station-commerce";
import { act, click, funded, reload, html } from "./helpers/yard";
import { expect, test } from "bun:test";
import { dock, input } from "./helpers/yard";
import { hullOffer } from "../src/station-commerce";

test("the yard reports stock shortages without making a hull purchase", () => {
	const e = dock();
	e.commander.state.credits = 500000;
	const i = {
		...input(e),
		stockMovements: { Alloys: -1000, Machinery: -1000, Computers: -1000 },
	};
	const refused = hullOffer(i, "freighter");
	expect(refused.reason).toBe("insufficient-shelf");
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
function staged() {
	const e = funded(rich(), 3);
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
	expect(o.netCr).toBe(terms.labourCr + terms.marginCr - o.tradeInCr);
	expect(transactAtStation({ ...i, action: order(o) })).toMatchObject({
		accepted: true,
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
