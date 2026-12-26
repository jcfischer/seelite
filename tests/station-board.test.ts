import { describe, expect, test } from "bun:test";
import { arcsOnDock } from "../src/arc-play";
import {
	canPostJobs,
	type JobFamily,
	type JobOffer,
	SALVAGE_OFFER_WINDOW_S,
} from "../src/jobs";
import { RELAY_REPAIR_S, RELAY_WRECK_S } from "../src/pirate-relay";
import { type RequestsState, requestAction } from "../src/requests";
import { type BoardFacts, StationBoard } from "../src/station-board";
import {
	type BoardDock,
	DOCKED_AT_S,
	HOLD_T,
	PURSUIT,
	pursuitDock,
	RANGE_LY,
	relayDock,
	relayKilledAt,
	relayLiveAt,
	shipLostAt,
	stationKeyAt,
	tradeAt,
} from "./helpers/board-dock";

const factsAt = (
	dock: BoardDock,
	changed: Partial<BoardFacts> = {},
): BoardFacts => {
	const facts = {
		systems: dock.galaxy.systems,
		system: dock.system,
		station: dock.station,
		commerceWorld: dock.commerceWorld,
		requests: dock.requests,
		gameTimeS: DOCKED_AT_S,
		jumpRangeLy: RANGE_LY,
		holdT: HOLD_T,
		consoleRevision: 0,
		...changed,
	};
	return {
		relayLive: relayLiveAt(
			{ ...dock, commerceWorld: facts.commerceWorld },
			facts.gameTimeS,
		),
		...facts,
	};
};

const has = (offers: JobOffer[], family: JobFamily) =>
	offers.some((o) => o.family === family);

const visit = (dock: BoardDock) => {
	const board = new StationBoard();
	return {
		board,
		read: (changed: Partial<BoardFacts> = {}) =>
			board.read(factsAt(dock, changed)),
	};
};

const withLead = (
	dock: BoardDock,
	change: (arc: any) => object,
): RequestsState => {
	const arc = dock.requests.arcsById[PURSUIT];
	return {
		...dock.requests,
		arcsById: { [PURSUIT]: { ...arc, ...change(arc) } as typeof arc },
	};
};

describe("when the ordinary offers are bound again", () => {
	const dock = relayDock();

	test("the clock alone rebinds nothing, and the array is the same one", () => {
		const { read } = visit(dock);
		const { offers } = read();
		expect(offers.length).toBeGreaterThan(0);
		expect(read().offers).toBe(offers);
		expect(read({ gameTimeS: DOCKED_AT_S + 3_600 }).offers).toBe(offers);
	});

	test("a trade at this dock rebinds them, because it moves the shortage a supply order reads", () => {
		const { read } = visit(dock);
		expect(has(read().offers, "procurement")).toBe(false);
		const commerceWorld = tradeAt(dock, "Food", 12);
		const traded = read({ commerceWorld, consoleRevision: 1 });
		expect(has(traded.offers, "procurement")).toBe(true);
	});

	test("a shortage that arrives here on its own rebinds them, and one elsewhere does not (node #1644)", () => {
		const { read } = visit(dock);
		const { offers } = read();
		const elsewhere = tradeAt(pursuitDock(11), "Food", 12);
		expect(read({ commerceWorld: elsewhere }).offers).toBe(offers);
		const short = read({ commerceWorld: tradeAt(dock, "Food", 12) });
		expect(has(short.offers, "procurement")).toBe(true);
	});

	test("a relay killed takes its Bounty down, and its repair posts one during the visit", () => {
		const { read } = visit(dock);
		const commerceWorld = relayKilledAt(dock, DOCKED_AT_S);
		const back = DOCKED_AT_S + RELAY_WRECK_S + RELAY_REPAIR_S;
		expect(has(read().offers, "bounty")).toBe(true);
		const dead = read({ commerceWorld }).offers;
		expect(has(dead, "bounty")).toBe(false);
		expect(read({ commerceWorld, gameTimeS: back - 1 }).offers).toBe(dead);
		expect(has(read({ commerceWorld, gameTimeS: back }).offers, "bounty")).toBe(
			true,
		);
	});

	test("a Salvage offer is posted while its window is open and gone when it closes, with no trade", () => {
		const { read } = visit(dock);
		const commerceWorld = shipLostAt(dock, DOCKED_AT_S);
		const closes = DOCKED_AT_S + SALVAGE_OFFER_WINDOW_S;
		expect(has(read().offers, "salvage")).toBe(false);
		expect(has(read({ commerceWorld }).offers, "salvage")).toBe(true);
		expect(
			has(read({ commerceWorld, gameTimeS: closes - 1 }).offers, "salvage"),
		).toBe(true);
		expect(
			has(read({ commerceWorld, gameTimeS: closes }).offers, "salvage"),
		).toBe(false);
	});

	test("a settled job posts the requester's next episode, whichever post settled", () => {
		const { read } = visit(dock);
		for (const offer of read().offers) {
			const settled = {
				...dock.requests,
				byId: {
					[offer.id]: { status: "completed", settledAt: 150, terms: offer },
				},
			} as unknown as RequestsState;
			const next = read({ requests: settled }).offers;
			expect(next.some((o) => o.id === offer.id)).toBe(false);
			expect(
				next.find((o) => o.rowId === offer.rowId && o.family === offer.family)
					?.episode,
			).toBe(offer.episode + 1);
		}
	});

	test("the order the journal lists settled jobs in rebinds nothing", () => {
		const { read } = visit(dock);
		const settled = read().offers.map((terms) => [
			terms.id,
			{ status: "completed", settledAt: 150, terms },
		]);
		expect(settled.length).toBeGreaterThan(1);
		const listed = (jobs: typeof settled) =>
			read({
				requests: {
					...dock.requests,
					byId: Object.fromEntries(jobs),
				} as RequestsState,
			}).offers;
		expect(listed([...settled].reverse())).toBe(listed(settled));
	});

	test("each station of a system posts its own offers and none delivers to itself", () => {
		const { read } = visit(dock);
		const stations = dock.system.contents.stations.filter(canPostJobs);
		expect(stations.length).toBeGreaterThan(1);
		for (const station of stations) {
			const key = stationKeyAt({ ...dock, station });
			const couriers = read({ station }).offers.filter(
				(o) => o.family === "courier",
			);
			expect(couriers.length).toBeGreaterThan(0);
			for (const offer of couriers) {
				expect(offer.requester.carrierKey).toBe(key);
				expect(offer.reportAt.carrierKey).not.toBe(key);
			}
		}
	});

	test("a trade reuses the neighbourhood; a new range rebinds nothing alone and redraws it at the next console revision", () => {
		const { read } = visit(dock);
		const courier = (offers: JobOffer[]) =>
			offers.find(
				(o) => o.rowId !== "courier-local-run" && o.family === "courier",
			);
		const { offers } = read();
		const away = courier(offers)!;
		expect(away.distanceLy).toBeGreaterThan(0);
		expect(read({ jumpRangeLy: 0.1 }).offers).toBe(offers);
		expect(courier(read({ systems: [], consoleRevision: 1 }).offers)).toEqual(
			away,
		);
		const short = read({ jumpRangeLy: 0.1, consoleRevision: 2 }).offers;
		expect(courier(short)?.distanceLy ?? 0).toBe(0);
	});
});

describe("a pursuit's step on the Board", () => {
	const dock = pursuitDock(11);
	const step = (
		offers: JobOffer[],
		questionByOfferId: Record<string, string>,
	) => offers.find((o) => questionByOfferId[o.id]);

	test("is posted once, after the ordinary offers, under the pursuit's question", () => {
		const { read } = visit(dock);
		const { offers, questionByOfferId } = read();
		const bound = step(offers, questionByOfferId)!;
		expect(questionByOfferId).toEqual({
			[bound.id]: dock.requests.arcsById[PURSUIT].question,
		});
		expect(offers.at(-1)).toBe(bound);
		expect(read({ gameTimeS: DOCKED_AT_S + 60 }).offers).toBe(offers);
	});

	test("replaces an ordinary offer with the same id", () => {
		const { read } = visit(dock);
		const filled = tradeAt(dock, "Food", -24);
		const ordinary = read({
			commerceWorld: filled,
			requests: { ...dock.requests, arcsById: {} },
		}).offers;
		const { offers, questionByOfferId } = read({ commerceWorld: filled });
		const bound = step(offers, questionByOfferId)!;
		expect(ordinary.map((o) => o.id)).toContain(bound.id);
		expect(offers.filter((o) => o.id === bound.id)).toHaveLength(1);
		expect(offers).toHaveLength(ordinary.length);
	});

	const filledBySale = (here: BoardDock) => ({
		commerceWorld: tradeAt(here, "Food", -24),
		consoleRevision: 1,
	});

	test("goes when a sale during the visit fills its shortage, and the job that fits now takes its place", () => {
		const { read } = visit(dock);
		const first = read();
		expect(step(first.offers, first.questionByOfferId)?.family).toBe(
			"procurement",
		);
		const after = read(filledBySale(dock));
		const next = step(after.offers, after.questionByOfferId)!;
		expect(next.family).toBe("courier");
		expect(has(after.offers, "procurement")).toBe(false);
		expect(after).toEqual(
			new StationBoard().read(factsAt(dock, filledBySale(dock))),
		);
	});

	test("goes and leaves the saved lead alone when nothing here fits any more", () => {
		const here = pursuitDock(19);
		const { board, read } = visit(here);
		const gone = Object.keys(read().questionByOfferId)[0];
		const journal = structuredClone(here.requests);
		const facts = filledBySale(here);
		const after = read(facts);
		expect(after.questionByOfferId).toEqual({});
		expect(after.offers.map((o) => o.id)).not.toContain(gone);
		expect(board.pressed(factsAt(here, facts), gone)).toEqual({
			offer: null,
			arcId: undefined,
		});
		expect(here.requests).toEqual(journal);
	});

	test("can still be taken from a copy kept for later once it has gone, as an ordinary job (owner decision, 2026-12-25)", () => {
		const { board, read } = visit(dock);
		const { offers, questionByOfferId } = read();
		const { id, requester } = step(offers, questionByOfferId)!;
		const press = (
			requests: RequestsState,
			posted: JobOffer[],
			action: string,
			arcStepFor?: string,
		) =>
			requestAction(requests, posted, action, id, {
				now: DOCKED_AT_S + 60,
				docked: requester,
				cargo: {},
				holdRoomT: HOLD_T,
				standing: "clean",
				equipment: [],
				arcStepFor,
			});
		const kept = press(dock.requests, offers, "retain").state;
		const facts = factsAt(dock, { ...filledBySale(dock), requests: kept });
		const pressed = board.pressed(facts, id);
		expect(pressed).toEqual({ offer: null, arcId: undefined });
		const posted = board.read(facts).offers;
		const taken = press(kept, posted, "accept", pressed.arcId);
		expect(taken.ok).toBe(true);
		expect(taken.state.byId[id].status).toBe("accepted");
		expect(taken.state.arcsById).toEqual(dock.requests.arcsById);
		expect(press(dock.requests, posted, "accept").ok).toBe(false);
	});

	const settledHere = () => {
		const [terms] = visit(dock).read().offers;
		return {
			...dock.requests,
			byId: {
				...dock.requests.byId,
				[terms.id]: { status: "completed", settledAt: 150, terms },
			},
		} as RequestsState;
	};

	test.each<[string, () => Partial<BoardFacts>]>([
		[
			"a trade in any good",
			() => ({ commerceWorld: tradeAt(dock, "Textiles", 6) }),
		],
		["a hold of another size", () => ({ holdT: 6 })],
		["another jump range", () => ({ jumpRangeLy: RANGE_LY + 1 })],
		[
			"this system's relay dying",
			() => ({ commerceWorld: relayKilledAt(dock, DOCKED_AT_S) }),
		],
		["a settled job", () => ({ requests: settledHere() })],
	])("is bound again after %s", (_, change) => {
		const { read } = visit(dock);
		const first = read();
		const after = read(change());
		const next = step(after.offers, after.questionByOfferId);
		expect(next).not.toBe(step(first.offers, first.questionByOfferId));
		const fresh = new StationBoard().read(factsAt(dock, change()));
		expect(next).toEqual(step(fresh.offers, fresh.questionByOfferId));
	});

	test("is bound again when a second pursuit's lead points here", () => {
		const { read } = visit(dock);
		const second = "second-opening";
		const { [PURSUIT]: arc } = dock.requests.arcsById;
		const { [PURSUIT]: opening } = dock.requests.byId;
		const requests = {
			...dock.requests,
			byId: { [PURSUIT]: opening, [second]: opening },
		};
		const first = read({ requests });
		const both = read({
			requests: { ...requests, arcsById: { [PURSUIT]: arc, [second]: arc } },
		});
		expect(step(both.offers, both.questionByOfferId)).not.toBe(
			step(first.offers, first.questionByOfferId),
		);
	});

	test("is kept when the pilot takes another job", () => {
		const { read } = visit(dock);
		const first = read();
		const [terms] = first.offers;
		const taken = read({
			requests: {
				...dock.requests,
				byId: {
					...dock.requests.byId,
					[terms.id]: { status: "accepted", settledAt: null, terms },
				},
			} as RequestsState,
		});
		expect(step(taken.offers, taken.questionByOfferId)).toBe(
			step(first.offers, first.questionByOfferId),
		);
	});

	test("is bound again at every docking, and the ordinary offers are not", () => {
		const { board, read } = visit(dock);
		const requests = { ...dock.requests, arcsById: {} };
		const later = { gameTimeS: DOCKED_AT_S + 3_600 };
		const ordinary = read({ requests }).offers;
		const { offers } = read();
		expect(read(later).offers).toBe(offers);
		board.docked();
		const again = read(later);
		expect(step(again.offers, again.questionByOfferId)?.family).toBe("courier");
		expect(read({ ...later, requests }).offers).toBe(ordinary);
	});

	test("is not rerolled by the clock, or by a console revision that moved nothing it reads", () => {
		const { read } = visit(dock);
		const first = read();
		const later = read({ gameTimeS: DOCKED_AT_S + 86_400 });
		expect(later.offers).toBe(first.offers);
		const redrawn = read({
			gameTimeS: DOCKED_AT_S + 86_400,
			consoleRevision: 1,
		});
		expect(step(redrawn.offers, redrawn.questionByOfferId)).toBe(
			step(first.offers, first.questionByOfferId),
		);
	});

	test("binds again when the lead is replaced by a newer one", () => {
		const { read } = visit(dock);
		const first = read();
		const requests = withLead(dock, (arc) => ({
			current: { ...arc.current, observedAt: 150 },
		}));
		const again = read({ requests });
		expect(step(again.offers, again.questionByOfferId)).not.toBe(
			step(first.offers, first.questionByOfferId),
		);
	});

	test("is the one bound before when a pursuit goes dormant and wakes at the same lead", () => {
		const { read } = visit(dock);
		const { offers } = read();
		const requests = withLead(dock, () => ({ status: "dormant" }));
		expect(read({ requests }).offers).not.toBe(offers);
		expect(read().offers).toBe(offers);
	});

	test("is not posted for a dormant pursuit or at another station", () => {
		const { read } = visit(dock);
		expect(
			read({ requests: withLead(dock, () => ({ status: "dormant" })) })
				.questionByOfferId,
		).toEqual({});
		const station = dock.system.contents.stations.find(
			(s) => canPostJobs(s) && s.id !== dock.station.id,
		)!;
		expect(read({ station }).questionByOfferId).toEqual({});
	});
});

describe("the offer a press acts on", () => {
	const dock = pursuitDock(11);

	test("is the row the Board shows, with the pursuit it continues", () => {
		const { board, read } = visit(dock);
		const { offers, questionByOfferId } = read();
		for (const offer of offers) {
			const pressed = board.pressed(factsAt(dock), offer.id);
			expect(pressed.offer).toBe(offer);
			expect(pressed.arcId).toBe(
				questionByOfferId[offer.id] ? PURSUIT : undefined,
			);
		}
	});

	test("is nothing for an id the Board does not post", () => {
		expect(visit(dock).board.pressed(factsAt(dock), "no-such-offer")).toEqual({
			offer: null,
			arcId: undefined,
		});
	});
});

describe("the world a dock and a report compose a pursuit from", () => {
	test("binds the step the Board posts, and reads each system's contents once", () => {
		const dock = pursuitDock(11);
		const { board, read } = visit(dock);
		const { offers, questionByOfferId } = read();
		const { world, site } = board.play(factsAt(dock));
		const docked = arcsOnDock(dock.requests, world, site, DOCKED_AT_S);
		expect(docked.offers.map(({ offer }) => offer)).toEqual(
			offers.filter((o) => questionByOfferId[o.id]),
		);
		const { record } = dock.system;
		expect(site).toEqual({ record, station: dock.station });
		expect(world.contentsOf(record)).toBe(
			board.play(factsAt(dock)).world.contentsOf(record),
		);
	});
});

test("requestAction takes the offer and the pursuit a press answers", () => {
	const dock = pursuitDock(11);
	const { board, read } = visit(dock);
	const { offers, questionByOfferId } = read();
	const id = Object.keys(questionByOfferId)[0];
	const { offer, arcId } = board.pressed(factsAt(dock), id);
	const taken = requestAction(dock.requests, offers, "accept", id, {
		now: DOCKED_AT_S,
		docked: offer!.requester,
		cargo: {},
		holdRoomT: HOLD_T,
		standing: "clean",
		equipment: [],
		arcStepFor: arcId,
	});
	expect(taken.ok).toBe(true);
	expect(taken.state.arcsById[PURSUIT]).toMatchObject({
		current: { kind: "step", offerId: id },
	});
});
