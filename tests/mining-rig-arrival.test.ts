import { describe, expect, test } from "bun:test";
import * as THREE from "three";
import { fieldRocks, rockPose, systemFields } from "../src/asteroid-field";
import * as chaseView from "../src/chase-view";
import { cockpitHullBlocker } from "../src/cockpit-hull-rays";
import { orthonormalise } from "../src/docking";
import { applyHoldEvent } from "../src/holdings";
import { HULL_SPECS } from "../src/hull";
import { emptyLadderRecord, emptyPending } from "../src/ladder";
import { PLAYER_LASER_RANGE_KM } from "../src/laser";
import * as laserModules from "../src/laser-modules";
import {
	fittedCapacity,
	makeModule,
	moduleRow,
	stockLoadout,
} from "../src/loadout";
import { impactRadiusPx } from "../src/mining-beam";
import { hasOreBay, oreCapacityLabel } from "../src/mining-capacity";
import { MiningRig, SPARK_LIFE_S } from "../src/mining-rig";
import { custodyTonnesAboard } from "../src/missing-shipment-hold";
import { oreTonnes } from "../src/ore-goods";
import { emptyRequests } from "../src/requests";
import { ANCHOR, DRILL, seatPose } from "../src/rock-drill";
import * as rockExtraction from "../src/rock-extraction";
import * as rockSite from "../src/rock-site";
import { rockContents } from "../src/rock-survey";
import * as rockTarget from "../src/rock-target";
import { newCommanderRecord } from "../src/save-envelope";
import { CANISTER_SCOOP_CHARGE_E } from "../src/scoop-window";
import { cockpitHullSource, shipMuzzlesKm } from "../src/ship-mesh";
import { jumpWorldTo, makeWorld } from "../src/sim";
import { commanderHold, commanderOreBay } from "../src/station-commerce";
import { generateContents } from "../src/system";
import * as vec3 from "../src/vec3";
import { WATER } from "../src/water";
import { idleWitchspace } from "../src/witchspace";
import { newWorld, setDepositRow } from "../src/world-state";
import { gameMethods, liveGame, mainFunction } from "./lib/game-methods";
import { rockHeightfields } from "./setup/rock-shapes";

const SEED = 2;
const DESTINATION_INDEX = 2;
const DEPARTURE_TIME_S = 900;
const nothing = () => {};

const templateWorld = makeWorld(SEED);
const startRecord = templateWorld.system.record;
const startPlan = systemFields(startRecord, templateWorld.system.contents)[0]!;
const startRocks = fieldRocks(startRecord, startPlan);
const destRecord = templateWorld.galaxy.systems[DESTINATION_INDEX]!;
const destPlan = systemFields(destRecord, generateContents(destRecord))[0]!;
const destRocks = fieldRocks(destRecord, destPlan);

const sharedSlot = startRocks.find((a) => {
	const b = destRocks.find((candidate) => candidate.slot === a.slot);
	if (!b) return false;
	const ca = rockContents(
		startRecord.seed,
		startPlan.slot,
		startPlan.profile,
		a,
	);
	const cb = rockContents(destRecord.seed, destPlan.slot, destPlan.profile, b);
	return (
		ca.surfaceT >= 10 && ca.deepT >= 10 && cb.surfaceT >= 10 && cb.deepT >= 10
	);
})!.slot;

const startRock = startRocks.find((r) => r.slot === sharedSlot)!;
const destRock = destRocks.find((r) => r.slot === sharedSlot)!;
const SHARED_ROCK_ID = rockTarget.rockTargetId(startPlan, sharedSlot);

const MINING_METHODS = [
	"rockSite",
	"rockRef",
	"rockDepositRow",
	"rockContentsOf",
	"minedHold",
	"generalHold",
	"waterT",
	"minedT",
	"takeMinedOre",
	"holdings",
	"miningRays",
	"miningMuzzlesWorld",
	"putDepositRow",
	"stepExtraction",
	"miningBeam",
	"miningBeamSegments",
	"fragmentRock",
	"fragmentPlaces",
	"oreLine",
	"drawImpact",
	"drillCutter",
	"drillArmed",
	"drillFacts",
	"drillFactsFor",
	"fineFrame",
	"toggleDrillHold",
	"holdAnchoredShip",
	"stepDrill",
	"drillLine",
	"spendScoopCharge",
	"nose",
	"shipUp",
	"setAttitude",
];

const miningProto = gameMethods(MINING_METHODS, {
	...vec3,
	...chaseView,
	...laserModules,
	...rockExtraction,
	...rockSite,
	...rockTarget,
	THREE,
	CANISTER_SCOOP_CHARGE_E,
	HEAT_GLOW_S: 4,
	HULL_SPECS,
	PLAYER_LASER_RANGE_KM,
	SPARK_LIFE_S,
	SPARK_TRAIL_S: 0.05,
	WATER,
	applyHoldEvent,
	cockpitHullBlocker,
	cockpitHullSource,
	collisionExempt: (phase: string) => phase !== "flying",
	commanderHold,
	commanderOreBay,
	custodyTonnesAboard,
	flightLive: () => true,
	forwardOf: mainFunction("forwardOf", { THREE, v3: vec3.v3 }),
	hasOreBay,
	impactRadiusPx,
	moduleRow,
	oreCapacityLabel,
	oreTonnes,
	orthonormalise,
	setDepositRow,
	shipMuzzlesKm,
});

const miningDescriptors = Object.fromEntries(
	Object.entries(Object.getOwnPropertyDescriptors(miningProto)).filter(
		([key]) => key !== "constructor" && key !== "leg",
	),
);

shipMuzzlesKm("miner", HULL_SPECS.miner.variant);

const LASER_GRADE = "E" as const;
const LASER_RATE = moduleRow(makeModule("mining-laser", 3, LASER_GRADE)).output
	.extractionTPerS as number;
const ORE_PER_S = LASER_RATE * rockExtraction.oreShare(LASER_GRADE);

interface ImpactCanvas {
	arcs: number;
	strokes: number;
	texts: string[];
	alphas: number[];
}

function recordImpact(game: any): ImpactCanvas {
	const recorded: ImpactCanvas = {
		arcs: 0,
		strokes: 0,
		texts: [],
		alphas: [],
	};
	const ctx = {
		globalCompositeOperation: "source-over",
		lineCap: "butt",
		lineWidth: 1,
		strokeStyle: "",
		fillStyle: "" as unknown,
		font: "",
		textAlign: "left",
		save: nothing,
		restore: nothing,
		beginPath: nothing,
		moveTo: nothing,
		lineTo: nothing,
		fill: nothing,
		arc: () => {
			recorded.arcs++;
		},
		stroke: () => {
			recorded.strokes++;
		},
		fillText: (text: string) => {
			recorded.texts.push(text);
		},
		createRadialGradient: () => ({
			addColorStop: (stop: number, color: string) => {
				if (stop === 0) {
					const match = /rgba\([^,]+,[^,]+,[^,]+,\s*([^)]+)\)/.exec(color);
					if (match) recorded.alphas.push(Number(match[1]));
				}
			},
		}),
	};
	const camPos = vec3.add(game.world.ship.pos, vec3.v3(0, 0, 0.2));
	game.drawImpact(ctx, camPos, () => ({ x: 400, y: 300, on: true }), 600);
	return recorded;
}

function faceRockMouth(game: any, gapKm: number) {
	const now = game.world.gameTime;
	const [{ plan, rocks }] = game.fieldDraws;
	const rock = rocks[0];
	const pose = rockPose(plan, rock, now);
	const ref: rockTarget.RockRef = {
		id: SHARED_ROCK_ID,
		plan,
		rock,
		pos: pose.pos,
		vel: pose.vel,
		distKm: 0,
	};
	const contents = rockContents(
		game.world.system.record.seed,
		plan.slot,
		plan.profile,
		rock,
	);
	const dir = contents.deepDir
		? rockTarget.rockDirectionNow(ref, contents.deepDir, now)
		: vec3.v3(0, 0, 1);
	const targets = rockSite.rockBeamTargets([ref], now, rockHeightfields());
	const hit = rockExtraction.beamHit(
		vec3.add(ref.pos, vec3.scale(dir, rock.radiusKm * 3)),
		vec3.scale(dir, -1),
		targets,
		rock.radiusKm * 4,
	);
	if (!hit) throw new Error("expected beam hit on shared rock");
	const cutter = HULL_SPECS.miner.cutter!;
	const seat = seatPose(hit.point, hit.normal, vec3.v3(0, 1, 0), cutter);
	game.world.ship.pos = vec3.add(seat.pos, vec3.scale(hit.normal, gapKm));
	game.world.ship.vel = ref.vel;
	game.setAttitude(seat.nose, seat.up);
	return { ref, hit };
}

async function makeRigGame(entry: "performJump" | "resetFlightToStart") {
	const world = makeWorld(SEED);
	world.gameTime = DEPARTURE_TIME_S;
	const commander = newCommanderRecord("miner").state;
	const miningRig = new MiningRig(rockHeightfields);
	let fieldScans = 0;
	const fieldsBySystem = new Map([
		[startRecord.index, [{ plan: startPlan, rocks: [startRock] }]],
		[destRecord.index, [{ plan: destPlan, rocks: [destRock] }]],
	]);
	const fieldsFor = (index: number) => fieldsBySystem.get(index) ?? [];
	const stub = (...names: string[]) =>
		Object.fromEntries(names.map((name) => [name, nothing]));
	const state = {
		armedKind: "lasers" as "lasers" | "drill",
		trigger: false,
		currentFields: fieldsFor(world.system.record.index),
	};
	const game = await liveGame(entry, {
		...stub(
			"abortSystemSweep",
			"leaveAttack",
			"applyOcclusion",
			"beginArrival",
			"clearArrivalRift",
			"disposeDrawnDerelict",
			"dropPointer",
			"ensureTrafficActors",
			"faceTheStar",
			"observeCurrentSystemRelay",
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
		commerceWorld: newWorld(SEED),
		worldAtClock(this: any) {
			return this.commerceWorld;
		},
		commander: {
			...commander,
			cargo: {},
			loadout: {
				...stockLoadout("miner"),
				h1: makeModule("mining-laser", 3, LASER_GRADE),
			},
		},
		requests: emptyRequests(),
		ladders: emptyLadderRecord(),
		ladderPending: emptyPending(),
		flownHull: "miner",
		view: "chase",
		nearCamera: { fov: 60 },
		orientation: new THREE.Quaternion(),
		dock: { phase: "flying" },
		condition: { energy: 100, energyMax: 100, heat: 0, heatLocked: false },
		gunFiredNow: false,
		miningRig,
		pirateRelay: { arrive() {}, forgetCalls() {} },
		drill: miningRig.drill,
		miningLog: miningRig.log,
		witchspace: idleWitchspace(),
		chart: null,
		chargeCapacityAu: 1,
		ejectDown: () => false,
		ejectHold: { heldS: 0, spent: false },
		jumpDecision: () => ({ ok: true, plan: { fuelLeftLy: 1 } }),
		flownFullCondition: () => ({
			energy: 100,
			energyMax: 100,
			heat: 0,
			heatLocked: false,
		}),
		adoptHoldings(this: any, outcome: any) {
			this.commander = outcome.holdings.commander;
			this.commerceWorld = outcome.world;
		},
		rebuildSystem(this: any) {
			state.currentFields = fieldsFor(this.world.system.record.index);
		},
		armedFireGroup: {
			reset: () => {
				state.armedKind = "lasers";
			},
			current: () =>
				state.armedKind === "drill"
					? { kind: "drill", slots: [] }
					: { kind: "lasers", slots: ["h1"] },
		},
		triggerHeld: () => state.trigger,
		flownCapacity: () => ({
			...fittedCapacity("miner", commander.loadout),
			scoopRadiusKm: 0.03,
			scoopSpeedKms: 0.2,
		}),
		audio: { drill: nothing },
		comms: { leaveFlight: nothing },
		computerFollower: { reset: nothing },
		dockingComputer: { disengage: nothing },
		keys: { clearAll: nothing },
		missileCombat: { reset: nothing },
		berthOccupancy: new Map(),
		derelictMeshes: new Map(),
		dockingStates: new Map(),
		interiors: new Map(),
		wreckContacts: new Map(),
	});
	Object.defineProperties(Object.getPrototypeOf(game), miningDescriptors);
	Object.defineProperty(game, "fieldDraws", {
		configurable: true,
		get() {
			fieldScans++;
			return state.currentFields;
		},
	});
	return {
		game,
		state,
		scans: () => fieldScans,
		resetScans: () => {
			fieldScans = 0;
		},
	};
}

function populateActiveRig(harness: Awaited<ReturnType<typeof makeRigGame>>) {
	const { game, state } = harness;
	faceRockMouth(game, 0.15);

	state.armedKind = "lasers";
	game.gunFiredNow = true;
	game.stepExtraction(1.9 / ORE_PER_S);

	game.miningRig.sparks = [];
	game.stepExtraction(0.8 / 70);
	const savedBeam = game.miningBeam;
	const savedFragments = [...game.miningRig.fragments];

	state.armedKind = "drill";
	state.trigger = true;
	game.drill.powered = true;
	faceRockMouth(game, 0.01);
	game.stepDrill(DRILL.deployS + DRILL.spinUpS);
	const cachedFine = game.fineFrame();
	expect(cachedFine?.frameId).toBe(SHARED_ROCK_ID);
	game.toggleDrillHold();
	game.stepDrill(ANCHOR.seatS);
	game.drill.cut = { key: SHARED_ROCK_ID, progressT: 0.9 };
	game.drill.surfaceCut = { key: SHARED_ROCK_ID, oreT: 0.9, wasteT: 0.9 };

	game.miningRig.beam = savedBeam;
	game.miningRig.fragments = savedFragments;
	game.miningRig.sparks.push({
		rockId: SHARED_ROCK_ID,
		offset: vec3.v3(0.01, 0, 0),
		vel: vec3.v3(0.05, 0, 0),
		bornAt: game.world.gameTime,
	});
	game.miningRig.log.cutRockId = SHARED_ROCK_ID;
	game.miningRig.log.refused = 1;
	game.miningRig.log.lost = 1;
	game.commander = { ...game.commander, cargo: {} };
	game.miningRig.log.taken = 0;

	expect(SHARED_ROCK_ID).toBe(`rock:field-00:${sharedSlot}`);
	expect(game.miningRig.fragments.some((f: any) => f.ore)).toBe(true);
	expect(game.miningRig.heatSpots.has(SHARED_ROCK_ID)).toBe(true);
	expect(game.miningBeam?.hit?.rockId).toBe(SHARED_ROCK_ID);
	expect(game.miningRig.sparks.length).toBeGreaterThan(0);
	expect(game.drill.held?.rockId).toBe(SHARED_ROCK_ID);
	expect(game.miningRig.notice.left).toBeGreaterThan(0);
	expect(game.miningRig.notice.text).not.toBe("");
}

type Harness = Awaited<ReturnType<typeof makeRigGame>>;

function expectRigStateEmpty({ game }: Harness) {
	const freshRig = new MiningRig(rockHeightfields);
	expect(game.drill).toBe(game.miningRig.drill);
	expect(game.miningLog).toBe(game.miningRig.log);
	expect({
		fragments: game.miningRig.fragments,
		heatSpots: [...game.miningRig.heatSpots.keys()],
	}).toEqual({
		fragments: [],
		heatSpots: [],
	});
	expect(game.miningRig.sparks).toEqual([]);
	expect(game.miningBeam).toBeNull();
	expect(game.miningRig.notice).toEqual({ text: "", left: 0 });
	expect(game.miningLog).toEqual(freshRig.log);
	expect(game.drill).toEqual(freshRig.drill);
	expect(game.oreLine()).toContain("0 FRAGMENTS");
}

function expectCachesCold(
	{ game, state, scans, resetScans }: Harness,
	departedRockPos: vec3.Vec3,
) {
	state.armedKind = "drill";
	game.world.ship.pos = vec3.v3(1e7, 0, 0);
	expect(game.fineFrame()).toBeNull();

	game.world.ship.pos = departedRockPos;
	resetScans();
	game.stepDrill(0);
	expect(scans()).toBeGreaterThan(0);
}

function expectNothingDrawnOrHeld({ game, state }: Harness) {
	state.armedKind = "drill";
	const { ref } = faceRockMouth(game, 0.02);
	expect(ref.id).toBe(SHARED_ROCK_ID);
	expect(game.fragmentPlaces()).toEqual([]);
	expect(recordImpact(game)).toEqual({
		arcs: 0,
		strokes: 0,
		texts: [],
		alphas: [],
	});

	expect(game.miningRig.holdPose(game.drillFacts())).toBeNull();
	expect(game.miningRig.notice).toEqual({ text: "", left: 0 });
}

function expectNothingToScoopOrExpire(
	{ game, state }: Harness,
	arrivalTime: number,
) {
	state.armedKind = "lasers";
	state.trigger = false;
	game.gunFiredNow = false;
	const { ref, hit } = faceRockMouth(game, 0.15);
	game.world.ship.pos = hit.point;
	game.world.ship.vel = ref.vel;
	game.stepExtraction(1 / 60);
	expect(game.commander.cargo).toEqual({});
	expect(game.miningLog.taken).toBe(0);

	game.world.gameTime =
		Math.max(arrivalTime, DEPARTURE_TIME_S) +
		rockExtraction.EXTRACTION.lifetimeS +
		5;
	faceRockMouth(game, 5);
	game.stepExtraction(1 / 60);
	expect(game.miningLog.lost).toBe(0);
	expect(game.miningRig.notice).toEqual({ text: "", left: 0 });
}

function expectNoCarriedCutProgress({ game, state }: Harness) {
	state.armedKind = "drill";
	const { ref } = faceRockMouth(game, 0.15);
	game.drill.powered = true;
	game.drill.spin = 1;
	const deepStep = game.miningRig.extract(
		0.2 / DRILL.rateTPerS,
		{ ...game.drillFacts(), hold: game.minedHold() },
		ref,
		true,
	);
	expect(deepStep.tonnes).toBe(0);
	const surfaceStep = game.miningRig.extract(
		0.4 / DRILL.rateTPerS,
		{ ...game.drillFacts(), hold: game.minedHold() },
		ref,
		false,
	);
	expect(surfaceStep.tonnes).toBe(0);
}

function expectLaserStartsOver({ game, state }: Harness) {
	state.armedKind = "lasers";
	faceRockMouth(game, 0.15);
	game.gunFiredNow = true;
	game.stepExtraction(0.4 / 70);
	expect(game.miningRig.sparks).toEqual([]);
	expect(game.miningRig.fragments).toEqual([]);

	game.stepExtraction(0.2 / ORE_PER_S);
	expect(game.miningRig.fragments).toEqual([]);

	faceRockMouth(game, 0.15);
	game.gunFiredNow = true;
	game.stepExtraction(1 / ORE_PER_S);
	expect(game.miningRig.fragments[0]?.id).toBe("frag:0");
}

function assertRigCleanInArrivedSystem(
	harness: Harness,
	departedRockPos: vec3.Vec3,
) {
	const arrivalTime = harness.game.world.gameTime;
	expectRigStateEmpty(harness);
	expectCachesCold(harness, departedRockPos);
	expectNothingDrawnOrHeld(harness);
	expectNothingToScoopOrExpire(harness, arrivalTime);
	expectNoCarriedCutProgress(harness);
	expectLaserStartsOver(harness);
}

describe("mining fragments, heat marks and rock state do not outlive a flight", () => {
	test("a jump to another system with the same rock id clears the rig", async () => {
		const harness = await makeRigGame("performJump");
		populateActiveRig(harness);
		const departedPos = { ...harness.game.world.ship.pos };

		harness.game.performJump(destRecord);

		expect(harness.game.world.system.record.index).toBe(destRecord.index);
		expect(harness.game.world.gameTime).toBe(DEPARTURE_TIME_S);
		assertRigCleanInArrivedSystem(harness, departedPos);
	});

	test("a reset in the start system, which rewinds the clock, clears the rig", async () => {
		const harness = await makeRigGame("resetFlightToStart");
		populateActiveRig(harness);
		const departedPos = { ...harness.game.world.ship.pos };

		harness.game.resetFlightToStart();

		expect(harness.game.world.system.record.index).toBe(startRecord.index);
		expect(harness.game.world.gameTime).toBeLessThan(DEPARTURE_TIME_S);
		assertRigCleanInArrivedSystem(harness, departedPos);
	});

	test("a reset from another star, which replaces the system and rewinds the clock, clears the rig", async () => {
		const harness = await makeRigGame("resetFlightToStart");
		jumpWorldTo(harness.game.world, destRecord);
		harness.game.rebuildSystem();
		populateActiveRig(harness);
		const departedPos = { ...harness.game.world.ship.pos };

		harness.game.resetFlightToStart();

		expect(harness.game.world.system.record.index).toBe(startRecord.index);
		expect(harness.game.world.gameTime).toBeLessThan(DEPARTURE_TIME_S);
		assertRigCleanInArrivedSystem(harness, departedPos);
	});

	test("within one system, fragments still drift, can be scooped and expire, and heat marks still fade", async () => {
		const harness = await makeRigGame("performJump");
		const { game } = harness;
		faceRockMouth(game, 0.15);
		game.gunFiredNow = true;
		game.stepExtraction(1.2 / ORE_PER_S);
		game.gunFiredNow = false;
		game.stepExtraction(0);

		const oreFragments = game
			.fragmentPlaces()
			.filter((f: rockExtraction.Fragment) => f.ore !== null);
		expect(oreFragments.length).toBe(1);
		expect(game.miningRig.heatSpots.has(SHARED_ROCK_ID)).toBe(true);

		const t0 = game.world.gameTime;
		const initialGlow = recordImpact(game);
		expect(initialGlow.arcs).toBe(1);
		expect(initialGlow.alphas[0]).toBeCloseTo(0.55, 5);

		game.world.gameTime = t0 + 2;
		faceRockMouth(game, 0.15);
		const midGlow = recordImpact(game);
		expect(midGlow.arcs).toBe(1);
		expect(midGlow.alphas[0]).toBeCloseTo(0.275, 5);

		game.world.gameTime = t0 + 4.1;
		faceRockMouth(game, 0.15);
		const fadedGlow = recordImpact(game);
		expect(fadedGlow.arcs).toBe(0);
		expect(game.miningRig.heatSpots.has(SHARED_ROCK_ID)).toBe(false);

		const first = game
			.fragmentPlaces()
			.find((f: rockExtraction.Fragment) => f.ore !== null)!;
		let offsetFromFirst = vec3.v3(0.5, 0, 0);
		const currentFirst = () =>
			game
				.fragmentPlaces()
				.find((f: rockExtraction.Fragment) => f.id === first.id)!;
		const placeBesideRock = () => {
			const rockNow = rockPose(startPlan, startRock, game.world.gameTime);
			game.world.ship.pos = vec3.add(rockNow.pos, offsetFromFirst);
			game.world.ship.vel = rockNow.vel;
		};
		offsetFromFirst = vec3.add(
			vec3.sub(
				first.pos,
				rockPose(startPlan, startRock, game.world.gameTime).pos,
			),
			vec3.v3(0.5, 0, 0),
		);
		placeBesideRock();
		const gapBefore = vec3.length(
			vec3.sub(game.world.ship.pos, currentFirst().pos),
		);
		for (let i = 0; i < 20; i++) {
			game.world.gameTime += 0.5;
			placeBesideRock();
			game.stepExtraction(0.5);
		}
		const drifted = currentFirst();
		const gapAfter = vec3.length(vec3.sub(game.world.ship.pos, drifted.pos));
		expect(gapAfter).toBeLessThan(gapBefore);

		game.world.ship.pos = drifted.pos;
		game.world.ship.vel = drifted.vel;
		game.stepExtraction(1 / 60);
		expect(game.miningLog.taken).toBe(1);
		expect(oreTonnes(game.commander.cargo)).toBe(1);

		faceRockMouth(game, 0.15);
		game.gunFiredNow = true;
		game.stepExtraction(1 / ORE_PER_S);
		game.gunFiredNow = false;
		const remaining = game
			.fragmentPlaces()
			.filter((f: rockExtraction.Fragment) => f.ore !== null);
		expect(remaining.length).toBe(1);
		game.world.gameTime = remaining[0]!.expiresAt;
		faceRockMouth(game, 5);
		game.stepExtraction(1 / 60);
		expect(game.miningLog.lost).toBe(1);
		expect(game.miningRig.notice.text).toBe("1 T LOST · FRAGMENT EXPIRED");
	});
});
