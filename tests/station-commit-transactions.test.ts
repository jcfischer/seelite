import { describe, expect, test } from "bun:test";
import { type CarrierKey, carrierKey } from "../src/carrier-key";
import { emptyAccount } from "../src/commodity-pools";
import type { ShipmentTransfer } from "../src/missing-shipment-handoff";
import { newCommander, scoopCargo } from "../src/station-commerce";
import { identifyMissingShipment, type WorldState } from "../src/world-state";
import {
	type DockedStation,
	dockedStation,
	ORE,
} from "./helpers/docked-station";
import { incident, incidentIdOf } from "./helpers/shipment-incident";

const { binding, lost } = incident(47, 2);
const ID = incidentIdOf(lost);

const heldRecorder = (): WorldState => {
	const world = structuredClone(
		identifyMissingShipment(
			lost,
			0,
			ID,
			lost.gameTime,
			"visual identification",
		),
	);
	world.galaxies[0].missingShipments[0].items.recorder.state = "held";
	return world;
};

const RECORDER: ShipmentTransfer = {
	galaxy: 0,
	incidentId: ID,
	item: "recorder",
	port: {
		galaxy: binding.galaxy,
		system: binding.system,
		stationId: binding.to,
		hostile: false,
	},
};

const station = (
	dockedAt: CarrierKey | null = carrierKey(2, "station-trade"),
) =>
	dockedStation({
		world: heldRecorder(),
		commander: scoopCargo(
			{ ...newCommander("courier"), accounting: emptyAccount(10_000) },
			ORE,
			4,
			0,
		).commander,
		dockedAt,
	});

const worldOf = (docked: DockedStation): WorldState =>
	docked.game.commerceWorld;

const recorder = (docked: DockedStation) =>
	worldOf(docked).galaxies[0].missingShipments[0].items.recorder.state;

type Press = (docked: DockedStation) => Promise<void>;
const submit: Press = (docked) => docked.desk.submit();
const handOver: Press = (docked) =>
	docked.game.freighterIncident.handOver(RECORDER);

const readyToSubmit = (dockedAt?: CarrierKey | null) => {
	const docked = station(dockedAt);
	docked.quote(2);
	docked.trace.length = 0;
	return docked;
};

const landed = (docked: DockedStation) => ({
	tx: docked.txSeq(),
	credits: docked.game.commander.credits,
	ore: docked.game.commander.cargo[ORE],
	jobs: Object.values(worldOf(docked).galaxies[0].refineries).flatMap((queue) =>
		queue.jobs.map((job) => job.good),
	),
	recorder: recorder(docked),
});

describe.each([
	["a refinery submission", submit],
	["a shipment handover", handOver],
] as const)("%s", (_, press) => {
	test("commits, adopts once and says so", async () => {
		const docked = readyToSubmit();
		await press(docked);
		expect(docked.trace).toMatchSnapshot();
		expect(landed(docked)).toMatchSnapshot();
		expect(docked.backend.writeManyCalls.map((call) => call.kinds)).toEqual([
			["live", "lastDocked"],
		]);
	});

	test("writes no checkpoint when the record names no dock", async () => {
		const docked = readyToSubmit(null);
		await press(docked);
		expect(docked.trace).toMatchSnapshot();
		expect(docked.backend.writeManyCalls.map((call) => call.kinds)).toEqual([
			["live"],
		]);
	});

	test("that fails changes nothing", async () => {
		const docked = readyToSubmit();
		const before = landed(docked);
		docked.backend.failNextWrite();
		await press(docked);
		expect(docked.trace).toMatchSnapshot();
		expect(landed(docked)).toEqual(before);
	});

	test("left uncertain stays pending, refuses the next one and adopts when it lands", async () => {
		const docked = readyToSubmit();
		const before = landed(docked);
		docked.backend.hangNextWrite();
		docked.backend.failNextRead();
		const pressed = press(docked);
		await Bun.sleep(0);
		docked.expireCommit();
		await pressed;
		expect(landed(docked)).toEqual(before);
		await handOver(docked);
		await submit(docked);
		docked.backend.release();
		await docked.store.settled();
		expect(docked.trace).toMatchSnapshot();
		expect(landed(docked)).toMatchSnapshot();
	});

	test("says saving is unavailable without a store", async () => {
		const docked = readyToSubmit();
		const before = landed(docked);
		docked.game.saveStore = null;
		await press(docked);
		expect(docked.trace).toMatchSnapshot();
		expect(landed(docked)).toEqual(before);
	});
});

describe("two commits at once", () => {
	test.each([
		["a handover behind a submission", submit, handOver],
		["a submission behind a handover", handOver, submit],
	] as const)(
		"%s answers stale and moves nothing",
		async (_, first, second) => {
			const docked = readyToSubmit();
			docked.backend.hangNextWrite();
			const held = first(docked);
			const queued = second(docked);
			await Bun.sleep(0);
			docked.backend.release();
			await Promise.all([held, queued]);
			expect(
				docked.trace.filter((line) => line.startsWith("commit")),
			).toMatchSnapshot();
			expect(docked.trace.at(-1)).toMatchSnapshot();
			expect(landed(docked)).toMatchSnapshot();
			expect(docked.backend.writeManyCalls).toHaveLength(1);
		},
	);
});
