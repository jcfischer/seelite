import { describe, expect, test } from "bun:test";
import { carrierKey } from "../src/carrier-key";
import { emptyAccount } from "../src/commodity-pools";
import { generateGalaxy, systemAt } from "../src/galaxy";
import { adoptEffects, applyHoldEvent } from "../src/holdings";
import { canPostJobs } from "../src/jobs";
import { emptyLadderRecord, emptyPending } from "../src/ladder";
import { RefineryDesk } from "../src/refinery-desk";
import { emptyRequests } from "../src/requests";
import { newCommanderRecord } from "../src/save-envelope";
import {
	memorySaveBackend,
	memorySlotLocks,
	SAVE_COMMIT_TIMEOUT_MS,
	SaveStore,
} from "../src/save-store";
import { newCommander, scoopCargo } from "../src/station-commerce";
import * as stationConsole from "../src/station-console";
import { generateContents } from "../src/system";
import { newWorld, stationServices } from "../src/world-state";
import { firstProcurementOffer } from "./helpers/job-board";
import { gameMethods } from "./lib/game-methods";

const SEED = 0x5ee11e;
const ORE = "Silicate ore STD";
const WAITING =
	"A refinery transaction is still saving; the station trades again once it settles.";

const refineryKey = () => {
	for (let system = 0; system < 256; system++) {
		const station = generateContents(systemAt(SEED, 0, system)).stations.find(
			(s) => s.type === "refinery" && canPostJobs(s),
		);
		if (!station) continue;
		const key = carrierKey(system, station.localCarrierId);
		if (Object.values(stationServices(newWorld(SEED), 0, key)).every(Boolean))
			return key;
	}
	throw new Error("the seed has no working refinery that posts jobs");
};

const KEY = refineryKey();
const { offers, offer } = firstProcurementOffer(
	generateGalaxy(SEED, 0).systems,
	"Food",
	0,
);
const JOB = offer.id;
if (offer.operand.kind !== "cargo") throw new Error("the job carries no cargo");
const TONNES = offer.operand.tonnes;

const pilot = () => {
	const start = {
		...newCommander("courier"),
		accounting: emptyAccount(10_000),
	};
	const ore = scoopCargo(start, ORE, 4, 0).commander;
	return scoopCargo(ore, "Food", TONNES, 0).commander;
};

const dockedAtRefinery = () => {
	const methods = gameMethods(
		[
			"actOnRequest",
			"adopt",
			"adoptHoldings",
			"holdings",
			"launch",
			"refinerySaving",
			"stationCommitPending",
		],
		{
			...stationConsole,
			adoptEffects,
			applyHoldEvent,
			investigateShipment: () => true,
			pressLaunch: () => {
				game.launchPresses += 1;
				return { kind: "held", hold: {} };
			},
		},
	);
	const board = {
		docked: {
			galaxyIndex: offer.requester.galaxyIndex,
			carrierKey: offer.requester.carrierKey,
		},
		offers,
		hold: { capacityT: 99 },
	};
	const timers: (() => void)[] = [];
	const game = Object.assign(Object.create(methods), {
		commander: pilot(),
		requests: emptyRequests(),
		ladders: emptyLadderRecord(),
		ladderPending: emptyPending(),
		commerceWorld: newWorld(SEED),
		world: { gameTime: 0, system: { record: { galaxy: 0 } } },
		dock: { phase: "docked", stationId: "refinery" },
		shipmentHandovers: { saving: false },
		shipmentSelections: new Map<string, string[]>(),
		armedFireGroup: { reset() {} },
		flownHull: "none",
		stationConsoleRevision: 0,
		requestRevision: 0,
		requestMessage: "",
		stationConsoleMessage: null as string | null,
		requestSelectedId: null as string | null,
		txSeq: 0,
		launchPresses: 0,
		advanceShipmentClock() {},
		dismissRungNotice() {},
		dockedStationContext: () => null,
		requestsView: () => board,
		legalStanding: () => "clean",
		shipmentInput: () => ({}),
		shipmentPort: () => null,
		markRungs() {},
		consoleNotify() {},
		updateCockpit() {},
		saveDirty() {},
	});
	const commander = () => ({
		...newCommanderRecord("courier"),
		state: game.commander,
		requests: game.requests,
		ladders: game.ladders,
		txSeq: game.txSeq,
	});
	const backend = memorySaveBackend();
	const store = new SaveStore({
		backend,
		locks: memorySlotLocks(),
		schedule: (fn, ms) => {
			if (ms === SAVE_COMMIT_TIMEOUT_MS) timers.push(fn);
			return () => {};
		},
		current: () => ({ world: game.commerceWorld, commander: commander() }),
	});
	const desk = new RefineryDesk({
		dock: () => ({
			station: { type: "refinery" },
			galaxyIndex: 0,
			stationKey: KEY,
		}),
		world: () => game.commerceWorld,
		gameTime: () => 0,
		cargo: () => game.commander.cargo,
		commanderRecord: commander,
		saveStore: () => store,
		txSeq: () => game.txSeq,
		setTxSeq: (txSeq) => {
			game.txSeq = txSeq;
		},
		adopt: (world, state) =>
			game.adopt(
				"refinery",
				{ holdings: { ...game.holdings(), commander: state }, world },
				null,
			),
		refresh() {},
	});
	game.saveStore = store;
	game.refinery = desk;
	return {
		game,
		backend,
		store,
		desk,
		expireCommit: () => {
			for (const fire of timers.splice(0)) fire();
		},
	};
};

type Docked = ReturnType<typeof dockedAtRefinery>;

const holdSubmission = async (docked: Docked) => {
	docked.desk.good = ORE;
	docked.desk.tonnes = 2;
	docked.desk.reviewQuote();
	docked.backend.hangNextWrite();
	const done = docked.desk.submit();
	await Bun.sleep(0);
	expect(docked.store.commitUnsettled).toBe(true);
	return { done };
};

const answerWithoutSettling = async (
	docked: Docked,
	outcome: "failed" | "uncertain",
) => {
	const { done } = await holdSubmission(docked);
	if (outcome === "uncertain") docked.backend.failNextRead();
	docked.expireCommit();
	await done;
	expect(docked.desk.saving).toBe(false);
	expect(docked.store.hasUncertainCommit).toBe(outcome === "uncertain");
	expect(docked.store.commitUnsettled).toBe(true);
};

const readyToReport = () => {
	const docked = dockedAtRefinery();
	expect(docked.game.actOnRequest("accept", JOB)).toBe(true);
	expect(docked.game.actOnRequest("deliver", JOB)).toBe(true);
	return docked;
};

describe("a request pressed while a station commit is unsettled", () => {
	test("the reward of a report survives the commit it was pressed during", async () => {
		const quiet = readyToReport();
		const control = await holdSubmission(quiet);
		quiet.backend.release();
		await control.done;

		const docked = readyToReport();
		const { game, backend } = docked;
		const { done } = await holdSubmission(docked);
		const pressed = game.actOnRequest("report", JOB);
		backend.release();
		await done;
		if (!pressed) expect(game.actOnRequest("report", JOB)).toBe(true);
		expect(game.requests.byId[JOB].status).toBe("completed");
		expect(game.commander.credits - quiet.game.commander.credits).toBeCloseTo(
			offer.rewardCr,
			9,
		);
	});

	test("a report is refused while a shipment handover is saving", () => {
		const { game } = readyToReport();
		game.shipmentHandovers.saving = true;
		expect(game.actOnRequest("report", JOB)).toBe(false);
		game.shipmentHandovers.saving = false;
		expect(game.actOnRequest("report", JOB)).toBe(true);
	});

	test.each([
		"accept",
		"deliver",
		"report",
		"cancel",
		"return-entrusted",
		"retain",
		"drop-arc",
		"track",
		"untrack",
		"handoff-cargo",
	])("%s changes nothing and says why", async (action) => {
		const docked = readyToReport();
		const { game, backend } = docked;
		const { done } = await holdSubmission(docked);
		const before = game.holdings();
		const revision = game.requestRevision;
		expect(game.actOnRequest(action, JOB)).toBe(false);
		expect(game.holdings()).toEqual(before);
		expect(game.requestMessage).toBe(WAITING);
		expect(game.requestRevision).toBe(revision + 1);
		backend.release();
		await done;
	});

	test.each(["failed", "uncertain"] as const)(
		"a report is refused after the commit answered %s, because its write can still land",
		async (outcome) => {
			const docked = readyToReport();
			await answerWithoutSettling(docked, outcome);
			expect(docked.game.actOnRequest("report", JOB)).toBe(false);
			docked.backend.release();
			await docked.store.settled();
			expect(docked.store.commitUnsettled).toBe(false);
			expect(docked.game.txSeq).toBe(1);
			const landed = docked.game.commander.credits;
			expect(docked.game.actOnRequest("report", JOB)).toBe(true);
			expect(docked.game.commander.credits - landed).toBeCloseTo(
				offer.rewardCr,
				9,
			);
		},
	);

	test("details and a shipment investigation still work", async () => {
		const docked = readyToReport();
		const { game, backend } = docked;
		const { done } = await holdSubmission(docked);
		expect(game.actOnRequest("details", JOB)).toBe(true);
		expect(game.requestSelectedId).toBe(JOB);
		expect(game.actOnRequest("shipment-trade", "incident")).toBe(true);
		expect(game.shipmentSelections.get("incident")).toEqual(["trade"]);
		backend.release();
		await done;
	});
});

describe("a launch pressed while a station commit is unsettled", () => {
	test("is refused while the commit is saving, and asked for after it", async () => {
		const docked = dockedAtRefinery();
		const { game, backend } = docked;
		const { done } = await holdSubmission(docked);
		expect(game.launch()).toBe(false);
		expect(game.launchPresses).toBe(0);
		expect(game.stationConsoleMessage).toBe(WAITING);
		backend.release();
		await done;
		game.launch();
		expect(game.launchPresses).toBe(1);
	});

	test.each(["failed", "uncertain"] as const)(
		"is refused after the commit answered %s, until the write settles",
		async (outcome) => {
			const docked = dockedAtRefinery();
			await answerWithoutSettling(docked, outcome);
			docked.game.launch();
			expect(docked.game.launchPresses).toBe(0);
			expect(docked.game.stationConsoleMessage).toBe(WAITING);
			docked.backend.release();
			await docked.store.settled();
			docked.game.launch();
			expect(docked.game.launchPresses).toBe(1);
		},
	);
});
