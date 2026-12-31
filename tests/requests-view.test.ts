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
import type { JournalArc } from "../src/arc-journal";
import type { CarrierKey } from "../src/carrier-key";
import { derelictSlots } from "../src/derelict-slots";
import { generateGalaxy } from "../src/galaxy";
import type { HoldSummary } from "../src/hold";
import { bindSalvage } from "../src/jobs";
import {
	type AcceptedRequest,
	emptyRequests,
	nextAction,
} from "../src/requests";
import {
	aboardFor,
	arcThreads,
	deliverAction,
	equipmentReadout,
	journalBody,
	type LiveArc,
	type RequestsView,
	requestCue,
	requestsPageKey,
	trackedSubject,
} from "../src/requests-view";
import {
	boardContext,
	firstOffer,
	firstProcurementOffer,
	stationKeyOf,
} from "./helpers/job-board";

const SYSTEMS = generateGalaxy(0x5ee11e, 0).systems;
const COURIER = firstOffer(SYSTEMS, "courier").offer;

test("equipment labels name every requirement and distinguish fitted from missing modules", () => {
	expect(equipmentReadout([], [])).toEqual({ locked: null, details: "None" });
	const required = ["Long-Range Scanner", "Identity Scanner"];
	expect(equipmentReadout(required, required)).toEqual({
		locked: "locked: needs Long-Range Scanner, Identity Scanner",
		details:
			"Long-Range Scanner, not fitted. Shipyards sell it.; Identity Scanner, not fitted. Shipyards sell it.",
	});
	expect(equipmentReadout(required, [required[1]])).toEqual({
		locked: "locked: needs Identity Scanner",
		details:
			"Long-Range Scanner, fitted; Identity Scanner, not fitted. Shipyards sell it.",
	});
	expect(equipmentReadout(required, [])).toEqual({
		locked: null,
		details: "Long-Range Scanner, fitted; Identity Scanner, fitted",
	});
});

const arcViewIn = (
	arcsById: RequestsView["state"]["arcsById"],
	extra: Partial<RequestsView> = {},
): RequestsView => ({
	state: { ...emptyRequests(), arcsById },
	offers: [],
	selectedId: null,
	message: "",
	revision: 1,
	now: 25.9,
	docked: null,
	hold: null,
	equipment: [],
	...extra,
});

const ARC: JournalArc = {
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

const arcIn = (arc: JournalArc, extra: Partial<RequestsView> = {}): string =>
	journalBody(arcViewIn({ 'arc"id': arc }, extra));

const tracking = (
	arcsById: RequestsView["state"]["arcsById"],
): RequestsView["state"] => ({
	...emptyRequests(),
	arcsById,
	trackedRequestId: "a",
});

const unticked = (html: string): string =>
	html.replace(/<span data-live-request-age="[^"]*">([^<]*)<\/span>/g, "$1");

describe("a pursuit lead's age ticks in place (node #1706)", () => {
	const flying = arcViewIn({ a: ARC }, { state: tracking({ a: ARC }) });
	const AGE = '<span data-live-request-age="20">5s old</span>';

	test("the Journal thread and the cue hand the age to the live updater", () => {
		expect(arcIn(ARC)).toContain(
			`Lead from Control &lt;East&gt;, ${AGE}. Dock at Port &lt;North&gt;.`,
		);
		expect(requestCue(flying)).toContain(
			`Lead from Control &lt;East&gt;, ${AGE}. Dock at Port &lt;North&gt;.`,
		);
	});

	test("the plain-text lines carry no markup", () => {
		const plain = "Lead from Control <East>, 5s old. Dock at Port <North>.";
		expect(arcThreads(flying)[0].now).toBe(plain);
		const tracked = trackedSubject(flying);
		if (tracked?.kind !== "pursuit") throw new Error("Missing pursuit");
		expect(tracked.line).toBe(plain);
	});

	test("a paused pursuit has no age to tick", () => {
		const paused: JournalArc = {
			...ARC,
			status: "dormant",
			current: { kind: "step", offerId: "step" },
		};
		expect(arcIn(paused)).not.toContain("data-live-request-age");
		expect(
			requestCue(arcViewIn({ a: paused }, { state: tracking({ a: paused }) })),
		).not.toContain("data-live-request-age");
	});

	test("a passing second does not rebuild the Journal", () => {
		const view = arcViewIn({ a: ARC });
		expect(requestsPageKey("Journal", { ...view, now: 900 })).toBe(
			requestsPageKey("Journal", view),
		);
	});
});

test("a pursuit's lead says nothing is here only while docked at the station it names with no step on the Board", () => {
	const here = COURIER.requester;
	const NOTHING = "Nothing here for this pursuit right now.";
	const DOCK = "Dock at Port &lt;North&gt;.";
	const line = (extra: Partial<RequestsView>) =>
		unticked(arcIn(ARC, extra)).match(
			/Lead from Control &lt;East&gt;, 5s old\. ([^<]*)</,
		)?.[1];
	expect(line({ docked: here, arcIdsWithStep: [] })).toBe(NOTHING);
	expect(line({ docked: here, arcIdsWithStep: ["another"] })).toBe(NOTHING);
	expect(line({ docked: here, arcIdsWithStep: ['arc"id'] })).toBe(DOCK);
	expect(line({ docked: null, arcIdsWithStep: [] })).toBe(DOCK);
	expect(
		line({
			docked: { ...here, galaxyIndex: here.galaxyIndex + 1 },
			arcIdsWithStep: [],
		}),
	).toBe(DOCK);
	expect(line({ docked: here })).toBe(DOCK);
});

test("a pursuit thread shows the lead's source, age and named destination, and offers to give it up", () => {
	const html = unticked(arcIn(ARC));
	expect(html).toContain('data-live-arc="arc&quot;id"');
	expect(html).toContain("Why &lt;here&gt;?");
	expect(html).toContain(
		"Lead from Control &lt;East&gt;, 5s old. Dock at Port &lt;North&gt;.",
	);
	expect(html).toContain('data-live-request-action="drop-arc"');
	expect(html).toContain("Give up pursuit");
	expect(html).not.toContain("Drop arc");
	if (ARC.status !== "open" || ARC.current.kind !== "lead") throw new Error();
	const { requesterName: _unnamed, ...unnamed } = ARC.current;
	expect(unticked(arcIn({ ...ARC, current: unnamed }))).toContain(
		"Lead from Control &lt;East&gt;, 5s old. Dock at the station it names.",
	);
	expect(
		arcIn(
			{ ...ARC, current: unnamed },
			{
				stationName: (station) => {
					expect(station).toEqual(COURIER.requester);
					return "Resolved <Port>";
				},
			},
		),
	).toContain("Dock at Resolved &lt;Port&gt;.");
	expect(
		arcIn(ARC, {
			stationName: () => {
				throw new Error("saved name takes precedence");
			},
		}),
	).toContain("Port &lt;North&gt;");
	expect(unticked(arcIn(ARC, { now: 19 }))).toContain(", 0s old.");
});

test("open pursuits come before dormant ones, and a dormant step offers Reaccept", () => {
	const dormant: LiveArc = {
		status: "dormant",
		question: "Who cut the line?",
		answerPayoutCr: 100,
		finishedStepOfferIds: [],
		current: { kind: "step", offerId: "step" },
	};
	const html = journalBody(
		arcViewIn({ a: { ...dormant, status: "dormant" }, b: ARC }),
	);
	const openAt = html.indexOf('data-live-arc="b"');
	const dormantAt = html.indexOf('data-live-arc="a"');
	expect(openAt).toBeGreaterThan(-1);
	expect(openAt).toBeLessThan(dormantAt);
	expect(html).toContain('data-live-arc-status="dormant"');
	expect(html).toContain(
		"Paused: its current step is cancelled. Accept the step again to wake it.",
	);
	expect(html).toMatch(
		/data-live-request-action="accept" data-live-request-id="step"[^>]*>Reaccept</,
	);
});

test("a receipt is drawn in Past and never as a live pursuit", () => {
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
		const html = arcIn(receipt);
		expect(html).not.toContain('class="lc-request-arc"');
		expect(html).toContain(`<strong>${receipt.question}</strong>`);
		expect(html).toContain('data-live-request-section="past"');
	}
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
const acceptedRequest = (offer: typeof COURIER): AcceptedRequest => ({
	offerId: offer.id,
	terms: offer,
	acceptedAt: 0,
	lastAcceptedAt: 0,
	acceptanceOrdinal: 1,
	status: "accepted",
	stageId: offer.stages[0],
	evidence: [],
	settledAt: null,
	outcomeReason: null,
});

describe("the rendered control carries what the builder decided", () => {
	// **`deliverAction` returning `enabled: false` is not the same fact as a
	// dead button on the glass.** Nothing rendered `journalBody` and read the
	// attribute back, so `const disabled = extra.enabled === false ? …` and the
	// hint element shipped uncovered — the four red-proven browser checks all
	// fly the enabled entrusted case. `journalBody` is a pure string builder,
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
		};
		return journalBody(view);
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

const arcView = (
	state: Partial<RequestsView["state"]>,
	extra: Partial<RequestsView> = {},
): RequestsView => ({
	state: { ...emptyRequests(), ...state },
	offers: [],
	selectedId: null,
	message: "",
	revision: 1,
	now: 14,
	docked: null,
	hold: null,
	equipment: [],
	...extra,
});

const arcRow = (html: string): string => {
	const at = html.indexOf('<p class="lc-request-arc"');
	return html.slice(at, html.indexOf("</p>", at) + 4);
};

const finishedSteps = (ids: string[]): RequestsView["state"]["byId"] =>
	Object.fromEntries(
		ids.map((id) => [
			id,
			{
				...acceptedRequest({ ...COURIER, id, title: `Step ${id}` }),
				status: "completed" as const,
			},
		]),
	);

const openArc = (
	finishedStepOfferIds: string[],
	current: LiveArc["current"] = {
		kind: "lead",
		requester: COURIER.requester,
		requesterName: "Port North",
		source: "Control East",
		observedAt: 10,
	},
): LiveArc => ({
	status: "open",
	question: "Who cut the line?",
	answerPayoutCr: 100,
	finishedStepOfferIds,
	current,
});

describe("an arc is one thread in the Requests tab", () => {
	test("the thread lists the last three finished steps in order, the count before them, and the open lead", () => {
		const ids = ["s1", "s2", "s3", "s4"];
		const view = arcView({
			byId: finishedSteps(ids),
			arcsById: { a: openArc(ids) },
		});
		const [thread] = arcThreads(view);
		expect(thread.trail).toEqual(["Step s2", "Step s3", "Step s4"]);
		expect(thread.earlier).toBe(1);
		expect(thread.now).toBe(
			"Lead from Control East, 4s old. Dock at Port North.",
		);
		expect(thread.reaccept).toBeNull();
		const row = arcRow(journalBody(view));
		const trailAt = row.indexOf("data-live-arc-trail");
		const nowAt = row.indexOf("data-live-arc-now");
		expect(trailAt).toBeGreaterThan(-1);
		expect(trailAt).toBeLessThan(nowAt);
		const trail = row.slice(trailAt, nowAt);
		expect(trail).toContain("1 earlier");
		let seen = -1;
		for (const title of thread.trail) {
			const next = trail.indexOf(title, seen + 1);
			expect(next).toBeGreaterThan(seen);
			seen = next;
		}
		expect(unticked(row.slice(nowAt))).toContain(thread.now);
	});

	test("a short trail names no earlier steps, and an arc with none finished shows no trail", () => {
		const two = arcView({
			byId: finishedSteps(["s1", "s2"]),
			arcsById: { a: openArc(["s1", "s2"]) },
		});
		expect(arcRow(journalBody(two))).toContain(
			"Done: <span data-live-arc-done>Step s1</span> → <span data-live-arc-done>Step s2</span>.</span>",
		);
		expect(journalBody(two)).not.toContain("earlier");
		const fresh = arcRow(
			journalBody(arcView({ arcsById: { a: openArc([]) } })),
		);
		expect(fresh).not.toContain("data-live-arc-trail");
		expect(fresh).toContain(
			"<strong>Who cut the line?</strong> <span data-live-arc-now>",
		);
	});

	test("a finished step the board no longer holds is named by its offer id", () => {
		const [thread] = arcThreads(
			arcView({ arcsById: { a: openArc(["gone"]) } }),
		);
		expect(thread.trail).toEqual(["gone"]);
	});

	test("an open arc whose step is in progress offers no Reaccept", () => {
		const view = arcView({
			byId: { step: acceptedRequest({ ...COURIER, id: "step" }) },
			arcsById: { a: openArc([], { kind: "step", offerId: "step" }) },
		});
		expect(arcThreads(view)[0].reaccept).toBeNull();
		const row = arcRow(journalBody(view));
		expect(row).toContain('data-live-request-action="details"');
		expect(row).toContain('data-live-request-id="step"');
		expect(row).toContain("Give up pursuit");
		expect(row).not.toContain('data-live-request-action="accept"');
	});

	test("a dormant arc is greyed and offers Reaccept and Drop arc", () => {
		const view = arcView({
			byId: {
				step: {
					...acceptedRequest({ ...COURIER, id: "step" }),
					status: "cancelled",
				},
			},
			arcsById: {
				a: {
					...openArc([], { kind: "step", offerId: "step" }),
					status: "dormant",
				},
			},
		});
		expect(arcThreads(view)[0].reaccept).toBe("step");
		const row = arcRow(journalBody(view));
		expect(row).toContain('data-live-arc-status="dormant"');
		expect(row).toContain('data-live-request-action="details"');
		expect(row).toMatch(
			/data-live-request-action="accept" data-live-request-id="step"[^>]*>Reaccept</,
		);
		expect(row).toContain('data-live-request-action="drop-arc"');
	});

	test("a dormant arc waiting on a lead has nothing to reaccept", () => {
		const [thread] = arcThreads(
			arcView({ arcsById: { a: { ...openArc([]), status: "dormant" } } }),
		);
		expect(thread.reaccept).toBeNull();
	});
});

describe("the tracked step's cue carries its arc's question", () => {
	const tracked = acceptedRequest(COURIER);
	const cueView = (
		arcsById: RequestsView["state"]["arcsById"],
		extra: Partial<RequestsView> = {},
	) =>
		arcView(
			{
				byId: { [COURIER.id]: tracked },
				trackedRequestId: COURIER.id,
				arcsById,
			},
			extra,
		);
	const step = (status: "open" | "dormant", offerId = COURIER.id): LiveArc => ({
		...openArc([], { kind: "step", offerId }),
		question: "Why <so>?",
		status,
	});
	const plain = `<aside class="lc-request-cue" data-live-request-cue><small>TRACKING</small><strong>${COURIER.title}</strong>${nextAction(tracked)}</aside>`;

	test("the question sits under the next action for an open or a dormant arc", () => {
		for (const status of ["open", "dormant"] as const)
			expect(requestCue(cueView({ a: step(status) }))).toContain(
				`${nextAction(tracked)}<em data-live-request-cue-arc>Why &lt;so&gt;?</em></aside>`,
			);
	});

	test("a step no arc is waiting on shows one line as today", () => {
		const answered: JournalArc = {
			status: "answered",
			question: "Done?",
			answer: "yes",
			stepCount: 2,
		};
		expect(requestCue(cueView({}))).toBe(plain);
		expect(requestCue(cueView({ x: answered }))).toBe(plain);
		expect(requestCue(cueView({ x: answered, a: step("open", "other") }))).toBe(
			plain,
		);
		expect(requestCue(cueView({ x: answered, a: openArc([]) }))).toBe(plain);
	});

	test("there is no cue docked, untracked or without a board", () => {
		expect(requestCue(undefined)).toBe("");
		expect(
			requestCue(cueView({ a: step("open") }, { docked: COURIER.requester })),
		).toBe("");
		expect(
			requestCue(
				arcView({
					byId: { [COURIER.id]: tracked },
					arcsById: { a: step("open") },
				}),
			),
		).toBe("");
	});
});
