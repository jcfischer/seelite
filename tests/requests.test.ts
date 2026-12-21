/**
 * Node 411: the live request runtime, flown against bound offers rather than
 * fixtures.
 *
 * `missions-and-requests.md` §3 and §4 own the transitions and the cargo
 * ownership; `ordinary-requests.md` §4 owns the mark. These rows check that a
 * job can be accepted, flown, delivered and reported exactly once, and that a
 * courier's cargo is the requester's the whole way.
 */
import { describe, expect, test } from "bun:test";
import { generateGalaxy } from "../src/galaxy";
import type { JobOffer } from "../src/jobs";
import { firstOffer, firstProcurementOffer } from "./helpers/job-board";
import {
	LOST_WITH_SHIP_REASON,
	type RequestsState,
	emptyRequests,
	entrustedTonnesAboard,
	nextAction,
	parseRequests,
	requestAction,
	requestsAfterLostHold,
	settledAt,
	settlementMessage,
} from "../src/requests";

const SYSTEMS = generateGalaxy(0x5ee11e, 0).systems;

const COURIER = firstOffer(SYSTEMS, "courier");

const { offers, offer: courier } = COURIER;

const HOLD_T = 20;
const at = (ref: JobOffer["requester"]) => ({
	galaxyIndex: ref.galaxyIndex,
	carrierKey: ref.carrierKey,
});

const context = (
	overrides: Partial<Parameters<typeof requestAction>[4]> = {},
) => ({
	now: 60,
	docked: at(courier.requester),
	cargo: {} as Readonly<Record<string, number>>,
	holdRoomT: HOLD_T,
	standing: "clean" as const,
	equipment: [] as readonly string[],
	...overrides,
});

const accept = (state: RequestsState = emptyRequests()) =>
	requestAction(state, offers, "accept", courier.id, context());

test("a completed job without a live pursuit cannot remain tracked in a save", () => {
	const taken = accept().state;
	const docked = context({ docked: at(courier.reportAt) });
	const delivered = requestAction(taken, offers, "deliver", courier.id, docked);
	expect(delivered.ok).toBe(true);
	const completed = requestAction(
		delivered.state,
		offers,
		"report",
		courier.id,
		docked,
	);
	expect(completed.ok).toBe(true);
	expect(parseRequests(completed.state, 60)).toEqual(completed.state);
	expect(() =>
		parseRequests({ ...completed.state, trackedRequestId: courier.id }, 60),
	).toThrow("save: invalid Requests journal (identity, terms, time or stage)");
});

test("reporting one job preserves tracking on another accepted job", () => {
	const another = { ...courier, id: "another-job" };
	const second = requestAction(
		accept().state,
		[another],
		"accept",
		another.id,
		context(),
	);
	expect(second.ok).toBe(true);
	const tracked = requestAction(
		second.state,
		[],
		"track",
		another.id,
		context(),
	);
	expect(tracked.ok).toBe(true);
	const delivered = requestAction(
		tracked.state,
		[],
		"deliver",
		courier.id,
		context({ docked: at(courier.reportAt) }),
	);
	expect(delivered.ok).toBe(true);
	const reported = requestAction(
		delivered.state,
		[],
		"report",
		courier.id,
		context({ docked: at(courier.reportAt) }),
	);
	expect(reported.ok).toBe(true);
	expect(reported.state.trackedRequestId).toBe(another.id);
});

describe("§3 — accept, fly, deliver, report, once", () => {
	test("acceptance happens at the requester and nowhere else", () => {
		const elsewhere = requestAction(
			emptyRequests(),
			offers,
			"accept",
			courier.id,
			{
				...context(),
				docked: null,
			},
		);
		expect(elsewhere.ok).toBe(false);
		expect(accept().ok).toBe(true);
	});

	/**
	 * #459 renamed this action's words. The id stays `retain` and §6 keeps
	 * *retained lead*; the message a pilot reads says the plain thing, and says
	 * plainly that nothing was committed. `tests/requests-view.test.ts` owns why
	 * a string like this is checked at all.
	 */
	test("keeping an offer commits nothing, and says so", () => {
		const kept = requestAction(
			emptyRequests(),
			offers,
			"retain",
			courier.id,
			context(),
		);
		expect(kept.ok).toBe(true);
		expect(kept.state.leadsById[courier.id]).toBeDefined();
		expect(kept.state.byId[courier.id]).toBeUndefined();
		expect(kept.message).toBe("Kept for later. You have not accepted it.");
	});

	/**
	 * **What makes a revision bump safe.** #459 rewrote `courier-priority`'s
	 * purpose, danger and consequence and moved the row to `revision: 2`; sage
	 * round 4 was right that nothing exercised the save semantics the bump's own
	 * comment asserts. §1: an accepted request pins its content revision and
	 * terms, and changing the available offer later cannot change them. So the
	 * check is that acceptance stops reading the catalogue at all — every action
	 * after it is flown here against an **empty** offer list, which is a harsher
	 * catalogue change than a reworded row.
	 */
	test("an accepted request is flown off its pinned terms, not the catalogue", () => {
		const state = accept().state;
		expect(state.byId[courier.id].terms).toEqual(courier);
		// An empty list is really an empty catalogue: with nothing accepted,
		// nothing can be. Without this the arm below proves only that `[]` is
		// ignored.
		expect(
			requestAction(emptyRequests(), [], "accept", courier.id, context()).ok,
		).toBe(false);
		let flying = state;
		for (const [action, where] of [
			["deliver", courier.reportAt],
			["report", courier.reportAt],
		] as const) {
			const result = requestAction(flying, [], action, courier.id, {
				...context(),
				docked: where,
			});
			expect(result.ok).toBe(true);
			flying = result.state;
		}
		expect(flying.byId[courier.id].terms).toEqual(courier);
	});

	test("a courier's cargo is the requester's, and it occupies the hold", () => {
		const state = accept().state;
		expect(entrustedTonnesAboard(state)).toBe(courier.operand.tonnes);
		const lots = Object.values(state.entrustedByLotId);
		expect(lots).toHaveLength(1);
		expect(lots[0].goodName).toBe(courier.operand.goodName);
		expect(lots[0].returnTo.carrierKey).toBe(courier.requester.carrierKey);
	});

	test("a hold with no room refuses the job atomically", () => {
		const refused = requestAction(
			emptyRequests(),
			offers,
			"accept",
			courier.id,
			{
				...context(),
				holdRoomT: courier.operand.tonnes - 1,
			},
		);
		expect(refused.ok).toBe(false);
		expect(entrustedTonnesAboard(refused.state)).toBe(0);
	});

	test("delivery needs the report station, not the requester", () => {
		let state = accept().state;
		const here = requestAction(state, offers, "deliver", courier.id, context());
		expect(here.ok).toBe(false);
		const there = requestAction(state, offers, "deliver", courier.id, {
			...context(),
			docked: at(courier.reportAt),
		});
		expect(there.ok).toBe(true);
		state = there.state;
		expect(state.byId[courier.id].status).toBe("ready-to-report");
		// The goods are the buyer's now, so they are out of the hold.
		expect(entrustedTonnesAboard(state)).toBe(0);
	});

	test("handing over a consignment does not touch the pilot's own cargo", () => {
		// **#446's reproduction, pinned.** The principal bought 8 t of Food to
		// fulfil a consignment that was already aboard and reported a bug in
		// the finishing of the job. What this shows is narrower than an
		// explanation of that session: run through the shipped modules, the
		// requester's lot is consumed once, the pilot's Food is untouched and
		// the mark is a single write — so the double-charge the symptom
		// suggests is not in these paths. The session itself was never
		// replayed, and the wording is what this node changes. Pinned as a row
		// rather than a paragraph because a later refactor of the two cargo
		// paths would break it in silence.
		const state = accept().state;
		const mine = { [courier.operand.goodName]: courier.operand.tonnes };
		const delivered = requestAction(state, offers, "deliver", courier.id, {
			...context(),
			docked: at(courier.reportAt),
			cargo: mine,
		});
		expect(delivered.ok).toBe(true);
		// Nothing of the pilot's is asked for, so nothing is taken.
		expect(delivered.cargoDelta).toEqual({});
		// **And the mark is counted, not merely valued.** Asserting only the
		// figure on the report leaves a second −8 t write at deliver green,
		// which is the shape of the double-spend the node was reported as.
		expect(delivered.mark).toBeNull();
		expect(delivered.rewardCr).toBe(0);
		// And the requester's lot is gone exactly once.
		expect(entrustedTonnesAboard(delivered.state)).toBe(0);
		const reported = requestAction(
			delivered.state,
			offers,
			"report",
			courier.id,
			{ ...context(), docked: at(courier.reportAt), cargo: mine },
		);
		expect(reported.ok).toBe(true);
		expect(reported.cargoDelta).toEqual({});
		expect(reported.mark?.trade.units).toBe(-courier.operand.tonnes);
		// **And the sentence calls the pilot's tonnage theirs.** This is the
		// case the node was reported from — the same good on both sides of the
		// ownership line — and the settlement has to keep them apart in words
		// as well as in arithmetic.
		expect(reported.message).toBe(
			`Paid ${courier.rewardCr} Cr. You handed over ${courier.operand.tonnes} t of ${courier.operand.goodName}. You still have ${courier.operand.tonnes} t of ${courier.operand.goodName} of your own.`,
		);
	});

	test("reporting pays once and marks the world once", () => {
		let state = requestAction(accept().state, offers, "deliver", courier.id, {
			...context(),
			docked: at(courier.reportAt),
		}).state;
		const paid = requestAction(state, offers, "report", courier.id, {
			...context(),
			docked: at(courier.reportAt),
		});
		expect(paid.ok).toBe(true);
		expect(paid.rewardCr).toBe(courier.rewardCr);
		expect(paid.mark?.key).toBe(courier.reportAt.carrierKey);
		state = paid.state;

		const again = requestAction(state, offers, "report", courier.id, {
			...context(),
			docked: at(courier.reportAt),
		});
		expect(again.ok).toBe(false);
		expect(again.rewardCr).toBe(0);
		expect(again.mark).toBeNull();
	});

	test("a settled courier lets the requester post its next episode", () => {
		const state = requestAction(
			requestAction(accept().state, offers, "deliver", courier.id, {
				...context(),
				docked: at(courier.reportAt),
			}).state,
			offers,
			"report",
			courier.id,
			{ ...context(), docked: at(courier.reportAt) },
		).state;
		expect(settledAt(state, courier.requester).courier).toBe(1);
	});
});

describe("the offer's clock is the journal's clock", () => {
	// **Seconds, not minutes.** The binder works in game minutes because that
	// is the unit a deficit row is stamped in; the journal's clock is
	// `world.gameTime` in seconds, and the save validates every stamp against
	// it. When the two met in a field with no unit in its name, a fresh offer
	// read 59 minutes old on the console and the refusal below could never
	// fire, because a minute figure is under a second figure at every clock.
	const board = firstOffer(SYSTEMS, "courier", { gameTimeMin: 60 });

	test("an offer is stamped in seconds", () => {
		expect(board.offer.observedAt).toBe(60 * 60);
	});

	test("an action before the offer was posted is refused", () => {
		const early = requestAction(
			emptyRequests(),
			board.offers,
			"accept",
			board.offer.id,
			{
				now: board.offer.observedAt - 1,
				docked: at(board.offer.requester),
				cargo: {},
				holdRoomT: 40,
				standing: "clean" as const,
				equipment: [] as readonly string[],
			},
		);
		expect(early.ok).toBe(false);
		expect(early.message).toContain("no longer available");
		expect(
			requestAction(emptyRequests(), board.offers, "accept", board.offer.id, {
				now: board.offer.observedAt,
				docked: at(board.offer.requester),
				cargo: {},
				holdRoomT: 40,
				standing: "clean" as const,
				equipment: [] as readonly string[],
			}).ok,
		).toBe(true);
	});

	// #485. A stamp rounded to the nearest second lands in the future for the
	// back half of every second, and the gate above then refuses the offer the
	// pilot is looking at as "no longer available". The clock here is the
	// game's own: `main.ts` binds with `world.gameTime / 60`.
	describe("an offer is never stamped later than the clock that bound it", () => {
		const nowS = 3600.9;
		const late = firstOffer(SYSTEMS, "courier", { gameTimeMin: nowS / 60 });

		test("the stamp is the bind clock's second: not after it, not a second before it", () => {
			expect(late.offer.observedAt).toBeLessThanOrEqual(nowS);
			expect(late.offer.observedAt).toBeGreaterThan(nowS - 1);
		});

		test("the offer can be accepted at the moment it was bound", () => {
			const result = requestAction(
				emptyRequests(),
				late.offers,
				"accept",
				late.offer.id,
				{
					now: nowS,
					docked: at(late.offer.requester),
					cargo: {},
					holdRoomT: 40,
					standing: "clean" as const,
					equipment: [] as readonly string[],
				},
			);
			expect(result.message).not.toContain("no longer available");
			expect(result.ok).toBe(true);
		});
	});
});

describe("§4 — cancelling keeps the obligation it created", () => {
	test("a cancelled courier still owes its cargo back to the requester", () => {
		const state = requestAction(
			accept().state,
			offers,
			"cancel",
			courier.id,
			context(),
		).state;
		expect(state.byId[courier.id].status).toBe("cancelled");
		expect(entrustedTonnesAboard(state)).toBe(courier.operand.tonnes);

		const returned = requestAction(
			state,
			offers,
			"return-entrusted",
			courier.id,
			context(),
		);
		expect(returned.ok).toBe(true);
		expect(entrustedTonnesAboard(returned.state)).toBe(0);
	});
});

describe("procurement carries the pilot's own goods", () => {
	/**
	 * A deficit is what posts a procurement job (D8), and a fresh world has
	 * none — the previous version of this row read that as "skip", so neither
	 * branch of the family had a test. The deficit is made here, because it is
	 * a thing a pilot does: it is the mark of a hold bought off that shelf.
	 */
	// `postingStations` is `canPostJobs`, which is "not an outpost" — the same
	// filter this block used to spell out for itself.
	const { offers: shelf, offer: purchase } = firstProcurementOffer(
		SYSTEMS,
		"Food",
		0,
	);
	const atShelf = (
		over: Partial<Parameters<typeof requestAction>[4]> = {},
	) => ({
		now: 60,
		docked: at(purchase.requester),
		cargo: {} as Readonly<Record<string, number>>,
		holdRoomT: 20,
		standing: "clean" as const,
		equipment: [] as readonly string[],
		...over,
	});

	test("it is the pilot's own cargo: no lot is issued, and none is owed", () => {
		expect(purchase.operand.entrusted).toBe(false);
		const accepted = requestAction(
			emptyRequests(),
			shelf,
			"accept",
			purchase.id,
			atShelf(),
		);
		expect(accepted.ok).toBe(true);
		expect(entrustedTonnesAboard(accepted.state)).toBe(0);
	});

	test("delivery needs the goods aboard, and takes them", () => {
		const state = requestAction(
			emptyRequests(),
			shelf,
			"accept",
			purchase.id,
			atShelf(),
		).state;
		const empty = requestAction(
			state,
			shelf,
			"deliver",
			purchase.id,
			atShelf(),
		);
		expect(empty.ok).toBe(false);
		expect(empty.message).toContain(purchase.operand.goodName);

		const laden = requestAction(
			state,
			shelf,
			"deliver",
			purchase.id,
			atShelf({
				cargo: { [purchase.operand.goodName]: purchase.operand.tonnes },
			}),
		);
		expect(laden.ok).toBe(true);
		expect(laden.cargoDelta).toEqual({
			[purchase.operand.goodName]: -purchase.operand.tonnes,
		});
		expect(laden.state.byId[purchase.id].status).toBe("ready-to-report");
	});

	test("a procurement job reports where it was posted", () => {
		expect(purchase.reportAt.carrierKey).toBe(purchase.requester.carrierKey);
		expect(purchase.distanceLy).toBe(0);
	});
});

describe("§3 — a reaccept cannot restore a satisfied objective", () => {
	const delivered = () =>
		requestAction(accept().state, offers, "deliver", courier.id, {
			...context(),
			docked: at(courier.reportAt),
		}).state;

	test("cancelling a ready-to-report job and reaccepting it cannot pay twice", () => {
		const cancelled = requestAction(
			delivered(),
			offers,
			"cancel",
			courier.id,
			context(),
		).state;
		const again = requestAction(
			cancelled,
			offers,
			"accept",
			courier.id,
			context(),
		);
		expect(again.ok).toBe(true);
		// The objective has to be flown again: the evidence was the cargo, and
		// §3 re-evaluates cargo stages for the current issuance.
		expect(again.state.byId[courier.id].status).toBe("accepted");
		const paid = requestAction(again.state, offers, "report", courier.id, {
			...context(),
			docked: at(courier.reportAt),
		});
		expect(paid.ok).toBe(false);
		expect(paid.rewardCr).toBe(0);
		expect(paid.mark).toBeNull();
	});

	test("reaccepting with the consignment still aboard is refused, not doubled", () => {
		const cancelled = requestAction(
			accept().state,
			offers,
			"cancel",
			courier.id,
			context(),
		).state;
		const again = requestAction(
			cancelled,
			offers,
			"accept",
			courier.id,
			context(),
		);
		expect(again.ok).toBe(false);
		expect(entrustedTonnesAboard(again.state)).toBe(courier.operand.tonnes);
		// Returning it first is the way through, and then one lot is issued.
		const returned = requestAction(
			cancelled,
			offers,
			"return-entrusted",
			courier.id,
			context(),
		).state;
		const reaccepted = requestAction(
			returned,
			offers,
			"accept",
			courier.id,
			context(),
		);
		expect(reaccepted.ok).toBe(true);
		expect(Object.values(reaccepted.state.entrustedByLotId).length).toBe(1);
		expect(entrustedTonnesAboard(reaccepted.state)).toBe(
			courier.operand.tonnes,
		);
	});
});

describe("a procurement job settles against the pilot's own hold", () => {
	// **The host's ordering, flown rather than assumed.** `settlementMessage`
	// reads the remainder off `ctx.cargo`, and the claim that the delivery's
	// delta has already landed by then was checked only on the entrusted arm,
	// where `cargoDelta` is empty and the ordering cannot fail. This runs the
	// procurement arm the way `main.ts` runs it: deliver, apply the delta,
	// report with the cargo that is left.
	const board = firstProcurementOffer(SYSTEMS);
	const here = {
		galaxyIndex: board.offer.requester.galaxyIndex,
		carrierKey: board.offer.requester.carrierKey,
	};
	const ctx = (cargo: Record<string, number>) => ({
		now: 120 * 60,
		docked: here,
		cargo,
		holdRoomT: 20,
		standing: "clean" as const,
		equipment: [] as readonly string[],
	});

	const apply = (
		cargo: Record<string, number>,
		delta: Readonly<Record<string, number>>,
	) => {
		const next = { ...cargo };
		for (const [good, amount] of Object.entries(delta)) {
			const left = (next[good] ?? 0) + amount;
			if (left <= 0) delete next[good];
			else next[good] = left;
		}
		return next;
	};

	test("a short hold is refused by the model, not only by the button", () => {
		// **The disabled attribute is a courtesy; this is the rule.** #446
		// added a short-hold gate to the rendered control, and a rendered gate
		// is bypassable from a console or a synthesised click. Nothing pinned
		// that `requestAction` refuses the procurement arm short, so this does.
		const { offers: board3, offer } = board;
		const accepted = requestAction(
			emptyRequests(),
			board3,
			"accept",
			offer.id,
			ctx({}),
		);
		expect(accepted.ok).toBe(true);
		const short = requestAction(accepted.state, board3, "deliver", offer.id, {
			...ctx({ [offer.operand.goodName]: offer.operand.tonnes - 1 }),
		});
		expect(short.ok).toBe(false);
		expect(short.cargoDelta).toEqual({});
		// And the state is the one it was given, so nothing half-applied.
		expect(short.state).toBe(accepted.state);
	});

	test("the remainder is what is left after the delivery, not before it", () => {
		const { offers: board3, offer } = board;
		// Two tonnes more than the job needs, so the remainder is a figure and
		// not a zero — a zero would pass under either ordering.
		let cargo = { [offer.operand.goodName]: offer.operand.tonnes + 2 };
		const accepted = requestAction(
			emptyRequests(),
			board3,
			"accept",
			offer.id,
			ctx(cargo),
		);
		expect(accepted.ok).toBe(true);
		const delivered = requestAction(
			accepted.state,
			board3,
			"deliver",
			offer.id,
			ctx(cargo),
		);
		expect(delivered.ok).toBe(true);
		expect(delivered.cargoDelta).toEqual({
			[offer.operand.goodName]: -offer.operand.tonnes,
		});
		cargo = apply(cargo, delivered.cargoDelta);
		const reported = requestAction(
			delivered.state,
			board3,
			"report",
			offer.id,
			ctx(cargo),
		);
		expect(reported.ok).toBe(true);
		expect(reported.message).toBe(
			`Paid ${offer.rewardCr} Cr for ${offer.operand.tonnes} t of ${offer.operand.goodName} from your hold. You still have 2 t of ${offer.operand.goodName} of your own.`,
		);
	});
});

describe("the settlement says what moved", () => {
	test("a hand-over names the tonnes, the pay and what is left of the pilot's", () => {
		expect(
			settlementMessage({
				tonnes: 8,
				goodName: "Food",
				entrusted: true,
				rewardCr: 180,
				remainingT: 8,
			}),
		).toBe(
			"Paid 180 Cr. You handed over 8 t of Food. You still have 8 t of Food of your own.",
		);
	});

	test("a procurement settlement says the goods were the pilot's", () => {
		expect(
			settlementMessage({
				tonnes: 5,
				goodName: "Textiles",
				entrusted: false,
				rewardCr: 90,
				remainingT: 0,
			}),
		).toBe(
			"Paid 90 Cr for 5 t of Textiles from your hold. You have no Textiles left.",
		);
	});

	test("after a hand-over an empty remainder is silence, not a claim", () => {
		// `You have no Food left` after a hand-over reads as the pilot's Food
		// having gone — the ownership confusion this node removes, pointing the
		// other way. A pilot who carried none of the good is told about the job
		// and nothing else.
		expect(
			settlementMessage({
				tonnes: 8,
				goodName: "Food",
				entrusted: true,
				rewardCr: 180,
				remainingT: 0,
			}),
		).toBe("Paid 180 Cr. You handed over 8 t of Food.");
	});

	test("after a procurement job an empty hold is worth saying", () => {
		// Here the goods really were the pilot's, so the hold going empty is a
		// fact about their own cargo and the sentence is not a claim about
		// someone else's.
		expect(
			settlementMessage({
				tonnes: 5,
				goodName: "Textiles",
				entrusted: false,
				rewardCr: 90,
				remainingT: 0,
			}),
		).toContain("You have no Textiles left.");
	});
});

describe("#660 D3 — entrusted goods are lost with the ship", () => {
	const taken = () => {
		const accepted = accept().state;
		return requestAction(accepted, offers, "track", courier.id, context())
			.state;
	};

	test("a running courier fails with a readable reason, its lot gone, nothing owed", () => {
		const before = taken();
		expect(entrustedTonnesAboard(before)).toBeGreaterThan(0);
		expect(before.trackedRequestId).toBe(courier.id);
		const { state, failed } = requestsAfterLostHold(before);
		expect(failed).toEqual([courier.id]);
		const job = state.byId[courier.id];
		expect(job.status).toBe("failed");
		expect(job.settledAt).toBeNull();
		expect(nextAction(job)).toBe(LOST_WITH_SHIP_REASON);
		expect(entrustedTonnesAboard(state)).toBe(0);
		// The parser refuses a tracked job that is not running.
		expect(state.trackedRequestId).toBeNull();
		// A journal the save can carry.
		expect(parseRequests(structuredClone(state), 120)).toEqual(state);
	});

	test("the failed job can be accepted again where it was posted", () => {
		const { state } = requestsAfterLostHold(taken());
		const again = requestAction(state, offers, "accept", courier.id, context());
		expect(again.ok).toBe(true);
		expect(again.state.byId[courier.id].status).toBe("accepted");
		expect(again.state.byId[courier.id].outcomeReason).toBeNull();
		expect(again.state.byId[courier.id].acceptanceOrdinal).toBe(2);
		expect(entrustedTonnesAboard(again.state)).toBe(courier.operand.tonnes);
		const elsewhere = requestAction(state, offers, "accept", courier.id, {
			...context(),
			docked: null,
		});
		expect(elsewhere.ok).toBe(false);
	});

	test("a cancelled job keeps its status and only loses the goods it owed back", () => {
		const cancelled = requestAction(
			accept().state,
			offers,
			"cancel",
			courier.id,
			context(),
		).state;
		expect(cancelled.byId[courier.id].status).toBe("cancelled");
		expect(entrustedTonnesAboard(cancelled)).toBeGreaterThan(0);
		const { state, failed } = requestsAfterLostHold(cancelled);
		expect(failed).toEqual([]);
		expect(state.byId[courier.id].status).toBe("cancelled");
		expect(entrustedTonnesAboard(state)).toBe(0);
	});

	test("procurement is the pilot's own cargo: set back, not failed; an empty hold moves nothing", () => {
		const { offers: shelf, offer: purchase } = firstProcurementOffer(
			SYSTEMS,
			"Food",
			0,
		);
		const accepted = requestAction(
			emptyRequests(),
			shelf,
			"accept",
			purchase.id,
			context({ docked: at(purchase.requester) }),
		);
		expect(accepted.ok).toBe(true);
		const lost = requestsAfterLostHold(accepted.state);
		expect(lost.failed).toEqual([]);
		expect(lost.state).toBe(accepted.state);
		expect(lost.state.byId[purchase.id].status).toBe("accepted");
	});
});

import "./missing-shipment-pickup.test";
