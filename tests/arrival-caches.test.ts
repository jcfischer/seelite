import { describe, expect, test } from "bun:test";
import { jumpWorldTo, makeWorld } from "../src/sim";
import { emptyLadderRecord, emptyPending } from "../src/ladder";
import { idleWitchspace } from "../src/witchspace";
import { newWorld } from "../src/world-state";
import { liveGame } from "./lib/game-methods";

const nothing = () => {};

const STALE = {
	massesCache: [{ id: "departed" }],
	massesAt: 900,
	etaCache: 61,
	etaAt: 900,
	navEtaAt: 900,
	navOrder: ["departed"],
	selectableCache: [{ id: "departed" }],
};

const EMPTY = {
	massesCache: null,
	massesAt: Number.NaN,
	etaCache: null,
	etaAt: Number.NEGATIVE_INFINITY,
	navEtaAt: Number.NEGATIVE_INFINITY,
	navOrder: [],
	selectableCache: null,
	navEtas: [],
};

const flown = async (entry: "performJump" | "resetFlightToStart") => {
	const world = makeWorld(42);
	const stub = (...names: string[]) =>
		Object.fromEntries(names.map((name) => [name, nothing]));
	const game = await liveGame(entry, {
		...stub(
			"abortSystemSweep",
			"leaveAttack",
			"adoptHoldings",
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
			"saveDirty",
			"saveFlush",
			"selectBootTarget",
			"setLocalFrame",
			"setWitchspace",
			"syncCargoContacts",
			"updateLocalFrameBody",
		),
		world,
		commerceWorld: newWorld(42),
		worldAtClock() {
			return this.commerceWorld;
		},
		adoptWorld(next: ReturnType<typeof newWorld>) {
			this.commerceWorld = next;
		},
		holdings: () => ({
			commander: {},
			ladders: emptyLadderRecord(),
			ladderPending: emptyPending(),
		}),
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
		pirateRelay: { arrive: nothing, forgetCalls: nothing },
		missileCombat: { reset: nothing },
		berthOccupancy: new Map(),
		derelictMeshes: new Map(),
		dockingStates: new Map(),
		interiors: new Map(),
		wreckContacts: new Map(),
		navEtaCache: new Map([["departed", 61]]),
	});
	Object.assign(game, STALE);
	return game;
};

const caches = (game: Record<string, any>) => ({
	...Object.fromEntries(Object.keys(STALE).map((key) => [key, game[key]])),
	navEtas: [...game.navEtaCache],
});

describe("an arrival drops every answer about the old bodies and the old clock", () => {
	test("a jump, which changes the bodies and leaves the clock alone", async () => {
		const game = await flown("performJump");
		const before = game.world.gameTime;
		expect(caches(game)).not.toEqual(EMPTY);
		game.performJump(game.world.galaxy.systems[10]);
		expect(game.world.system.record.index).toBe(10);
		expect(game.world.gameTime).toBe(before);
		expect(caches(game)).toEqual(EMPTY);
	});

	test("a reset in the start system, which only rewinds the clock", async () => {
		const game = await flown("resetFlightToStart");
		game.world.gameTime = 900;
		game.resetFlightToStart();
		expect(game.world.gameTime).toBeLessThan(900);
		expect(caches(game)).toEqual(EMPTY);
	});

	test("a reset from another star, which does both", async () => {
		const game = await flown("resetFlightToStart");
		const start = game.world.system.record.index;
		jumpWorldTo(game.world, game.world.galaxy.systems[10]);
		game.resetFlightToStart();
		expect(game.world.system.record.index).toBe(start);
		expect(caches(game)).toEqual(EMPTY);
	});
});
