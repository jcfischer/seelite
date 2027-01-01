import { freighterPilot } from "../scripts/lib/commander-fixture";
import { rungsOf } from "../src/ladder";
import { expect, test } from "bun:test";
import { dock, input, reload, funded, click } from "./helpers/yard";
import { gameWith } from "./lib/game-methods";
import { stationServices } from "../src/world-state";
import {
	custodyTonnesAboard,
	occupiedRescueBerths,
} from "../src/missing-shipment-hold";
import {
	shipyardScreen,
	transactAtStation,
	type ConsoleInput,
} from "../src/station-commerce";
import { yardCommerceEnvelope } from "../src/holdings";
import type { SaveEnvelope } from "../src/save-envelope";
import { outfittingScreen } from "../src/outfitting";
import { yardControls } from "../src/yard-controls";
import { QUANTITY_CAP } from "../src/market";

function eligiblePilot() {
	const start = dock();
	start.commander.state.credits = 500000;
	start.commander = freighterPilot(start.commander);
	return start;
}

function consoleAt(e: SaveEnvelope): ConsoleInput {
	const { station, stationKey, economy, displayTL, hullReach } = input(e);
	const game = gameWith(["consoleInput"], {
		stationServices,
		custodyTonnesAboard,
		occupiedRescueBerths,
	});
	Object.assign(game, {
		commander: e.commander.state,
		requests: e.commander.requests,
		world: { seed: e.world.seed, system: { record: { displayTL } } },
		commerceWorld: e.world,
		worldAtClock: () => e.world,
		stationCommits: { pending: false },
		rungs: () => rungsOf(e.commander.ladders),
		hullReachHere: hullReach,
	});
	return game.consoleInput({
		market: station,
		stationKey,
		economy,
		galaxyIndex: 0,
		envelope: e.world.galaxies[0],
		gameTimeMin: e.world.gameTime / 60,
	});
}

test("a pilot without a project buys a Freighter on the ordinary console and reloads the exact bill", () => {
	const start = eligiblePilot();
	const e = reload(start);
	const i = consoleAt(e);
	const offer = shipyardScreen(i).find((row) => row.hull === "freighter")!;
	expect(offer.netCr).toBe(48300);
	expect(
		offer.manufacture?.components.find((c) => c.good === "Alloys")?.missingT,
	).toBe(10);
	const plain = { type: "buy-hull", hull: "freighter" } as const;
	expect(transactAtStation({ ...i, action: plain }).reason).toBe(
		"offer-changed",
	);
	const action = { ...plain, ticket: offer.ticket };
	const saved = reload(yardCommerceEnvelope(e, i, action));
	expect(saved.commander.state.hull).toBe("freighter");
	expect(saved.commander.state.credits).toBe(451700);
	expect(consoleAt(saved).stockMovements).toEqual({
		Alloys: -10,
		Machinery: -2,
		Computers: -1,
	});
	expect(transactAtStation({ ...consoleAt(saved), action }).reason).toBe(
		"hull-owned",
	);
});

test("a saved project changes hull, returns all contributions on cancellation or takes the reviewed partial price", () => {
	const start = eligiblePilot();
	const step = (e: SaveEnvelope, label: string) =>
		reload(yardCommerceEnvelope(e, consoleAt(e), click(e, label)));
	const paid = reload(
		yardCommerceEnvelope(start, consoleAt(start), {
			type: "buy-commodity",
			commodity: "Alloys",
			quantity: 3,
		}),
	);
	expect(paid.commander.state.credits).toBe(499892);
	const opened = step(paid, "START PROJECT · MINER");
	const first = step(opened, "DEPOSIT 1 t Alloys · MINER");
	const transferred = step(first, "CONFIRM FREIGHTER");
	const last = step(transferred, "DEPOSIT 2 t Alloys · FREIGHTER");
	const i = consoleAt(last);
	const offers = shipyardScreen(i);
	const o = offers.find((row) => row.hull === "freighter")!;
	expect(yardControls(i, offers)).toContain("Outstanding 7 t");
	expect(o.netCr).toBe(48189);
	const cancelled = step(last, "CONFIRM CANCELLATION");
	const action = {
		type: "buy-hull",
		hull: "freighter",
		ticket: o.ticket,
	} as const;
	expect(() => yardCommerceEnvelope(cancelled, i, action)).toThrow(
		"yard-project",
	);
	const collect = (e: SaveEnvelope) => step(e, "RECLAIM 1 t Alloys");
	const returned = collect(collect(collect(cancelled)));
	expect(returned.commander.state).toEqual(paid.commander.state);
	expect(() => yardCommerceEnvelope(returned, i, action)).toThrow(
		"offer-changed",
	);
	const delivered = reload(yardCommerceEnvelope(last, i, action));
	expect(delivered.commander.state.credits).toBe(451703);
	expect(delivered.commander.state.yardProjects).toBeUndefined();
	expect(consoleAt(delivered).stockMovements?.Alloys).toBe(-7);
});

test("empty shelves refuse a hull without taking cargo, still fit an essential and reject unticketed equipment", () => {
	const start = eligiblePilot();
	const e = reload(funded(start, 1, "Machinery"));
	const i = {
		...consoleAt(e),
		stockMovements: { Alloys: -QUANTITY_CAP, Computers: -QUANTITY_CAP },
	};
	const row = shipyardScreen(i).find((o) => o.hull === "freighter")!;
	expect(row.shortages).toContain("10 t Alloys");
	const refused = transactAtStation({
		...i,
		action: { type: "buy-hull", hull: "freighter", ticket: row.ticket },
	});
	expect(refused.reason).toBe("insufficient-shelf");
	expect(refused.commander).toBe(e.commander.state);
	expect(
		transactAtStation({
			...i,
			action: { type: "buy-equipment", equipment: "Docking Computer" },
		}).reason,
	).toBe("offer-changed");
	const { action, offer } = outfittingScreen(
		i,
		"u1",
		"stock:docking-computer/1/E",
	);
	expect(offer?.accepted).toBe(true);
	expect(offer?.manufacture?.payCr).toBeGreaterThan(0);
	if (action?.type !== "buy-module") throw Error("missing docking computer");
	expect(
		transactAtStation({ ...i, action: { ...action, ticket: undefined } })
			.reason,
	).toBe("offer-changed");
	expect(offer?.commander.loadout.u1?.module).toBe("docking-computer");
	expect(offer?.commander.cargo).toEqual({ Machinery: 1 });
});
