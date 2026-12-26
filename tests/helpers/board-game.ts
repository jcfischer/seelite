import { emptyLadderRecord, emptyPending } from "../../src/ladder";
import { RelayVisit } from "../../src/relay-visit";
import { StationBoard } from "../../src/station-board";
import { newCommander } from "../../src/station-commerce";
import { effectiveCarrier } from "../../src/world-state";
import { liveGame } from "../lib/game-methods";
import { type BoardDock, DOCKED_AT_S, RANGE_LY } from "./board-dock";
import { idleIncident } from "./idle-incident";

/** `Game`'s shipped Requests view and press at a dock, over stubs for the rest. */
export const dockedGame = async (dock: BoardDock) => {
	const game = await liveGame("actOnRequest", {
		board: new StationBoard(),
		commerceWorld: dock.commerceWorld,
		requests: dock.requests,
		commander: newCommander("courier"),
		ladders: emptyLadderRecord(),
		ladderPending: emptyPending(),
		world: {
			seed: dock.commerceWorld.seed,
			gameTime: DOCKED_AT_S,
			galaxy: dock.galaxy,
			system: dock.system,
		},
		dock: { phase: "docked", stationId: dock.station.id },
		jumpRangeLy: RANGE_LY,
		stationConsoleRevision: 0,
		requestRevision: 0,
		requestSelectedId: null,
		requestMessage: "",
		pirateRelay: new RelayVisit(),
		slotOperational: (key: never) =>
			effectiveCarrier(game.commerceWorld.galaxies[0], key, game.world.gameTime)
				.condition === "operational",
		freighterIncident: idleIncident(),
		attackFacts: () => ({}),
		stationCommits: { pending: false },
		shipmentPort: () => null,
		currentShipmentReports: () => [],
		passagePilot: () => ({}),
		advanceShipmentClock() {},
		legalStanding: () => "clean",
		updateCockpit() {},
		adoptHoldings(outcome: unknown) {
			game.outcome = outcome;
		},
	});
	return game;
};
