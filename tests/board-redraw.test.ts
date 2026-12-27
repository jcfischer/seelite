import { describe, expect, test } from "bun:test";
import {
	type LiveCockpitState,
	cockpitStructureKey,
} from "../src/live-cockpit";
import { RELAY_REPAIR_S, RELAY_WRECK_S } from "../src/pirate-relay";
import {
	boardBody,
	journalBody,
	type RequestsView,
} from "../src/requests-view";
import {
	DOCKED_AT_S,
	PURSUIT,
	pursuitDock,
	relayDock,
	relayKilledAt,
	shipLostAt,
	tradeAt,
} from "./helpers/board-dock";
import { dockedGame } from "./helpers/board-game";

type DockedGame = Awaited<ReturnType<typeof dockedGame>>;
type Page = "Board" | "Journal";

const keyOf = (
	requests: RequestsView,
	page: Page,
	shown: Partial<LiveCockpitState> = {},
) =>
	cockpitStructureKey({
		visible: true,
		dockPhase: "docked",
		headLook: page === "Board" ? "forward" : "left",
		leftTab: "Journal",
		rightTab: "Flight",
		stationConsole: { tab: "Board", label: "Station", revision: 0 },
		launchHold: null,
		requests,
		...shown,
	} as unknown as LiveCockpitState);

const bodyOf = { Board: boardBody, Journal: journalBody };

const redraw = (game: DockedGame, page: Page, change: () => void) => {
	const before: RequestsView = game.requestsView();
	const revisions = [game.stationConsoleRevision, game.requestRevision];
	change();
	const after: RequestsView = game.requestsView();
	expect([game.stationConsoleRevision, game.requestRevision]).toEqual(
		revisions,
	);
	return {
		content: bodyOf[page](after) !== bodyOf[page](before),
		redrawn: keyOf(after, page) !== keyOf(before, page),
		before,
		after,
	};
};

const families = (view: RequestsView) => view.offers.map((o) => o.family);

describe("the Board redraws with no input when what it posts changes (node #1644)", () => {
	test("a relay's return posts its Bounty", async () => {
		const dock = relayDock();
		const game = await dockedGame(dock);
		game.commerceWorld = relayKilledAt(dock, DOCKED_AT_S);
		const { redrawn, before, after } = redraw(game, "Board", () => {
			game.world.gameTime = DOCKED_AT_S + RELAY_WRECK_S + RELAY_REPAIR_S;
		});
		expect(families(before)).not.toContain("bounty");
		expect(families(after)).toContain("bounty");
		expect(redrawn).toBe(true);
	});

	test("a ship's loss posts a Salvage job", async () => {
		const dock = relayDock();
		const game = await dockedGame(dock);
		const { redrawn, before, after } = redraw(game, "Board", () => {
			game.commerceWorld = shipLostAt(dock, DOCKED_AT_S);
		});
		expect(families(before)).not.toContain("salvage");
		expect(families(after)).toContain("salvage");
		expect(redrawn).toBe(true);
	});

	test("a shortage that arrives on its own posts a Supply order", async () => {
		const dock = relayDock();
		const game = await dockedGame(dock);
		const { redrawn, before, after } = redraw(game, "Board", () => {
			game.commerceWorld = tradeAt(dock, "Food", 12);
		});
		expect(families(before)).not.toContain("procurement");
		expect(families(after)).toContain("procurement");
		expect(redrawn).toBe(true);
	});

	test("an offer whose terms change under the same id redraws", async () => {
		const game = await dockedGame(relayDock());
		const view: RequestsView = game.requestsView();
		const [first, ...rest] = view.offers;
		const dearer = {
			...view,
			offers: [{ ...first, rewardCr: first.rewardCr + 1 }, ...rest],
		};
		expect(keyOf(dearer, "Board")).not.toBe(keyOf(view, "Board"));
	});
});

describe("the Journal redraws with no input when a fact it shares with the Board changes (node #1644)", () => {
	test("a shortage that arrives puts a pursuit's step back on the Board", async () => {
		const dock = pursuitDock(19);
		const game = await dockedGame(dock);
		game.commerceWorld = tradeAt(dock, "Food", -24);
		const { content, redrawn } = redraw(game, "Journal", () => {
			game.commerceWorld = dock.commerceWorld;
		});
		expect(content).toBe(true);
		expect(redrawn).toBe(true);
	});

	test("a cancelled Salvage job can be accepted again only while its loss is posted", async () => {
		const dock = relayDock();
		const game = await dockedGame(dock);
		const lost = shipLostAt(dock, DOCKED_AT_S);
		game.commerceWorld = lost;
		const terms = game
			.requestsView()
			.offers.find((o: { family: string }) => o.family === "salvage");
		game.requests = {
			...game.requests,
			byId: {
				[terms.id]: {
					offerId: terms.id,
					terms,
					status: "cancelled",
					evidence: [],
				},
			},
		};
		game.requestSelectedId = terms.id;
		game.commerceWorld = dock.commerceWorld;
		const { content, redrawn } = redraw(game, "Journal", () => {
			game.commerceWorld = lost;
		});
		expect(content).toBe(true);
		expect(redrawn).toBe(true);
	});

	test("a pursuit's step leaves the Board, which only the Journal's lead line says", async () => {
		const view: RequestsView = (
			await dockedGame(pursuitDock(19))
		).requestsView();
		const gone = { ...view, arcIdsWithStep: [] };
		expect(keyOf(gone, "Journal")).not.toBe(keyOf(view, "Journal"));
		expect(keyOf(gone, "Board")).toBe(keyOf(view, "Board"));
	});

	test("the message above the page changes", async () => {
		const view: RequestsView = (await dockedGame(relayDock())).requestsView();
		for (const page of ["Board", "Journal"] as const)
			expect(keyOf({ ...view, message: "Changed." }, page)).not.toBe(
				keyOf(view, page),
			);
	});
});

describe("a past incident's age (node #1664)", () => {
	const aged = (view: RequestsView, age: string): RequestsView => ({
		...view,
		handoffs: [
			{
				incidentId: "past",
				closedAtS: 0,
				lines: [`Closed ${age}: the freighter was lost.`],
				actions: [],
			},
		],
	});

	test("redraws the Journal, and no other page", async () => {
		const view = (await dockedGame(relayDock())).requestsView();
		const one = aged(view, "1 minute ago");
		const two = aged(view, "2 minutes ago");
		expect(keyOf(two, "Journal")).not.toBe(keyOf(one, "Journal"));
		expect(keyOf(aged(view, "1 minute ago"), "Journal")).toBe(
			keyOf(one, "Journal"),
		);
		expect(keyOf(two, "Board")).toBe(keyOf(one, "Board"));
	});
});

describe("what does not redraw the Board or the Journal (node #1644)", () => {
	const selectFirst = (game: DockedGame) => {
		game.requestSelectedId = game.requestsView().offers[0].id;
	};

	test("the next update, with nothing moved", async () => {
		const game = await dockedGame(pursuitDock(11));
		for (const page of ["Board", "Journal"] as const)
			expect(redraw(game, page, () => {}).redrawn).toBe(false);
	});

	test("an age that ticks, on an offer's terms and on a pursuit's lead", async () => {
		const game = await dockedGame(pursuitDock(11));
		selectFirst(game);
		const tick = () => {
			game.world.gameTime += 60;
		};
		for (const page of ["Board", "Journal"] as const) {
			const { content, redrawn } = redraw(game, page, tick);
			expect(content).toBe(true);
			expect(redrawn).toBe(false);
		}
		expect(game.requests.arcsById[PURSUIT].current.kind).toBe("lead");
	});

	test("a change to a page that is not on screen", async () => {
		const dock = relayDock();
		const game = await dockedGame(dock);
		const { before, after } = redraw(game, "Board", () => {
			game.commerceWorld = shipLostAt(dock, DOCKED_AT_S);
		});
		const market = { tab: "Market", label: "Station", revision: 0 };
		for (const shown of [
			{ stationConsole: market },
			{ headLook: "right" },
			{ headLook: "left", leftTab: "Navigation" },
		] as unknown as Partial<LiveCockpitState>[])
			expect(keyOf(after, "Board", shown)).toBe(keyOf(before, "Board", shown));
	});
});
