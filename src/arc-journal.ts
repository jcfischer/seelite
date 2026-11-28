import type { Arc } from "./arcs";
import { carrierKey, isCarrierKey } from "./carrier-key";
import type {
	AcceptedRequest,
	RequestsState,
	RequestStation,
} from "./requests";

export const MAX_OPEN_ARCS = 3;

export type ArcCurrent =
	| {
			kind: "lead";
			requester: RequestStation;
			source: string;
			observedAt: number;
	  }
	| { kind: "step"; offerId: string };

export type JournalArc =
	| (Pick<Arc, "question" | "answerPayoutCr"> & {
			status: "open" | "dormant";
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
	| ({ kind: "open"; id: string; current: ArcCurrent } & Pick<
			Arc,
			"question" | "answerPayoutCr"
	  >)
	| { kind: "advance"; id: string; current: ArcCurrent }
	| { kind: "answer"; id: string; answer: string }
	| { kind: "drop"; id: string };

export interface ArcResult {
	state: RequestsState;
	ok: boolean;
	message: string;
	rewardCr: number;
}

const isLive = (
	arc: JournalArc,
): arc is Extract<JournalArc, { current: ArcCurrent }> =>
	arc.status === "open" || arc.status === "dormant";

const dormantStep = (request: AcceptedRequest): boolean =>
	request.status === "cancelled" || request.status === "failed";

export function syncArcRequests(state: RequestsState): RequestsState {
	let changed = false;
	const entries = Object.entries(state.arcsById).map(
		([id, arc]): [string, JournalArc] => {
			if (!isLive(arc) || arc.current.kind !== "step") return [id, arc];
			const request = state.byId[arc.current.offerId];
			if (!request) return [id, arc];
			const status = dormantStep(request) ? "dormant" : "open";
			if (status === arc.status) return [id, arc];
			changed = true;
			return [id, { ...arc, status }];
		},
	);
	return changed ? { ...state, arcsById: Object.fromEntries(entries) } : state;
}

export function arcAction(state: RequestsState, action: ArcAction): ArcResult {
	const refuse = (message: string): ArcResult => ({
		state,
		ok: false,
		message,
		rewardCr: 0,
	});
	const old = Object.hasOwn(state.arcsById, action.id)
		? state.arcsById[action.id]
		: undefined;
	let arc: JournalArc;
	let rewardCr = 0;
	if (action.kind === "open") {
		if (old) return refuse("This arc is already in your journal.");
		if (Object.values(state.arcsById).filter(isLive).length >= MAX_OPEN_ARCS)
			return refuse(
				`Your journal already has ${MAX_OPEN_ARCS} unresolved arcs. Answer or drop one first.`,
			);
		arc = {
			status: "open",
			question: action.question,
			answerPayoutCr: action.answerPayoutCr,
			finishedStepOfferIds: [],
			current: structuredClone(action.current),
		};
	} else {
		if (!old || !isLive(old)) return refuse("Select an unresolved arc first.");
		const finished = [...old.finishedStepOfferIds];
		if (old.current.kind === "step") {
			const request = state.byId[old.current.offerId];
			if (request?.status === "completed") finished.push(old.current.offerId);
			else if (action.kind !== "drop")
				return refuse("Report the current step before continuing this arc.");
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
				return refuse("An open arc needs an answer.");
			arc = {
				status: "answered",
				question: old.question,
				answer: action.answer,
				stepCount: finished.length,
			};
			rewardCr = old.answerPayoutCr;
		} else {
			arc = {
				status: "dropped",
				question: old.question,
				answer: "dropped",
				stepCount: finished.length,
			};
		}
	}
	const candidate = syncArcRequests({
		...state,
		arcsById: { ...state.arcsById, [action.id]: arc },
	});
	try {
		parseArcJournal(candidate.arcsById, candidate.byId, Infinity);
	} catch (error) {
		return refuse(
			error instanceof Error ? error.message : "Invalid arc transition.",
		);
	}
	return {
		state: candidate,
		ok: true,
		message: `Arc ${action.kind === "drop" ? "dropped" : action.kind}.`,
		rewardCr,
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
const text = (raw: unknown): raw is string =>
	typeof raw === "string" && raw.trim().length > 0;
const keys = (raw: Record<string, unknown>, expected: readonly string[]) => {
	if (
		Object.keys(raw).length !== expected.length ||
		expected.some((key) => !Object.hasOwn(raw, key))
	)
		bad("unexpected or missing arc fields");
};
const station = (raw: unknown): RequestStation => {
	const ref = object(raw);
	keys(ref, ["galaxyIndex", "carrierKey"]);
	if (
		typeof ref.galaxyIndex !== "number" ||
		!Number.isInteger(ref.galaxyIndex) ||
		ref.galaxyIndex < 0 ||
		ref.galaxyIndex >= 8 ||
		typeof ref.carrierKey !== "string" ||
		!isCarrierKey(ref.carrierKey)
	)
		return bad("malformed lead station reference");
	const separator = ref.carrierKey.indexOf(":");
	const index = Number(ref.carrierKey.slice(0, separator));
	const localId = ref.carrierKey.slice(separator + 1);
	if (
		!Number.isInteger(index) ||
		index < 0 ||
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
	keys(current, ["kind", "requester", "source", "observedAt"]);
	if (
		!text(current.source) ||
		typeof current.observedAt !== "number" ||
		!Number.isFinite(current.observedAt) ||
		current.observedAt < 0 ||
		current.observedAt > now
	)
		return bad(
			"lead needs a source and an observation time within the game clock",
		);
	return {
		kind: "lead",
		requester: station(current.requester),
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
			if (
				!text(arc.answer) ||
				typeof arc.stepCount !== "number" ||
				!Number.isSafeInteger(arc.stepCount) ||
				arc.stepCount < 0
			)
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
		keys(arc, [
			"status",
			"question",
			"answerPayoutCr",
			"finishedStepOfferIds",
			"current",
		]);
		if (++unresolved > MAX_OPEN_ARCS)
			bad(`more than ${MAX_OPEN_ARCS} unresolved arcs`);
		if (!Object.hasOwn(byId, id) || byId[id].status !== "completed")
			bad("arc id must name its reported opening job");
		if (
			typeof arc.answerPayoutCr !== "number" ||
			!Number.isFinite(arc.answerPayoutCr) ||
			arc.answerPayoutCr < 0
		)
			bad("answer bonus must be finite and nonnegative");
		if (!Array.isArray(arc.finishedStepOfferIds))
			bad("finished step ids must be a list");
		const finished: string[] = [];
		for (const offerId of arc.finishedStepOfferIds) {
			if (
				!text(offerId) ||
				!Object.hasOwn(byId, offerId) ||
				byId[offerId].status !== "completed" ||
				finished.includes(offerId)
			)
				bad("finished step must name a distinct completed request in byId");
			finished.push(offerId);
		}
		const current = currentOf(arc.current, byId, now);
		if (current.kind === "step") {
			if (finished.includes(current.offerId))
				bad("current step is already finished");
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
				finishedStepOfferIds: finished,
				current,
			},
		]);
	}
	return Object.fromEntries(entries);
}
