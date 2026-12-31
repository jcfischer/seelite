/**
 * Cockpit projection for the live request board (#411).
 *
 * It was the fixture experiment's screen; what changed is that every field it
 * prints is now a bound operand — the good, the tonnage, the delivery station
 * and the distance — and the simulate-a-stage controls are gone, because the
 * stage is satisfied by flying there.
 */

import { type JournalArc, liveArcNaming, MAX_OPEN_ARCS } from "./arc-journal";
import { DERELICT_SALVAGER_S } from "./derelict-slots";
import { escapeHtml as esc } from "./escape-html";
import type { ShownHandoff } from "./freighter-incident";
import { aboardForOffer, type HoldSummary } from "./hold";
import type { Notice } from "./incident-reports";
import {
	deliverableOf,
	type JobStationRef,
	missingRequirements,
	offerRequirements,
	SALVAGE_OFFER_WINDOW_S,
} from "./jobs";
import type { ShipmentLead } from "./missing-shipment-clues";
import {
	type AcceptedRequest,
	acceptableAgain,
	isAcceptedRequest,
	nextAction,
	type RequestOffer,
	type RequestStation,
	type RequestsState,
	sameStation,
	statusLabel,
} from "./requests";

/**
 * What the Deliver control says, and whether it is live (#446).
 *
 * **A string builder with a branch deserves its own rows**, and the branch is
 * the node: one label served both families, so a consignment already aboard
 * read as a shopping list and the pilot bought eight tonnes of Food they were
 * already carrying. The details pane said *entrusted* the whole time; a screen
 * that is merely accurate somewhere is not the test. The test is whether the
 * control a pilot presses says what it does.
 */
export interface DeliverAction {
	label: string;
	hint: string;
	enabled: boolean;
}

/**
 * `aboardT` is what is aboard **for this job** — the requester's lot for an
 * entrusted consignment, the pilot's own tonnage of the good for a
 * procurement job. The caller reads it off `holdSummary` rather than scanning
 * the cargo again, so the button, the hold line and the till all answer from
 * one projection (#443).
 */
const settleVerb = (offer: RequestOffer): string =>
	offer.family === "salvage" ? "Hand over" : "Report";

export function deliverAction(
	offer: RequestOffer,
	aboardT: number,
): DeliverAction {
	const operand = deliverableOf(offer);
	// The screen offers Deliver only on a job with an item; a caller that reached this
	// with a Bounty has drawn a control the request refuses.
	if (!operand)
		throw new Error(`deliverAction: ${offer.id} has no deliverable item`);
	const short = aboardT < operand.tonnes;
	if (offer.operand.kind === "salvage")
		return {
			label: `Hand over ${operand.tonnes} t of ${operand.goodName}`,
			hint: short
				? "Recover the named container whole first."
				: "Recovered for the requester. Hand over here to get paid.",
			enabled: !short,
		};
	// Only the words differ by family; the enablement is one rule, and it was
	// written twice.
	const entrustedHint = (): string => {
		if (!short)
			return "Aboard since you accepted. It belongs to the requester.";
		if (aboardT > 0)
			return `Only ${aboardT} t of the ${operand.tonnes} t is aboard.`;
		return "The goods are not aboard.";
	};
	const words = operand.entrusted
		? {
				// **Never "Deliver" for a consignment.** In this game that word
				// is an instruction to supply something, and supplying is
				// exactly what a consignment does not need (CONTEXT.md
				// §Language, **Entrusted cargo**).
				label: `Hand over ${operand.tonnes} t of ${operand.goodName}`,
				hint: entrustedHint(),
			}
		: {
				label: `Deliver ${operand.tonnes} t of ${operand.goodName} from your hold`,
				// `aboardT` on both arms: a pilot carrying 10 t for an 8 t job
				// was told "8 t aboard", which is the job's figure and not
				// theirs.
				hint: short
					? `You have ${aboardT} t of the ${operand.tonnes} t.`
					: `You have ${aboardT} t of your own aboard.`,
			};
	return { ...words, enabled: !short };
}

export interface RequestsView {
	state: RequestsState;
	offers: RequestOffer[];
	selectedId: string | null;
	message: string;
	revision: number;
	now: number;
	docked: RequestStation | null;
	/**
	 * What is aboard — #443's projection, and the only input this screen takes
	 * about the commander.
	 *
	 * The whole summary rather than a tonnage per offer, because
	 * `aboardForOffer` reads the **lines** and a per-offer number computed
	 * outside would be that reading done twice. The scalar fields —
	 * `usedT`, `capacityT`, `freeT`, `entrustedT` — arrive unused here and are
	 * the same object the trade screen draws, which is the point: one
	 * projection, not a per-consumer slice of it. No credits, no prices, no
	 * market: those stay out.
	 *
	 * `null` where no hold was supplied, which reads as nothing aboard.
	 */
	hold: HoldSummary | null;
	/**
	 * The commander's fitted equipment, read against an offer's requirement
	 * (#489's ruling, built in #508): an offer whose requirement is missing
	 * lists **locked**, names the module on its row and draws no Accept.
	 */
	equipment: readonly string[];
	stationName?: (ref: JobStationRef) => string | null;
	/**
	 * The pursuit question each offer bound at this dock is a step of, by offer
	 * id (node #1392).
	 *
	 * A lead is bound into a step only when the pilot docks where it points, so
	 * the arc record still says `lead` while the step sits posted on the Board.
	 * The binder is the only place that knows the two are the same thing, and
	 * it says so here rather than the Board guessing from the arc's stage.
	 */
	arcOffers?: Readonly<Record<string, string>>;
	arcIdsWithStep?: readonly string[];
	shipments?: readonly ShipmentLead[];
	handoffs?: readonly ShownHandoff[];
	notices?: readonly Notice[];
}

/**
 * Every offer id a live pursuit binds: its current step and the steps it has
 * finished. The job whose report opened the pursuit is a job receipt of its
 * own and stays in Past.
 *
 * **A job a pursuit binds is never drawn as a job** (node #1392): it appears
 * inside the pursuit that owns it, in the Journal's working list or in its
 * history, and nowhere else. Read from the arc record rather than stored
 * beside it, so a journal that moved on cannot leave a stale copy of the row
 * behind.
 */
export function pursuitBoundOfferIds(
	state: Pick<RequestsView["state"], "arcsById">,
): ReadonlySet<string> {
	const bound = new Set<string>();
	for (const arc of Object.values(state.arcsById)) {
		if (arc.status === "answered" || arc.status === "dropped") continue;
		for (const offerId of arc.finishedStepOfferIds) bound.add(offerId);
		if (arc.current.kind === "step") bound.add(arc.current.offerId);
	}
	return bound;
}

/**
 * What the Board posts: the offers bound at this station, minus the ones the
 * pilot has already taken on.
 *
 * **No accepted job and no pursuit appears here** (node #1392). A cancelled or
 * failed job still posted is a standing offer — its `Accept again` lives on the
 * Board's details pane — while an accepted or completed one is journal
 * business and has left the board.
 */
export function boardOffers(
	view: Pick<RequestsView, "state" | "offers">,
): RequestOffer[] {
	return view.offers.filter((offer) => {
		const r = view.state.byId[offer.id];
		return !r || acceptableAgain(r.status);
	});
}

/** The Journal, in the order it draws itself (node #1392). */
export interface JournalSections {
	/** Open pursuits, then the dormant ones. */
	pursuits: ArcThread[];
	/** Accepted and ready-to-report jobs no pursuit binds. */
	inProgress: RequestOffer[];
	/** Kept for later and not taken. */
	kept: RequestOffer[];
	/** Answered and dropped pursuits, in the order they were settled. */
	pastPursuits: ExtrasPastArc[];
	/** Completed, cancelled and failed jobs no pursuit binds. */
	pastJobs: RequestOffer[];
}

type ExtrasPastArc = Extract<JournalArc, { status: "answered" | "dropped" }>;

/**
 * The Journal's sections.
 *
 * **`isAcceptedRequest` is the whole rule** for a job (read rather than
 * restated: it is the allow-list on the status union, so a status added later
 * lands in Past rather than posing as work in progress), and a job a pursuit
 * binds is classified by that first. A kept lead the pilot later accepted is a
 * job and not a lead, and a cancelled job still posted at its requester is an
 * outcome and not an offer.
 */
export function journalSections(
	view: Pick<RequestsView, "state" | "offers" | "now" | "stationName">,
): JournalSections {
	const { state } = view;
	const bound = pursuitBoundOfferIds(state);
	const out: JournalSections = {
		pursuits: arcThreads(view).sort((a, b) => statusOrder(a) - statusOrder(b)),
		inProgress: [],
		kept: [],
		pastPursuits: [],
		pastJobs: [],
	};
	for (const r of Object.values(state.byId)) {
		if (bound.has(r.offerId)) continue;
		(isAcceptedRequest(r) ? out.inProgress : out.pastJobs).push(r.terms);
	}
	const seen = new Set(Object.keys(state.byId));
	for (const lead of Object.values(state.leadsById))
		if (!seen.has(lead.id) && !bound.has(lead.id)) out.kept.push(lead);
	for (const arc of Object.values(state.arcsById))
		if (arc.status === "answered" || arc.status === "dropped")
			out.pastPursuits.push(arc);
	return out;
}

/**
 * Entrusted goods aboard for a job that is no longer running (node #690).
 *
 * Cancelling moves the job into history, and the goods it issued stay aboard
 * until they are returned. The Journal names them, so moving a row into
 * history does not hide what the pilot still owes.
 */
export function outstandingReturns(
	state: RequestsView["state"],
): { offer: RequestOffer; goodName: string; aboardT: number }[] {
	const out: { offer: RequestOffer; goodName: string; aboardT: number }[] = [];
	for (const lot of Object.values(state.entrustedByLotId)) {
		const r = state.byId[lot.offerId];
		if (r && lot.aboardT > 0 && !isAcceptedRequest(r))
			out.push({
				offer: r.terms,
				goodName: lot.goodName,
				aboardT: lot.aboardT,
			});
	}
	return out;
}

/** What an offer requires that the pilot has not fitted. */
export const missingEquipment = (
	view: Pick<RequestsView, "equipment">,
	offer: RequestOffer,
): readonly string[] => missingRequirements(offer, view.equipment);

/** Row and details labels for the required and missing equipment. */
export function equipmentReadout(
	required: readonly string[],
	missing: readonly string[],
): { locked: string | null; details: string } {
	return {
		locked: missing.length > 0 ? `locked: needs ${missing.join(", ")}` : null,
		details:
			required.length === 0
				? "None"
				: required
						.map((item) =>
							missing.includes(item)
								? `${item}, not fitted. Shipyards sell it.`
								: `${item}, fitted`,
						)
						.join("; "),
	};
}

/** The one line a board row says about what the job is about. */
const operandLine = (o: RequestOffer): string => {
	const { operand } = o;
	switch (operand.kind) {
		case "cargo":
			return `${operand.tonnes} t of ${operand.goodName}`;
		case "salvage":
			return `${operand.item.tonnes} t of ${operand.item.id}`;
		case "target":
			return `bounty: ${operand.targetName}`;
		default: {
			// A third kind stops this compiling rather than drawing a blank.
			const unreachable: never = operand;
			return unreachable;
		}
	}
};
const button = (
	action: string,
	id: string,
	label: string,
	extra: { hint?: string; enabled?: boolean; surface?: string } = {},
) => {
	// `action` is escaped too. Every caller passes a literal today, so nothing
	// is reachable; an unescaped attribute position beside the other escaped
	// ones is a footgun for the next caller, and `esc` covers `"` and `'`.
	const disabled = extra.enabled === false ? " disabled" : "";
	// **Namespaced by surface.** `requestsBody` renders on the station console
	// and again on the flight console, so an offer-derived id alone would be a
	// duplicate `id` in one document and an ambiguous `aria-describedby`.
	const hintId = extra.hint
		? `${extra.surface ?? "console"}-${action}-${id}-hint`
		: "";
	// **The hint is a sibling, not a child.** It was inside the button, which
	// is where it is least reachable: a disabled button is not focusable and
	// browsers suppress its `title`, and the hint is most needed exactly when
	// the control is dead. `aria-describedby` ties the two without nesting.
	const describedBy = hintId ? ` aria-describedby="${esc(hintId)}"` : "";
	const control = `<button type="button" class="lc-request-action" data-live-request-action="${esc(action)}" data-live-request-id="${esc(id)}"${disabled}${describedBy}>${esc(label)}</button>`;
	if (!extra.hint) return control;
	return `<span class="lc-request-control">${control}<small class="lc-request-hint" id="${esc(hintId)}" data-live-request-hint data-live-request-id="${esc(id)}">${esc(extra.hint)}</small></span>`;
};

/**
 * How much of this job's good is aboard — `hold.ts`'s query, re-exported.
 *
 * The view does not interpret the projection's lines; it asks it. A per-job
 * reading here would be the second authority the whole #443/#446 pair exists
 * to avoid.
 */
export const aboardFor = (
	view: Pick<RequestsView, "hold">,
	offer: RequestOffer,
): number => {
	// **The pick is built here rather than `hold.ts` taking the offer.** That
	// module stays below `jobs.ts` (its own header's rule), so the operand is
	// unwrapped on this side of the boundary and the three fields it reads
	// stay its signature. A job with no cargo has none aboard.
	const cargo = deliverableOf(offer);
	return cargo
		? aboardForOffer(view.hold, {
				id: offer.id,
				goodName: cargo.goodName,
				entrusted: cargo.entrusted,
			})
		: 0;
};
export const REQUESTS_STYLE = `
.lc-requests { flex: 1; min-height: 0; overflow: auto; }
.lc-request-intro { color: #cb8c51; margin: 4px 0 18px; }
.lc-request-layout { display: grid; grid-template-columns: minmax(230px, .7fr) minmax(0, 1.5fr); gap: 28px; }
.lc-request-list { display: grid; align-content: start; gap: 10px; }
.lc-request-section { display: grid; gap: 10px; }
.lc-request-section + .lc-request-section { margin-top: 12px; }
.lc-request-section h4 { margin: 0; color: #cb8c51; font-size: 11px; font-weight: normal; letter-spacing: .06em; text-transform: uppercase; }
.lc-request-empty { margin: 0; color: #c7a882; }
.lc-request-owed { margin: 0; padding: 10px 12px; border-left: 2px solid #e5aa52; color: #ffe1a9; background: #2c1808; }
.lc-request-row { display: block; width: 100%; text-align: left; padding: 16px; color: #ffe1a9; border: 1px solid #8a5831; background: #271407; font: inherit; cursor: pointer; }
.lc-request-row[aria-selected="true"] { border-color: #ffe0a2; background: #452607; }
.lc-request-row strong, .lc-request-row small { display: block; }
.lc-request-row small { margin-top: 8px; color: #cb8c51; font-size: 11px; }
.lc-request-details { border-left: 1px solid #8a5831; padding-left: 28px; }
.lc-request-details h3 { margin-top: 0; color: #fff0c9; font-size: 21px; }
.lc-request-details dl { display: grid; grid-template-columns: 115px 1fr; gap: 11px 18px; margin: 20px 0; }
.lc-request-details dt { color: #cb8c51; font-size: 11px; letter-spacing: .06em; text-transform: uppercase; }
.lc-request-details dd { margin: 0; color: #ffe1a9; }
.lc-request-actions { display: flex; flex-wrap: wrap; gap: 10px; margin: 18px 0; }
.lc-request-action { padding: 9px 13px; border: 1px solid #bb7e36; background: #422607; color: #fff0c9; font: inherit; cursor: pointer; }
.lc-request-action:disabled { cursor: not-allowed; opacity: .55; }
.lc-request-control { display: inline-flex; flex-direction: column; gap: 4px; }
.lc-request-hint { display: block; color: #cb8c51; font-size: 11px; pointer-events: none; }
.lc-request-message { color: #b8dfa9; min-height: 18px; }
.lc-request-fixtures { margin-top: 24px; padding-top: 12px; border-top: 1px dashed #735432; color: #c7a882; font-size: 11px; }
.lc-request-fixtures .lc-request-action { font-size: 11px; background: #21190f; }
.lc-request-cue { position: absolute; top: 13%; left: 3%; width: 285px; padding: 10px 12px; border-left: 2px solid #e5aa52; color: #ffe1a9; background: rgba(20,11,4,.83); font-size: 11px; }
.lc-request-cue small { display: block; color: #cb8c51; margin-bottom: 5px; }
.lc-request-cue strong { display: block; margin-bottom: 7px; }
.lc-request-cue em { display: block; margin-top: 7px; color: #cb8c51; font-style: normal; }
.lc-request-arc { margin: 0; }
.lc-request-arc[data-live-arc-status="dormant"] { opacity: .55; filter: grayscale(.6); }
.lc-request-past-arc { margin: 0; color: #c7a882; }
.lc-request-past-arc strong, .lc-request-past-arc span { display: block; }
.lc-request-past-arc strong { color: #ffe1a9; }
.lc-request-pursuit-count { color: #cb8c51; }
.lc-request-trail { display: block; margin: 5px 0; color: #cb8c51; }
#live-cockpit:not([data-live-head-look="forward"]) .lc-request-cue { display: none; }
@media(max-width:750px) { .lc-request-layout { grid-template-columns: 1fr; gap: 18px; } .lc-request-details { border: 0; padding: 0; } }
`;
export const TRAIL_STEPS = 3;

/** An arc still being walked: open, or dormant until its step is reaccepted. */
export type LiveArc = Extract<JournalArc, { current: unknown }>;

const isLiveArc = (arc: JournalArc): arc is LiveArc =>
	arc.status === "open" || arc.status === "dormant";

export interface ArcThread {
	id: string;
	question: string;
	status: "open" | "dormant";
	trail: string[];
	earlier: number;
	/** The lead line, the paused sentence, or empty while a step is under way. */
	now: string;
	nowHtml: string;
	/** The offer id of its current stage, when that stage is a step. */
	step: string | null;
	reaccept: string | null;
	tip: boolean;
}

const stepTitle = (state: RequestsState, offerId: string): string =>
	state.byId[offerId]?.terms.title ?? offerId;

type LeadLineView = Pick<RequestsView, "now" | "stationName"> &
	Partial<Pick<RequestsView, "docked">>;

/** How long ago something was seen, in the words every ticking age uses. */
export const ageText = (now: number, sinceS: number): string =>
	`${Math.max(0, Math.floor(now - sinceS))}s old`;

interface Sentence {
	text: string;
	html: string;
}

const fixedSentence = (text: string): Sentence => ({ text, html: esc(text) });

const leadLine = (
	arc: LiveArc,
	{ now, stationName, docked = null }: LeadLineView,
	stepOnBoard?: boolean,
): Sentence | null => {
	if (arc.current.kind !== "lead") return null;
	const { requester, requesterName, source, observedAt } = arc.current;
	const nothingHere = stepOnBoard === false && sameStation(docked, requester);
	const advice = nothingHere
		? "Nothing here for this pursuit right now."
		: `Dock at ${requesterName ?? stationName?.(requester) ?? "the station it names"}.`;
	const age = ageText(now, observedAt);
	return {
		text: `Lead from ${source}, ${age}. ${advice}`,
		html: `Lead from ${esc(source)}, <span data-live-request-age="${observedAt}">${age}</span>. ${esc(advice)}`,
	};
};

const PAUSED =
	"Paused: its current step is cancelled. Accept the step again to wake it.";

const statusOrder = (thread: ArcThread): number =>
	thread.status === "open" ? 0 : 1;

export function arcThreads(
	view: Pick<RequestsView, "state"> &
		LeadLineView &
		Partial<Pick<RequestsView, "arcIdsWithStep">>,
): ArcThread[] {
	const out: ArcThread[] = [];
	for (const [id, arc] of Object.entries(view.state.arcsById)) {
		if (!isLiveArc(arc)) continue;
		const finished = arc.finishedStepOfferIds;
		const lead = leadLine(arc, view, view.arcIdsWithStep?.includes(id));
		const step = arc.current.kind === "step" ? arc.current.offerId : null;
		const stage = lead ?? fixedSentence(arc.status === "dormant" ? PAUSED : "");
		out.push({
			id,
			question: arc.question,
			status: arc.status,
			trail: finished
				.slice(-TRAIL_STEPS)
				.map((offerId) => stepTitle(view.state, offerId)),
			earlier: Math.max(0, finished.length - TRAIL_STEPS),
			now: stage.text,
			nowHtml: stage.html,
			step,
			reaccept: arc.status === "dormant" ? step : null,
			tip: arc.followUp !== undefined && arc.current.kind === "lead",
		});
	}
	return out;
}

export function arcQuestionOfStep(
	state: RequestsState,
	offerId: string,
): string | null {
	for (const arc of Object.values(state.arcsById))
		if (
			isLiveArc(arc) &&
			// Stryker disable next-line ConditionalExpression: a lead's ArcCurrent has no offerId, so the next comparison is already false for it
			arc.current.kind === "step" &&
			arc.current.offerId === offerId
		)
			return arc.question;
	return null;
}

const pursuitOf = (state: RequestsState, id: string): LiveArc | null =>
	liveArcNaming(state.arcsById, id);

/** What the cockpit cue is tracking: one job, or the pursuit it carried to. */
export type Tracked =
	| { kind: "job"; request: AcceptedRequest; question: string | null }
	| { kind: "pursuit"; question: string; line: string; lineHtml: string };

const trackedJob = (state: RequestsState): AcceptedRequest | null => {
	const id = state.trackedRequestId;
	if (!id) return null;
	const request = state.byId[id];
	if (request && isAcceptedRequest(request)) return request;
	const arc = pursuitOf(state, id);
	if (arc?.current.kind === "step") {
		const step = state.byId[arc.current.offerId];
		if (step && isAcceptedRequest(step)) return step;
	}
	return null;
};

const trackedOfferId = (state: RequestsState): string | null =>
	trackedJob(state)?.offerId ?? null;

/**
 * The one thing tracking names (#469 D8).
 *
 * **Tracking carries across a report** (node #1392): the tracked request is the
 * step the pilot finished, so the pursuit that owns it is what is tracked now,
 * and while the pursuit's current stage is a lead the cue shows the lead line.
 * When the pilot accepts the next step, that step's request is running and the
 * cue tracks it again — the same derivation, one stage further on.
 *
 * `trackedJob` is the resolved reading: the cursor names the step it was set
 * on, and a row marker or a Track/Stop control that compared the raw cursor
 * would offer "Track" on the row already guiding the cue (node #1392 review).
 * `liveArcNaming` is the pursuit lookup shared with the save's validator, so
 * the two cannot disagree about which job a pursuit carries.
 *
 * A surface resolves `trackedOfferId` once and hands it to its rows and its
 * details pane: `trackedJob` walks the pursuit record to find the job a
 * carried cursor names, so a row that asked per row paid R × A entry pairs for
 * one answer (node #1392 review).
 */
export function trackedSubject(
	view: Pick<RequestsView, "state" | "now" | "stationName">,
): Tracked | null {
	const { state } = view;
	const job = trackedJob(state);
	if (job)
		return {
			kind: "job",
			request: job,
			question: arcQuestionOfStep(state, job.offerId),
		};
	const id = state.trackedRequestId;
	const arc = id ? pursuitOf(state, id) : null;
	if (!arc) return null;
	const line = leadLine(arc, view) ?? fixedSentence(PAUSED);
	return {
		kind: "pursuit",
		question: arc.question,
		line: line.text,
		lineHtml: line.html,
	};
}

export function requestCue(view?: RequestsView): string {
	if (!view || view.docked) return "";
	const tracked = trackedSubject(view);
	if (!tracked) return "";
	const label = "<small>TRACKING</small>";
	if (tracked.kind === "pursuit")
		return `<aside class="lc-request-cue" data-live-request-cue data-live-request-cue-pursuit><small>TRACKING</small><strong>${esc(tracked.question)}</strong><span data-live-request-cue-lead>${tracked.lineHtml}</span></aside>`;
	const { request, question } = tracked;
	return `<aside class="lc-request-cue" data-live-request-cue>${label}<strong>${esc(request.terms.title)}</strong>${esc(nextAction(request))}${question ? `<em data-live-request-cue-arc>${esc(question)}</em>` : ""}</aside>`;
}

/**
 * One selectable row: the same control for a job, an offer and a step.
 *
 * `pursuit` is the question this offer would continue, for the Board's one
 * line; the Journal's rows pass nothing, because a step drawn inside its
 * pursuit is already there (node #1392).
 */
const requestRow = (
	view: Pick<RequestsView, "state" | "offers" | "equipment">,
	offer: RequestOffer,
	selectedId: string | null,
	trackedId: string | null,
	pursuit: string | null = null,
): string => {
	const { state } = view;
	const r = state.byId[offer.id];
	// **Locked on the row, not only in the details** (#489): a pilot
	// scanning the list learns the requirement without opening it.
	const missing = r ? [] : missingEquipment(view, offer);
	const equipment = equipmentReadout(offerRequirements(offer), missing);
	const label = r
		? statusLabel(r.status)
		: (equipment.locked ??
			(state.leadsById[offer.id] ? "kept, not accepted" : "not accepted"));
	const tracked = trackedId === offer.id;
	return `<button type="button" class="lc-request-row" data-live-request-action="details" data-live-request-id="${esc(offer.id)}" aria-selected="${selectedId === offer.id}"${missing.length > 0 ? " data-live-request-locked" : ""}><strong>${esc(offer.title)}</strong><small>${esc(label)}${tracked ? " · TRACKED" : ""}</small><small>${offer.rewardCr} Cr · ${esc(operandLine(offer))} · ${settleVerb(offer).toLowerCase()} at ${esc(offer.reportName)}</small>${pursuit ? `<small data-live-request-pursuit>Pursuit: ${esc(pursuit)}</small>` : ""}</button>`;
};

/** The figues of the details pane and its controls, shared by both surfaces. */
const detailsPane = (
	view: RequestsView,
	selected: RequestOffer | null,
	empty: string,
	trackedId: string | null,
): string => {
	const { state } = view;
	if (!selected)
		return `<div class="lc-request-details" data-live-request-details>${empty}</div>`;
	const o = selected;
	const r = state.byId[o.id];
	const atRequester =
		view.docked?.galaxyIndex === o.requester.galaxyIndex &&
		view.docked.carrierKey === o.requester.carrierKey;
	const cargo = deliverableOf(o);
	const required = offerRequirements(o);
	const missing = missingEquipment(view, o);
	const fields: [string, string | { html: string }][] = [
		["Requester", `${o.requesterName} · posted here`],
		[
			`${settleVerb(o)} at`,
			`${o.reportName}, ${o.reportSystemName}${o.distanceLy > 0 ? ` · ${o.distanceLy.toFixed(1)} LY, one jump` : " · this system"}`,
		],
		["Purpose", o.purpose],
		["Action", o.action],
		[
			"Intelligence",
			{
				html: `${esc(o.region)}. ${esc(o.source)} · <span data-live-request-age="${o.observedAt}">${Math.max(0, Math.floor(view.now - o.observedAt))}s old</span>`,
			},
		],
		["Danger", o.danger],
		[
			"Cargo",
			!cargo
				? "None"
				: cargo.entrusted
					? `${cargo.tonnes} t of ${cargo.goodName}. The requester owns it, so you cannot sell it.`
					: `${cargo.tonnes} t of ${cargo.goodName}. You buy it yourself and carry any loss.`,
		],
		["Equipment", equipmentReadout(required, missing).details],
		[
			"Payment",
			`${o.rewardCr} Cr${o.family === "salvage" && (!r || acceptableAgain(r.status)) ? ", estimate; payment pinned at acceptance" : ""}, paid once when you ${settleVerb(o).toLowerCase()} at ${o.reportName}`,
		],
		["Consequence", o.consequence],
		[
			"Terms",
			o.family === "salvage"
				? `Offer open for ${SALVAGE_OFFER_WINDOW_S / 3600} h after the loss. Recovery possible until salvagers take the wreck at ${DERELICT_SALVAGER_S / 3600} h. You can cancel for free.`
				: "No deadline. You can cancel for free.",
		],
	];
	let actions = button("retain", o.id, "Keep for later");
	// **No Accept while a requirement is missing** (#489's ruling): not
	// hidden, and not refused on press — the row says why it is locked.
	if (
		(!r || acceptableAgain(r.status)) &&
		atRequester &&
		(o.family !== "salvage" ||
			view.offers.some((offer) => offer.id === o.id)) &&
		missing.length === 0
	)
		actions += button("accept", o.id, r ? "Accept again" : "Accept");
	const atReport =
		view.docked?.galaxyIndex === o.reportAt.galaxyIndex &&
		view.docked.carrierKey === o.reportAt.carrierKey;
	if (r && isAcceptedRequest(r)) {
		const tracked = trackedId === o.id;
		actions += button(
			tracked ? "untrack" : "track",
			o.id,
			tracked ? "Stop tracking" : "Track",
		);
		if (r.status === "accepted" && atReport && cargo) {
			// **The control says whose goods it moves** (#446). One label
			// served both families, so a consignment already aboard read as
			// a shopping list — and `esc` was applied to the good's name
			// here and again by `button`, which double-escaped it.
			const deliver = deliverAction(o, aboardFor(view, o));
			actions += button("deliver", o.id, deliver.label, {
				hint: deliver.hint,
				enabled: deliver.enabled,
				surface: "journal",
			});
		}
		if (r.status === "ready-to-report" && atReport)
			actions += button("report", o.id, `Report and collect ${o.rewardCr} Cr`);
		actions += button("cancel", o.id, "Cancel (no fee)");
	}
	if (
		r?.status === "cancelled" &&
		cargo?.entrusted &&
		atRequester &&
		Object.values(state.entrustedByLotId).some((lot) => lot.offerId === o.id)
	)
		actions += button(
			"return-entrusted",
			o.id,
			`Return ${cargo.tonnes} t of ${esc(cargo.goodName)}`,
		);
	return `<div class="lc-request-details" data-live-request-details><h3>${esc(o.title)}</h3><p>${r ? esc(nextAction(r)) : "Read the terms before you accept."}</p><dl>${fields.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${typeof v === "string" ? esc(v) : v.html}</dd>`).join("")}</dl><div class="lc-request-actions">${actions}</div>${r?.status === "ready-to-report" && !atReport ? `<p>Dock at ${esc(o.reportName)} to report. You can only be paid there.</p>` : ""}</div>`;
};

const shell = (intro: string, list: string, details: string): string =>
	`<p class="lc-request-intro">${intro}</p><div class="lc-request-layout"><div class="lc-request-list">${list}</div>${details}</div>`; // glossary-ignore: Intro

/**
 * The station console's Board (node #1392): what this station posts.
 *
 * No accepted job and no pursuit is here — a job the pilot took on lives in the
 * Journal, and a pursuit is a thread in it. An offer that is a step of one of
 * the pilot's open pursuits says so on its row, so a pilot reading the board
 * can tell which posted job carries a question further.
 */
const pursuitLabels = (
	view: Pick<RequestsView, "state" | "arcOffers">,
): Map<string, string> => {
	const labels = new Map(Object.entries(view.arcOffers ?? {}));
	for (const arc of Object.values(view.state.arcsById)) {
		if (!isLiveArc(arc)) continue;
		switch (arc.current.kind) {
			case "step":
				labels.set(arc.current.offerId, arc.question);
		}
	}
	return labels;
};

export function boardBody(view?: RequestsView): string {
	if (!view)
		return `<div class="lc-requests"><p>No request board loaded.</p></div>`;
	const offers = boardOffers(view);
	const selected = offers.find((o) => o.id === view.selectedId) ?? null;
	const labels = pursuitLabels(view);
	const trackedId = trackedOfferId(view.state);
	const rows = offers
		.map((o) =>
			requestRow(view, o, selected?.id ?? null, trackedId, labels.get(o.id)),
		)
		.join("");
	const section = `<section class="lc-request-section" data-live-request-section="posted"><h4>Posted here</h4>${rows || `<p class="lc-request-empty" data-live-request-empty="posted">No jobs posted here.</p>`}</section>`;
	const message = `<p class="lc-request-message" role="status">${esc(view.message)}</p>`;
	const details = detailsPane(
		view,
		selected,
		"<h3>Job</h3><p>Select a job to read its terms. Reading it or keeping it for later does not commit you.</p>",
		trackedId,
	);
	// Stryker disable next-line ArrayDeclaration: a placeholder entry has no report, so it draws nothing
	const notice = (view.shipments ?? [])
		.flatMap(({ report }) =>
			report
				? [
						`<p class="lc-request-owed" data-live-shipment-report><strong>Overdue shipment.</strong> ${esc(report)}</p>`,
					]
				: [],
		)
		.join("");
	return `<div class="lc-requests" data-live-requests data-live-board>${message}${notice}${noticeBlock(view.notices, view.now)}${handoffBlock(view.handoffs)}${shell(`${offers.length} posted · jobs this station offers`, section, details)}</div>`;
}

/** What the Board or the Journal reads with every age at zero, so a ticking age is not a change. A station's name is left out because it follows from the lead that names it, and finding it can generate a galaxy. */
export const requestsPageKey = (
	page: "Board" | "Journal",
	view?: RequestsView,
): string => {
	const still = view && { ...view, now: 0, stationName: undefined };
	return page === "Board" ? boardBody(still) : journalBody(still);
};

const trailLine = (thread: ArcThread): string =>
	thread.trail.length > 0
		? `<span class="lc-request-trail" data-live-arc-trail>Done: ${thread.earlier > 0 ? `${thread.earlier} earlier, ` : ""}${thread.trail.map((title) => `<span data-live-arc-done>${esc(title)}</span>`).join(" → ")}.</span>`
		: "";

const journalStep = (
	view: Pick<RequestsView, "state" | "offers">,
	offerId: string,
): RequestOffer | null =>
	view.state.byId[offerId]?.terms ??
	view.offers.find((o) => o.id === offerId) ??
	null;

const pursuitBlock = (
	view: RequestsView,
	thread: ArcThread,
	selectedId: string | null,
	trackedId: string | null,
	step: RequestOffer | null,
): string => {
	const stage = thread.now
		? `<span data-live-arc-now>${thread.nowHtml}</span>`
		: "";
	const controls = `${thread.reaccept ? button("accept", thread.reaccept, "Reaccept") : ""}${button("drop-arc", thread.id, thread.tip ? "Decline tip" : "Give up pursuit")}`;
	return `<p class="lc-request-arc" data-live-arc="${esc(thread.id)}" data-live-arc-status="${thread.status}"><strong>${esc(thread.question)}</strong> ${trailLine(thread)}${stage}${step ? requestRow(view, step, selectedId, trackedId) : ""}<span class="lc-request-actions">${controls}</span></p>`;
};

const answeredLine = (answer: string): string =>
	answer.startsWith("Answered:") || answer.startsWith("Concluded:")
		? answer
		: `Answered: ${answer}`;

const pastPursuit = (arc: ExtrasPastArc): string =>
	arc.status === "answered"
		? `<p class="lc-request-past-arc" data-live-arc-past="${esc(arc.question)}" data-live-arc-outcome="answered"><strong>${esc(arc.question)}</strong><span data-live-arc-answer>${esc(answeredLine(arc.answer))} · ${arc.stepCount} ${arc.stepCount === 1 ? "step" : "steps"}</span></p>`
		: `<p class="lc-request-past-arc" data-live-arc-past="${esc(arc.question)}" data-live-arc-outcome="dropped"><strong>${esc(arc.question)}</strong><span data-live-arc-given-up>Given up · ${arc.stepCount} ${arc.stepCount === 1 ? "step" : "steps"}</span></p>`;

const shipmentBlock = (leads: readonly ShipmentLead[], now: number): string =>
	leads.length
		? `<section class="lc-request-section" data-live-request-section="reports"><h4>Reports</h4>${leads.map((lead) => shipmentEntry(lead, now)).join("")}</section>`
		: "";

const shipmentEntry = (lead: ShipmentLead, now: number): string =>
	`<p class="lc-request-arc" data-live-shipment-lead><strong>${esc(lead.title)}</strong><span class="lc-request-trail">${esc(lead.detail)}</span><span class="lc-request-trail" data-live-shipment-region>${esc(lead.region)}</span>${(lead.actions ?? []).map((a) => `<button class="lc-station-action" type="button" data-live-request-action="shipment-${a.career}" data-live-request-id="${esc(lead.incidentId!)}" ${a.enabled ? "" : "disabled"}>${esc(a.label)}</button>${a.reason ? `<small class="lc-request-trail">${esc(a.reason)}</small>` : ""}${a.text ? `<span class="lc-request-trail" data-live-shipment-result="${a.career}">${esc(a.text)}</span>` : ""}`).join("")}${lead.sources.map((s) => `<small class="lc-request-trail" data-live-shipment-source>${esc(s.source)} · <span data-live-request-age="${s.atS}">${Math.max(0, Math.floor(now - s.atS))}s old</span></small>`).join("")}</p>`;

const noticeBlock = (notices: readonly Notice[] = [], now: number): string =>
	notices
		.map(
			(n) =>
				`<p class="lc-request-owed" data-live-station-report><strong>${esc(n.source)}.</strong> ${esc(n.text)} <small class="lc-request-trail"><span data-live-request-age="${n.atS}">${Math.max(0, Math.floor(now - n.atS))}s old</span></small></p>`,
		)
		.join("");

const pastShipments = (handoffs?: readonly ShownHandoff[]): string =>
	handoffs
		?.filter((h) => h.closedAtS !== undefined)
		.sort((a, b) => a.closedAtS! - b.closedAtS!)
		.map(
			(h) =>
				`<p class="lc-request-past-arc" data-live-shipment-past="${esc(h.incidentId)}">${esc(h.lines[0])}</p>`,
		)
		.join("") ?? "";

const handoffBlock = (handoffs: readonly ShownHandoff[] = []): string =>
	handoffs
		.filter((h) => h.closedAtS === undefined)
		.map(
			(h) =>
				`<p class="lc-request-arc" data-live-shipment-handoff="${esc(h.incidentId)}"><strong>${esc(h.title ?? "Recovered from the lost freighter.")}</strong>${h.lines.map((line) => `<span class="lc-request-trail" data-live-shipment-outcome>${esc(line)}</span>`).join("")}${h.actions.map((a) => `<button class="lc-station-action" type="button" data-live-request-action="handoff-${a.item}" data-live-request-id="${esc(a.incidentId)}">${esc(a.label)}</button>`).join("")}</p>`,
		)
		.join("");

/**
 * The cockpit's Journal (node #1392): everything the pilot has taken on.
 *
 * Pursuits come first, as their own thread apart from the one-off jobs, then
 * the work under way, then the kept leads, then the past. A job a pursuit binds
 * is drawn inside that pursuit and never again as a job.
 */
export function journalBody(view?: RequestsView): string {
	if (!view)
		return `<div class="lc-requests"><p>No request journal loaded.</p></div>`;
	const sections = journalSections(view);
	const selectedId = view.selectedId;
	const trackedId = trackedOfferId(view.state);
	const steps = new Map<string, RequestOffer>();
	for (const thread of sections.pursuits) {
		if (!thread.step) continue;
		const step = journalStep(view, thread.step);
		if (step) steps.set(thread.step, step);
	}
	const drawn = new Map<string, RequestOffer>(
		[
			...sections.inProgress,
			...sections.kept,
			...sections.pastJobs,
			...steps.values(),
		].map((o) => [o.id, o]),
	);
	const selected = selectedId ? (drawn.get(selectedId) ?? null) : null;
	const reports =
		shipmentBlock(view.shipments ?? [], view.now) + handoffBlock(view.handoffs);
	const pastIncidents = pastShipments(view.handoffs);
	const empty =
		!reports &&
		!pastIncidents &&
		sections.pursuits.length === 0 &&
		sections.inProgress.length === 0 &&
		sections.kept.length === 0 &&
		sections.pastPursuits.length === 0 &&
		sections.pastJobs.length === 0;
	const rowSection = (key: string, heading: string, items: RequestOffer[]) =>
		`<section class="lc-request-section" data-live-request-section="${key}"><h4>${esc(heading)}</h4>${items.map((o) => requestRow(view, o, selectedId, trackedId)).join("")}</section>`;
	const pursuits = `<section class="lc-request-section" data-live-request-section="pursuits"><h4>Pursuits <span class="lc-request-pursuit-count" data-live-pursuits>${sections.pursuits.length}/${MAX_OPEN_ARCS}</span></h4>${sections.pursuits.length > 0 ? sections.pursuits.map((t) => pursuitBlock(view, t, selectedId, trackedId, t.step ? (steps.get(t.step) ?? null) : null)).join("") : `<p class="lc-request-empty" data-live-request-empty="pursuits">No pursuits. A pursuit begins at a job's report.</p>`}</section>`;
	// What a cancelled job still has aboard, and where the Journal draws it: a
	// live pursuit binds it, so the notice names that pursuit rather than Past.
	const bound = pursuitBoundOfferIds(view.state);
	const owed = outstandingReturns(view.state)
		.map(
			({ offer, goodName, aboardT }) =>
				`<p class="lc-request-owed" data-live-request-owed="${esc(offer.id)}">You still carry ${aboardT} t of ${esc(goodName)} for a cancelled job. Return it at ${esc(offer.requesterName)}. The job is ${bound.has(offer.id) ? "in its pursuit above" : "under Past"}.</p>`,
		)
		.join("");
	const past =
		sections.pastPursuits.map(pastPursuit).join("") +
		sections.pastJobs
			.map((o) => requestRow(view, o, selectedId, trackedId))
			.join("") +
		pastIncidents;
	const inProgressRows =
		sections.inProgress.length > 0
			? sections.inProgress
					.map((o) => requestRow(view, o, selectedId, trackedId))
					.join("")
			: `<p class="lc-request-empty" data-live-request-empty="ongoing">No jobs in progress. Jobs are posted on a station's board.</p>`;
	const keptSection =
		sections.kept.length > 0
			? rowSection("kept", "Kept for later", sections.kept)
			: "";
	const list = empty
		? `<p class="lc-request-empty" data-live-request-empty="journal">Nothing taken on. Jobs are posted on a station's board; a pursuit begins at a job's report.</p>`
		: `${reports}${pursuits}<section class="lc-request-section" data-live-request-section="ongoing"><h4>In progress</h4>${owed}${inProgressRows}</section>${keptSection}<section class="lc-request-section" data-live-request-section="past"><h4>Past</h4>${past || `<p class="lc-request-empty" data-live-request-empty="past">No finished work yet. A job you report or cancel moves here, with how it ended.</p>`}</section>`;
	const count = Object.values(view.state.byId).filter(isAcceptedRequest).length;
	const details = detailsPane(
		view,
		selected,
		"<h3>Journal</h3><p>Select a row to read its terms. Reading it or keeping it for later does not commit you.</p><p>You can take several jobs at once. Track one to see its next step while you fly.</p>",
		trackedId,
	);
	return `<div class="lc-requests" data-live-requests data-live-journal><p class="lc-request-message" role="status">${esc(view.message)}</p>${shell(`${count} accepted · your pursuits and the jobs you have taken on`, list, details)}</div>`;
}
