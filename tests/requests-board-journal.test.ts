import { describe, expect, test } from "bun:test";
import { generateGalaxy } from "../src/galaxy";
import type { CargoOffer } from "../src/jobs";
import {
	type AcceptedRequest,
	emptyRequests,
	parseRequests,
	type RequestStatus,
	type RequestsState,
	requestAction,
} from "../src/requests";
import { arcAction, MAX_OPEN_ARCS } from "../src/arc-journal";
import {
	boardBody,
	boardOffers,
	journalBody,
	journalSections,
	pursuitBoundOfferIds,
	requestCue,
	trackedSubject,
	type RequestsView,
} from "../src/requests-view";
import { firstOffer } from "./helpers/job-board";

const SYSTEMS = generateGalaxy(0x5ee11e, 0).systems;
const { offer: COURIER } = firstOffer(SYSTEMS, "courier");

const job = (suffix: string): CargoOffer => ({
	...COURIER,
	id: `${COURIER.id}~${suffix}`,
	title: `${COURIER.title} ${suffix}`,
});

const row = (offer: CargoOffer, status: RequestStatus): AcceptedRequest => ({
	offerId: offer.id,
	terms: offer,
	acceptedAt: 0,
	lastAcceptedAt: 0,
	acceptanceOrdinal: 1,
	status,
	stageId: offer.stages[0],
	evidence: [],
	settledAt: status === "completed" ? 1 : null,
	outcomeReason: status === "failed" ? "The requester withdrew the job." : null,
});

const at = (ref: CargoOffer["requester"]) => ({
	galaxyIndex: ref.galaxyIndex,
	carrierKey: ref.carrierKey,
});

const view = (
	state: RequestsState,
	overrides: Partial<RequestsView> = {},
): RequestsView => ({
	state,
	offers: [],
	selectedId: null,
	message: "",
	revision: 1,
	now: COURIER.observedAt + 1,
	docked: at(COURIER.requester),
	hold: null,
	equipment: [],
	...overrides,
});

const STEP = job("step");
const STEP_DONE = job("step-done");
const ONGOING = job("ongoing");
const CANCELLED = job("cancelled");
const POSTED = job("posted");
const KEPT = job("kept");

const pursuit = (
	finished: string[],
	current: { kind: "step"; offerId: string } | null,
) => ({
	status: "open" as const,
	question: "Who cut the line?",
	answerPayoutCr: 100,
	finishedStepOfferIds: finished,
	current: current ?? {
		kind: "lead" as const,
		requester: COURIER.requester,
		requesterName: COURIER.requesterName,
		source: "Control East",
		observedAt: 4,
	},
});

const MIXED: RequestsState = {
	byId: {
		[STEP.id]: row(STEP, "accepted"),
		[STEP_DONE.id]: row(STEP_DONE, "completed"),
		[ONGOING.id]: row(ONGOING, "accepted"),
		[CANCELLED.id]: row(CANCELLED, "cancelled"),
	},
	arcsById: {
		origin: pursuit([STEP_DONE.id], { kind: "step", offerId: STEP.id }),
	},
	leadsById: { [KEPT.id]: KEPT },
	entrustedByLotId: {},
	trackedRequestId: null,
};

const ids = (list: readonly { id: string }[]) => list.map((o) => o.id).sort();

const rowIds = (html: string) =>
	[
		...html.matchAll(
			/data-live-request-action="details" data-live-request-id="([^"]+)"/g,
		),
	].map((m) => m[1]);

describe("the Board posts this station's offers and nothing else", () => {
	test("it lists the bound offers, with no accepted job and no pursuit", () => {
		const html = boardBody(
			view(MIXED, { offers: [POSTED, STEP, ONGOING, CANCELLED] }),
		);
		expect(rowIds(html).sort()).toEqual([POSTED.id, CANCELLED.id].sort());
		expect(html).toContain("data-live-board");
		expect(html).not.toContain('data-live-arc="');
		expect(html).not.toContain("Pursuit:");
	});

	test("an offer that is a step of an open pursuit names the pursuit", () => {
		const BOUND = job("bound");
		const html = boardBody(
			view(MIXED, {
				offers: [BOUND, POSTED],
				arcOffers: { [BOUND.id]: "Who cut the line?" },
			}),
		);
		expect(html).toContain(
			`<small data-live-request-pursuit>Pursuit: Who cut the line?</small>`,
		);
		const rowOf = (id: string) => {
			const start = html.indexOf(`data-live-request-id="${id}"`);
			return html.slice(start, html.indexOf("</button>", start));
		};
		expect(rowOf(BOUND.id)).toContain("Pursuit:");
		expect(rowOf(POSTED.id)).not.toContain("Pursuit:");
	});

	test("an empty board says so, and the intro counts what is posted", () => {
		const html = boardBody(view(MIXED, { offers: [] }));
		expect(html).toContain(
			'data-live-request-empty="posted">No jobs posted here.',
		);
		expect(html).toContain("0 posted");
		expect(journalBody(view(MIXED, { offers: [POSTED] }))).not.toContain(
			"posted · jobs this station",
		);
	});

	test("boardOffers drops taken work and keeps what can be accepted again", () => {
		const offers = boardOffers(
			view(MIXED, { offers: [POSTED, STEP, ONGOING, CANCELLED] }),
		);
		expect(ids(offers)).toEqual(ids([POSTED, CANCELLED]));
	});
});

describe("the Journal holds everything taken on, pursuits first", () => {
	test("the sections come in the ruled order, and the pursuit heading counts against the cap from the code", () => {
		const html = journalBody(view(MIXED, { offers: [POSTED] }));
		const at = (needle: string) => html.indexOf(needle);
		expect(at('data-live-request-section="pursuits"')).toBeGreaterThan(-1);
		expect(at('data-live-request-section="pursuits"')).toBeLessThan(
			at('data-live-request-section="ongoing"'),
		);
		expect(at('data-live-request-section="ongoing"')).toBeLessThan(
			at('data-live-request-section="kept"'),
		);
		expect(at('data-live-request-section="kept"')).toBeLessThan(
			at('data-live-request-section="past"'),
		);
		expect(html).toContain(`Pursuits <span`);
		expect(html).toContain(`>1/${MAX_OPEN_ARCS}</span>`);
		expect(MAX_OPEN_ARCS).toBe(3);
	});

	test("a pursuit's step is a row under the pursuit and no job anywhere else", () => {
		const html = journalBody(view(MIXED));
		const sections = journalSections(view(MIXED));
		expect(ids(sections.inProgress)).toEqual([ONGOING.id]);
		expect(ids(sections.pastJobs)).toEqual([CANCELLED.id]);
		expect(rowIds(html).sort()).toEqual(
			[STEP.id, ONGOING.id, KEPT.id, CANCELLED.id].sort(),
		);
		expect(html).toContain(
			`<span class="lc-request-trail" data-live-arc-trail>Done: <span data-live-arc-done>${STEP_DONE.title}</span>.</span>`,
		);
		expect(html).toContain(`data-live-request-id="${STEP.id}"`);
		expect(html).not.toContain(`data-live-request-id="${STEP_DONE.id}"`);
	});

	test("an answered pursuit shows its question, its answer and its step count; a given-up one says so", () => {
		const state: RequestsState = {
			...emptyRequests(),
			arcsById: {
				a: {
					status: "answered",
					question: "Who?",
					answer: "The relay.",
					stepCount: 2,
				},
				b: {
					status: "dropped",
					question: "What?",
					answer: "dropped",
					stepCount: 1,
				},
			},
		};
		const html = journalBody(view(state));
		expect(html).toContain("<strong>Who?</strong>");
		expect(html).toContain("Answered: The relay. · 2 steps");
		expect(html).toContain("<strong>What?</strong>");
		expect(html).toContain("Given up · 1 step");
		expect(html).toContain('data-live-request-section="past"');
	});

	test("a job a live pursuit binds is never a Past row", () => {
		const state: RequestsState = {
			byId: { [STEP.id]: row(STEP, "completed") },
			arcsById: { origin: pursuit([STEP.id], null) },
			leadsById: {},
			entrustedByLotId: {},
			trackedRequestId: null,
		};
		expect(pursuitBoundOfferIds(state)).toEqual(new Set([STEP.id]));
		const html = journalBody(view(state));
		expect(rowIds(html)).toEqual([]);
		expect(html).toContain(`<span data-live-arc-done>${STEP.title}</span>`);
	});

	test("an empty journal says where work comes from", () => {
		for (const empty of [journalBody(view(emptyRequests()))]) {
			expect(empty).toContain(
				"Nothing taken on. Jobs are posted on a station's board; a pursuit begins at a job's report.",
			);
		}
	});

	test("a selection on no row of the surface draws no actionable pane", () => {
		const html = journalBody(view(MIXED, { selectedId: POSTED.id }));
		expect(html).not.toContain(`data-live-request-action="cancel"`);
		expect(html).toContain("<h3>Journal</h3>");
		const step = journalBody(view(MIXED, { selectedId: STEP.id }));
		expect(step).toContain(
			`data-live-request-action="cancel" data-live-request-id="${STEP.id}"`,
		);
	});
});

describe("tracking carries from a completed step to its pursuit and on to the next step", () => {
	const carried = (tracked: string, arcsById: RequestsState["arcsById"]) =>
		view({ ...MIXED, arcsById, trackedRequestId: tracked }, { docked: null });

	test("the tracked step's pursuit shows its lead line, labelled TRACKING", () => {
		const state = carried(STEP_DONE.id, {
			origin: pursuit([STEP_DONE.id], null),
		});
		const tracked = trackedSubject(state);
		expect(tracked?.kind).toBe("pursuit");
		const cue = requestCue(state);
		expect(cue).toContain("<small>TRACKING</small>");
		expect(cue).toContain("<strong>Who cut the line?</strong>");
		expect(cue).toContain("Lead from Control East, ");
		expect(cue).toContain(`Dock at ${COURIER.requesterName}.`);
		expect(cue).toContain("data-live-request-cue-lead");
	});

	test("accepting the next step makes the cue track that step", () => {
		const state = carried(STEP_DONE.id, {
			origin: pursuit([STEP_DONE.id], { kind: "step", offerId: STEP.id }),
		});
		const tracked = trackedSubject(state);
		expect(tracked?.kind).toBe("job");
		if (tracked?.kind !== "job") throw new Error();
		expect(tracked.request.terms.id).toBe(STEP.id);
		const cue = requestCue(state);
		expect(cue).toContain("<small>TRACKING</small>");
		expect(cue).toContain(STEP.title);
		expect(cue).toContain("Who cut the line?");
	});

	test("the step the cue carried to offers Stop tracking, not Track, and reads TRACKED", () => {
		const state: RequestsState = {
			...MIXED,
			arcsById: {
				origin: pursuit([STEP_DONE.id], { kind: "step", offerId: STEP.id }),
			},
			trackedRequestId: STEP_DONE.id,
		};
		const html = journalBody(view(state, { selectedId: STEP.id }));
		expect(html).toContain(
			`data-live-request-action="untrack" data-live-request-id="${STEP.id}"`,
		);
		expect(html).toContain("Stop tracking");
		expect(html).not.toContain(
			`data-live-request-action="track" data-live-request-id="${STEP.id}"`,
		);
		const rowStart = html.indexOf(`data-live-request-id="${STEP.id}"`);
		expect(html.slice(rowStart, html.indexOf("</button>", rowStart))).toContain(
			"· TRACKED",
		);
	});

	test("a plain job's cue says TRACKING too, and a completed one with no pursuit clears it", () => {
		const plain = view(
			{ ...MIXED, trackedRequestId: ONGOING.id },
			{ docked: null },
		);
		expect(requestCue(plain)).toContain("<small>TRACKING</small>");
		expect(requestCue(plain)).toContain(ONGOING.title);
		const orphan: RequestsState = {
			...MIXED,
			arcsById: {},
			trackedRequestId: STEP_DONE.id,
		};
		expect(trackedSubject(view(orphan, { docked: null }))).toBeNull();
		expect(requestCue(view(orphan, { docked: null }))).toBe("");
	});

	test("docked, the cue is not drawn at all", () => {
		expect(requestCue(view({ ...MIXED, trackedRequestId: ONGOING.id }))).toBe(
			"",
		);
	});
});

describe("the cap refusal speaks of pursuits, with its number read from the code", () => {
	test("a fourth pursuit is refused in the glass's words", () => {
		const arcs: RequestsState["arcsById"] = {};
		for (let i = 0; i < MAX_OPEN_ARCS; i++)
			arcs[`arc-${i}`] = pursuit([], null);
		const result = arcAction(
			{ ...emptyRequests(), arcsById: arcs },
			{
				kind: "open",
				id: "origin",
				question: "Why?",
				answerPayoutCr: 100,
				current: {
					kind: "lead",
					requester: COURIER.requester,
					source: "Control East",
					observedAt: 1,
				},
			},
		);
		expect(result.ok).toBe(false);
		expect(result.message).toBe(
			`You already have ${MAX_OPEN_ARCS} pursuits. Answer or give one up first.`,
		);
		expect(result.message).not.toMatch(/arc/i);
	});
});

describe("tracking carries through the real report, and the save reads it back", () => {
	const ctx = (docked: CargoOffer["requester"]) => ({
		now: COURIER.observedAt + 60,
		docked: at(docked),
		cargo: {} as Readonly<Record<string, number>>,
		holdRoomT: 20,
		standing: "clean" as const,
		equipment: [] as readonly string[],
	});
	const act = (state: RequestsState, action: string, offer: CargoOffer) =>
		requestAction(
			state,
			[offer],
			action,
			offer.id,
			ctx(
				action === "deliver" || action === "report"
					? offer.reportAt
					: offer.requester,
			),
		);
	const fly = (offer: CargoOffer): RequestsState => {
		let state = act(emptyRequests(), "accept", offer).state;
		state = act(state, "deliver", offer).state;
		const reported = act(state, "report", offer);
		if (!reported.ok) throw new Error(reported.message);
		return reported.state;
	};
	const SAVE_NOW = COURIER.observedAt + 3600;
	const OPENING = job("opening");

	const carriedPursuit = (): RequestsState => {
		const opening = fly(OPENING);
		const state = {
			...opening,
			arcsById: {
				[OPENING.id]: pursuit([], { kind: "step", offerId: COURIER.id }),
			},
		};
		return act(state, "accept", COURIER).state;
	};

	test("a tracked step's report keeps the cursor on the pursuit that owns it", () => {
		const state = {
			...carriedPursuit(),
			trackedRequestId: COURIER.id,
		};
		const delivered = act(state, "deliver", COURIER);
		expect(delivered.ok).toBe(true);
		const reported = act(delivered.state, "report", COURIER);
		expect(reported.ok).toBe(true);
		expect(reported.state.byId[COURIER.id].status).toBe("completed");
		expect(reported.state.trackedRequestId).toBe(COURIER.id);
		expect(trackedSubject(view(reported.state, { docked: null }))?.kind).toBe(
			"pursuit",
		);
		expect(parseRequests(structuredClone(reported.state), SAVE_NOW)).toEqual(
			reported.state,
		);
	});

	test("a pursuit that answers or is given up clears the cursor it carried, and the save reads back", () => {
		const carried = {
			...carriedPursuit(),
			trackedRequestId: COURIER.id,
		};
		const reported = act(carried, "deliver", COURIER);
		const done = act(reported.state, "report", COURIER).state;
		expect(done.trackedRequestId).toBe(COURIER.id);
		for (const action of [
			{ kind: "answer", id: OPENING.id, answer: "The relay cut it." },
			{ kind: "drop", id: OPENING.id },
		] as const) {
			const settled = arcAction(done, action);
			expect(settled.ok).toBe(true);
			expect(settled.state.trackedRequestId).toBeNull();
			expect(
				parseRequests(structuredClone(settled.state), SAVE_NOW)
					.trackedRequestId,
			).toBeNull();
		}
	});

	test("a report no pursuit owns clears the cursor as it always did", () => {
		let state = act(emptyRequests(), "accept", COURIER).state;
		state = { ...state, trackedRequestId: COURIER.id };
		const delivered = act(state, "deliver", COURIER);
		const reported = act(delivered.state, "report", COURIER);
		expect(reported.state.trackedRequestId).toBeNull();
	});
});
