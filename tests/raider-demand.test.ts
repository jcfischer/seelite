import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { carrierKey } from "../src/carrier-key";
import {
	accountOf,
	acquire,
	projectBasis,
	withAccount,
} from "../src/commodity-pools";
import {
	RAIDER_DEMAND_MIN_T,
	RAIDER_DEMAND_SHARE,
	RAIDER_DEMAND_WAIT_S,
	WARNING_HOLD_S,
} from "../src/conversation";
import { scheduleEncounter } from "../src/encounter";
import { money } from "../src/exact-amount";
import {
	adoptEffects,
	applyHoldEvent,
	holdOf,
	type Holdings,
} from "../src/holdings";
import { PLAYER_BASELINE_HULL } from "../src/hull";
import {
	emptyLadderRecord,
	emptyPending,
	ladderFromAccount,
} from "../src/ladder";
import {
	DEMAND_ANSWERS,
	DEMAND_REPLIES,
	PILOT_VOICES,
} from "../src/pilot-lines";
import { demandAnswer, demandedLot, demandFacts } from "../src/raider-demand";
import { emptyRequests } from "../src/requests";
import { newCommander } from "../src/station-commerce";
import type { StationType } from "../src/station";
import { DISTRESS_RANGE_KM } from "../src/distress";
import { v3 } from "../src/vec3";
import { newWorld } from "../src/world-state";
import { depositYard } from "../src/yard-custody";
import { DT, demandGame } from "./lib/demand-game";

const DEMAND = PILOT_VOICES.demand.opening;
const REFUSE = "I'm keeping my cargo.";
const GIVE = "Take the 9 t of food.";
const BLUFF = "There's a patrol on its way.";

test("the raider's lines are the approved ones", () => {
	const spec = readFileSync("docs/specs/communications.md", "utf8");
	const from = spec.indexOf("**Raider.**");
	const table = spec.slice(from, spec.indexOf("**Station.**", from));
	const approved = [...table.matchAll(/`(.*?)` \|$/gm)].map(([, line]) => line);
	expect(
		[
			DEMAND,
			...DEMAND_REPLIES.map(({ say }) => say),
			...Object.values(DEMAND_ANSWERS),
		].sort(),
	).toEqual(approved.sort());
});

describe("a raider that asks first", () => {
	test("says so at once, with every reply beside it and nothing taken", async () => {
		const { step, phase, line, replies, radio, heard, game } =
			await demandGame();
		step(DT);
		expect(phase()).toBe("demand");
		expect(line()).toBe(DEMAND);
		expect(replies()).toEqual([REFUSE, GIVE, BLUFF, "End the call"]);
		expect(radio.screen()).toMatchObject({ name: "Raider 01", distance: 30 });
		expect(heard).toMatchObject({ tones: 1, drops: [] });
		expect(game.commander.cargo).toEqual({ Food: 9, Machinery: 6 });
	});

	test("waits as long as it said, without a lock, and then takes silence for a no", async () => {
		const { step, phase, line, heard } = await demandGame();
		step(DT);
		step(RAIDER_DEMAND_WAIT_S - DT);
		expect(phase()).toBe("demand");
		step(2 * DT);
		expect(phase()).toBe("contest");
		expect(line()).toBe("No answer? Have it your way.");
		expect(heard.drops).toEqual([]);
		step(4);
		expect(heard.drops).toEqual(["interdicted by Raider 01"]);
	});

	test("refused, tries for its lock as it does today", async () => {
		const { step, phase, line, say, heard, game } = await demandGame();
		step(DT);
		say(REFUSE);
		expect(line()).toBe("Your choice.");
		step(DT);
		expect(phase()).toBe("contest");
		expect(game.leg.encounter.contest.elapsedS).toBe(0);
		step(1);
		expect(line()).toBe("Your choice.");
		step(3);
		expect(heard.drops).toHaveLength(1);
		expect(phase()).toBe("duel");
		expect(game.commander.cargo).toEqual({ Food: 9, Machinery: 6 });
	});

	test("takes a pilot who ends the call for one who refuses", async () => {
		const { step, phase, line, say } = await demandGame();
		step(DT);
		say("End the call");
		expect(line()).toBe("Your choice.");
		step(DT);
		expect(phase()).toBe("contest");
	});

	test("given the cargo, is gone with the largest lot and nothing else", async () => {
		const { step, phase, line, say, heard, game } = await demandGame();
		step(DT);
		const world = game.commerceWorld;
		say(GIVE);
		expect(line()).toBe("Good. Now keep flying.");
		expect(phase()).toBeNull();
		expect(game.leg.encounterView).toBeNull();
		expect(game.commander.cargo).toEqual({ Machinery: 6 });
		expect(game.commerceWorld).toBe(world);
		step(DT);
		expect(line()).toBe("Good. Now keep flying.");
		step(20);
		expect(heard.drops).toEqual([]);
		expect(line()).toBeNull();
	});

	test("has nothing to be given by a pilot with no lot worth taking", async () => {
		const { step, replies } = await demandGame({ cargo: { Food: 4.9 } });
		step(DT);
		expect(replies()).toEqual([REFUSE, BLUFF, "End the call"]);
	});

	test("bluffed with a patrol on the scanner, believes it and goes", async () => {
		const { step, phase, line, say, game } = await demandGame();
		step(DT);
		game.trafficContacts.set("patrol", {});
		say(BLUFF);
		expect(line()).toBe("I see them. Another time.");
		expect(phase()).toBeNull();
		expect(game.commander.cargo).toEqual({ Food: 9, Machinery: 6 });
	});

	test("bluffed with nobody near, says so and tries for its lock", async () => {
		const { step, phase, line, say } = await demandGame();
		step(DT);
		say(BLUFF);
		expect(line()).toBe("I've looked. There's nobody there.");
		step(DT);
		expect(phase()).toBe("contest");
	});

	test("fights a pilot who leaves cruise instead of answering", async () => {
		const { step, phase, line, game } = await demandGame();
		step(DT);
		game.leg.regime = "normal";
		step(DT);
		expect(phase()).toBe("duel");
		expect(line()).toBe("Your choice.");
	});

	test("has all its replies again the next time it asks", async () => {
		const { step, say, replies, game } = await demandGame();
		const { encounter } = game.leg;
		step(DT);
		say(REFUSE);
		step(DT);
		game.leg.encounter = encounter;
		step(DT);
		expect(replies()).toEqual([REFUSE, GIVE, BLUFF, "End the call"]);
	});
});

describe("the wait", () => {
	test("goes on while the pilot looks away", async () => {
		const { step, phase, glass } = await demandGame();
		step(DT);
		glass.onScreen = false;
		step(RAIDER_DEMAND_WAIT_S + DT);
		expect(phase()).toBe("contest");
	});

	test("stops for a warning, and goes on from there with the replies back", async () => {
		const { step, phase, heard, replies, line } = await demandGame();
		step(DT);
		step(RAIDER_DEMAND_WAIT_S - 1);
		heard.warned = true;
		step(30);
		expect(phase()).toBe("demand");
		expect(replies()).toEqual([]);
		expect(line()).toBe("Raider 01, on hold");
		heard.warned = false;
		step(WARNING_HOLD_S + DT);
		expect(replies()).toHaveLength(4);
		step(0.5);
		expect(phase()).toBe("demand");
		step(1);
		expect(phase()).toBe("contest");
	});
});

describe("no demand, and the contest of today", () => {
	test.each<[string, Parameters<typeof demandGame>[0], object, boolean]>([
		["the raider does not ask", { asks: false }, {}, false],
		["the right screen is out of sight", {}, { onScreen: false }, false],
		["a missile is on its way", {}, { missile: true }, false],
		["a warning sounds", {}, {}, true],
	])("when %s", async (_, over, glass, warned) => {
		const flown = await demandGame(over);
		Object.assign(flown.glass, glass);
		flown.heard.warned = warned;
		flown.step(DT);
		expect(flown.phase()).toBe("contest");
		expect(flown.radio.radio.talk).toBeNull();
		expect(flown.heard.tones).toBe(0);
	});

	test("while a warning that has sounded still holds the radio", async () => {
		const { radio, step, phase } = await demandGame();
		radio.warningSounded();
		radio.step(0);
		step(DT);
		expect(phase()).toBe("contest");
	});
});

test("about half of the raiders on a leg ask first, and the same ones every time", () => {
	const drawn = Array.from({ length: 4000 }, (_, leg) =>
		scheduleEncounter(
			() => true,
			3,
			{ seed: 99, government: 0 },
			leg,
			0,
			"watched",
		),
	).filter((e) => e !== null);
	const share = drawn.filter((e) => e.asks).length / drawn.length;
	expect(Math.abs(share - RAIDER_DEMAND_SHARE)).toBeLessThan(0.05);
	const [some] = drawn;
	expect(drawn.some((e) => e.asks !== some.asks)).toBe(true);
});

describe("the lot", () => {
	test("is the largest, by name where two are equal, and counts only tonnes", () => {
		expect(demandedLot({ Food: 6, Machinery: 7, Computers: 7 })).toEqual({
			good: "Computers",
			tonnes: 7,
		});
		expect(demandedLot({ Gold: 900, Food: RAIDER_DEMAND_MIN_T })).toEqual({
			good: "Food",
			tonnes: RAIDER_DEMAND_MIN_T,
		});
		expect(demandedLot({ Gold: 900 })).toBeNull();
		expect(demandedLot({})).toBeNull();
	});

	test("is all that the replies are made from", () => {
		const nothing = { record: {}, reports: [], found: new Set() };
		const demand = { text: "", fact: 1 };
		expect(demandFacts(null)).toEqual({ ...nothing, own: { demand } } as never);
		expect(demandFacts({ good: "Food", tonnes: 6 })).toEqual({
			...nothing,
			own: {
				demand,
				tonnes: { text: "6", fact: 6 },
				good: { text: "food", fact: "Food" },
			},
		} as never);
	});

	test("is said to a tenth of a tonne", async () => {
		const { step, replies } = await demandGame({ cargo: { Food: 7.26 } });
		step(DT);
		expect(replies()).toContain("Take the 7.3 t of food.");
	});
});

describe("the bluff", () => {
	const alone = { onScanner: [], stations: [], from: v3() };
	const station = (type: StationType, km: number) => ({
		...alone,
		stations: [{ key: carrierKey(1, "s"), type, pos: v3(km, 0, 0) }],
	});
	const works = (help: Parameters<typeof demandAnswer>[1]) =>
		demandAnswer("bluff", help).letsGo;

	test("needs a ship of the law or a lawful station that could hear", () => {
		expect(works({ ...alone, onScanner: ["freighter", "patrol"] })).toBe(true);
		expect(works({ ...alone, onScanner: ["interceptor"] })).toBe(true);
		expect(works({ ...alone, onScanner: ["freighter", "miner"] })).toBe(false);
		expect(works(station("trade", DISTRESS_RANGE_KM))).toBe(true);
		expect(works(station("trade", DISTRESS_RANGE_KM + 1))).toBe(false);
		expect(works(station("outpost", 1))).toBe(false);
	});
});

describe("the hold event", () => {
	const world = newWorld(47);
	const paid = withAccount(
		newCommander(PLAYER_BASELINE_HULL),
		acquire(
			acquire(
				accountOf(newCommander(PLAYER_BASELINE_HULL)),
				"Machinery",
				8,
				money.fromNumber(400),
			),
			"Food",
			6,
			money.fromNumber(24),
		),
	);
	const holdings = (commander = paid): Holdings => ({
		commander,
		requests: emptyRequests(),
		ladders: commander.accounting
			? ladderFromAccount(emptyLadderRecord(), commander.accounting)
			: emptyLadderRecord(),
		ladderPending: emptyPending(),
	});
	const give = (h: Holdings) =>
		applyHoldEvent(h, world, { kind: "give-cargo" });

	test("takes the lot whole, with what it cost, and pays nothing", () => {
		const before = holdings();
		const out = give(before);
		const { commander, ladders } = out.holdings;
		expect(commander.cargo).toEqual({ Food: 6 });
		expect(commander.credits).toBe(before.commander.credits);
		expect(ladders.basis).toEqual(projectBasis(commander.accounting!));
		expect(Object.keys(ladders.basis)).toEqual(["Food"]);
		expect(ladders.banked).toEqual(before.ladders.banked);
		expect(out.world).toBe(world);
		expect(adoptEffects(out.kind, { holdings: before, world }, out)).toEqual({
			save: true,
			consoleRevision: false,
			requestRevision: false,
			redraw: false,
		});
	});

	test("changes nothing where there is no such lot", () => {
		const before = holdings(newCommander(PLAYER_BASELINE_HULL));
		const out = give(before);
		expect(out.holdings).toBe(before);
		expect(out.world).toBe(world);
	});

	test("never takes a job's cargo, however much of it is aboard", () => {
		const lot = { offerId: "job", good: "Computers", aboardT: 12 };
		const requests = {
			...emptyRequests(),
			entrustedByLotId: { lot: lot as never },
		};
		const before = { ...holdings(), requests };
		const { holdings: after } = give(before);
		expect(after.requests).toBe(requests);
		expect(after.commander.cargo).toEqual({ Food: 6 });
		expect(holdOf(before).usedT - holdOf(after).usedT).toBe(8);
		const only = {
			...before,
			commander: newCommander(PLAYER_BASELINE_HULL),
		};
		expect(give(only).holdings).toBe(only);
	});

	test("never takes what lies in a shipyard's custody", () => {
		const deposited = depositYard(paid, {
			galaxyIndex: 0,
			station: carrierKey(3, "yard"),
			hull: "miner",
			good: "Machinery",
			quantity: 4,
		})!;
		expect(deposited.cargo).toEqual({ Machinery: 4, Food: 6 });
		const first = give(holdings(deposited)).holdings;
		expect(first.commander.cargo).toEqual({ Machinery: 4 });
		expect(first.commander.yardProjects).toEqual(deposited.yardProjects);
		expect(give(first).holdings).toBe(first);
	});
});
