import { expect, test } from "bun:test";
import { yardControls } from "../src/yard-controls";
import { StationCommits } from "../src/station-commit";
import { gameWith } from "./lib/game-methods";

const CONTEXT = {
	station: { id: "refinery" },
	market: { type: "refinery", phaseMin: 0 },
	envelope: { deficits: {} },
	stationKey: "0:refinery",
	economy: 0,
	gameTimeMin: 0,
};

function dockedConsole() {
	const market = { changed: false, priceCr: 30 };
	const save = { commitUnsettled: false, commit: async () => "committed" };
	const commits = new StationCommits({
		saveStore: () => save as never,
		docked: () => true,
	});
	const game = gameWith(["stationConsoleState"], {
		yardControls,
		commanderHold: () => ({ capacityT: 20 }),
		custodyTonnesAboard: () => 0,
		equipmentNames: () => [],
		holdSummary: () => ({ lines: [], usedT: 0, capacityT: 20 }),
		marketDisplayChanged: () => market.changed,
		marketEpoch: () => 0,
		pilotGoods: () => ({}),
		equipmentScreen: () => [],
		outfittingScreen: () => ({ payCr: market.priceCr }),
		shipyardScreen: () => [{ payCr: market.priceCr }],
		stationMarketScreen: () => [],
		stationServiceStatus: (_services: unknown, message: string | null) => ({
			message,
			notice: null,
		}),
	});
	Object.assign(game, {
		commander: { hull: "courier", credits: 0, loadout: {}, fuelLy: 0 },
		consoleInput: () => ({ services: {} }),
		dock: { stationId: "refinery" },
		nameOfStation: () => "Refinery",
		refinery: { key: "idle", console: () => null },
		rungs: () => ({}),
		stationCommits: commits,
		stationConsoleCache: null,
		stationConsoleCacheKey: null,
		stationConsoleMessage: null,
		stationConsoleRevision: 0,
		stationConsoleTab: "Market",
		world: { gameTime: 0, system: { record: { displayTL: 1 } } },
	});
	return {
		commits,
		game,
		market,
		read: (context = CONTEXT) => game.stationConsoleState(context),
		save,
	};
}

test("changing component prices repaint enabled manufacture tabs and preserve the default focus", () => {
	for (const tab of ["Equipment", "Shipyard"]) {
		for (const manufacture of [false, true]) {
			const { game, market, read } = dockedConsole();
			game.consoleInput = () => ({ manufacture, services: {} });
			game.headLook = "forward";
			game.stationConsoleTab = tab;
			const context = {
				...CONTEXT,
				market: { ...CONTEXT.market, type: "shipyard" },
			};
			const before = read(context);
			market.priceCr = 40;
			market.changed = true;
			game.world.gameTime = 1;
			const after = read(context);
			expect(after.revision - before.revision).toBe(manufacture ? 1 : 0);
			expect(
				tab === "Equipment"
					? after.outfitting.payCr
					: after.shipyard.offers[0].payCr,
			).toBe(40);
		}
	}
});

test("the console is rebuilt when only the unsettled commit changes", () => {
	const { commits, read, save } = dockedConsole();
	const settled = read();
	expect(read()).toBe(settled);

	save.commitUnsettled = true;
	expect(commits.isSaving("refinery")).toBe(false);
	const waiting = read();
	expect(waiting).not.toBe(settled);
	expect(waiting.revision).toBe(settled.revision + 1);
	expect(read()).toBe(waiting);

	save.commitUnsettled = false;
	expect(read().revision).toBe(waiting.revision + 1);
});
