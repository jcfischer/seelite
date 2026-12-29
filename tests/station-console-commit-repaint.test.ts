import { expect, test } from "bun:test";
import { adoptYardCommerce, yardCommerceEnvelope } from "../src/holdings";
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
	let shipyardCalls = 0;
	const save = { commitUnsettled: false, commit: async () => "committed" };
	const commits = new StationCommits({
		saveStore: () => save as never,
		docked: () => true,
	});
	const game = gameWith(["stationConsoleState", "commitYardStation"], {
		adoptYardCommerce,
		yardCommerceEnvelope,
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
		shipyardScreen: () => {
			shipyardCalls += 1;
			return [{ payCr: market.priceCr }];
		},
		stationMarketScreen: () => [],
		stationServiceStatus: (_services: unknown, message: string | null) => ({
			message,
			notice: null,
		}),
	});
	Object.assign(game, {
		adoptHoldings: () => {},
		commerceWorld: {},
		commander: { hull: "courier", credits: 0, loadout: {}, fuelLy: 0 },
		consoleInput: () => ({
			services: {},
			yardLocation: { seed: 47, galaxyIndex: 0 },
		}),
		dock: { stationId: "refinery" },
		holdings: () => ({}),
		nameOfStation: () => "Refinery",
		refinery: { key: "idle", console: () => null },
		rungs: () => ({}),
		stationCommits: commits,
		stationConsoleCache: null,
		stationConsoleCacheKey: null,
		stationConsoleMessage: null,
		stationConsoleRevision: 0,
		stationConsoleTab: "Market",
		updateCockpit: () => {},
		world: { gameTime: 0, system: { record: { displayTL: 1 } } },
	});
	return {
		commits,
		game,
		market,
		read: (context = CONTEXT) => game.stationConsoleState(context),
		save,
		shipyardCalls: () => shipyardCalls,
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

test("shipyard console builds offers once per refresh and names hull purchases separately from material saves", async () => {
	const { game, read, save, shipyardCalls } = dockedConsole();
	read();
	expect(shipyardCalls()).toBe(0);
	game.dock = { stationId: "shipyard" };
	const yardContext = {
		...CONTEXT,
		station: { id: "shipyard" },
		stationKey: "0:shipyard",
		market: { ...CONTEXT.market, type: "shipyard" },
	};
	const state = read(yardContext);
	expect(shipyardCalls()).toBe(1);
	expect(state.shipyard.offers).toHaveLength(1);

	let release!: (outcome: string) => void;
	save.commit = () =>
		new Promise((resolve) => {
			release = resolve;
		});
	const input = game.consoleInput();
	const depositPending = game.commitYardStation(
		{ type: "yard-deposit", hull: "freighter", good: "Alloys", quantity: 1 },
		input,
	);
	expect(game.stationConsoleMessage).toBe("Saving yard materials…");
	release("committed");
	await depositPending;
	expect(game.stationConsoleMessage).toBe("Yard materials saved.");

	const buyPending = game.commitYardStation(
		{ type: "buy-hull", hull: "freighter" },
		input,
	);
	expect(game.stationConsoleMessage).toBe("Saving hull purchase…");
	release("committed");
	await buyPending;
	expect(game.stationConsoleMessage).toBe("Hull purchased.");

	const noticedPending = game.commitYardStation(
		{ type: "buy-hull", hull: "freighter" },
		input,
		"Auto-sold cargo notice.",
	);
	release("committed");
	await noticedPending;
	expect(game.stationConsoleMessage).toBe("Auto-sold cargo notice.");
});
