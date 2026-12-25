import { type CarrierKey, carrierKey } from "../../src/carrier-key";
import { systemAt } from "../../src/galaxy";
import {
	adoptEffects,
	applyHoldEvent,
	handOverEnvelope,
} from "../../src/holdings";
import { canPostJobs } from "../../src/jobs";
import { emptyLadderRecord, emptyPending } from "../../src/ladder";
import { ShipmentHandoverQueue } from "../../src/missing-shipment-handoff";
import { RefineryDesk } from "../../src/refinery-desk";
import { emptyRequests } from "../../src/requests";
import type { RequestsView } from "../../src/requests-view";
import {
	type CommanderRecord,
	newCommanderRecord,
} from "../../src/save-envelope";
import {
	memorySaveBackend,
	memorySlotLocks,
	SAVE_COMMIT_TIMEOUT_MS,
	type SaveCommitOp,
	SaveStore,
} from "../../src/save-store";
import { StationCommits } from "../../src/station-commit";
import * as stationConsole from "../../src/station-console";
import { generateContents } from "../../src/system";
import { stationServices, type WorldState } from "../../src/world-state";
import { gameWith } from "../lib/game-methods";

/** The ore every docked pilot here carries. */
export const ORE = "Silicate ore STD";

/** The first refinery whose services all run and which posts jobs. */
export const workingRefinery = (world: WorldState): CarrierKey => {
	for (let system = 0; system < 256; system++) {
		const station = generateContents(
			systemAt(world.seed, 0, system),
		).stations.find((s) => s.type === "refinery" && canPostJobs(s));
		if (!station) continue;
		const key = carrierKey(system, station.localCarrierId);
		if (Object.values(stationServices(world, 0, key)).every(Boolean))
			return key;
	}
	throw new Error("the seed has no working refinery that posts jobs");
};

const MEMBERS = [
	"actOnRequest",
	"adopt",
	"adoptHoldings",
	"commitShipmentHandover",
	"holdings",
	"launch",
	"refinery",
	"refinerySaving",
	"sayShipmentHandover",
	"shipmentHandovers",
	"stationCommits",
];

/**
 * A `Game` parked at a refinery over a real `SaveStore`, with the shipped
 * refinery desk, handover queue, Requests press and launch wired as `main.ts`
 * wires them. `trace` records each repaint and each commit asked for.
 */
export function dockedStation(options: {
	world: WorldState;
	commander: CommanderRecord["state"];
	board?: { offers: RequestsView["offers"]; [fact: string]: unknown };
	dockedAt?: CarrierKey | null;
}) {
	const key = workingRefinery(options.world);
	const trace: string[] = [];
	const timers: (() => void)[] = [];
	const game = gameWith(MEMBERS, {
		...stationConsole,
		RefineryDesk,
		ShipmentHandoverQueue,
		StationCommits,
		adoptEffects,
		applyHoldEvent,
		handOverEnvelope,
		investigateShipment: () => true,
		pressLaunch: () => {
			game.launchPresses += 1;
			return { kind: "held", hold: {} };
		},
	});
	const snapshot = () => {
		const saving = [
			game.refinerySaving && "refinery",
			game.shipmentHandovers.saving && "handover",
		].filter(Boolean);
		return [
			`tx ${game.stationCommits.txSeq}`,
			`saving ${saving.join("+") || "nothing"}`,
			game.stationCommits.pending ? "pending" : "settled",
			`refinery: ${game.refinery.notice}`,
			`requests: ${game.requestMessage}`,
		].join(" | ");
	};
	Object.assign(game, {
		commander: options.commander,
		requests: emptyRequests(),
		ladders: emptyLadderRecord(),
		ladderPending: emptyPending(),
		commerceWorld: options.world,
		world: {
			gameTime: options.world.gameTime,
			system: { record: { galaxy: 0 } },
		},
		dock: { phase: "docked", stationId: "refinery" },
		shipmentSelections: new Map<string, string[]>(),
		armedFireGroup: { reset() {} },
		flownHull: "none",
		stationConsoleRevision: 0,
		requestRevision: 0,
		requestMessage: "",
		stationConsoleMessage: null,
		requestSelectedId: null,
		launchPresses: 0,
		advanceShipmentClock() {},
		worldAtClock: () => game.commerceWorld,
		dismissRungNotice() {},
		dockedStationContext: () => ({
			station: { type: "refinery" },
			galaxyIndex: 0,
			stationKey: key,
		}),
		arcPlay: () => undefined,
		requestsView: () => options.board,
		boardFacts: () => ({}),
		board: {
			pressed: (_: unknown, id: string) => ({
				offer: options.board?.offers.find((o) => o.id === id) ?? null,
				arcId: undefined,
			}),
		},
		legalStanding: () => "clean",
		shipmentInput: () => ({}),
		shipmentPort: () => null,
		markRungs() {},
		consoleNotify() {},
		updateCockpit: () => trace.push(`repaint | ${snapshot()}`),
		saveDirty() {},
		commanderRecord: (): CommanderRecord => ({
			...newCommanderRecord("courier"),
			dockedAt: options.dockedAt ?? null,
			state: game.commander,
			requests: game.requests,
			ladders: game.ladders,
			txSeq: game.stationCommits.txSeq,
		}),
	});
	const backend = memorySaveBackend();
	const store = new SaveStore({
		backend,
		locks: memorySlotLocks(),
		schedule: (fn, ms) => {
			if (ms === SAVE_COMMIT_TIMEOUT_MS) timers.push(fn);
			return () => {};
		},
		current: () => ({
			world: game.commerceWorld,
			commander: game.commanderRecord(),
		}),
	});
	game.saveStore = {
		commit: (op: SaveCommitOp) => {
			trace.push(
				`commit tx ${op.txSeq}${op.checkpoint ? " as a checkpoint" : ""} | ${snapshot()}`,
			);
			return store.commit(op);
		},
		get commitUnsettled() {
			return store.commitUnsettled;
		},
	};
	const desk: RefineryDesk = game.refinery;
	return {
		game,
		desk,
		store,
		backend,
		trace,
		txSeq: (): number => game.stationCommits.txSeq,
		quote(tonnes: number) {
			desk.good = ORE;
			desk.tonnes = tonnes;
			desk.reviewQuote();
		},
		expireCommit: () => {
			for (const fire of timers.splice(0)) fire();
		},
	};
}

export type DockedStation = ReturnType<typeof dockedStation>;
