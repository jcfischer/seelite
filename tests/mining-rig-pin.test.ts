import { expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import * as THREE from "three";
import * as asteroidField from "../src/asteroid-field";
import * as chaseView from "../src/chase-view";
import * as depositState from "../src/deposit-state";
import { acquire, emptyAccount, withAccount } from "../src/commodity-pools";
import { orthonormalise } from "../src/docking";
import * as fieldLod from "../src/field-lod";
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
import * as minerFaces from "../src/miner-faces";
import { custodyTonnesAboard } from "../src/missing-shipment-hold";
import * as oreGoods from "../src/ore-goods";
import { emptyRequests } from "../src/requests";
import * as rockDrill from "../src/rock-drill";
import * as rockExtraction from "../src/rock-extraction";
import { radiusAt } from "../src/rock-heightfields";
import { rockContents } from "../src/rock-survey";
import * as rockTarget from "../src/rock-target";
import { newCommanderRecord } from "../src/save-envelope";
import { CANISTER_SCOOP_CHARGE_E } from "../src/scoop-window";
import { shipMuzzlesKm } from "../src/ship-mesh";
import { ASSIST_CAP_KMS } from "../src/sim";
import {
	type CommanderState,
	commanderHold,
	commanderOreBay,
} from "../src/station-commerce";
import * as vec3 from "../src/vec3";
import { newWorld, setDepositRow } from "../src/world-state";
import { gameMethods, mainFunction } from "./lib/game-methods";
import {
	plan,
	record,
	refAt,
	type RigRun,
	rocks,
	runRigScenario,
} from "./lib/mining-rig-scenario";
import { rockHeightfields } from "./setup/rock-shapes";

const GOLDEN = "tests/fixtures/mining-rig-pin.json";

const METHODS = [
	"rockRef",
	"fieldRockSets",
	"rockDepositKey",
	"rockDepositRow",
	"rockContentsOf",
	"rockShape",
	"rockTargets",
	"minedHold",
	"minedT",
	"takeMinedOre",
	"holdings",
	"sayMining",
	"miningRays",
	"miningMuzzlesWorld",
	"putDepositRow",
	"stepExtraction",
	"fragmentRock",
	"nearDrillRocks",
	"drillCutter",
	"drillArmed",
	"drillTriggerHeld",
	"surfaceVelocityAt",
	"fineFrame",
	"computeFineFrame",
	"toggleDrillHold",
	"seatTarget",
	"applyDrillHold",
	"drillSeating",
	"stepDrill",
	"drillExtract",
	"emitDrillSparks",
	"stepStruts",
	"reserveLeftT",
	"drillLine",
	"spendScoopCharge",
	"nose",
	"shipUp",
	"setAttitude",
];

const bindings = {
	...vec3,
	...asteroidField,
	...chaseView,
	...depositState,
	...fieldLod,
	...laserModules,
	...minerFaces,
	...oreGoods,
	...rockDrill,
	...rockExtraction,
	...rockTarget,
	THREE,
	ASSIST_CAP_KMS,
	CANISTER_SCOOP_CHARGE_E,
	HULL_SPECS,
	PLAYER_LASER_RANGE_KM,
	ROCK_ASSETS: { heightfields: rockHeightfields() },
	SPARK_RATE_PER_S: 70,
	SPARK_KMS: 0.12,
	SPARK_LIFE_S: 0.6,
	applyHoldEvent,
	collisionExempt: (phase: string) => phase !== "flying",
	commanderHold,
	commanderOreBay,
	custodyTonnesAboard,
	flightLive: () => true,
	forwardOf: mainFunction("forwardOf", { THREE, v3: vec3.v3 }),
	moduleRow,
	orthonormalise,
	radiusAt,
	rockContents,
	setDepositRow,
	shipMuzzlesKm,
};

const rigState = () => ({
	gunFiredNow: false,
	miningBeam: null,
	sparks: [],
	sparkDebt: 0,
	heatSpots: new Map(),
	cut: rockExtraction.beginCut(),
	fragments: [],
	fragmentSeq: 0,
	miningNotice: { text: "", left: 0 },
	miningLog: {
		cutRockId: null,
		released: 0,
		waste: 0,
		taken: 0,
		lost: 0,
		refused: 0,
	},
	drill: {
		extension: 0,
		spin: 0,
		rotorRad: 0,
		powered: false,
		cut: rockDrill.beginDrillCut(),
		surfaceCut: { key: null, oreT: 0, wasteT: 0 },
		contact: null,
		rockId: null,
		stop: null,
		delivered: 0,
		face: null,
		contactPoint: null,
		feet: [],
		anchorWhy: "DEPLOYING",
		holdRockId: null,
		grip: false,
		held: null,
		fine: null,
	},
	drillRocksCache: null,
	fineCache: null,
});

const rigOf = (game: any) => ({
	sparks: game.sparks,
	heatSpots: game.heatSpots,
	fragments: game.fragments,
	notice: game.miningNotice,
	log: game.miningLog,
	beam: game.miningBeam,
	drill: game.drill,
});

bindings.shipMuzzlesKm("miner", HULL_SPECS.miner.variant);

const carrying = (commander: CommanderState, cargo: Record<string, number>) =>
	withAccount(
		commander,
		Object.entries(cargo).reduce(
			(account, [name, tonnes]) => acquire(account, name, tonnes),
			emptyAccount(commander.credits),
		),
	);

function newGame() {
	const commander = newCommanderRecord("miner").state;
	const log: unknown[] = [];
	const game = Object.assign(Object.create(gameMethods(METHODS, bindings)), {
		...rigState(),
		world: {
			gameTime: 1000,
			ship: { pos: vec3.v3(), vel: vec3.v3() },
			system: { record },
		},
		orientation: new THREE.Quaternion(),
		fieldDraws: [{ plan, rocks }],
		commerceWorld: newWorld(47),
		commander: {
			...commander,
			cargo: {},
			loadout: {
				...stockLoadout("miner"),
				h1: makeModule("mining-laser", 3, "E"),
				h2: makeModule("mining-laser", 3, "D"),
				h3: makeModule("pulse-laser", 3, "E"),
			},
		},
		requests: emptyRequests(),
		ladders: emptyLadderRecord(),
		ladderPending: emptyPending(),
		flownHull: "miner",
		view: "chase",
		dock: { phase: "flying" },
		leg: { regime: "normal", throttle: 0.5, rates: null },
		condition: { energy: 50, heatLocked: false },
		armed: false,
		trigger: false,
		scoop: true,
		fireGroups: [],
		armedFireGroup: {
			current: () =>
				game.armed
					? { kind: "drill", slots: [] }
					: { kind: "lasers", slots: ["h1", "h2", "h3"] },
		},
		triggerHeld: () => game.trigger,
		flownCapacity: () => ({
			...fittedCapacity("miner", game.commander.loadout),
			...(game.scoop
				? { scoopRadiusKm: 0.2, scoopSpeedKms: 0.1 }
				: { scoopRadiusKm: 0, scoopSpeedKms: 0 }),
		}),
		audio: {
			drill: (spin: number, cut: number) => {
				game.sound = [spin, cut];
			},
		},
		saveDirty: () => log.push(["save", game.world.gameTime]),
		adoptHoldings: (outcome: any) => {
			game.commander = outcome.holdings.commander;
			game.commerceWorld = outcome.world;
			log.push(["cargo", { ...game.commander.cargo }]);
		},
	});
	return { game, log };
}

function gameRun(): RigRun {
	const { game, log } = newGame();
	const ship = game.world.ship;
	const rel = (p: vec3.Vec3 | null) => p && vec3.sub(p, ship.pos);
	return {
		now: () => game.world.gameTime,
		advance: (dt) => {
			game.world.gameTime += dt;
			ship.pos = vec3.add(ship.pos, vec3.scale(ship.vel, dt));
		},
		laser: (dt, firing) => {
			game.gunFiredNow = firing;
			game.stepExtraction(dt);
		},
		drill: (dt) => game.stepDrill(dt),
		key4: () => game.toggleDrillHold(),
		place: ({ pos, vel, nose, up }) => {
			ship.pos = pos;
			ship.vel = vel;
			game.setAttitude(nose, up);
		},
		set: (f) => {
			if (f.armed !== undefined) game.armed = f.armed;
			if (f.trigger !== undefined) game.trigger = f.trigger;
			if (f.powered !== undefined) game.drill.powered = f.powered;
			if (f.scoop !== undefined) game.scoop = f.scoop;
			if (f.flying !== undefined)
				game.dock.phase = f.flying ? "flying" : "autopilot";
			if (f.cargo) game.commander = carrying(game.commander, f.cargo);
			game.condition = {
				energy: f.energy ?? game.condition.energy,
				heatLocked: f.heatLocked ?? game.condition.heatLocked,
			};
		},
		setRow: (slot, row) =>
			game.putDepositRow(refAt(slot, game.world.gameTime), row),
		fragments: () => rigOf(game).fragments,
		fragmentAt: (id) => {
			const f = rigOf(game).fragments.find(
				(f: rockExtraction.Fragment) => f.id === id,
			);
			const rock = f && game.fragmentRock(f.rockId);
			return rock
				? rockExtraction.fragmentAt(f, rock, game.world.gameTime)
				: null;
		},
		shipPose: () => ({ ...ship, nose: game.nose(), up: game.shipUp() }),
		snapshot: () => {
			const s = rigOf(game);
			const fine = game.fineFrame();
			const { face, contactPoint, held, ...drill } = s.drill;
			const near = refAt(21, game.world.gameTime);
			return structuredClone({
				ship: {
					off: vec3.sub(ship.pos, near.pos),
					vel: vec3.sub(ship.vel, near.vel),
				},
				nose: game.nose(),
				up: game.shipUp(),
				leg: { throttle: game.leg.throttle, rates: game.leg.rates },
				energy: game.condition.energy,
				cargo: game.commander.cargo,
				rows: Object.entries(
					game.commerceWorld.galaxies[record.galaxy].deposits.rows,
				),
				sound: game.sound,
				beam: s.beam,
				sparks: { n: s.sparks.length, last: s.sparks.at(-1) },
				heat: [...s.heatSpots],
				fragments: { n: s.fragments.length, last: s.fragments.at(-1) },
				notice: s.notice,
				log: s.log,
				drill: {
					...drill,
					face: rel(face),
					contactPoint: rel(contactPoint),
					held,
				},
				line: game.drillLine(),
				fine: fine && {
					frameId: fine.frameId,
					label: fine.label,
					rangeKm: fine.rangeKm,
					vel: vec3.sub(fine.velocityAt(game.world.gameTime), near.vel),
				},
			});
		},
		log: () => log,
	};
}

function near(actual: any, golden: any, path = "") {
	if (typeof golden === "number") {
		if (Math.abs(actual - golden) > 1e-5 || typeof actual !== "number")
			throw new Error(`${path}: ${actual} is not ${golden}`);
	} else if (golden && typeof golden === "object") {
		expect(Object.keys(actual ?? {}), path).toEqual(Object.keys(golden));
		for (const key of Object.keys(golden))
			near(actual[key], golden[key], `${path}.${key}`);
	} else expect(actual, path).toBe(golden);
}

test("the laser, the drill and the struts leave the recorded state in every phase (node #1604)", () => {
	const { phases, log, frames } = runRigScenario(gameRun());
	const trace = process.env.MINING_RIG_TRACE;
	if (trace) writeFileSync(trace, JSON.stringify(frames));
	const rounded = (state: unknown) =>
		JSON.stringify(state, (_, v) =>
			typeof v === "number" ? Number(v.toFixed(8)) : v,
		);
	const record = Object.fromEntries(
		Object.entries({ ...phases, log }).map(([k, v]) => [k, rounded(v)]),
	);
	if (process.env.MINING_RIG_RECORD)
		writeFileSync(GOLDEN, `${JSON.stringify(record, null, "\t")}\n`);
	const golden = JSON.parse(readFileSync(GOLDEN, "utf8"));
	expect(Object.keys(record)).toEqual(Object.keys(golden));
	for (const phase of Object.keys(golden))
		near(JSON.parse(record[phase]), JSON.parse(golden[phase]), phase);
});
