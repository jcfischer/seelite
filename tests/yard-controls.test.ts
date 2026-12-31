import { expect, test } from "bun:test";
import { yardActionNamed, yardControls } from "../src/yard-controls";
import { carrierKey } from "../src/carrier-key";
import { TOP_RUNGS } from "../src/ladder";
import { marketStationOf } from "../src/market";
import {
	canReserveFor,
	hullOffer,
	isYardActionType,
	newCommander,
	type ConsoleInput,
} from "../src/station-commerce";
import { depositYard, cancelYard } from "../src/yard-custody";

const input = (): ConsoleInput => ({
	manufacture: true,
	yardLocation: { seed: 47, galaxyIndex: 0 },
	commander: {
		...newCommander("courier"),
		cargo: { Alloys: 1 },
		credits: 100000,
	},
	station: marketStationOf(
		{
			type: "shipyard",
			localCarrierId: "station-shipyard",
			blackMarket: false,
		},
		47,
	),
	stationKey: carrierKey(0, "station-shipyard"),
	deficits: {},
	economy: 3,
	displayTL: 14,
	gameTimeMin: 0,
	entrustedT: 0,
	rungs: TOP_RUNGS,
	hullReach: () => ({ ok: true, systems: 5 }),
});
test("yard controls disclose the project and route native quantities through station action payloads", () => {
	let i = input();
	const offers = [hullOffer(i, "freighter")];
	const html = yardControls(i, offers);
	expect(html).toContain("Prices are confirmed at purchase.");
	expect(html).toContain("DEPOSIT 1 t Alloys · FREIGHTER");
	expect(yardControls({ ...i, manufacture: false }, offers)).toBe("");
	expect(yardControls({ ...i, yardLocation: undefined }, offers)).toBe("");
	i = {
		...i,
		commander: depositYard(i.commander, {
			galaxyIndex: 0,
			station: i.stationKey,
			hull: "freighter",
			good: "Alloys",
			quantity: 1,
		})!,
	};
	const opened = yardControls(i, offers);
	expect(opened).toContain("Alloys: 1 t deposited");
	expect(opened).toContain("CANCEL PROJECT");
	expect(opened).not.toContain("DEPOSIT 1 t Alloys");
	i = {
		...i,
		commander: cancelYard(i.commander, i.commander.yardProjects![0]),
	};
	const returns = yardControls(i, offers);
	expect(returns).toContain("Alloys: 1 t reclaimable");
	expect(returns).toContain("RECLAIM 1 t Alloys");
	expect(returns).not.toContain("CANCEL PROJECT");
	expect(returns).not.toContain("DEPOSIT");
});
test("the action decoder refuses malformed, mismatched and non-purchasable payloads", () => {
	for (const action of [
		{ type: "yard-cancel", ticket: "a" },
		{ type: "yard-deposit", hull: "freighter", good: "Alloys", quantity: 0.5 },
		{ type: "yard-reclaim", good: "Alloys", quantity: 1, ticket: "b" },
	] as const)
		expect(yardActionNamed(action.type, JSON.stringify(action))).toEqual(
			action,
		);
	for (const value of [
		"{",
		"null",
		"0",
		JSON.stringify({ type: "other" }),
		JSON.stringify({
			type: "yard-deposit",
			hull: "voyager",
			good: "Alloys",
			quantity: 1,
		}),
		JSON.stringify({
			type: "yard-deposit",
			hull: "freighter",
			good: 3,
			quantity: 1,
		}),
		JSON.stringify({
			type: "yard-deposit",
			hull: "freighter",
			good: "Alloys",
			quantity: 0,
		}),
	])
		expect(yardActionNamed("yard-deposit", value)).toBeNull();
});

const actions = (html: string) => {
	const result = [
		...html.matchAll(
			/data-live-station-action="([^"]*)" data-live-station-name="([^"]*)"/g,
		),
	].map((m) => {
		const decoded = yardActionNamed(
			m[1],
			m[2].replaceAll("&quot;", '"').replaceAll("&amp;", "&"),
		);
		expect(decoded).not.toBeNull();
		return decoded!;
	});
	const stray = html
		.replace(
			/<summary>[\s\S]*?<\/summary>|<p>[\s\S]*?<\/p>|<button[\s\S]*?<\/button>/g,
			"",
		)
		.replace(/<[^>]*>/g, "")
		.trim();
	expect(stray).toBe("");
	return result;
};

test("each rendered button carries the selected hull, good and bounded quantity", async () => {
	const { yardBill } = await import("../src/yard-terms");
	let i = input();
	const bill = yardBill({ hull: "freighter" })![0].tonnes;
	i = { ...i, commander: { ...i.commander, cargo: { Alloys: bill + 0.5 } } };
	i = {
		...i,
		commander: depositYard(i.commander, {
			galaxyIndex: 0,
			station: i.stationKey,
			hull: "freighter",
			good: "Alloys",
			quantity: bill - 0.25,
		})!,
	};
	const offers = [hullOffer(i, "freighter"), hullOffer(i, "miner")];
	expect(actions(yardControls(i, offers))).toEqual([
		{ type: "yard-deposit", hull: "freighter", good: "Alloys", quantity: 0.25 },
		{ type: "yard-switch", hull: "miner", ticket: expect.any(String) },
		{ type: "yard-cancel", ticket: expect.any(String) },
	]);
	const p = i.commander.yardProjects![0];
	i = { ...i, commander: cancelYard(i.commander, p) };
	const returned = actions(yardControls(i, offers));
	expect(returned.every((a) => a.type === "yard-reclaim")).toBe(true);
	expect(returned).toContainEqual({
		type: "yard-reclaim",
		ticket: expect.any(String),
		good: "Alloys",
		quantity: 1,
	});
	i = input();
	const reserved = depositYard(i.commander, {
		galaxyIndex: 0,
		station: i.stationKey,
		hull: "freighter",
		good: "Alloys",
		quantity: 0.25,
	})!;
	i = { ...i, commander: cancelYard(reserved, reserved.yardProjects![0]) };
	expect(actions(yardControls(i, offers))).toEqual([
		{
			type: "yard-reclaim",
			good: "Alloys",
			quantity: 0.25,
			ticket: expect.any(String),
		},
	]);
});

test("deposit controls admit the three reservable refusals and omit locked, owned and legacy offers", () => {
	const i = input();
	const offer = hullOffer(i, "freighter");
	for (const reason of [
		"insufficient-credits",
		"hull-hold",
		"berth-occupied",
	] as const) {
		const held = { ...offer, accepted: false as const, reason };
		expect(canReserveFor(held)).toBe(true);
		expect(actions(yardControls(i, [held]))).toEqual([
			{ type: "yard-start", hull: "freighter", yard: "0/0:station-shipyard" },
			{ type: "yard-deposit", hull: "freighter", good: "Alloys", quantity: 1 },
		]);
	}
	expect(canReserveFor(offer)).toBe(true);
	for (const reason of [
		"hull-locked",
		"hull-owned",
		"no-reach",
		"hull-mounts",
		"exclusive-damaged",
	] as const) {
		const unreservable = { ...offer, accepted: false as const, reason };
		expect(canReserveFor(unreservable)).toBe(false);
		expect(actions(yardControls(i, [unreservable]))).toEqual([]);
	}
	expect(
		actions(
			yardControls(i, [hullOffer({ ...i, manufacture: false }, "freighter")]),
		),
	).toEqual([]);
	expect(actions(yardControls(i, []))).toEqual([]);
});

test("action type matching is checked before cancel and unsupported actions remain refused", () => {
	const payload = JSON.stringify({
		type: "yard-reclaim",
		hull: "freighter",
		good: "Alloys",
		quantity: 1,
	});
	expect(yardActionNamed("yard-cancel", payload)).toBeNull();
	expect(
		yardActionNamed(
			"unknown",
			JSON.stringify({
				type: "unknown",
				hull: "freighter",
				good: "Alloys",
				quantity: 1,
			}),
		),
	).toBeNull();
	for (const raw of ["null", "0", '"yard-cancel"', "{", "[]"])
		expect(yardActionNamed("yard-cancel", raw)).toBeNull();
	for (const type of ["yard-deposit", "yard-reclaim", "yard-cancel"])
		expect(isYardActionType(type)).toBe(true);
	for (const type of [
		"buy-hull",
		"buy-commodity",
		"sell-commodity",
		"",
		undefined,
	])
		expect(isYardActionType(type)).toBe(false);
});
