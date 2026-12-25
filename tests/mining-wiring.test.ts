import { test } from "bun:test";
import { writeFileSync } from "node:fs";
import * as THREE from "three";
import * as chaseView from "../src/chase-view";
import { acquire, emptyAccount, withAccount } from "../src/commodity-pools";
import { orthonormalise } from "../src/docking";
import { applyHoldEvent } from "../src/holdings";
import { HULL_SPECS } from "../src/hull";
import { emptyLadderRecord, emptyPending } from "../src/ladder";
import * as laserModules from "../src/laser-modules";
import {
	fittedCapacity,
	makeModule,
	moduleRow,
	stockLoadout,
} from "../src/loadout";
import { MiningRig } from "../src/mining-rig";
import { custodyTonnesAboard } from "../src/missing-shipment-hold";
import { oreTonnes } from "../src/ore-goods";
import { emptyRequests } from "../src/requests";
import * as rockExtraction from "../src/rock-extraction";
import * as rockSite from "../src/rock-site";
import * as rockTarget from "../src/rock-target";
import { newCommanderRecord } from "../src/save-envelope";
import { CANISTER_SCOOP_CHARGE_E } from "../src/scoop-window";
import { shipMuzzlesKm } from "../src/ship-mesh";
import {
	type CommanderState,
	commanderHold,
	commanderOreBay,
} from "../src/station-commerce";
import * as vec3 from "../src/vec3";
import { newWorld, setDepositRow } from "../src/world-state";
import { hasOreBay } from "../src/mining-capacity";
import { gameMethods, mainFunction } from "./lib/game-methods";
import {
	expectRecorded,
	plan,
	record,
	refAt,
	type RigRun,
	rigSnapshot,
	rocks,
	runRigScenario,
} from "./lib/mining-rig-scenario";
import { rockHeightfields } from "./setup/rock-shapes";

const METHODS = [
	"rockSite",
	"rockRef",
	"rockDepositRow",
	"rockContentsOf",
	"rockTargets",
	"minedHold",
	"generalHold",
	"minedT",
	"takeMinedOre",
	"holdings",
	"miningRays",
	"miningMuzzlesWorld",
	"putDepositRow",
	"stepExtraction",
	"fragmentRock",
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

const bindings = {
	...vec3,
	...chaseView,
	...laserModules,
	oreTonnes,
	...rockExtraction,
	...rockSite,
	...rockTarget,
	THREE,
	CANISTER_SCOOP_CHARGE_E,
	HULL_SPECS,
	ROCK_ASSETS: { heightfields: rockHeightfields() },
	applyHoldEvent,
	collisionExempt: (phase: string) => phase !== "flying",
	commanderHold,
	commanderOreBay,
	custodyTonnesAboard,
	hasOreBay,
	flightLive: () => true,
	forwardOf: mainFunction("forwardOf", { THREE, v3: vec3.v3 }),
	moduleRow,
	orthonormalise,
	setDepositRow,
	shipMuzzlesKm,
};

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
	const miningRig = new MiningRig(rockHeightfields);
	const game = Object.assign(Object.create(gameMethods(METHODS, bindings)), {
		gunFiredNow: false,
		miningRig,
		drill: miningRig.drill,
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
		fragments: () => game.miningRig.fragments,
		fragmentAt: (id) => {
			const f = game.miningRig.fragments.find(
				(f: rockExtraction.Fragment) => f.id === id,
			);
			const rock = f && game.fragmentRock(f.rockId);
			return rock
				? rockExtraction.fragmentAt(f, rock, game.world.gameTime)
				: null;
		},
		shipPose: () => ({ ...ship, nose: game.nose(), up: game.shipUp() }),
		snapshot: () =>
			rigSnapshot(game.miningRig, {
				ship,
				nose: game.nose(),
				up: game.shipUp(),
				now: game.world.gameTime,
				leg: game.leg,
				energy: game.condition.energy,
				cargo: game.commander.cargo,
				rows: game.commerceWorld.galaxies[record.galaxy].deposits.rows,
				sound: game.sound,
				line: game.drillLine(),
				fine: game.fineFrame(),
			}),
		log: () => log,
	};
}

test("Game feeds the rig and applies its effects as its own steps did before the move (node #1604)", () => {
	const run = runRigScenario(gameRun());
	const trace = process.env.MINING_RIG_TRACE;
	if (trace) writeFileSync(trace, JSON.stringify(run.frames));
	expectRecorded(run);
});
