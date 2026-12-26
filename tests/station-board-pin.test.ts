import { describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { messageText } from "../src/arc-play";
import { escapeHtml } from "../src/escape-html";
import {
	canPostJobs,
	type JobOffer,
	SALVAGE_OFFER_WINDOW_S,
} from "../src/jobs";
import { emptyLadderRecord, emptyPending } from "../src/ladder";
import { RELAY_REPAIR_S, RELAY_WRECK_S } from "../src/pirate-relay";
import { RelayVisit } from "../src/relay-visit";
import { boardBody, journalBody } from "../src/requests-view";
import { StationBoard } from "../src/station-board";
import { newCommander } from "../src/station-commerce";
import { effectiveCarrier } from "../src/world-state";
import {
	type BoardDock,
	DOCKED_AT_S,
	PURSUIT,
	pursuitDock,
	RANGE_LY,
	relayDock,
	relayKilledAt,
	shipLostAt,
	stationKeyAt,
	tradeAt,
} from "./helpers/board-dock";
import { idleIncident } from "./helpers/idle-incident";
import { liveGame } from "./lib/game-methods";
import { repoPath } from "./lib/source-scan";

const PIN = repoPath("tests/fixtures/station-board-pin.json");

const dockedGame = async (dock: BoardDock) => {
	const game = await liveGame("actOnRequest", {
		board: new StationBoard(),
		commerceWorld: dock.commerceWorld,
		requests: dock.requests,
		commander: newCommander("courier"),
		ladders: emptyLadderRecord(),
		ladderPending: emptyPending(),
		world: {
			seed: dock.commerceWorld.seed,
			gameTime: DOCKED_AT_S,
			galaxy: dock.galaxy,
			system: dock.system,
		},
		dock: { phase: "docked", stationId: dock.station.id },
		jumpRangeLy: RANGE_LY,
		stationConsoleRevision: 0,
		requestRevision: 0,
		requestSelectedId: null,
		requestMessage: "",
		pirateRelay: new RelayVisit(),
		slotOperational: (key: never) =>
			effectiveCarrier(game.commerceWorld.galaxies[0], key, game.world.gameTime)
				.condition === "operational",
		freighterIncident: idleIncident(),
		stationCommits: { pending: false },
		shipmentPort: () => null,
		currentShipmentReports: () => [],
		passagePilot: () => ({}),
		advanceShipmentClock() {},
		legalStanding: () => "clean",
		updateCockpit() {},
		adoptHoldings(outcome: unknown) {
			game.outcome = outcome;
		},
	});
	return game;
};

const row = (offer: JobOffer) =>
	`${offer.id} | ${offer.title} | ${JSON.stringify(offer.operand)} | ${offer.rewardCr} Cr | ${offer.reportAt.carrierKey}`;

const recorder = async (dock: BoardDock) => {
	const game = await dockedGame(dock);
	const rows: string[] = [];
	let last: JobOffer[] | null = null;
	const read = (label: string) => {
		const view = game.requestsView();
		if (view.offers === last) {
			rows.push(`${label}: same array`);
			return;
		}
		last = view.offers;
		rows.push(`${label}: rebuilt`, ...view.offers.map(row));
		for (const [id, question] of Object.entries(view.arcOffers))
			rows.push(`pursuit ${id}: ${question}`);
	};
	const press = (label: string, action: string, id: string) => {
		const done = game.actOnRequest(action, id);
		const { holdings } = game.outcome;
		rows.push(
			`${label}: ${done} | ${Object.keys(holdings.requests.byId).join(",")} | ${JSON.stringify(
				holdings.requests.arcsById[PURSUIT]?.current ?? null,
			)}`,
		);
	};
	return { game, rows, read, press };
};

const pursuitVisit = async (openedIn: 11 | 19) => {
	const dock = pursuitDock(openedIn);
	const { game, rows, read, press } = await recorder(dock);
	read("dock");
	read("next update");
	game.world.gameTime += 60;
	read("a minute later");
	const { offers, arcOffers } = game.requestsView();
	const step = Object.keys(arcOffers)[0];
	press("accept the step", "accept", step);
	press("report the step", "report", step);
	press(
		"accept an ordinary offer",
		"accept",
		offers.find((o: JobOffer) => o.id !== step).id,
	);
	press("accept an offer nobody posted", "accept", "no-such-offer");
	game.commerceWorld = tradeAt(dock, "Food", -24);
	game.stationConsoleRevision += 1;
	read("the shortage filled");
	press("accept the order whose shortage is filled", "accept", step);
	const lead = game.requests.arcsById[PURSUIT];
	game.requests = {
		...game.requests,
		arcsById: {
			[PURSUIT]: { ...lead, current: { ...lead.current, observedAt: 150 } },
		},
	};
	read("the lead renewed");
	game.dock = { phase: "flying", stationId: null };
	read("undocked");
	press("accept while flying", "accept", step);
	game.dock = { phase: "docked", stationId: dock.station.id };
	read("docked again");
	return rows;
};

const SCENARIOS: Record<string, () => Promise<string[]>> = {
	"the ordinary offers over one visit": async () => {
		const dock = relayDock();
		const { game, rows, read } = await recorder(dock);
		read("dock");
		read("next update");
		game.world.gameTime += 600;
		read("ten minutes later");
		game.commerceWorld = tradeAt(dock, "Food", 12);
		read("a shortage without a console revision");
		game.stationConsoleRevision += 1;
		read("the console revision");
		const killedAt = game.world.gameTime;
		const world = game.commerceWorld;
		game.commerceWorld = relayKilledAt(
			{ ...dock, commerceWorld: world },
			killedAt,
		);
		read("the relay dies");
		game.world.gameTime = killedAt + RELAY_WRECK_S + RELAY_REPAIR_S - 1;
		read("a second before the relay is back");
		game.world.gameTime += 1;
		read("the relay is back");
		const lostAt = game.world.gameTime;
		game.commerceWorld = shipLostAt({ ...dock, commerceWorld: world }, lostAt);
		read("a ship is lost");
		game.world.gameTime = lostAt + SALVAGE_OFFER_WINDOW_S - 1;
		read("a second before the salvage window closes");
		game.world.gameTime += 1;
		read("the salvage window closes");
		game.jumpRangeLy = 3;
		read("a shorter range alone");
		game.stationConsoleRevision += 1;
		read("the shorter range at the next revision");
		return rows;
	},
	"two stations of one system": async () => {
		const dock = relayDock();
		const { game, rows, read } = await recorder(dock);
		for (const station of dock.system.contents.stations.filter(canPostJobs)) {
			game.dock = { phase: "docked", stationId: station.id };
			read(stationKeyAt({ ...dock, station }));
		}
		return rows;
	},
	"a pursuit whose rebind would find another job": () => pursuitVisit(11),
	"a pursuit whose rebind would find nothing here": () => pursuitVisit(19),
};

if (process.env.SEELITE_WRITE_BOARD_PIN) {
	const pin: Record<string, string[]> = {};
	for (const [name, run] of Object.entries(SCENARIOS)) pin[name] = await run();
	writeFileSync(PIN, `${JSON.stringify(pin, null, "\t")}\n`);
}

const pinned: Record<string, string[]> = JSON.parse(readFileSync(PIN, "utf8"));

for (const [name, run] of Object.entries(SCENARIOS))
	test(`${name} reads as recorded: the ordinary offers from before the Board left Game (node #1620), the pursuit steps since node #1629`, async () => {
		expect(await run()).toEqual(pinned[name]);
	});

test("a docking posts the step it announces when only the clock moved since the last one (node #1629)", async () => {
	const dock = pursuitDock(11);
	const game = await dockedGame(dock);
	const posted = () => {
		const { offers, arcOffers } = game.requestsView();
		return offers
			.filter((o: JobOffer) => arcOffers[o.id])
			.map((o: JobOffer) => o.title);
	};
	expect(posted()).toEqual(["Supply order"]);
	game.dock = { phase: "flying", stationId: null };
	game.world.gameTime += 3_600;
	const arrival = await liveGame("bankLadders", { ...game });
	arrival.bankLadders(stationKeyAt(dock), dock.station.id);
	const { holdings, signals } = game.outcome;
	game.requests = holdings.requests;
	game.dock = { phase: "docked", stationId: dock.station.id };
	expect(messageText(signals.message)).toContain(
		"Urgent delivery is on this station's Board",
	);
	expect(posted()).toEqual(["Urgent delivery"]);
});

describe("the Journal's line for a pursuit whose lead names a station (node #1635)", () => {
	const leadLines = (game: any): string[] =>
		[
			...journalBody(game.requestsView()).matchAll(
				/<span data-live-arc-now>([^<]*)<\/span>/g,
			),
		].map(([, line]) => line);
	const fillShortage = (game: any, dock: BoardDock) => {
		game.commerceWorld = tradeAt(dock, "Food", -24);
	};
	const DOCK_THERE = "Lead from MARELE, 100s old. Dock at MARELE.";

	test("docked there with nothing on the Board for it, says so and keeps the source and age", async () => {
		const dock = pursuitDock(19);
		const game = await dockedGame(dock);
		fillShortage(game, dock);
		const { requests } = game;
		expect(leadLines(game)).toEqual([
			"Lead from MARELE, 100s old. Nothing here for this pursuit right now.",
		]);
		expect(game.requests).toBe(requests);
		expect(requests).toEqual(pursuitDock(19).requests);
	});

	test("docked there with a step on the Board, reads as before", async () => {
		expect(leadLines(await dockedGame(pursuitDock(19)))).toEqual([DOCK_THERE]);
	});

	test("undocked, reads as before", async () => {
		const dock = pursuitDock(19);
		const game = await dockedGame(dock);
		fillShortage(game, dock);
		game.dock = { phase: "flying", stationId: null };
		expect(leadLines(game)).toEqual([DOCK_THERE]);
	});

	test("docked elsewhere, reads as before", async () => {
		const dock = pursuitDock(19);
		const game = await dockedGame(dock);
		fillShortage(game, dock);
		const elsewhere = dock.system.contents.stations.find(
			(s) => canPostJobs(s) && s.id !== dock.station.id,
		)!;
		game.dock = { phase: "docked", stationId: elsewhere.id };
		expect(leadLines(game)).toEqual([DOCK_THERE]);
	});

	test("two pursuits offered the same job here both read as before", async () => {
		const dock = pursuitDock(19);
		const game = await dockedGame(dock);
		const { byId, arcsById } = dock.requests;
		game.requests = {
			...dock.requests,
			byId: { ...byId, second: byId[PURSUIT] },
			arcsById: {
				...arcsById,
				second: { ...arcsById[PURSUIT], question: "Another question?" },
			},
		};
		expect(Object.keys(game.requestsView().arcOffers)).toHaveLength(1);
		expect(leadLines(game)).toEqual([DOCK_THERE, DOCK_THERE]);
	});
});

describe("the message a docking leaves at the top of the Board and the Journal (node #1635)", () => {
	const crossTheAperture = async (dock: BoardDock) => {
		const { adoptHoldings: _, ...fields } = await dockedGame(dock);
		const game = await liveGame("actOnRequest", {
			...fields,
			saveDirty() {},
			markRungs() {},
			consoleNotify() {},
		});
		const crossing = await liveGame("bankLadders", { ...game });
		crossing.bankLadders(stationKeyAt(dock), dock.station.id);
		for (const banked of [
			"requests",
			"requestMessage",
			"commander",
			"ladders",
			"ladderPending",
		])
			game[banked] = crossing[banked];
		return game;
	};
	const message = (game: any): string => {
		const view = game.requestsView();
		for (const body of [boardBody(view), journalBody(view)])
			expect(body).toContain(`role="status">${escapeHtml(view.message)}</p>`);
		return view.message;
	};
	const fillShortage = (game: any, dock: BoardDock) => {
		game.commerceWorld = tradeAt(dock, "Food", -24);
		game.stationConsoleRevision += 1;
	};
	const questionOf = (dock: BoardDock) =>
		dock.requests.arcsById[PURSUIT].question;
	const announced = (dock: BoardDock) =>
		`Supply order is on this station's Board for "${questionOf(dock)}".`;
	const stepOf = (game: any) => Object.keys(game.requestsView().arcOffers)[0];

	test("goes when the pursuit has no step here any more, and the read writes nothing", async () => {
		const dock = pursuitDock(19);
		const game = await crossTheAperture(dock);
		expect(message(game)).toBe(announced(dock));
		fillShortage(game, dock);
		const { requests, requestMessage } = game;
		expect(message(game)).toBe("");
		expect(game.requests).toBe(requests);
		expect(game.requestMessage).toBe(requestMessage);
	});

	test("goes when another job replaces the step, and the new one is not announced", async () => {
		const dock = pursuitDock(11);
		const game = await crossTheAperture(dock);
		expect(message(game)).toBe(announced(dock));
		fillShortage(game, dock);
		expect(Object.keys(game.requestsView().arcOffers)).toHaveLength(1);
		expect(message(game)).toBe("");
	});

	test("keeps what it says about another pursuit", async () => {
		const dock = pursuitDock(19);
		const step = stepOf(await dockedGame(dock));
		const { offers } = (await dockedGame(dock)).requestsView();
		const terms = offers.find((o: JobOffer) => o.id === step);
		const { byId, arcsById } = dock.requests;
		const lead = arcsById[PURSUIT] as any;
		const game = await crossTheAperture({
			...dock,
			requests: {
				...dock.requests,
				byId: {
					...byId,
					second: byId[PURSUIT],
					[step]: { ...byId[PURSUIT], offerId: step, terms },
				},
				arcsById: {
					...arcsById,
					second: {
						...lead,
						question: "Another question?",
						finishedStepOfferIds: [step],
					},
				},
			},
		});
		const other =
			'Nothing here fits "Another question?" any more. Lead from MARELE: ORUSLALE may have the next step. Dock there to see it.';
		expect(message(game)).toBe(`${announced(dock)} ${other}`);
		fillShortage(game, dock);
		expect(message(game)).toBe(other);
	});

	test("stays while only the clock moves", async () => {
		const dock = pursuitDock(11);
		const game = await crossTheAperture(dock);
		message(game);
		game.world.gameTime += 3_600;
		expect(message(game)).toBe(announced(dock));
	});

	test("stands from the crossing to the berth, and not after the launch", async () => {
		const dock = pursuitDock(19);
		const game = await crossTheAperture(dock);
		game.dock = { phase: "arriving", stationId: dock.station.id };
		expect(message(game)).toBe(announced(dock));
		game.dock = { phase: "docked", stationId: dock.station.id };
		fillShortage(game, dock);
		expect(message(game)).toBe("");
		game.dock = { phase: "launching", stationId: dock.station.id };
		expect(message(game)).toBe("");
		game.dock = { phase: "flying", stationId: null };
		expect(message(game)).toBe("");
	});

	test.each([
		["a receipt", "accept", stepOf, /^Accepted/],
		["a refusal", "report", stepOf, /./],
	] as const)(
		"%s that replaced it stays when the step goes",
		async (_, action, idOf, says) => {
			const dock = pursuitDock(19);
			const game = await crossTheAperture(dock);
			game.actOnRequest(action, idOf(game));
			const said = message(game);
			expect(said).toMatch(says);
			expect(said).not.toBe(announced(dock));
			fillShortage(game, dock);
			expect(message(game)).toBe(said);
		},
	);

	test("a handover sentence that replaced it stays when the step goes", async () => {
		const dock = pursuitDock(19);
		const game = await crossTheAperture(dock);
		game.adoptHoldings({
			kind: "shipment",
			holdings: game.holdings(),
			world: game.commerceWorld,
			signals: { hullChanged: null, message: "Handed over.", readied: false },
		});
		fillShortage(game, dock);
		expect(message(game)).toBe("Handed over.");
	});
});
