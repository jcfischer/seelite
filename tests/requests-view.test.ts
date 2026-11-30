/**
 * Node 446: the words on the control a pilot presses.
 *
 * The simulation was right and the cockpit was silent. `requests-view.ts`
 * labelled both families `Deliver ${tonnes} t ${goodName}` — byte-identical
 * for a courier consignment that is aboard and costs nothing, and for a
 * procurement job the pilot must buy — so the principal bought 8 t of Food
 * they already had. The details pane did say the cargo was entrusted; the
 * button said otherwise, and the button is what gets pressed.
 *
 * These rows are on the string builder rather than on the DOM, for the reason
 * `priceLabel` is tested that way: a probe that reads one rendered case is not
 * a check on the branch.
 */
import { describe, expect, test } from "bun:test";
import { generateGalaxy } from "../src/galaxy";
import { bindSalvage } from "../src/jobs";
import { derelictSlots } from "../src/derelict-slots";
import {
	aboardFor,
	arcThreads,
	deliverAction,
	requestCue,
	requestsBody,
	type RequestsView,
} from "../src/requests-view";
import { nextAction } from "../src/requests";
import { emptyRequests } from "../src/requests";
import type { JournalArc } from "../src/arc-journal";
import type { CarrierKey } from "../src/carrier-key";
import type { HoldSummary } from "../src/hold";
import {
	boardContext,
	firstOffer,
	firstProcurementOffer,
	stationKeyOf,
} from "./helpers/job-board";

const SYSTEMS = generateGalaxy(0x5ee11e, 0).systems;
const COURIER = firstOffer(SYSTEMS, "courier").offer;

test("arc rows show the lead's source, age and named destination and offer Drop arc", () => {
	const arc: JournalArc = {
		status: "open",
		question: "Why <here>?",
		answerPayoutCr: 250,
		finishedStepOfferIds: [],
		current: {
			kind: "lead",
			requester: COURIER.requester,
			requesterName: "Port <North>",
			source: "Control <East>",
			observedAt: 20,
		},
	};
	const view: RequestsView = {
		state: { ...emptyRequests(), arcsById: { 'arc"id': arc } },
		offers: [],
		selectedId: null,
		message: "",
		revision: 1,
		now: 25.9,
		docked: COURIER.requester,
		hold: null,
		equipment: [],
		tab: "current",
	};
	const html = requestsBody(view);
	expect(html).toContain("jobs posted here and jobs you have taken");
	expect(requestsBody(view, true)).toContain("your jobs and the ones you kept");
	const two = requestsBody({
		...view,
		state: { ...view.state, arcsById: { a: arc, b: arc } },
	});
	const rows = [...two.matchAll(/<p\b[^>]*>/g)]
		.map((m) => m[0])
		.filter((tag) => tag.includes("data-live-arc="));
	expect(rows).toHaveLength(2);
	expect(rows[0]).toContain('data-live-arc="a"');
	expect(rows[1]).toContain('data-live-arc="b"');
	expect(rows[1]).toContain('data-live-arc-status="open"');
	expect(two.indexOf(rows[0])).toBeLessThan(two.indexOf(rows[1]));
	expect(html).toContain('data-live-arc="arc&quot;id"');
	expect(html).toContain("Why &lt;here&gt;?");
	expect(html).toContain(
		"Lead from Control &lt;East&gt;, 5s old. Dock at Port &lt;North&gt;.",
	);
	expect(html).toContain('data-live-request-action="drop-arc"');
	expect(html).toContain("Drop arc");
	expect(html).not.toContain("Its current step is in progress.");
	const body = (row: JournalArc, extra: Partial<RequestsView> = {}) =>
		requestsBody({
			...view,
			state: { ...emptyRequests(), arcsById: { x: row } },
			...extra,
		});
	if (arc.current.kind !== "lead") throw new Error();
	const { requesterName: _, ...unnamed } = arc.current;
	expect(body({ ...arc, current: unnamed })).toContain(
		"Lead from Control &lt;East&gt;, 5s old. Dock at the station it names.",
	);
	expect(
		body(
			{ ...arc, current: unnamed },
			{
				stationName: (station) => {
					expect(station).toEqual(COURIER.requester);
					return "Resolved <Port>";
				},
			},
		),
	).toContain("Dock at Resolved &lt;Port&gt;.");
	expect(
		body(arc, {
			stationName: () => {
				throw new Error("saved name takes precedence");
			},
		}),
	).toContain("Port &lt;North&gt;");
	expect(body(arc, { now: 19 })).toContain(", 0s old.");
	expect(
		body({ ...arc, current: { kind: "step", offerId: "step" } }),
	).toContain("Its current step is in progress.");
	expect(
		body({
			...arc,
			status: "dormant",
			current: { kind: "step", offerId: "step" },
		}),
	).toContain(
		"Paused: its current step is cancelled. Accept the step again to wake it.",
	);
	for (const receipt of [
		{
			status: "answered",
			question: "Hidden answer",
			answer: "Yes",
			stepCount: 3,
		},
		{
			status: "dropped",
			question: "Hidden drop",
			answer: "dropped",
			stepCount: 0,
		},
	] satisfies JournalArc[]) {
		expect(body(receipt)).not.toContain('class="lc-request-arc"');
		expect(body(receipt)).not.toContain(receipt.question);
		expect(body(receipt)).toBe(
			requestsBody({ ...view, state: emptyRequests() }),
		);
	}
	expect(body(arc, { tab: "past" })).not.toContain('class="lc-request-arc"');
	expect(body(arc, { tab: "past" })).toContain(
		'</section></div><div class="lc-request-details"',
	);
	expect(body(arc, { tab: "past" })).toBe(
		requestsBody({ ...view, state: emptyRequests(), tab: "past" }),
	);
	expect(html).toContain('<div class="lc-request-list">');
});

/**
 * A **real** procurement offer, bound the way `tests/jobs.test.ts` binds one.
 *
 * The first pass flipped the courier's `entrusted` flag and called a substring
 * scan of `jobs.ts` its control — a row that passes if both literals appear
 * anywhere in that file, including in a comment, and that cannot see which
 * family carries which. `bindProcurement` needs a live deficit at the posting
 * station, so the helper plants one, and the fixture is then the thing itself.
 */
const PROCUREMENT = firstProcurementOffer(SYSTEMS).offer;
const posting = firstOffer(SYSTEMS, "courier");
const SALVAGE = bindSalvage({
	...boardContext(SYSTEMS, posting.record, posting.station),
	salvageTargets: [
		{
			slotKey: derelictSlots(posting.record.index, posting.record.government)[0]
				.key,
			instanceOrdinal: 1,
			lostAt: 0,
			homeStationKey: stationKeyOf(posting.record, posting.station),
			region: "the outer region",
			containers: [
				{ kind: "fitting", id: "Docking Computer", tonnes: 1, left: 1 },
			],
		},
	],
})[0];

describe("the action says whose goods it moves", () => {
	test("an entrusted consignment is handed over, never supplied", () => {
		const action = deliverAction(COURIER, COURIER.operand.tonnes);
		expect(action.label).toBe(
			`Hand over ${COURIER.operand.tonnes} t of ${COURIER.operand.goodName}`,
		);
		// **Never the word that sent a pilot shopping.** The label may not read
		// as an instruction to supply anything.
		expect(action.label).not.toMatch(/deliver/i);
		expect(action.hint).toMatch(/aboard/i);
		expect(action.hint).toMatch(/requester/);
		expect(action.enabled).toBe(true);
	});

	test("a procurement job says the goods come out of the pilot's hold", () => {
		const action = deliverAction(PROCUREMENT, PROCUREMENT.operand.tonnes);
		expect(action.label).toBe(
			`Deliver ${PROCUREMENT.operand.tonnes} t of ${PROCUREMENT.operand.goodName} from your hold`,
		);
		expect(action.enabled).toBe(true);
		expect(action.hint).toMatch(/your own/);
	});

	test("recovered Salvage belongs to the requester and is handed over", () => {
		const action = deliverAction(SALVAGE, 1);
		expect(action.label).toBe("Hand over 1 t of Docking Computer");
		expect(action.label).not.toMatch(/deliver/i);
		expect(action.hint).toMatch(/requester/);
		expect(action.hint).not.toMatch(/deliver/i);
		expect(action.enabled).toBe(true);
		const empty = deliverAction(SALVAGE, 0);
		expect(empty.enabled).toBe(false);
		expect(empty.hint).toMatch(/recover.*whole/i);
	});

	test("the two families' labels differ, which is the whole node", () => {
		// One offer, one flag, two labels — the same offer that used to render
		// the same string either way.
		expect(deliverAction(COURIER, COURIER.operand.tonnes).label).not.toBe(
			deliverAction(
				{ ...COURIER, operand: { ...COURIER.operand, entrusted: false } },
				COURIER.operand.tonnes,
			).label,
		);
	});

	test("both fixtures are bound offers, and they carry opposite flags", () => {
		// The control, on the objects rather than on the text of the module
		// that made them: these are what `bindCourier` and `bindProcurement`
		// actually produce.
		expect(COURIER.family).toBe("courier");
		expect(COURIER.operand.entrusted).toBe(true);
		expect(PROCUREMENT.family).toBe("procurement");
		expect(PROCUREMENT.operand.entrusted).toBe(false);
	});

	test("a short hold says how short, and the control is not live", () => {
		const short = deliverAction(PROCUREMENT, 3);
		expect(short.hint).toBe(
			`You have 3 t of the ${PROCUREMENT.operand.tonnes} t.`,
		);
		expect(short.enabled).toBe(false);
	});

	test("a consignment that is not aboard is a journal fault, and it says so", () => {
		// Unreachable through the shipped verbs — `deliver` refuses a lot that
		// is short — but a control that read "Hand over 8 t" over an empty hold
		// would be the #446 confusion pointing the other way.
		const short = deliverAction(COURIER, 0);
		expect(short.enabled).toBe(false);
		expect(short.hint).toMatch(/not aboard/);
	});

	test("the builder is a pass-through, and escaping is the renderer's", () => {
		// The row this replaced asserted the label carried no `<` over
		// fixtures whose goods are `Food` and `Alloys` — true because of the
		// inputs, not because of anything this builder does. The contract is
		// the opposite one and it is worth pinning: the text arrives verbatim,
		// and `button()` escapes it on the way into markup.
		const odd = deliverAction(
			{ ...COURIER, operand: { ...COURIER.operand, goodName: "Fo<o>d" } },
			99,
		);
		expect(odd.label).toContain("Fo<o>d");
	});

	test("a partial consignment says how much of it is aboard", () => {
		// "3 t of 8 aboard — the consignment is not aboard" contradicted
		// itself, which is the mixed signal this node exists to remove.
		const partial = deliverAction(COURIER, 3);
		expect(partial.hint).toBe(
			`Only 3 t of the ${COURIER.operand.tonnes} t is aboard.`,
		);
		expect(partial.enabled).toBe(false);
	});
});

/** A requester line's job block, which is what identifies the lot's owner. */
const JOB = (offerId: string) => ({
	offerId,
	title: "a job",
	status: "accepted" as const,
	returnTo: { galaxyIndex: 0, carrierKey: "0:0:x" as CarrierKey },
	returnToName: "somewhere",
	reportName: "somewhere else",
});

describe("what is aboard comes off the hold projection, not a second scan", () => {
	const summary = (lines: HoldSummary["lines"]): HoldSummary => ({
		usedT: 0,
		capacityT: 20,
		freeT: 20,
		entrustedT: 0,
		lines,
	});

	test("a procurement job reads the pilot's own tonnage of the good", () => {
		expect(
			aboardFor(
				{
					hold: summary([
						{
							goodName: PROCUREMENT.operand.goodName,
							amount: 3,
							unit: "t",
							owner: "pilot",
						},
					]),
				},
				PROCUREMENT,
			),
		).toBe(3);
	});

	test("a requester's line of the same good is not the pilot's", () => {
		// The defect this catches is a one-word slip: `owner === "requester"`
		// on the procurement arm would count someone else's cargo as the
		// pilot's and enable a control the till then refuses.
		expect(
			aboardFor(
				{
					hold: summary([
						{
							goodName: PROCUREMENT.operand.goodName,
							amount: 8,
							unit: "t",
							owner: "requester",
							job: JOB("some-other-job"),
						},
					]),
				},
				PROCUREMENT,
			),
		).toBe(0);
	});

	test("a consignment reads its own lot and no other job's", () => {
		const lines: HoldSummary["lines"] = [
			{
				goodName: COURIER.operand.goodName,
				amount: COURIER.operand.tonnes,
				unit: "t",
				owner: "requester",
				job: JOB(COURIER.id),
			},
			{
				goodName: COURIER.operand.goodName,
				amount: 4,
				unit: "t",
				owner: "requester",
				job: JOB("another-job"),
			},
			{
				goodName: COURIER.operand.goodName,
				amount: 2,
				unit: "t",
				owner: "pilot",
			},
		];
		expect(aboardFor({ hold: summary(lines) }, COURIER)).toBe(
			COURIER.operand.tonnes,
		);
	});

	test("a non-tonne line of the same good is not counted as tonnes", () => {
		// Gold is kilogrammes and takes no room; adding one in would compare a
		// kilogramme figure against a job's tonnage and could enable a control
		// the till then refuses.
		expect(
			aboardFor(
				{
					hold: summary([
						{
							goodName: PROCUREMENT.operand.goodName,
							amount: 40,
							unit: "kg",
							owner: "pilot",
						},
					]),
				},
				PROCUREMENT,
			),
		).toBe(0);
	});

	test("no hold reads as nothing aboard, which disables rather than enables", () => {
		expect(aboardFor({ hold: null }, COURIER)).toBe(0);
		expect(
			deliverAction(COURIER, aboardFor({ hold: null }, COURIER)).enabled,
		).toBe(false);
	});
});

/** One accepted request, so a field added to `AcceptedRequest` is one edit. */
const acceptedRequest = (offer: typeof COURIER) => ({
	offerId: offer.id,
	terms: offer,
	acceptedAt: 0,
	lastAcceptedAt: 0,
	acceptanceOrdinal: 1,
	status: "accepted" as const,
	stageId: offer.stages[0],
	evidence: [],
	settledAt: null,
	outcomeReason: null,
});

describe("the rendered control carries what the builder decided", () => {
	// **`deliverAction` returning `enabled: false` is not the same fact as a
	// dead button on the glass.** Nothing rendered `requestsBody` and read the
	// attribute back, so `const disabled = extra.enabled === false ? …` and the
	// hint element shipped uncovered — the four red-proven browser checks all
	// fly the enabled entrusted case. `requestsBody` is a pure string builder,
	// so this is a headless row rather than a probe.
	const accepted = (offer: typeof COURIER, aboard: number) => {
		const request = acceptedRequest(offer);
		const line = offer.operand.entrusted
			? {
					goodName: offer.operand.goodName,
					amount: aboard,
					unit: "t" as const,
					owner: "requester" as const,
					job: JOB(offer.id),
				}
			: {
					goodName: offer.operand.goodName,
					amount: aboard,
					unit: "t" as const,
					owner: "pilot" as const,
				};
		const view: RequestsView = {
			state: {
				byId: { [offer.id]: request },
				leadsById: {},
				arcsById: {},
				entrustedByLotId: {},
				trackedRequestId: null,
			},
			offers: [offer],
			selectedId: offer.id,
			message: "",
			revision: 1,
			now: offer.observedAt + 1,
			docked: {
				galaxyIndex: offer.reportAt.galaxyIndex,
				carrierKey: offer.reportAt.carrierKey,
			},
			hold: {
				usedT: aboard,
				capacityT: 20,
				freeT: 20 - aboard,
				entrustedT: offer.operand.entrusted ? aboard : 0,
				lines: aboard ? [line] : [],
			},
			equipment: [],
			tab: "current",
		};
		return requestsBody(view);
	};

	test("a full hold renders a live control with no disabled attribute", () => {
		const html = accepted(COURIER, COURIER.operand.tonnes);
		expect(html).toContain('data-live-request-action="deliver"');
		expect(html).toContain(
			`Hand over ${COURIER.operand.tonnes} t of ${COURIER.operand.goodName}`,
		);
		expect(html).not.toMatch(/data-live-request-action="deliver"[^>]*disabled/);
	});

	/**
	 * **The decision on the glass, not a transcript of it.** #459 renamed the
	 * control that stores an offer without accepting it: the action id stays
	 * `retain` and `missions-and-requests.md` §6 keeps *retained lead* as its
	 * structural term, but the screen says **Keep for later**. Sage round 3 was
	 * right that a green suite was no evidence for those strings — nothing read
	 * them. What this holds is the split itself, so the spec's word cannot creep
	 * back onto the glass, and the label cannot be changed by accident.
	 */
	test("the control that keeps an offer says so in the player's words", () => {
		const html = accepted(COURIER, COURIER.operand.tonnes);
		expect(html).toContain('data-live-request-action="retain"');
		expect(html).toContain("Keep for later");
		for (const spec of ["Retain lead", "retained lead", "Lead retained"])
			expect(html).not.toContain(spec);
	});

	test("a short hold renders the attribute and the hint beside it", () => {
		const html = accepted(PROCUREMENT, 1);
		expect(html).toMatch(/data-live-request-action="deliver"[^>]*disabled/);
		expect(html).toContain(
			`You have 1 t of the ${PROCUREMENT.operand.tonnes} t.`,
		);
		// The hint is **outside** the button: a disabled button is not
		// focusable and browsers suppress its title, so a hint nested in one is
		// least reachable exactly when it is most needed.
		expect(html).toMatch(
			/<button[^>]*data-live-request-action="deliver"[^>]*>[^<]*<\/button><small[^>]*data-live-request-hint/,
		);
		expect(html).toMatch(/aria-describedby="[^"]+"/);
	});
});

describe("the in-flight cue carries the same distinction", () => {
	test("a consignment is carried and says it is already aboard", () => {
		const cue = nextAction(acceptedRequest(COURIER));
		// "In your hold" is the plain form of "already aboard" (#508 wording).
		expect(cue).toMatch(/in your hold/);
		expect(cue).toContain(COURIER.reportName);
	});

	test("a procurement job is sourced and says the pilot supplies it", () => {
		const cue = nextAction(acceptedRequest(PROCUREMENT));
		expect(cue).toMatch(/^Buy /);
		expect(cue).not.toMatch(/aboard|in your hold/);
	});
});

test("an arc thread lists the last three finished steps in order and the open lead", () => {
	const step = (id: string) => ({ ...COURIER, id, title: `Step ${id}` });
	const byId = Object.fromEntries(
		["s1", "s2", "s3", "s4"].map((id) => [
			id,
			{ offerId: id, terms: step(id), status: "completed" },
		]),
	) as unknown as RequestsView["state"]["byId"];
	const arc: JournalArc = {
		status: "open",
		question: "Who cut the line?",
		answerPayoutCr: 100,
		finishedStepOfferIds: ["s1", "s2", "s3", "s4"],
		current: {
			kind: "lead",
			requester: COURIER.requester,
			requesterName: "Port North",
			source: "Control East",
			observedAt: 10,
		},
	};
	const [thread] = arcThreads({
		state: { ...emptyRequests(), byId, arcsById: { a: arc } },
		now: 14,
	});
	expect(thread.trail).toEqual(["Step s2", "Step s3", "Step s4"]);
	expect(thread.earlier).toBe(1);
	expect(thread.now).toContain(
		"Lead from Control East, 4s old. Dock at Port North.",
	);
	expect(thread.reaccept).toBeNull();
});

test("a dormant arc is greyed and offers Reaccept and Drop arc", () => {
	const arc: JournalArc = {
		status: "dormant",
		question: "Why?",
		answerPayoutCr: 100,
		finishedStepOfferIds: [],
		current: { kind: "step", offerId: "step" },
	};
	const html = requestsBody({
		state: { ...emptyRequests(), arcsById: { a: arc } },
		offers: [],
		selectedId: null,
		message: "",
		revision: 1,
		now: 0,
		docked: null,
		hold: null,
		equipment: [],
		tab: "current",
	});
	expect(html).toContain('data-live-arc-status="dormant"');
	expect(html).toContain(
		'data-live-request-action="accept" data-live-request-id="step"',
	);
	expect(html).toContain('data-live-request-action="drop-arc"');
});

test("the cue shows the arc's question under the next action, and nothing for an arc-less step", () => {
	const r = {
		offerId: COURIER.id,
		terms: COURIER,
		status: "accepted",
	} as unknown as RequestsView["state"]["byId"][string];
	const arc: JournalArc = {
		status: "open",
		question: "Why <so>?",
		answerPayoutCr: 100,
		finishedStepOfferIds: [],
		current: { kind: "step", offerId: COURIER.id },
	};
	const view = (arcsById: RequestsView["state"]["arcsById"]): RequestsView => ({
		state: {
			...emptyRequests(),
			byId: { [COURIER.id]: r },
			trackedRequestId: COURIER.id,
			arcsById,
		},
		offers: [],
		selectedId: null,
		message: "",
		revision: 1,
		now: 0,
		docked: null,
		hold: null,
		equipment: [],
		tab: "current",
	});
	expect(requestCue(view({ a: arc }))).toContain(
		"<em data-live-request-cue-arc>Why &lt;so&gt;?</em>",
	);
	expect(requestCue(view({}))).not.toContain("<em");
});
