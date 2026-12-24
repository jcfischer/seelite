import type { CarrierKey } from "../../src/carrier-key";
import { generateGalaxy } from "../../src/galaxy";
import * as holdModule from "../../src/hold";
import * as holdingsModule from "../../src/holdings";
import * as incidentTime from "../../src/incident-time";
import {
	buildHaulerPlans,
	inboundCandidates,
} from "../../src/inter-system-traffic";
import * as ladder from "../../src/ladder";
import * as missingShipment from "../../src/missing-shipment";
import * as careers from "../../src/missing-shipment-careers";
import * as clues from "../../src/missing-shipment-clues";
import * as handoff from "../../src/missing-shipment-handoff";
import * as shipmentHold from "../../src/missing-shipment-hold";
import * as rows from "../../src/missing-shipment-rows";
import { emptyRequests } from "../../src/requests";
import {
	type CommanderRecord,
	newCommanderRecord,
} from "../../src/save-envelope";
import {
	memorySaveBackend,
	memorySlotLocks,
	SaveStore,
} from "../../src/save-store";
import { makeWorldAtSystem } from "../../src/sim";
import * as commerce from "../../src/station-commerce";
import { StationCommits } from "../../src/station-commit";
import * as stationConsole from "../../src/station-console";
import * as stationTraffic from "../../src/station-traffic";
import { generateContents } from "../../src/system";
import * as vec3 from "../../src/vec3";
import * as worldState from "../../src/world-state";
import { gameWith } from "../lib/game-methods";
import { incident } from "./shipment-incident";

export const SYSTEM = 2;
export const INCIDENT = incident(47, SYSTEM);
export const { binding, record, reserved } = INCIDENT;
export const ID = rows.memoryIncidentId({ binding });
const galaxy = generateGalaxy(47, 0);
const contentsOf = (i: number) => generateContents(galaxy.systems[i]);
export const homes = buildHaulerPlans(galaxy, SYSTEM, contentsOf).map(
	(p) => p.actor,
);
export const roster = [
	...homes,
	...inboundCandidates(galaxy, SYSTEM, contentsOf).map((p) => p.actor),
];
export const otherStation = contentsOf(SYSTEM).stations.find(
	(s) => s.type !== "outpost" && s.id !== binding.to,
)!.id;
const FAR = { x: 1e12, y: 0, z: 0 };

const MEMBERS = [
	"actOnRequest",
	"adopt",
	"adoptHoldings",
	"adoptWorld",
	"advanceShipmentClock",
	"commitShipmentHandover",
	"currentShipmentReports",
	"holdings",
	"passagePilot",
	"sayShipmentHandover",
	"shipmentHandovers",
	"shipmentHoldT",
	"shipmentInput",
	"shipmentLeadCache",
	"shipmentLossAllowed",
	"shipmentPort",
	"shipmentQuotes",
	"shipmentSelections",
	"stationCommits",
	"stepShipmentClues",
	"stepShipmentHandoff",
	"worldAtClock",
];

/** What the Journal's handover list is built from, as `requestsView` builds it. */
const handoffsOf = (game: any): handoff.ShipmentHandoff[] =>
	handoff.shipmentHandoffs(
		game.commerceWorld,
		game.shipmentHandovers.saving ? null : game.shipmentPort(),
		game.world.gameTime,
		game.passagePilot(),
	);

const round = (value: unknown): unknown =>
	JSON.parse(
		JSON.stringify(value ?? null, (_, v) =>
			typeof v === "number" ? Math.round(v * 1e3) / 1e3 : v,
		),
	);

/**
 * `Game`'s shipped freighter steps over a real world, a real save store and the
 * incident's own system. `trace` holds every adoption, hail, save and repaint
 * in the order it happened.
 */
export function incidentGame(start: worldState.WorldState = reserved) {
	const trace: string[] = [];
	const game = gameWith(MEMBERS, {
		...vec3,
		...worldState,
		...stationTraffic,
		...stationConsole,
		...commerce,
		...clues,
		...careers,
		...handoff,
		...shipmentHold,
		...rows,
		...ladder,
		...missingShipment,
		...incidentTime,
		...holdModule,
		...holdingsModule,
		StationCommits,
	});
	const adopt = game.adopt.bind(game);
	const backend = memorySaveBackend();
	Object.assign(game, {
		adopt(cause: string, next: any, signals: any) {
			trace.push(
				`adopt ${cause}${next.world === game.commerceWorld ? "" : " world"}${next.holdings.commander === game.commander ? "" : " commander"}${signals?.message ? ` "${signals.message}"` : ""}`,
			);
			adopt(cause, next, signals);
		},
		commander: commerce.newCommander("courier"),
		requests: emptyRequests(),
		ladders: ladder.emptyLadderRecord(),
		ladderPending: ladder.emptyPending(),
		commerceWorld: structuredClone(start),
		world: makeWorldAtSystem(47, SYSTEM),
		dock: { phase: "flying", stationId: null },
		trafficEngagements: new Map(),
		trafficContacts: new Map(),
		trafficActors: homes,
		trafficCandidates: () => roster,
		trafficActorByKey: (key: CarrierKey) => roster.find((a) => a.key === key),
		berthClosed: () => false,
		portHostile: false,
		dockingStateOf: () => ({ hostile: game.portHostile }),
		headLook: "left",
		stationConsoleTab: "Board",
		shelf: null,
		stationConsoleState: () => game.shelf && { market: game.shelf },
		jumpRangeLy: 7,
		armedFireGroup: { reset() {} },
		flownHull: "none",
		stationConsoleRevision: 0,
		requestRevision: 0,
		requestMessage: "",
		markRungs() {},
		consoleNotify: (...args: string[]) =>
			trace.push(`notify ${args.join(" ")}`),
		updateCockpit: () => trace.push(`repaint "${game.requestMessage}"`),
		saveDirty: () => trace.push("save"),
		dockedStationContext: () => null,
		requestsView: () => ({ offers: [], docked: null }),
		commanderRecord: (): CommanderRecord => ({
			...newCommanderRecord("courier", { systemIndex: SYSTEM }),
			state: game.commander,
			requests: game.requests,
			ladders: game.ladders,
			txSeq: game.stationCommits.txSeq,
		}),
	});
	game.world.ship.pos = FAR;
	game.world.gameTime = game.commerceWorld.gameTime;
	const store = new SaveStore({
		backend,
		locks: memorySlotLocks(),
		schedule: () => () => {},
		current: () => ({
			world: game.worldAtClock(),
			commander: game.commanderRecord(),
		}),
	});
	game.saveStore = store;
	return {
		game,
		backend,
		store,
		trace,
		at(atS: number) {
			game.world.gameTime = atS;
			game.advanceShipmentClock();
		},
		dock(stationId: string | null) {
			game.dock = stationId
				? { phase: "docked", stationId }
				: { phase: "flying", stationId: null };
		},
		handoffs: () => handoffsOf(game),
		saving: (): boolean => game.shipmentHandovers.saving,
		async settled() {
			await store.settled();
			await Bun.sleep(0);
		},
		/** What happened since the last call, and what the pilot is told now. */
		phase() {
			const row = game.commerceWorld.galaxies[0].missingShipments[0];
			return round({
				trace: trace.splice(0),
				row: row && { ...row, binding: undefined },
				deficits: game.commerceWorld.galaxies[0].deficits,
				message: game.requestMessage,
				revisions: [game.requestRevision, game.stationConsoleRevision],
				credits: game.commander.credits,
				tx: game.stationCommits.txSeq,
				reports: game.currentShipmentReports(),
				handoffs: handoffsOf(game),
			});
		},
	};
}

export type IncidentGame = ReturnType<typeof incidentGame>;
