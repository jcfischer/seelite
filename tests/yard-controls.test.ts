import { expect, test } from "bun:test";
import { yardActionNamed, yardControls } from "../src/yard-controls";
import { carrierKey } from "../src/carrier-key";
import { TOP_RUNGS } from "../src/ladder";
import { marketStationOf } from "../src/market";
import {
	hullOffer,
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
		{ type: "yard-cancel" },
		{ type: "yard-deposit", hull: "freighter", good: "Alloys", quantity: 0.5 },
		{ type: "yard-reclaim", good: "Alloys", quantity: 1 },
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
