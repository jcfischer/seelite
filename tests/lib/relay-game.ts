import * as THREE from "three";
import { applyHoldEvent, type HoldEvent } from "../../src/holdings";
import { emptyLadderRecord, emptyPending } from "../../src/ladder";
import {
	freeSlot,
	type Loadout,
	makeModule,
	stockLoadout,
} from "../../src/loadout";
import { RELAY_INTEGRITY } from "../../src/pirate-relay";
import { buildRelayMesh } from "../../src/relay-mesh";
import { RELAY_TENDER_HULL_ID } from "../../src/relay-slot";
import { emptyRequests } from "../../src/requests";
import { fullCondition } from "../../src/ship-condition";
import { makeWorld } from "../../src/sim";
import { newCommander } from "../../src/station-commerce";
import { normalizeOr, sub, type Vec3, v3 } from "../../src/vec3";
import { idleWitchspace } from "../../src/witchspace";
import { effectiveCarrier, newWorld } from "../../src/world-state";
import { liveGame } from "./game-methods";

/** The start system and `ACTIVE` have an active relay; `INACTIVE` has none. */
export const RELAY_SEED = 19;
export const ACTIVE = 1;
export const INACTIVE = 0;

const nothing = () => {};
const stubs = (...names: string[]) =>
	Object.fromEntries(names.map((name) => [name, nothing]));

export const withScanner = (loadout: Loadout): Loadout => {
	const scanner = makeModule("long-range-scanner", 1);
	const slot = freeSlot(loadout, "courier", scanner);
	if (!slot) throw new Error("the courier has no slot for a scanner");
	return { ...loadout, [slot.key]: scanner };
};

const relayState = () => ({
	relayPlanCache: null,
	relayPlanSystem: -1,
	relayHull: RELAY_INTEGRITY,
	relayHullInstance: 0,
	defenderWatches: {},
	relayView: null,
	tenderView: null,
	tenderCondition: fullCondition(RELAY_TENDER_HULL_ID),
});

const ENTRIES = [
	"stepRelay",
	"updateRelayPresentation",
	"updateTenderPresentation",
	"relayReadout",
	"relayCue",
	"relayLogLines",
	"assistFrameSource",
	"gunTarget",
	"tenderStruck",
	"performJump",
	"resetFlightToStart",
] as const;

const loadGame = async (fake: Record<string, unknown>) => {
	const had = Object.hasOwn(globalThis, "window");
	const before = globalThis.window;
	Object.assign(globalThis, { window: { location: { search: "" } } });
	try {
		return await liveGame(ENTRIES, fake);
	} finally {
		if (had) Object.assign(globalThis, { window: before });
		else Reflect.deleteProperty(globalThis, "window");
	}
};

/** `Game`'s shipped relay, jump and reset methods over a real world, with everything it plays or saves written to `heard`. */
export async function relayGame() {
	const world = makeWorld(RELAY_SEED);
	const heard: unknown[] = [];
	const relayContact = { id: "", kind: "relay", pos: v3(), velocity: v3() };
	const tenderContact = { id: "", kind: "ship", pos: v3(), velocity: v3() };
	const game = await loadGame({
		...stubs(
			"abortSystemSweep",
			"applyOcclusion",
			"beginArrival",
			"clearArrivalRift",
			"disposeDrawnDerelict",
			"dropPointer",
			"ensureTrafficActors",
			"faceTheStar",
			"flownFullCondition",
			"observeCurrentSystemRelay",
			"rebuildSystem",
			"refreshScannerContacts",
			"saveFlush",
			"selectBootTarget",
			"setLocalFrame",
			"setWitchspace",
			"syncCargoContacts",
			"trafficQuaternion",
			"updateLocalFrameBody",
		),
		...relayState(),
		world,
		commerceWorld: newWorld(RELAY_SEED),
		commander: {
			...newCommander("courier"),
			loadout: withScanner(stockLoadout("courier")),
		},
		requests: emptyRequests(),
		holdings(this: any) {
			return {
				commander: this.commander,
				requests: this.requests,
				ladders: emptyLadderRecord(),
				ladderPending: emptyPending(),
			};
		},
		adoptHoldings(this: any, outcome: ReturnType<typeof applyHoldEvent>) {
			this.commerceWorld = outcome.world;
		},
		applyCarrierTransition(this: any, key: any, transition: any, hull: any) {
			heard.push({ transition: key, kind: transition.kind, hull });
			const event: HoldEvent = {
				kind: "carrier",
				galaxyIndex: this.world.system.record.galaxy,
				key,
				transition,
				hull,
				targetLoadout: undefined,
			};
			this.adoptHoldings(
				applyHoldEvent(this.holdings(), this.commerceWorld, event),
			);
		},
		detonate: (kill: unknown) => heard.push({ detonate: kill }),
		saveDirty: () => heard.push("save"),
		slotOperational: (key: any) =>
			effectiveCarrier(
				game.commerceWorld.galaxies[0],
				key,
				game.world.gameTime,
				game.commerceWorld,
			).condition === "operational",
		contacts: [],
		nearScene: new THREE.Scene(),
		relayMesh: buildRelayMesh(),
		tenderMesh: new THREE.Group(),
		relayContact,
		tenderContact,
		relayListed: false,
		tenderListed: false,
		raiderListed: false,
		raiderContact: { id: "raider" },
		trafficContacts: new Map(),
		targetId: null,
		view: "cockpit",
		combatRig: null,
		openingActive: false,
		orientation: { x: 0, y: 0, z: 0, w: 1 },
		aim: v3(0, 0, -1),
		nose(this: any) {
			return this.aim;
		},
		beamAim(this: any) {
			return this.aim;
		},
		weaponOrigin(this: any) {
			return this.world.ship.pos;
		},
		cameraPos(this: any) {
			return this.world.ship.pos;
		},
		fineFrame: () => null,
		localFrameSource: () => () => v3(),
		dock: { phase: "flying" },
		witchspace: idleWitchspace(),
		chart: null,
		chargeCapacityAu: 1,
		ejectDown: () => false,
		ejectHold: { heldS: 0, spent: false },
		jumpDecision: () => ({ ok: true, plan: { fuelLeftLy: 1 } }),
		armedFireGroup: { reset: nothing },
		comms: { leaveFlight: nothing },
		computerFollower: { reset: nothing },
		dockingComputer: { disengage: nothing },
		keys: { clearAll: nothing },
		miningRig: { reset: nothing },
		missileCombat: { reset: nothing },
		berthOccupancy: new Map(),
		derelictMeshes: new Map(),
		dockingStates: new Map(),
		interiors: new Map(),
		wreckContacts: new Map(),
	});

	const near = (which: "relay" | "tender", km: number) => {
		const read = game.relayReadout();
		const at = which === "relay" ? read.view : read.tender;
		if (!at) throw new Error(`no ${which} to stand beside`);
		game.world.ship.pos = { ...at.pos, x: at.pos.x + km };
		game.aim = normalizeOr(sub(at.pos, game.world.ship.pos), v3(1, 0, 0));
	};
	return {
		game,
		heard,
		frame(damage = 0, dt = 0) {
			game.world.gameTime += dt;
			game.stepRelay({ fired: damage > 0, damage }, dt);
			this.draw();
		},
		draw() {
			game.updateRelayPresentation(game.world.ship.pos);
			game.updateTenderPresentation(game.world.ship.pos);
		},
		near,
		turnAway: () => {
			const { x, y, z } = game.aim as Vec3;
			game.aim = v3(-x, -y, -z);
		},
		unfit: () => {
			game.commander = {
				...game.commander,
				loadout: stockLoadout("courier"),
			};
		},
		fit: () => {
			game.commander = {
				...game.commander,
				loadout: withScanner(game.commander.loadout),
			};
		},
		snapshot: () => {
			const target = game.gunTarget();
			return {
				readout: game.relayReadout(),
				cue: game.relayCue(),
				log: game.relayLogLines().map((line: { text: string }) => line.text),
				listed: game.contacts.map((c: any) => ({ ...c })),
				drawn: {
					relay: game.relayMesh.root.parent !== null,
					tender: game.tenderMesh.parent !== null,
				},
				gun: target && target.condition,
				tenderStruck: game.tenderStruck(),
				frame: game.assistFrameSource().label,
				frameVel: game.assistFrameSource().velocityAt(game.world.gameTime + 5),
				lastExit: game.leg.lastExit ?? null,
				encounter: game.leg.encounter && {
					origin: game.leg.encounter.origin,
					slot: game.leg.encounter.slot.key,
					seed: game.leg.encounter.seed,
					appearsAtS: game.leg.encounter.appearsAtS,
				},
			};
		},
	};
}

export type RelayGame = Awaited<ReturnType<typeof relayGame>>;
