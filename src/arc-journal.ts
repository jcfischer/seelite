import type { Arc, QuestionKind } from "./arcs";
import { carrierKey, isCarrierKey } from "./carrier-key";
import { DERELICT_SALVAGER_S } from "./derelict-slots";
import { isAcceptedRequest } from "./request-status";
import type {
	AcceptedRequest,
	RequestsState,
	RequestStation,
} from "./requests";

export const MAX_OPEN_ARCS = 3;

/** The id prefix of a follow-up, a pursuit that no reported job opened. */
export const FOLLOW_UP_PREFIX = "followup:";

/** What a follow-up's source told the pilot: a shortage of named goods, or a
 *  delivery from the buyer who is still vouching for them. */
export type FollowUp =
	| { family: "procurement"; goodName: string }
	| { family: "courier"; buyer: string };

/** Whether an untaken follow-up tip is older than one salvage interval. */
export const followUpStale = (observedAt: number, now: number): boolean =>
	now - observedAt >= DERELICT_SALVAGER_S;

export type ArcCurrent =
	| {
			kind: "lead";
			requester: RequestStation;
			requesterName?: string;
			source: string;
			observedAt: number;
	  }
	| { kind: "step"; offerId: string };

export type JournalArc =
	| (Pick<Arc, "question" | "answerPayoutCr"> & {
			status: "open" | "dormant";
			kind?: QuestionKind;
			followUp?: FollowUp;
			finishedStepOfferIds: string[];
			current: ArcCurrent;
	  })
	| { status: "answered"; question: string; answer: string; stepCount: number }
	| {
			status: "dropped";
			question: string;
			answer: "dropped";
			stepCount: number;
	  };

export type ArcAction =
	| ({
			kind: "open";
			id: string;
			current: ArcCurrent;
			questionKind?: QuestionKind;
			followUp?: FollowUp;
	  } & Pick<Arc, "question" | "answerPayoutCr">)
	| { kind: "advance"; id: string; current: ArcCurrent }
	| { kind: "answer"; id: string; answer: string }
	| { kind: "drop"; id: string }
	| { kind: "withdraw"; id: string };

const ARC_MESSAGES: Readonly<Record<ArcAction["kind"], string>> = {
	open: "Pursuit opened.",
	advance: "Pursuit advanced.",
	answer: "Pursuit answered.",
	drop: "Pursuit given up.",
	withdraw: "Tip withdrawn.",
};

export interface ArcResult {
	state: RequestsState;
	ok: boolean;
	message: string;
	payoutCr: number;
}

const isLive = (
	arc: JournalArc,
): arc is Extract<JournalArc, { current: ArcCurrent }> =>
	arc.status === "open" || arc.status === "dormant";

const dormantStep = (request: AcceptedRequest): boolean =>
	request.status === "cancelled" || request.status === "failed";

const resynced = (state: RequestsState, arc: JournalArc): JournalArc | null => {
	if (!isLive(arc) || arc.current.kind !== "step") return null;
	const request = state.byId[arc.current.offerId];
	if (!request) return null;
	const status = dormantStep(request) ? "dormant" : "open";
	return status === arc.status ? null : { ...arc, status };
};

/**
 * The live pursuit that names this offer: its opening job, its current step or
 * one it has finished (node #1392).
 *
 * The one reading of "the pursuit a job belongs to", so the save's validation,
 * the tracking cursor and the Journal's cue cannot disagree about a journal.
 */
export function liveArcNaming(
	arcsById: RequestsState["arcsById"],
	offerId: string,
): Extract<JournalArc, { current: ArcCurrent }> | null {
	for (const [id, arc] of Object.entries(arcsById)) {
		if (!isLive(arc)) continue;
		if (id === offerId) return arc;
		switch (arc.current.kind) {
			case "step":
				if (arc.current.offerId === offerId) return arc;
		}
		if (arc.finishedStepOfferIds.includes(offerId)) return arc;
	}
	return null;
}

/**
 * Whether a live pursuit names this offer; see `liveArcNaming`.
 *
 * Read with the tracking cursor, it is also why a pursuit that answers or is
 * given up must settle one (node #1392 review): the cursor then names a
 * completed step that no live pursuit carries, which `parseRequests` refuses.
 */
export const liveArcNames = (
	arcsById: RequestsState["arcsById"],
	offerId: string,
): boolean => liveArcNaming(arcsById, offerId) !== null;

const withTrackingKept = (state: RequestsState): RequestsState => {
	const id = state.trackedRequestId;
	const kept =
		id &&
		((state.byId[id] && isAcceptedRequest(state.byId[id])) ||
			liveArcNames(state.arcsById, id));
	return { ...state, trackedRequestId: kept ? id : null };
};

export function syncArcRequests(state: RequestsState): RequestsState {
	let arcsById: RequestsState["arcsById"] | null = null;
	for (const id of Object.keys(state.arcsById)) {
		const next = resynced(state, state.arcsById[id]);
		if (!next) continue;
		arcsById ??= { ...state.arcsById };
		arcsById[id] = next;
	}
	return arcsById ? { ...state, arcsById } : state;
}

export function arcAction(state: RequestsState, action: ArcAction): ArcResult {
	const refuse = (message: string): ArcResult => ({
		state,
		ok: false,
		message,
		payoutCr: 0,
	});
	const old = Object.hasOwn(state.arcsById, action.id)
		? state.arcsById[action.id]
		: undefined;
	if (action.kind === "withdraw") {
		if (!old || !isLive(old) || old.current.kind !== "lead" || !old.followUp)
			return refuse("Only an untaken tip can be withdrawn.");
		const arcsById = { ...state.arcsById };
		delete arcsById[action.id];
		return {
			state: { ...state, arcsById },
			ok: true,
			message: ARC_MESSAGES.withdraw,
			payoutCr: 0,
		};
	}
	let arc: JournalArc;
	let payoutCr = 0;
	if (action.kind === "open") {
		if (old) return refuse("You are already walking this pursuit.");
		if (Object.values(state.arcsById).filter(isLive).length >= MAX_OPEN_ARCS)
			return refuse(
				`You already have ${MAX_OPEN_ARCS} pursuits. Answer or give one up first.`,
			);
		arc = {
			status: "open",
			question: action.question,
			answerPayoutCr: action.answerPayoutCr,
			...(action.questionKind ? { kind: action.questionKind } : {}),
			...(action.followUp ? { followUp: { ...action.followUp } } : {}),
			finishedStepOfferIds: [],
			current: structuredClone(action.current),
		};
	} else {
		if (!old || !isLive(old)) return refuse("Select an open pursuit first.");
		const finished = [...old.finishedStepOfferIds];
		if (old.current.kind === "step") {
			const request = state.byId[old.current.offerId];
			if (request?.status === "completed") finished.push(old.current.offerId);
			else if (action.kind !== "drop")
				return refuse(
					"Report the current step before continuing this pursuit.",
				);
		}
		if (action.kind === "advance") {
			arc = {
				...old,
				status: "open",
				finishedStepOfferIds: finished,
				current: structuredClone(action.current),
			};
		} else if (action.kind === "answer") {
			if (old.status !== "open" || !action.answer.trim())
				return refuse("An open pursuit needs an answer.");
			arc = {
				status: "answered",
				question: old.question,
				answer: action.answer,
				stepCount: finished.length,
			};
			payoutCr = old.answerPayoutCr;
		} else if (action.kind === "drop") {
			arc = {
				status: "dropped",
				question: old.question,
				answer: "dropped",
				stepCount: finished.length,
			};
		} else {
			const exhaustive: never = action;
			throw new Error(`Unknown arc action: ${exhaustive}`);
		}
	}
	const candidate = syncArcRequests({
		...state,
		arcsById: { ...state.arcsById, [action.id]: arc },
	});
	try {
		parseArcJournal(candidate.arcsById, candidate.byId, Infinity);
	} catch (error) {
		return refuse((error as Error).message);
	}
	return {
		state: withTrackingKept(candidate),
		ok: true,
		message: ARC_MESSAGES[action.kind],
		payoutCr,
	};
}

function bad(reason: string): never {
	throw new Error(`save: invalid arc journal: ${reason}`);
}
const object = (raw: unknown): Record<string, unknown> => {
	if (!raw || typeof raw !== "object" || Array.isArray(raw))
		return bad("expected an arc record or map");
	return raw as Record<string, unknown>;
};
const count = (raw: unknown): raw is number =>
	Number.isSafeInteger(raw) && (raw as number) >= 0;
const amount = (raw: unknown): raw is number =>
	Number.isFinite(raw) && (raw as number) >= 0;
const text = (raw: unknown): raw is string =>
	typeof raw === "string" && raw.trim().length > 0;
const keys = (
	raw: Record<string, unknown>,
	expected: readonly string[],
	optional: readonly string[] = expected,
) => {
	if (
		Object.keys(raw).some(
			(key) => !expected.includes(key) && !optional.includes(key),
		) ||
		expected.some((key) => !Object.hasOwn(raw, key))
	)
		bad("unexpected or missing arc fields");
};
const followUpOf = (id: string, raw: unknown): FollowUp => {
	const tip = object(raw);
	if (!id.startsWith(FOLLOW_UP_PREFIX)) bad("unknown follow-up");
	if (tip.family === "procurement") {
		keys(tip, ["family", "goodName"]);
		if (!text(tip.goodName)) bad("unknown follow-up");
		return { family: tip.family, goodName: tip.goodName };
	}
	if (tip.family !== "courier") bad("unknown follow-up");
	keys(tip, ["family", "buyer"]);
	if (!text(tip.buyer)) bad("unknown follow-up");
	return { family: tip.family, buyer: tip.buyer };
};
const station = (raw: unknown): RequestStation => {
	const ref = object(raw);
	keys(ref, ["galaxyIndex", "carrierKey"]);
	if (
		!count(ref.galaxyIndex) ||
		ref.galaxyIndex >= 8 ||
		typeof ref.carrierKey !== "string" ||
		!isCarrierKey(ref.carrierKey)
	)
		return bad("malformed lead station reference");
	const separator = ref.carrierKey.indexOf(":");
	const index = Number(ref.carrierKey.slice(0, separator));
	const localId = ref.carrierKey.slice(separator + 1);
	if (
		index >= 256 ||
		!localId.startsWith("station-") ||
		carrierKey(index, localId) !== ref.carrierKey
	)
		return bad("malformed lead station reference");
	return {
		galaxyIndex: ref.galaxyIndex,
		carrierKey: carrierKey(index, localId),
	};
};
const currentOf = (
	raw: unknown,
	byId: RequestsState["byId"],
	now: number,
): ArcCurrent => {
	const current = object(raw);
	if (current.kind === "step") {
		keys(current, ["kind", "offerId"]);
		if (!text(current.offerId) || !Object.hasOwn(byId, current.offerId))
			return bad("current step is not in byId");
		return { kind: "step", offerId: current.offerId };
	}
	if (current.kind !== "lead") return bad("unknown current arc pointer kind");
	keys(
		current,
		["kind", "requester", "source", "observedAt"],
		["requesterName"],
	);
	if (current.requesterName !== undefined && !text(current.requesterName))
		return bad("lead destination name must be text");
	if (
		!text(current.source) ||
		!amount(current.observedAt) ||
		current.observedAt > now
	)
		return bad(
			"lead needs a source and an observation time within the game clock",
		);
	return {
		kind: "lead",
		requester: station(current.requester),
		...(current.requesterName === undefined
			? {}
			: { requesterName: current.requesterName }),
		source: current.source,
		observedAt: current.observedAt,
	};
};

export function parseArcJournal(
	raw: unknown,
	byId: RequestsState["byId"],
	now: number,
): RequestsState["arcsById"] {
	const entries: [string, JournalArc][] = [];
	let unresolved = 0;
	for (const [id, value] of Object.entries(object(raw))) {
		const arc = object(value);
		if (!text(id) || !text(arc.question)) bad("arc needs an id and question");
		if (arc.status === "answered" || arc.status === "dropped") {
			keys(arc, ["status", "question", "answer", "stepCount"]);
			if (!text(arc.answer) || !count(arc.stepCount))
				bad("receipt needs an answer and a whole step count");
			if (arc.status === "dropped" && arc.answer !== "dropped")
				bad("dropped receipt must say dropped");
			if (arc.status === "dropped")
				entries.push([
					id,
					{
						status: "dropped",
						question: arc.question,
						answer: "dropped",
						stepCount: arc.stepCount,
					},
				]);
			else
				entries.push([
					id,
					{
						status: "answered",
						question: arc.question,
						answer: arc.answer,
						stepCount: arc.stepCount,
					},
				]);
			continue;
		}
		if (arc.status !== "open" && arc.status !== "dormant")
			bad(`unknown arc status ${String(arc.status)}`);
		keys(
			arc,
			[
				"status",
				"question",
				"answerPayoutCr",
				"finishedStepOfferIds",
				"current",
			],
			["kind", "followUp"],
		);
		const followUp =
			arc.followUp === undefined ? undefined : followUpOf(id, arc.followUp);
		if (
			arc.kind !== undefined &&
			arc.kind !== "raiders-on-route" &&
			arc.kind !== "unexplained-shortage"
		)
			bad("unknown arc question kind");
		if (++unresolved > MAX_OPEN_ARCS)
			bad(`more than ${MAX_OPEN_ARCS} unresolved arcs`);
		if (
			arc.followUp === undefined &&
			(!Object.hasOwn(byId, id) || byId[id].status !== "completed")
		)
			bad("arc id must name its reported opening job");
		if (!amount(arc.answerPayoutCr))
			bad("answer bonus must be finite and nonnegative");
		if (!Array.isArray(arc.finishedStepOfferIds))
			bad("finished step ids must be a list");
		const finished: string[] = [];
		const seen = new Set<string>();
		for (const offerId of arc.finishedStepOfferIds) {
			if (
				!text(offerId) ||
				!Object.hasOwn(byId, offerId) ||
				byId[offerId].status !== "completed" ||
				seen.has(offerId)
			)
				bad("finished step must name a distinct completed request in byId");
			seen.add(offerId);
			finished.push(offerId);
		}
		const current = currentOf(arc.current, byId, now);
		if (current.kind === "step") {
			if (seen.has(current.offerId)) bad("current step is already finished");
			if ((arc.status === "dormant") !== dormantStep(byId[current.offerId]))
				bad("arc status disagrees with its current step");
		} else if (arc.status === "dormant")
			bad("dormant arc needs a cancelled step");
		entries.push([
			id,
			{
				status: arc.status,
				question: arc.question,
				answerPayoutCr: arc.answerPayoutCr,
				...(arc.kind === undefined ? {} : { kind: arc.kind }),
				...(followUp ? { followUp } : {}),
				finishedStepOfferIds: finished,
				current,
			},
		]);
	}
	return Object.fromEntries(entries);
}
