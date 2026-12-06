import { describe, expect, test } from "bun:test";
import { arcsOnDock } from "../src/arc-play";
import { arcAction, MAX_OPEN_ARCS } from "../src/arc-journal";
import type { ArcWorld } from "../src/arcs";
import { carrierKey, systemIndexOfKey } from "../src/carrier-key";
import { generateGalaxy } from "../src/galaxy";
import { HULL_SPECS, PLAYER_BASELINE_HULL } from "../src/hull";
import {
	BOUNTY_EQUIPMENT,
	type CargoOffer,
	type JobOffer,
	type JobStationRef,
} from "../src/jobs";
import { bountyTargetOf } from "../src/pirate-relay";
import {
	type AcceptedRequest,
	emptyRequests,
	parseRequests,
	recordKill,
	type RequestContext,
	type RequestStatus,
	type RequestsState,
	requestAction,
	settledAt,
} from "../src/requests";
import { generateContents } from "../src/system";
import { newWorld } from "../src/world-state";
import {
	boardBody,
	boardOffers,
	journalBody,
	journalSections,
	outstandingReturns,
	pursuitBoundOfferIds,
	requestCue,
	trackedSubject,
	type RequestsView,
} from "../src/requests-view";
import {
	firstOffer,
	firstProcurementOffer,
	boardContext,
	stationKeyOf,
} from "./helpers/job-board";
import { bindBounty, bindSalvage } from "../src/jobs";
import { derelictSlots } from "../src/derelict-slots";

const SYSTEMS = generateGalaxy(0x5ee11e, 0).systems;
const { offer: COURIER } = firstOffer(SYSTEMS, "courier");

const job = (suffix: string): CargoOffer => ({
	...COURIER,
	id: `${COURIER.id}~${suffix}`,
	title: `${COURIER.title} ${suffix}`,
});

const row = (offer: JobOffer, status: RequestStatus): AcceptedRequest => ({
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

const at = (ref: JobStationRef) => ({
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

describe("Board and Journal rendered contracts", () => {
	const procurement = firstProcurementOffer(SYSTEMS).offer;
	const bounty = (() => {
		const env = newWorld(0x5ee11e).galaxies[0];
		for (const record of SYSTEMS) {
			const contents = generateContents(record);
			const target = bountyTargetOf(record, contents, env, 0);
			if (!target) continue;
			for (const station of contents.stations) {
				const offer = bindBounty(
					boardContext(SYSTEMS, record, station, { bountyTarget: target }),
				);
				if (offer) return offer;
			}
		}
		throw new Error("No operational bounty target");
	})();
	const posting = firstOffer(SYSTEMS, "courier");
	const salvage = bindSalvage({
		...boardContext(SYSTEMS, posting.record, posting.station),
		salvageTargets: [
			{
				slotKey: derelictSlots(
					posting.record.index,
					posting.record.government,
				)[0].key,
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
	const capture = (html: string) => expect(html).toMatchSnapshot();
	const actionPane = (html: string) =>
		html.slice(html.indexOf('<div class="lc-request-actions">'));

	test("unloaded surfaces and an empty Board", () => {
		capture(boardBody());
		capture(journalBody());
		capture(boardBody(view(emptyRequests())));
	});

	test("multiple rows keep their selection, grouping and separators", () => {
		capture(
			boardBody(
				view(emptyRequests(), { offers: [POSTED, KEPT], selectedId: KEPT.id }),
			),
		);
		capture(
			boardBody(
				view(emptyRequests(), { offers: [POSTED, KEPT], selectedId: "absent" }),
			),
		);
		const state: RequestsState = {
			...MIXED,
			leadsById: { [POSTED.id]: POSTED, [KEPT.id]: KEPT },
			arcsById: {
				...MIXED.arcsById,
				lead: { ...pursuit([], null), question: "Where next?" },
				answered: {
					status: "answered",
					question: "Past?",
					answer: "Yes",
					stepCount: 2,
				},
				dropped: {
					status: "dropped",
					question: "Given up?",
					answer: "dropped",
					stepCount: 1,
				},
			},
		};
		capture(journalBody(view(state)));
	});

	test("expired Salvage cannot be reaccepted and an unrelated posted offer cannot revive it", () => {
		const state: RequestsState = {
			...emptyRequests(),
			byId: { [salvage.id]: row(salvage, "cancelled") },
		};
		for (const offers of [[], [POSTED], [POSTED, salvage]]) {
			capture(
				journalBody(
					view(state, {
						offers,
						selectedId: salvage.id,
						docked: at(salvage.requester),
					}),
				),
			);
		}
	});

	for (const offer of [COURIER, procurement, bounty, salvage]) {
		test(`${offer.family} posted terms, equipment and controls`, () => {
			for (const equipment of [[], [...BOUNTY_EQUIPMENT]]) {
				const state = emptyRequests();
				const posted = view(state, {
					offers: [offer],
					selectedId: offer.id,
					docked: at(offer.requester),
					equipment,
					now: offer.observedAt + 12.8,
					message: "Terms <read> & kept",
				});
				capture(boardBody(posted));
				capture(
					boardBody({ ...posted, docked: null, now: offer.observedAt - 1 }),
				);
			}
		});
		for (const status of [
			"accepted",
			"ready-to-report",
			"completed",
			"cancelled",
			"failed",
		] as const) {
			test(`${offer.family} ${status} keeps controls at the correct station`, () => {
				const state: RequestsState = {
					...emptyRequests(),
					byId: { [offer.id]: row(offer, status) },
					trackedRequestId: status === "accepted" ? offer.id : null,
				};
				const locations = [
					at(offer.requester),
					at(offer.reportAt),
					null,
					{
						...at(offer.reportAt),
						galaxyIndex: offer.reportAt.galaxyIndex + 1,
					},
					{
						...at(offer.requester),
						carrierKey: carrierKey(255, "station-trade"),
					},
				];
				for (const docked of locations) {
					const selected = view(state, {
						selectedId: offer.id,
						docked,
						offers: [offer],
						now: offer.observedAt + 12.8,
					});
					const html = journalBody(selected);
					capture(docked === locations[0] ? html : actionPane(html));
				}
			});
		}
	}

	test("kept offers remain selectable and a taken or bound lead is not duplicated", () => {
		const state: RequestsState = {
			...MIXED,
			leadsById: {
				[KEPT.id]: KEPT,
				[STEP.id]: STEP,
				[STEP_DONE.id]: STEP_DONE,
				[ONGOING.id]: ONGOING,
			},
		};
		expect(ids(journalSections(view(state)).kept)).toEqual([KEPT.id]);
		capture(journalBody(view(state, { selectedId: KEPT.id })));
		capture(
			journalBody(
				view(
					{ ...emptyRequests(), leadsById: { [KEPT.id]: KEPT } },
					{ selectedId: KEPT.id },
				),
			),
		);
	});

	test("pursuit outcomes, trail, step selection and fallback controls", () => {
		const dormant = {
			...pursuit([], { kind: "step", offerId: STEP.id }),
			status: "dormant" as const,
		};
		capture(
			journalBody(
				view(
					{ ...MIXED, arcsById: { origin: dormant } },
					{ selectedId: STEP.id },
				),
			),
		);
		capture(
			journalBody(view({ ...MIXED, arcsById: { origin: pursuit([], null) } })),
		);
		for (const status of ["answered", "dropped"] as const) {
			for (const stepCount of [1, 2]) {
				const arc =
					status === "answered"
						? {
								status,
								question: "Who <cut> it?",
								answer: "Answered: The relay.",
								stepCount,
							}
						: {
								status,
								question: "Who <cut> it?",
								answer: "dropped" as const,
								stepCount,
							};
				capture(
					journalBody(view({ ...emptyRequests(), arcsById: { origin: arc } })),
				);
			}
		}
		const absent = { ...emptyRequests(), arcsById: { origin: dormant } };
		capture(journalBody(view(absent)));
		capture(
			journalBody(
				view(absent, { offers: [POSTED, STEP], selectedId: STEP.id }),
			),
		);
	});

	test("a cancelled consignment has Return only with its own entrusted lot at its requester", () => {
		for (const status of ["accepted", "cancelled", "failed"] as const) {
			for (const aboardT of [0, 2]) {
				const state: RequestsState = {
					...emptyRequests(),
					byId: { [COURIER.id]: row(COURIER, status) },
					entrustedByLotId: {
						own: {
							lotId: "own",
							offerId: COURIER.id,
							returnTo: COURIER.requester,
							goodName: COURIER.operand.goodName,
							aboardT,
							issuedOrdinal: 1,
						},
					},
				};
				for (const docked of [
					at(COURIER.requester),
					at(COURIER.reportAt),
					null,
				]) {
					capture(journalBody(view(state, { docked, selectedId: COURIER.id })));
				}
			}
		}
	});
});

describe("the Board posts this station's offers and nothing else", () => {
	test("a paused pursuit's posted step carries its question, while lead pursuits label no offer", () => {
		const state: RequestsState = {
			...MIXED,
			byId: { [STEP.id]: row(STEP, "cancelled") },
			arcsById: {
				origin: {
					...pursuit([], { kind: "step", offerId: STEP.id }),
					status: "dormant",
				},
				lead: pursuit([], null),
				answered: {
					status: "answered",
					question: "Past?",
					answer: "Yes",
					stepCount: 1,
				},
				dropped: {
					status: "dropped",
					question: "Given up?",
					answer: "dropped",
					stepCount: 0,
				},
			},
		};
		const html = boardBody(view(state, { offers: [STEP] }));
		expect(rowIds(html)).toEqual([STEP.id]);
		expect(html).toContain("Pursuit: Who cut the line?");
	});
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
	test("a bound kept step is not also a kept job, even before its terms enter byId", () => {
		const state: RequestsState = {
			...emptyRequests(),
			arcsById: { origin: pursuit([], { kind: "step", offerId: STEP.id }) },
			leadsById: { [STEP.id]: STEP },
		};
		expect(journalSections(view(state)).kept).toEqual([]);
		expect(
			pursuitBoundOfferIds({ arcsById: { origin: pursuit([], null) } }),
		).toEqual(new Set());
	});

	test("an orphaned entrusted lot offers no return for a nonexistent job", () => {
		const state: RequestsState = {
			...emptyRequests(),
			entrustedByLotId: {
				orphan: {
					lotId: "orphan",
					offerId: "missing",
					returnTo: COURIER.requester,
					goodName: COURIER.operand.goodName,
					aboardT: 1,
					issuedOrdinal: 1,
				},
			},
		};
		expect(outstandingReturns(state)).toEqual([]);
	});

	test("a cancelled job cannot return another job's entrusted lot", () => {
		const state: RequestsState = {
			...emptyRequests(),
			byId: {
				[STEP.id]: row(STEP, "cancelled"),
				[ONGOING.id]: row(ONGOING, "accepted"),
			},
			entrustedByLotId: {
				other: {
					lotId: "other",
					offerId: ONGOING.id,
					returnTo: ONGOING.requester,
					goodName: ONGOING.operand.goodName,
					aboardT: 2,
					issuedOrdinal: 1,
				},
			},
		};
		expect(journalBody(view(state, { selectedId: STEP.id }))).not.toContain(
			'data-live-request-action="return-entrusted"',
		);
	});

	test("a lead cannot make a hidden finished step selectable through the word null", () => {
		const finished = { ...STEP, id: "null" };
		const state: RequestsState = {
			...emptyRequests(),
			byId: { null: row(finished, "completed") },
			arcsById: { origin: pursuit(["null"], null) },
		};
		const html = journalBody(view(state, { selectedId: "null" }));
		expect(rowIds(html)).toEqual([]);
		expect(html).toContain("<h3>Journal</h3>");
		expect(html).not.toContain(`<h3>${finished.title}</h3>`);
	});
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
		const trailAt = html.indexOf("data-live-arc-trail");
		const stepAt = html.indexOf(`data-live-request-id="${STEP.id}"`);
		expect(trailAt).toBeGreaterThan(-1);
		expect(trailAt).toBeLessThan(stepAt);
		const trail = html.slice(trailAt, stepAt);
		expect(trail).toContain(
			`<span data-live-arc-done>${STEP_DONE.title}</span>`,
		);
		expect(trail).not.toContain("earlier");
		expect(html).toContain(`data-live-request-id="${STEP.id}"`);
		expect(html).not.toContain(`data-live-request-id="${STEP_DONE.id}"`);
	});

	test("a pursuit's step row and its details pane read the accepted terms, not the posted offer", () => {
		const accepted = { ...STEP, rewardCr: 111 };
		const posted = { ...STEP, rewardCr: 999 };
		const state: RequestsState = {
			...MIXED,
			byId: { ...MIXED.byId, [STEP.id]: row(accepted, "accepted") },
		};
		const html = journalBody(
			view(state, { offers: [posted], selectedId: STEP.id }),
		);
		expect(rowIds(html)).toContain(STEP.id);
		expect(html).toContain("111 Cr");
		expect(html).not.toContain("999 Cr");
	});

	test("cargo still owed names the section whose opened row holds its Return control", () => {
		const owedWithRowOpened = (
			arcsById: RequestsState["arcsById"],
			selectedId: string,
		) =>
			journalBody(
				view(
					{
						...MIXED,
						byId: { ...MIXED.byId, [STEP.id]: row(STEP, "cancelled") },
						arcsById,
						entrustedByLotId: {
							lot: {
								lotId: "lot",
								offerId: STEP.id,
								returnTo: STEP.requester,
								goodName: "Food",
								aboardT: 8,
								issuedOrdinal: 1,
							},
						},
					},
					{ selectedId },
				),
			);
		const RETURN = `data-live-request-action="return-entrusted" data-live-request-id="${STEP.id}"`;
		const STEP_ROW = `data-live-request-action="details" data-live-request-id="${STEP.id}"`;
		const stepRowWithin = (html: string, section: string) => {
			const marker = `data-live-request-section="${section}"`;
			const start = html.indexOf(marker);
			const end = html.indexOf(
				`data-live-request-section="`,
				start + marker.length,
			);
			const row = html.indexOf(STEP_ROW, start);
			return start > -1 && row > start && (end < 0 || row < end) ? row : -1;
		};
		const openedDetails = (html: string) => {
			const start = html.indexOf("data-live-request-details");
			return start < 0 ? "" : html.slice(start);
		};
		const past = owedWithRowOpened({}, STEP.id);
		expect(past).toContain("The job is under Past.");
		expect(stepRowWithin(past, "past")).toBeGreaterThan(-1);
		expect(openedDetails(past)).toContain(`<h3>${STEP.title}</h3>`);
		expect(openedDetails(past)).toContain(RETURN);
		const dormant = owedWithRowOpened(
			{
				origin: {
					...pursuit([], { kind: "step", offerId: STEP.id }),
					status: "dormant" as const,
				},
			},
			STEP.id,
		);
		expect(dormant).toContain("The job is in its pursuit above.");
		expect(stepRowWithin(dormant, "pursuits")).toBeGreaterThan(-1);
		expect(stepRowWithin(dormant, "past")).toBe(-1);
		expect(openedDetails(dormant)).toContain(`<h3>${STEP.title}</h3>`);
		expect(openedDetails(dormant)).toContain(RETURN);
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
	test("a null tracking cursor cannot resolve a job whose id is the word null", () => {
		const offer = { ...STEP, id: "null" };
		const state = {
			...emptyRequests(),
			byId: { null: row(offer, "accepted") },
		};
		expect(trackedSubject(view(state, { docked: null }))).toBeNull();
		expect(requestCue(view(state, { docked: null }))).toBe("");
	});

	test("a carried cursor waits on a step that is not currently accepted", () => {
		for (const status of ["cancelled", "completed"] as const) {
			const state: RequestsState = {
				...MIXED,
				byId: { ...MIXED.byId, [STEP.id]: row(STEP, status) },
				trackedRequestId: STEP_DONE.id,
			};
			const tracked = trackedSubject(view(state, { docked: null }));
			expect(tracked?.kind).toBe("pursuit");
			if (tracked?.kind !== "pursuit") throw new Error("Missing pursuit");
			expect(tracked.line).toBe(
				"Paused: its current step is cancelled. Accept the step again to wake it.",
			);
		}
	});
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

describe("tracking carries through the real report, and the save reads it back", () => {
	const ENV = newWorld(0x5ee11e).galaxies[0];
	const JUMP = HULL_SPECS[PLAYER_BASELINE_HULL].tankLy;
	const HOLD = HULL_SPECS[PLAYER_BASELINE_HULL].holdT;
	const arcWorld = (state: RequestsState): ArcWorld => ({
		galaxyIndex: 0,
		systems: SYSTEMS,
		contentsOf: generateContents,
		deficits: {},
		gameTimeMin: 0,
		maxJump: JUMP,
		holdT: HOLD,
		bountyTargetOf: (record) =>
			bountyTargetOf(record, generateContents(record), ENV, 0),
		settledAt: (key) => settledAt(state, { galaxyIndex: 0, carrierKey: key }),
	});
	const siteOf = (ref: JobStationRef) => {
		const index = systemIndexOfKey(ref.carrierKey);
		const record = SYSTEMS.find((s) => s.index === index)!;
		const station = generateContents(record).stations.find(
			(s) => carrierKey(record.index, s.localCarrierId) === ref.carrierKey,
		)!;
		return { record, station };
	};
	let clock = COURIER.observedAt;
	const ctx = (
		state: RequestsState,
		docked: JobStationRef,
	): RequestContext => ({
		now: ++clock,
		docked: at(docked),
		cargo: {} as Readonly<Record<string, number>>,
		holdRoomT: 40,
		holdCapacityT: 40,
		standing: "clean" as const,
		equipment: [...BOUNTY_EQUIPMENT],
		arc: { world: arcWorld(state), site: siteOf(docked) },
	});
	const act = (
		state: RequestsState,
		action: string,
		offer: JobOffer,
		docked: JobStationRef,
		extra: Partial<RequestContext> = {},
	) =>
		requestAction(state, [offer], action, offer.id, {
			...ctx(state, docked),
			...extra,
		});
	const SAVE_NOW = COURIER.observedAt + 3600;
	const flying = (state: RequestsState) =>
		view(state, { docked: null, now: SAVE_NOW });

	const reportedStepToLead = () => {
		let state = act(
			emptyRequests(),
			"accept",
			COURIER,
			COURIER.requester,
		).state;
		state = act(state, "deliver", COURIER, COURIER.reportAt).state;
		const opening = act(state, "report", COURIER, COURIER.reportAt);
		expect(opening.ok).toBe(true);
		state = opening.state;
		const lead = state.arcsById[COURIER.id];
		if (lead.status !== "open" || lead.current.kind !== "lead")
			throw new Error("the opening report did not name a lead");
		const docked = arcsOnDock(
			state,
			arcWorld(state),
			siteOf(lead.current.requester),
			++clock,
		);
		const step = docked.offers[0]?.offer;
		if (!step) throw new Error("the lead bound no step on docking");
		state = docked.state;
		const taken = act(state, "accept", step, step.requester, {
			arcStepFor: COURIER.id,
		});
		expect(taken.ok).toBe(true);
		state = taken.state;
		if (step.operand.kind === "target") {
			state = recordKill(
				state,
				{ galaxyIndex: 0, carrierKey: step.operand.carrierKey },
				++clock,
			);
		} else {
			const good = step.operand.kind === "cargo" ? step.operand.goodName : "";
			const delivered = act(state, "deliver", step, step.reportAt, {
				cargo: { [good]: 40 },
			});
			expect(delivered.ok).toBe(true);
			state = delivered.state;
		}
		const tracked = act(state, "track", step, step.reportAt);
		expect(tracked.ok).toBe(true);
		state = tracked.state;
		const reported = act(state, "report", step, step.reportAt);
		expect(reported.ok).toBe(true);
		const arc = reported.state.arcsById[COURIER.id];
		if (arc.status !== "open" || arc.current.kind !== "lead")
			throw new Error("the reported step did not move the pursuit to a lead");
		return { state: reported.state, step, arc };
	};

	test("a tracked step's report carries tracking to the pursuit's next lead, and the save reads the lead back", () => {
		const { state, step, arc } = reportedStepToLead();
		if (arc.current.kind !== "lead") throw new Error();
		expect(state.byId[step.id].status).toBe("completed");
		expect(state.trackedRequestId).toBe(step.id);
		const tracking = trackedSubject(flying(state));
		expect(tracking?.kind).toBe("pursuit");
		if (tracking?.kind !== "pursuit") throw new Error();
		expect(tracking.question).toBe(arc.question);
		expect(tracking.line).toContain(`Lead from ${arc.current.source}`);
		expect(tracking.line).toContain(`Dock at ${arc.current.requesterName}.`);
		const cue = requestCue(flying(state));
		expect(cue).toContain("<small>TRACKING</small>");
		expect(cue).toContain(`<strong>${arc.question}</strong>`);
		expect(cue).toContain("data-live-request-cue-lead");
		const reloaded = parseRequests(structuredClone(state), SAVE_NOW);
		expect(reloaded).toEqual(state);
		expect(trackedSubject(flying(reloaded))).toEqual(tracking);
		expect(requestCue(flying(reloaded))).toBe(cue);
	});

	test("a pursuit that answers or is given up clears the cursor it carried, and the save reads back", () => {
		const { state } = reportedStepToLead();
		expect(state.trackedRequestId).not.toBeNull();
		for (const action of [
			{ kind: "answer", id: COURIER.id, answer: "The relay cut it." },
			{ kind: "drop", id: COURIER.id },
		] as const) {
			const settled = arcAction(state, action);
			expect(settled.ok).toBe(true);
			expect(settled.state.trackedRequestId).toBeNull();
			expect(
				parseRequests(structuredClone(settled.state), SAVE_NOW)
					.trackedRequestId,
			).toBeNull();
		}
	});

	test("a report no pursuit owns clears the cursor as it always did", () => {
		let state = act(
			emptyRequests(),
			"accept",
			COURIER,
			COURIER.requester,
		).state;
		state = act(state, "track", COURIER, COURIER.requester).state;
		state = act(state, "deliver", COURIER, COURIER.reportAt).state;
		const reported = act(state, "report", COURIER, COURIER.reportAt, {
			arc: undefined,
		});
		expect(reported.ok).toBe(true);
		expect(reported.state.arcsById).toEqual({});
		expect(reported.state.trackedRequestId).toBeNull();
	});
});
