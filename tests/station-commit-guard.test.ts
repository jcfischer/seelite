import { describe, expect, test } from "bun:test";
import { emptyAccount } from "../src/commodity-pools";
import { generateGalaxy } from "../src/galaxy";
import { newCommander, scoopCargo } from "../src/station-commerce";
import { newWorld } from "../src/world-state";
import {
	type DockedStation,
	dockedStation,
	ORE,
} from "./helpers/docked-station";
import { firstProcurementOffer } from "./helpers/job-board";

const SEED = 0x5ee11e;
const { offers, offer } = firstProcurementOffer(
	generateGalaxy(SEED, 0).systems,
	"Food",
	0,
);
const WAITING =
	"A refinery transaction is still saving; the station trades again once it settles.";
const JOB = offer.id;
if (offer.operand.kind !== "cargo") throw new Error("the job carries no cargo");
const TONNES = offer.operand.tonnes;

const NO_SHIPMENT = {
	galaxy: 0,
	incidentId: "none",
	item: "recorder",
	port: { galaxy: 0, system: 0, stationId: "none", hostile: false },
} as const;

const pilot = () => {
	const start = {
		...newCommander("courier"),
		accounting: emptyAccount(10_000),
	};
	const ore = scoopCargo(start, ORE, 4, 0).commander;
	return scoopCargo(ore, "Food", TONNES, 0).commander;
};

const dockedAtRefinery = () =>
	dockedStation({
		world: newWorld(SEED),
		commander: pilot(),
		board: {
			docked: {
				galaxyIndex: offer.requester.galaxyIndex,
				carrierKey: offer.requester.carrierKey,
			},
			offers,
			hold: { capacityT: 99 },
		},
	});

const holdSubmission = async (docked: DockedStation) => {
	docked.quote(2);
	docked.backend.hangNextWrite();
	const done = docked.desk.submit();
	await Bun.sleep(0);
	expect(docked.store.commitUnsettled).toBe(true);
	return { done };
};

const answerWithoutSettling = async (
	docked: DockedStation,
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

	test("a report is refused while a shipment handover is saving", async () => {
		const { game, backend } = readyToReport();
		backend.hangNextWrite();
		const saved = game.freighterIncident.handOver(NO_SHIPMENT);
		expect(game.freighterIncident.saving).toBe(true);
		expect(game.actOnRequest("report", JOB)).toBe(false);
		backend.release();
		await saved;
		expect(game.freighterIncident.saving).toBe(false);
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
			expect(docked.txSeq()).toBe(1);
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
		const taken: string[][] = [];
		game.freighterIncident.investigate = (career: string, id: string) =>
			taken.push([career, id]) > 0;
		expect(game.actOnRequest("shipment-trade", "incident")).toBe(true);
		expect(taken).toEqual([["trade", "incident"]]);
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
