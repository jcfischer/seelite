import { describe, expect, test } from "bun:test";
import { threshold } from "../src/ladder";
import { makeModule } from "../src/loadout";
import { recordBeaconSweep } from "../src/missing-shipment-clues";
import type { ShipmentItem } from "../src/missing-shipment-handoff";
import { identifyMissingShipment } from "../src/world-state";
import {
	binding,
	homes,
	ID,
	INCIDENT,
	type IncidentGame,
	incidentGame,
	otherStation,
	SYSTEM,
} from "./helpers/incident-game";

const OVERDUE = INCIDENT.due + 60;
const relay = homes.find(
	(a) => a.vocation === "local" && a.key !== binding.key,
)!;

const shelfOf = (buyCr: number, quantity: number) => [
	{ commodity: { name: binding.good }, listed: true, buyCr, quantity },
	{ commodity: { name: "Food" }, listed: false },
];

const recover = (run: IncidentGame, held: ShipmentItem[]) => {
	const { game } = run;
	const world = structuredClone(
		identifyMissingShipment(
			game.commerceWorld,
			0,
			ID,
			game.world.gameTime,
			"visual identification",
		),
	);
	for (const item of held)
		world.galaxies[0].missingShipments[0].items[item].state = "held";
	game.commerceWorld = world;
};

const overdue = (held: ShipmentItem[] = []) => {
	const run = incidentGame();
	run.at(binding.lossAtS);
	run.at(OVERDUE);
	if (held.length) recover(run, held);
	run.trace.length = 0;
	return run;
};

const press = (run: IncidentGame, action: string, id = ID) => {
	const taken = run.game.actOnRequest(action, id);
	run.trace.push(`press ${action}: ${taken}`);
};

describe("the freighter incident as Game runs it (node #1623)", () => {
	test("the clock settles the loss once, then the missed arrival", () => {
		const run = incidentGame();
		run.at(binding.lossAtS - 1);
		expect(run.phase()).toMatchSnapshot("before the loss");
		run.at(binding.lossAtS);
		expect(run.phase()).toMatchSnapshot("at the loss");
		run.at(binding.lossAtS + 1);
		expect(run.phase()).toMatchSnapshot("nothing due");
		run.at(INCIDENT.due);
		expect(run.phase()).toMatchSnapshot("at the missed arrival");
		run.at(OVERDUE);
		expect(run.phase()).toMatchSnapshot("overdue");
	});

	test.each([
		["engaged", (g: any) => g.trafficEngagements.set(binding.key, {})],
		["a contact", (g: any) => g.trafficContacts.set(binding.key, {})],
		["unknown", (g: any) => (g.trafficActorByKey = () => undefined)],
	] as const)("a carrier that is %s is not lost", (_, hold) => {
		const run = incidentGame();
		hold(run.game);
		if (_ === "unknown") run.game.trafficCandidates = () => [];
		run.at(binding.lossAtS);
		expect(run.phase()).toMatchSnapshot();
	});

	test("reading the world at the clock adopts nothing", () => {
		const run = incidentGame();
		run.game.world.gameTime = OVERDUE;
		const before = run.game.commerceWorld;
		const world = run.game.worldAtClock();
		expect(world.galaxies[0].missingShipments[0].phase).toBe("lost");
		expect(run.game.commerceWorld).toBe(before);
		expect(run.trace).toEqual([]);
	});

	test("a carrier in contact relays the report once, with a hail", () => {
		const run = overdue();
		const { game } = run;
		game.stepShipmentClues();
		expect(run.phase()).toMatchSnapshot("nobody in contact");
		game.trafficContacts.set("9:station-trade/traffic-99", {});
		game.stepShipmentClues();
		expect(run.phase()).toMatchSnapshot("a stranger in contact");
		game.trafficContacts.set(relay.key, {});
		game.dock = { phase: "launching", stationId: binding.to };
		game.stepShipmentClues();
		expect(run.phase()).toMatchSnapshot("launching");
		run.dock(null);
		game.stepShipmentClues();
		expect(run.phase()).toMatchSnapshot("relayed");
		game.stepShipmentClues();
		expect(run.phase()).toMatchSnapshot("already relayed");
	});

	test("the refinery reports the loss, another station does not", () => {
		const run = overdue();
		run.dock(otherStation);
		run.game.stepShipmentClues();
		expect(run.phase()).toMatchSnapshot("another station");
		run.dock(binding.to);
		run.game.stepShipmentClues();
		expect(run.phase()).toMatchSnapshot("the refinery");
		run.game.stepShipmentClues();
		expect(run.phase()).toMatchSnapshot("already reported");
	});

	test("an identified or scheduled freighter gives no more clues", () => {
		const scheduled = incidentGame();
		scheduled.dock(binding.to);
		scheduled.game.stepShipmentClues();
		expect(scheduled.trace).toEqual([]);
		const found = overdue(["pod"]);
		found.dock(binding.to);
		found.game.stepShipmentClues();
		expect(found.trace).toEqual([]);
	});

	test("career readings use the visited market and keep their selection", () => {
		const run = overdue();
		const { game } = run;
		run.dock(binding.to);
		game.stepShipmentClues();
		press(run, "shipment-trade");
		expect(run.phase()).toMatchSnapshot("no banked rung");
		game.ladders = structuredClone(game.ladders);
		game.ladders.banked.trade = threshold("trade", 1);
		game.ladders.banked.exploration = threshold("exploration", 1);
		press(run, "shipment-trade");
		press(run, "shipment-trade");
		press(run, "shipment-trade", "another incident");
		expect(run.phase()).toMatchSnapshot("no visited market");
		game.shelf = shelfOf(40, 12);
		expect(run.phase()).toMatchSnapshot("the market is not on screen");
		game.stationConsoleTab = "Market";
		game.headLook = "forward";
		expect(run.phase()).toMatchSnapshot("the market is on screen");
		game.headLook = "left";
		game.shelf = shelfOf(1, 1);
		run.dock(null);
		run.at(OVERDUE + 30);
		expect(run.phase()).toMatchSnapshot("the quote is remembered in flight");
		game.commerceWorld = recordBeaconSweep(
			game.commerceWorld,
			0,
			SYSTEM,
			game.world.gameTime,
		);
		press(run, "shipment-exploration");
		expect(run.phase()).toMatchSnapshot("two readings");
	});

	test("the report is rebuilt only when what it reads has changed", () => {
		const run = overdue();
		const { game } = run;
		run.dock(binding.to);
		game.stepShipmentClues();
		const first = game.currentShipmentReports();
		expect(first).toHaveLength(1);
		expect(game.currentShipmentReports()).toBe(first);
		game.world.gameTime = Math.floor(OVERDUE) + 0.9;
		expect(game.currentShipmentReports()).toBe(first);
		game.world.gameTime = Math.floor(OVERDUE) + 1;
		const later = game.currentShipmentReports();
		expect(later).not.toBe(first);
		game.commerceWorld = { ...game.commerceWorld };
		const adopted = game.currentShipmentReports();
		expect(adopted).not.toBe(later);
		run.dock(null);
		const flying = game.currentShipmentReports();
		expect(flying).not.toBe(adopted);
		expect(game.currentShipmentReports()).toBe(flying);
	});

	test("a visit to the refinery quotes the cargo, lands the survivor and takes the rest", async () => {
		const run = overdue(["pod", "cargo", "recorder"]);
		const { game } = run;
		game.stepShipmentHandoff();
		expect(run.phase()).toMatchSnapshot("in flight");
		run.dock(binding.to);
		game.stepShipmentHandoff();
		expect(run.saving()).toBe(true);
		game.stepShipmentHandoff();
		press(run, "handoff-cargo");
		expect(run.phase()).toMatchSnapshot("the landing is saving");
		await run.settled();
		expect(run.phase()).toMatchSnapshot("the survivor landed");
		game.stepShipmentHandoff();
		press(run, "handoff-pod");
		press(run, "handoff-cargo", "another incident");
		press(run, "handoff-cargo");
		await run.settled();
		expect(run.phase()).toMatchSnapshot("the cargo is returned");
		press(run, "handoff-recorder");
		await run.settled();
		press(run, "handoff-passage-accept");
		await run.settled();
		expect(run.phase()).toMatchSnapshot("all handled, passage offered");
	});

	test("a hostile port gets nothing", async () => {
		const run = overdue(["pod", "cargo", "recorder"]);
		run.game.portHostile = true;
		run.dock(binding.to);
		run.game.stepShipmentHandoff();
		press(run, "handoff-recorder");
		await run.settled();
		expect(run.phase()).toMatchSnapshot();
	});

	test("a failed landing is tried again on the next visit only", async () => {
		const run = overdue(["pod"]);
		const { game, backend } = run;
		run.dock(otherStation);
		backend.failNextWrite();
		game.stepShipmentHandoff();
		await run.settled();
		game.stepShipmentHandoff();
		expect(run.phase()).toMatchSnapshot("failed");
		run.dock(null);
		game.stepShipmentHandoff();
		run.dock(otherStation);
		game.stepShipmentHandoff();
		await run.settled();
		expect(run.phase()).toMatchSnapshot("landed on the next visit");
	});

	test("a handover without a save store says so", async () => {
		const run = overdue(["pod"]);
		run.game.saveStore = null;
		run.dock(otherStation);
		run.game.stepShipmentHandoff();
		await run.settled();
		expect(run.phase()).toMatchSnapshot();
	});

	test("a survivor moves to a fitted berth and back in flight, and nothing else does", async () => {
		const run = overdue(["pod", "recorder"]);
		const { game } = run;
		press(run, "handoff-berth-board");
		game.commander = {
			...game.commander,
			loadout: {
				...game.commander.loadout,
				u1: makeModule("rescue-berth", 1),
			},
		};
		press(run, "handoff-recorder");
		press(run, "handoff-berth-board");
		await run.settled();
		expect(run.phase()).toMatchSnapshot("in the berth");
		press(run, "handoff-berth-pod");
		await run.settled();
		expect(run.phase()).toMatchSnapshot("in the pod");
	});
});
