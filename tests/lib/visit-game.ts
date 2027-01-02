import * as arrival from "../../src/arrival";
import * as carrierKey from "../../src/carrier-key";
import * as comms from "../../src/comms";
import * as consoleSound from "../../src/console-sound";
import * as dockSession from "../../src/dock-session";
import * as docking from "../../src/docking";
import * as dockingComputer from "../../src/docking-computer";
import * as dockingDirector from "../../src/docking-director";
import * as dockingNotice from "../../src/docking-notice";
import * as flownHull from "../../src/flown-hull";
import * as hull from "../../src/hull";
import * as shipCondition from "../../src/ship-condition";
import * as sim from "../../src/sim";
import * as stationConsole from "../../src/station-console";
import type { StationInterior } from "../../src/station-interior";
import type { LaneRefusal } from "../../src/station-traffic";
import { StationVisit } from "../../src/station-visit";
import * as vec3 from "../../src/vec3";
import * as worldState from "../../src/world-state";
import { gameFieldValue, gameMethods } from "./game-methods";

const METHODS = [
	"dock",
	"dockingStates",
	"playerLaneRequests",
	"launchHold",
	"hullOnLaunch",
	"admissionAt",
	"dockedAt",
	"dockPhase",
	"flownEnvelope",
	"occupiedAt",
	"receiveHull",
	"clearTrafficPresentation",
	"resetDock",
	"stationVelocity",
	"poseOfStation",
	"stationKey",
	"dockingStateOf",
	"apertureFrameOf",
	"interiorOf",
	"entryPoseOf",
	"stationsByRange",
	"requestDockingClearance",
	"askForClearance",
	"engageDockingComputer",
	"cancelComputerApproach",
	"stepDockingProtocol",
	"stepDocking",
	"resolveCrossing",
	"stepDockPhase",
	"launch",
	"launchHoldWaitS",
	"cancelLaunch",
	"stepHeldLaunch",
	"skipDockTraversal",
	"stepDockingComputer",
	"dockByProtocol",
	"openingFallback",
];

const bindings = {
	...arrival,
	...carrierKey,
	...comms,
	...consoleSound,
	...dockingComputer,
	...dockingDirector,
	...dockingNotice,
	...flownHull,
	...hull,
	...shipCondition,
	...stationConsole,
	...worldState,
	...sim,
	...docking,
	...dockSession,
	...vec3,
	StationVisit,
	EMPTY_BERTHS: new Set<string>(),
	exitIsBusy: () => false,
	FIRST_DAY_STANDOFF_KM: 4.5,
	FIRST_DAY_DOCK_STEPS: 3,
	THREE: { Vector3: class {} },
	console: { warn() {} },
	flyComputer: (input: { runInHeld(): boolean }) => ({
		engaged: true,
		phase: "run-in",
		stick: "stick",
		throttle: input.runInHeld() ? 0 : 0.5,
	}),
};

const prototype = gameMethods(METHODS, bindings);

const lineSpoken = (text: string) =>
	Object.entries(comms.COMMS_LINES)
		.filter(([, line]) => line.text === text)
		.map(([id]) => id)
		.join("|") || `no line says ${text}`;

/** A logged value, its numbers short enough to agree between machines. */
export const shown = (value: unknown): string =>
	JSON.stringify(value, (_, v) =>
		typeof v === "number" ? Number(v.toPrecision(9)) : v,
	) ?? "-";

/** What a visit's Traffic, law and world answer, for a scenario to change. */
export interface VisitScript {
	lane: LaneRefusal | null;
	refusedByLaw: boolean;
	closed: boolean;
	taken: Map<string, ReadonlySet<string>>;
}

/** `Game`'s shipped docking wiring over a real station, logging each effect in
 *  order beside the session that effect sees. */
export function visitGame(seed: number, systemIndex: number) {
	const world = sim.makeWorldAtSystem(seed, systemIndex);
	const script: VisitScript = {
		lane: null,
		refusedByLaw: false,
		closed: false,
		taken: new Map(),
	};
	const log: string[] = [];
	const berthed = () =>
		`${game.dock.phase} ${game.dock.stationId}/${game.dock.berthId}`;
	const session = () => {
		const turns = [...game.playerLaneRequests].map(
			([id, r]: any) => `${id}:${r.movement}@${r.readyAt}`,
		);
		const held = [...game.dockingStates].flatMap(([id, s]: any) =>
			s.clearance.kind === "none" && !s.berthId && !s.hostile
				? []
				: [
						`${id}:${s.clearance.kind}${s.clearance.reason ?? s.clearance.position ?? ""}/${s.berthId}${s.hostile ? "/hostile" : ""}`,
					],
		);
		return [
			berthed(),
			`states ${held.join(",") || "-"}`,
			`turns ${turns.join(",") || "-"}`,
			`hold ${game.launchHold?.refusal ?? "-"}`,
			`waiting ${game.hullOnLaunch ?? "-"}`,
			`flown ${game.flownHull}`,
		].join(" | ");
	};
	const say = (text: string) => {
		log.push(`${world.gameTime} ${text}`);
	};
	const effect =
		(name: string) =>
		(...args: unknown[]) =>
			say(`${name}(${args.map(shown).join(", ")}) <- ${session()}`);
	const quiet =
		(name: string) =>
		(...args: unknown[]) =>
			say(`${name}(${args.map(shown).join(", ")})`);
	const game = Object.assign(Object.create(prototype), {
		world,
		commerceWorld: worldState.newWorld(seed),
		flownHull: "courier",
		interiors: new Map<string, StationInterior>(),
		berthOccupancy: script.taken,
		dockingComputer: new dockingComputer.DockingComputer(),
		computerFollower: {},
		flownPerformance: {},
		stationActivity: { drawnSolids: () => [] },
		targetId: null,
		lastEntry: null,
		musicFirsts: ["hull-bought"],
		stationCommits: { pending: false },
		stationConsoleMessage: null,
		openingStationId: null,
		orientation: { setFromUnitVectors() {} },
		trafficEngagements: new Map(),
		conductor: {
			cue: effect("conductor.cue"),
			markFirst: effect("conductor.markFirst"),
		},
		missileCombat: { reset: quiet("missileCombat.reset") },
		armedFireGroup: { reset: effect("armedFireGroup.reset") },
		markerLabels: { reset() {} },
		stationParty: (id: string) => id,
		comms: {
			stationSays: (id: string, text: string) =>
				effect("comms.stationSays")(id, lineSpoken(text)),
		},
		traffic: {
			clear: quiet("traffic.clear"),
			openPlayerEvent: quiet("traffic.open"),
			closePlayerEvent: quiet("traffic.close"),
		},
		nose: () => vec3.v3(0, 0, -1),
		shipUp: () => vec3.v3(0, 1, 0),
		setAttitude: () => {},
		disposeTrafficPresentation() {},
		leaveAttack() {},
		cancelJumpCharge: quiet("cancelJumpCharge"),
		refusedByLaw: () => script.refusedByLaw,
		berthClosed: () => script.closed,
		trafficLaneRefusal(id: string, readyAt: number, movement: string) {
			say(`asks ${id} ${movement} from ${readyAt}: ${script.lane ?? "clear"}`);
			return script.lane;
		},
		trafficLaneWait: (id: string, readyAt: number, movement: string) => {
			say(`waits ${id} ${movement} from ${readyAt}`);
			return { waitS: 7 };
		},
		setFlownHull(this: { flownHull: string }, next: string) {
			say(`setFlownHull(${next}) <- ${berthed()}`);
			this.flownHull = next;
		},
		sayScoopNotice() {
			if (game.dock.phase === "docked") effect("sayScoopNotice")();
		},
		dockingSnapshot: (id: string) => ({
			planeKm: game.apertureFrameOf(id).planeKm,
			grantLive: docking.grantLive(game.dockingStateOf(id), world.gameTime),
		}),
		step: () => {
			world.gameTime += 1;
		},
		startDockedAtHome: () => true,
		cancelSpoolUp() {},
		settleDockedFreight() {},
		dropOut() {},
		...Object.fromEntries(
			[
				"consoleNotify",
				"sayComms",
				"bankLadders",
				"saveDirty",
				"saveFlush",
				"faceCourierForward",
				"advanceShipmentClock",
				"stepShipmentClues",
				"stepShipmentHandoff",
				"takeDamage",
				"dismissRungNotice",
				"clearStationRefusal",
			].map((name) => [name, effect(name)]),
		),
	});
	game.visit = gameFieldValue("visit", game, bindings);
	return { game, script, log, say, session };
}
