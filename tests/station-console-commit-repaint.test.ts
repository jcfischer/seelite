import { expect, test } from "bun:test";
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
	const save = { commitUnsettled: false, commit: async () => "committed" };
	const commits = new StationCommits({
		saveStore: () => save as never,
		docked: () => true,
	});
	const game = gameWith(["stationConsoleState"], {
		commanderHold: () => ({ capacityT: 20 }),
		custodyTonnesAboard: () => 0,
		equipmentNames: () => [],
		holdSummary: () => ({ lines: [], usedT: 0, capacityT: 20 }),
		marketDisplayChanged: () => false,
		marketEpoch: () => 0,
		pilotGoods: () => ({}),
		stationEquipmentScreen: () => [],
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
	return { commits, read: () => game.stationConsoleState(CONTEXT), save };
}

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
