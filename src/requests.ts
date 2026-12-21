import { shipmentHeldTonnes } from "./missing-shipment-hold";
import type { WorldState } from "./world-state";
import { type ArcPlay, arcAfterReport } from "./arc-play";
import { isAcceptedRequest, isRunning } from "./request-status";
import {
	arcAction,
	type JournalArc,
	liveArcNames,
	parseArcJournal,
	syncArcRequests,
} from "./arc-journal";
import { type CarrierKey, isCarrierKey } from "./carrier-key";
import type { JobFamily, JobMark, JobOffer, JobOperand, JobPost } from "./jobs";
import {
	FAMILY_OPERAND_KIND,
	SALVAGE_OFFER_WINDOW_S,
	cargoOf,
	deliverableOf,
	matchesSalvageItem,
	entrustedItemOf,
	jobMark,
	missingRequirements,
	postOf,
} from "./jobs";
import type { Standing } from "./legal";
import { COMMODITIES } from "./market";
import {
	DERELICT_FITTINGS,
	DERELICT_MAX_CONTAINERS,
	derelictOrdinalOf,
} from "./derelict-slots";
import { localCarrierIdOfKey, systemIndexOfKey } from "./carrier-key";

export interface RequestStation {
	galaxyIndex: number;
	carrierKey: CarrierKey;
}

/** A bound offer as the journal carries it. */
export type RequestOffer = JobOffer;

export type RequestStatus =
	| "accepted"
	| "ready-to-report"
	| "completed"
	| "cancelled"
	| "failed";

/**
 * The authored objectives of a job, **read off the offer rather than derived**.
 *
 * Both shipped families have one: carry the goods to the report station. The
 * request contract's stage machinery is kept whole rather than collapsed,
 * because the relay's `search → identify → disable` is the same list with
 * three entries and joins it without a second mechanism — and when it does,
 * an older save's evidence must still be checked against the list it was
 * earned under, not against whatever the family means today.
 */
export const stagesFor = (offer: RequestOffer): readonly string[] =>
	offer.stages;

export interface RequestEvidence {
	stageId: string;
	occurredAt: number;
	source: EvidenceSource;
}

/** What established a stage: `delivery` for a cargo family, `kill` for a
 *  Bounty (#508). The retired fixtures wrote `ui-fixture` and no longer load;
 *  which source a family takes is `EVIDENCE_SOURCE`'s. */
export type EvidenceSource = "delivery" | "kill";

/**
 * The one source each family's evidence may come from, as a total record.
 *
 * Read by the validator, so a journal pairing a courier with a kill — a record
 * no action writes — is refused rather than admitted by a list of sources that
 * knows nothing of families.
 */
export const EVIDENCE_SOURCE: Readonly<Record<JobFamily, EvidenceSource>> = {
	courier: "delivery",
	procurement: "delivery",
	bounty: "kill",
	salvage: "delivery",
};

export interface AcceptedRequest {
	offerId: string;
	terms: RequestOffer;
	acceptedAt: number;
	lastAcceptedAt: number;
	acceptanceOrdinal: number;
	status: RequestStatus;
	stageId: string;
	evidence: RequestEvidence[];
	settledAt: number | null;
	outcomeReason: string | null;
}

/**
 * A request-owned cargo lot (`missions-and-requests.md` §4).
 *
 * It occupies the hold beside ordinary cargo and is excluded from sale; it is
 * never merged into `CommanderState.cargo`, which is why every capacity
 * consumer takes an explicit `entrustedT`. `returnTo` is where the goods go
 * back to if the job is cancelled, and `itemKind` is present only for an
 * entrusted recovered fitting, because an older good lot needs no lift.
 */
export interface EntrustedLot {
	lotId: string;
	offerId: string;
	returnTo: RequestStation;
	goodName: string;
	itemKind?: "fitting";
	aboardT: number;
	issuedOrdinal: number;
}

/** The live request runtime: what a pilot accepts, flies, delivers and reports
 *  (`missions-and-requests.md` §3–§4, `ordinary-requests.md` §4, node #411). A
 *  journal is arithmetic and text, with no renderer in it. */
export interface RequestsState {
	arcsById: Record<string, JournalArc>;
	byId: Record<string, AcceptedRequest>;
	leadsById: Record<string, RequestOffer>;
	entrustedByLotId: Record<string, EntrustedLot>;
	trackedRequestId: string | null;
}

export const emptyRequests = (): RequestsState => ({
	arcsById: {},
	byId: {},
	leadsById: {},
	entrustedByLotId: {},
	trackedRequestId: null,
});

/**
 * Entrusted tonnes aboard — what the hold boundary has to be told about.
 *
 * One number rather than a second cargo map: the lots are the authority and
 * this is the projection every capacity consumer reads
 * (`station-commerce.ts`'s `entrustedT`).
 */
export const entrustedTonnesAboard = (
	state: RequestsState,
	world?: WorldState,
): number =>
	shipmentHeldTonnes(world) +
	Object.values(state.entrustedByLotId).reduce(
		(sum, lot) => sum + lot.aboardT,
		0,
	);

/**
 * Both readings live in `request-status.ts`, a leaf: classifying a journal
 * state is this module's concern, and the arc record has to ask the same
 * question when it clears an orphaned tracking cursor (node #1392). A second
 * copy of the allow-list would be a second authority on what is running, and
 * importing this module from `arc-journal.ts` would close an import cycle.
 */
export { isAcceptedRequest, isRunning };

/**
 * Whether a job that has ended can be taken again at the station that posted
 * it: a cancelled one (§3), and since #660 D3 a failed one. Every other ended
 * job is settled — paid, or it never was a job — and stays ended.
 *
 * One predicate for the till and the board (`requests-view.ts`), so the Accept
 * the board draws is the accept `requestAction` admits.
 */
export const acceptableAgain = (status: RequestStatus): boolean =>
	status === "cancelled" || status === "failed";

/**
 * The reason a job fails when its goods go with the ship (#660 D3), as the
 * Requests board reads it (`nextAction`). It says what the pilot most needs:
 * that nothing is owed, and that the job is still there to take.
 */
export const LOST_WITH_SHIP_REASON =
	"Lost with your ship. You owe nothing, and you can take this job again where it was posted.";

/**
 * The journal after the hold is lost (#660 D2, D3, D6): every entrusted lot
 * goes with it, and a job still running whose goods those were **fails**,
 * with `LOST_WITH_SHIP_REASON` and no debt. A job that had already ended —
 * cancelled with its goods not yet returned — keeps its status; it only loses
 * the lot it was owed back.
 *
 * Node #734 also fails a running Salvage recovery before its item was scooped,
 * with a distinct reason: an emergency return ended the flight before recovery.
 * A Procurement job is the pilot's own cargo, so losing
 * the hold sets it back rather than failing it; a Bounty carries nothing.
 * `settledAt` stays null (§7: only a completed job has one), and the tracked
 * job is let go when it is one of the failed, because the parser refuses a
 * tracked job that is not running.
 *
 * Pure. Returns the failed job ids beside the state, which is what the wake
 * notice counts. With no lost lots or running Salvage jobs, the state is unchanged.
 */
export function requestsAfterLostHold(state: RequestsState): {
	state: RequestsState;
	failed: string[];
} {
	const lots = Object.values(state.entrustedByLotId);
	const lostIds = new Set(lots.map((lot) => lot.offerId));
	const salvage = Object.values(state.byId).filter(
		(r) => r.terms.family === "salvage" && isRunning(r.status),
	);
	if (lots.length === 0 && salvage.length === 0) return { state, failed: [] };
	const byId = { ...state.byId };
	const failed: string[] = [];
	for (const id of new Set([...lostIds, ...salvage.map((r) => r.offerId)])) {
		const request = byId[id];
		if (!request || !isRunning(request.status)) continue;
		byId[id] = {
			...request,
			status: "failed",
			outcomeReason:
				request.terms.family === "salvage"
					? lostIds.has(id)
						? "Lost with your ship before delivery. Cancelled free; you owe nothing."
						: "Recovery interrupted by your emergency return. Cancelled free; you owe nothing."
					: LOST_WITH_SHIP_REASON,
		};
		failed.push(id);
	}
	const tracked = state.trackedRequestId;
	return {
		state: syncArcRequests({
			...state,
			byId,
			entrustedByLotId: {},
			trackedRequestId:
				tracked !== null && failed.includes(tracked) ? null : tracked,
		}),
		failed: failed.sort(),
	};
}

/**
 * How many jobs of each family this requester has settled — the binder's
 * episode counter (`jobs.ts`'s `BindContext.settled`).
 *
 * Derived from the journal rather than stored beside it: a second counter is a
 * second authority on whether a job was completed, and §4 says the completed
 * status is the durable receipt.
 */
export function settledAt(
	state: RequestsState,
	requester: RequestStation,
): Record<JobPost, number> {
	const out: Record<JobPost, number> = {
		courier: 0,
		"courier-local": 0,
		procurement: 0,
		bounty: 0,
		salvage: 0,
	};
	for (const request of Object.values(state.byId))
		if (
			request.status === "completed" &&
			request.terms.requester.galaxyIndex === requester.galaxyIndex &&
			request.terms.requester.carrierKey === requester.carrierKey
		)
			out[postOf(request.terms.id, request.terms.family)]++;
	return out;
}

/**
 * What a settled job reports (#446).
 *
 * Three facts a pilot cannot otherwise see: what left the hold, what it paid,
 * and what of theirs is still aboard. **Here rather than in the view**, and
 * that is a correction rather than a preference — the first pass composed it
 * in `main.ts` on top of the message this module already returned, which left
 * `requestAction`'s own report string reaching no screen at all. One module
 * owns the sentence, and it is the one that knows the job settled.
 */
export function settlementMessage(settled: {
	tonnes: number;
	goodName: string;
	entrusted: boolean;
	rewardCr: number;
	remainingT: number;
}): string {
	const moved = settled.entrusted
		? `Paid ${settled.rewardCr} Cr. You handed over ${settled.tonnes} t of ${settled.goodName}.`
		: `Paid ${settled.rewardCr} Cr for ${settled.tonnes} t of ${settled.goodName} from your hold.`;
	const left =
		settled.remainingT > 0
			? ` You still have ${settled.remainingT} t of ${settled.goodName} of your own.`
			: settled.entrusted
				? ""
				: ` You have no ${settled.goodName} left.`;
	return `${moved}${left}`;
}

/**
 * A request's status as the board says it. The enumeration is the save's
 * spelling (`ready-to-report`), and the board printed it raw.
 */
export const statusLabel = (status: RequestStatus): string => {
	switch (status) {
		case "accepted":
			return "accepted";
		case "ready-to-report":
			return "ready to report";
		case "completed":
			return "done and paid";
		case "cancelled":
			return "cancelled";
		case "failed":
			return "failed";
		default: {
			const unreachable: never = status;
			return unreachable;
		}
	}
};

function acceptedMessage(offer: JobOffer, request: AcceptedRequest): string {
	const op = offer.operand;
	switch (op.kind) {
		case "salvage":
			return `Accepted. Recover ${op.item.tonnes} t of ${op.item.id} in ${offer.region}, then hand over here. It belongs to the requester. Payment: ${offer.rewardCr} Cr, pinned at acceptance.`;
		case "target":
			return request.status === "ready-to-report"
				? "Accepted again. Your earlier kill still counts, so you can report now."
				: "Accepted. Only a kill made after this counts.";
		case "cargo":
			return op.entrusted
				? `Accepted. ${op.tonnes} t of ${op.goodName} is loaded. It belongs to the requester, so you cannot sell it.`
				: `Accepted. Buy ${op.tonnes} t of ${op.goodName} and bring it here.`;
	}
}

export function nextAction(r: AcceptedRequest): string {
	if (r.status === "ready-to-report")
		return `Dock at ${r.terms.reportName} and report to get paid.`;
	if (r.status === "cancelled")
		return r.terms.family === "salvage"
			? "Cancelled. You can accept it again while the home station still posts it."
			: "Cancelled. You can accept it again at the station that posted it.";
	if (!isAcceptedRequest(r))
		return (
			r.outcomeReason ??
			`${statusLabel(r.status)[0].toUpperCase()}${statusLabel(r.status).slice(1)}.`
		);
	const { operand } = r.terms;
	if (operand.kind === "target")
		return `Destroy the ${operand.targetName}. Search area: ${r.terms.region}. Collect at ${r.terms.reportName}.`;
	if (operand.kind === "salvage")
		return `Recover ${operand.item.tonnes} t of ${operand.item.id}. Search area: ${r.terms.region}. Hand over at ${r.terms.reportName}.`;
	return operand.entrusted
		? `Take the ${operand.tonnes} t of ${operand.goodName} in your hold to ${r.terms.reportName} in ${r.terms.reportSystemName}.`
		: `Buy ${operand.tonnes} t of ${operand.goodName} and bring it to ${r.terms.reportName}.`;
}

export interface RequestContext {
	now: number;
	docked: RequestStation | null;
	cargo: Readonly<Record<string, number>>;
	holdRoomT: number;
	holdCapacityT?: number;
	standing: Standing;
	equipment: readonly string[];
	arc?: ArcPlay;
	arcStepFor?: string;
}

const targetNameOf = (terms: RequestOffer): string => {
	if (terms.operand.kind !== "target")
		throw new Error(`${terms.id}: no cargo and no target`);
	return terms.operand.targetName;
};

const BOUNTY_NEEDS_CLEAN =
	"Security pays Clean pilots only. Come back when your standing is Clean.";

export interface RequestResult {
	state: RequestsState;
	ok: boolean;
	message: string;
	rewardCr: number;
	mark: JobMark | null;
	cargoDelta: Readonly<Record<string, number>>;
}

const lotIdFor = (offerId: string, ordinal: number): string =>
	`${offerId}#lot-${ordinal}`;

/** Issue only after the named container is actually scooped, never at accept. */
export function salvageLot(
	state: RequestsState,
	request: AcceptedRequest,
): RequestsState {
	const operand = request.terms.operand;
	if (operand.kind !== "salvage")
		throw new Error("salvageLot: not a Salvage job");
	const lotId = lotIdFor(request.offerId, request.acceptanceOrdinal);
	return {
		...state,
		entrustedByLotId: {
			...state.entrustedByLotId,
			[lotId]: {
				lotId,
				offerId: request.offerId,
				returnTo: request.terms.requester,
				goodName: operand.item.id,
				aboardT: operand.item.tonnes,
				issuedOrdinal: request.acceptanceOrdinal,
				...(operand.item.kind === "fitting"
					? { itemKind: "fitting" as const }
					: {}),
			},
		},
	};
}

const sameStation = (a: RequestStation | null, b: RequestStation): boolean =>
	a !== null &&
	a.galaxyIndex === b.galaxyIndex &&
	a.carrierKey === b.carrierKey;

/**
 * One request action, applied atomically.
 *
 * Every refusal returns the state it was given, so a caller cannot half-apply
 * one — the same rule `transactAtStation` follows and for the same reason.
 */
export function requestAction(
	state: RequestsState,
	offers: readonly RequestOffer[],
	action: string,
	id: string,
	ctx: RequestContext,
): RequestResult {
	const refuse = (message: string): RequestResult => ({
		state,
		ok: false,
		message,
		rewardCr: 0,
		mark: null,
		cargoDelta: {},
	});
	const done = (
		next: RequestsState,
		message: string,
		extra: Partial<RequestResult> = {},
	): RequestResult => ({
		state: syncArcRequests(next),
		ok: true,
		message,
		rewardCr: 0,
		mark: null,
		cargoDelta: {},
		...extra,
	});
	const existing = state.byId[id];
	let offer =
		existing?.terms ?? offers.find((o) => o.id === id) ?? state.leadsById[id];
	if (!offer || !Number.isFinite(ctx.now) || ctx.now < offer.observedAt)
		return refuse("This offer is no longer available.");

	if (action === "drop-arc") {
		const dropped = arcAction(state, { kind: "drop", id });
		return dropped.ok
			? done(dropped.state, "Pursuit given up. Nothing is paid for it.")
			: refuse(dropped.message);
	}

	if (action === "retain")
		return done(
			{
				...state,
				leadsById: { ...state.leadsById, [id]: structuredClone(offer) },
			},
			"Kept for later. You have not accepted it.",
		);

	if (action === "accept") {
		if (offer.operand.kind === "salvage") {
			const live = offers.find((o) => o.id === id);
			if (
				!live ||
				live.operand.kind !== "salvage" ||
				ctx.now >= live.observedAt + SALVAGE_OFFER_WINDOW_S
			)
				return refuse("This salvage offer is no longer available.");
			offer = live;
			if (
				ctx.holdCapacityT === undefined ||
				ctx.holdCapacityT < live.operand.item.tonnes
			)
				return refuse(
					`This container needs ${live.operand.item.tonnes} t; your whole hold is ${ctx.holdCapacityT ?? 0} t.`,
				);
		}
		if (!sameStation(ctx.docked, offer.requester))
			return refuse("Dock at the station that posted this job to accept it.");
		if (existing && !acceptableAgain(existing.status))
			return refuse("You have already taken or finished this job.");
		const missing = missingRequirements(offer, ctx.equipment);
		if (missing.length > 0)
			return refuse(
				`You need a ${missing.join(" and a ")} fitted to take this job.`,
			);
		if (offer.family === "bounty" && ctx.standing !== "clean")
			return refuse(BOUNTY_NEEDS_CLEAN);
		const cargo = cargoOf(offer);
		if (
			existing &&
			Object.values(state.entrustedByLotId).some((lot) => lot.offerId === id)
		)
			return refuse(
				"Return the goods from last time before you take this job again.",
			);
		if (cargo?.entrusted && ctx.holdRoomT < cargo.tonnes)
			return refuse(
				`This job needs ${cargo.tonnes} t of free hold. You have ${Math.max(0, Math.floor(ctx.holdRoomT))} t free.`,
			);
		const ordinal = (existing?.acceptanceOrdinal ?? 0) + 1;
		const evidence: RequestEvidence[] =
			existing && offer.operand.kind === "target" ? [...existing.evidence] : [];
		const stages = stagesFor(offer);
		const request: AcceptedRequest = {
			offerId: id,
			terms: structuredClone(offer),
			acceptedAt: existing?.acceptedAt ?? ctx.now,
			lastAcceptedAt: ctx.now,
			acceptanceOrdinal: ordinal,
			evidence,
			stageId: stages[Math.min(evidence.length, stages.length - 1)],
			status:
				evidence.length === stages.length ? "ready-to-report" : "accepted",
			settledAt: null,
			outcomeReason: null,
		};
		const entrustedByLotId = { ...state.entrustedByLotId };
		if (cargo?.entrusted) {
			const lotId = lotIdFor(id, ordinal);
			entrustedByLotId[lotId] = {
				lotId,
				offerId: id,
				returnTo: offer.requester,
				goodName: cargo.goodName,
				aboardT: cargo.tonnes,
				issuedOrdinal: ordinal,
			};
		}
		let accepted: RequestsState = {
			...state,
			byId: { ...state.byId, [id]: request },
			entrustedByLotId,
		};
		if (ctx.arcStepFor !== undefined) {
			const arc = state.arcsById[ctx.arcStepFor];
			if (
				!arc ||
				arc.status !== "open" ||
				arc.current.kind !== "lead" ||
				arc.current.requester.carrierKey !== offer.requester.carrierKey
			)
				return refuse("This step is no longer on offer.");
			const advanced = arcAction(accepted, {
				kind: "advance",
				id: ctx.arcStepFor,
				current: { kind: "step", offerId: id },
			});
			if (!advanced.ok) return refuse(advanced.message);
			accepted = advanced.state;
		}
		return done(accepted, acceptedMessage(offer, request));
	}

	if (action === "return-entrusted") {
		const lot = Object.values(state.entrustedByLotId).find(
			(l) => l.offerId === id,
		);
		if (!lot) return refuse("You are not carrying any goods for this job.");
		if (existing && isAcceptedRequest(existing))
			return refuse("Cancel the job first, then return the goods.");
		if (!sameStation(ctx.docked, lot.returnTo))
			return refuse(
				"Dock at the station that gave you the goods to return them.",
			);
		const entrustedByLotId = { ...state.entrustedByLotId };
		delete entrustedByLotId[lot.lotId];
		return done(
			{ ...state, entrustedByLotId },
			`${lot.aboardT} t of ${lot.goodName} returned. You owe nothing more.`,
		);
	}

	if (!existing || !isAcceptedRequest(existing))
		return refuse("Select a job you have accepted first.");
	if (ctx.now < existing.lastAcceptedAt)
		return refuse("That happened before you took this job.");

	if (action === "track" || action === "untrack")
		return done(
			{ ...state, trackedRequestId: action === "track" ? id : null },
			action === "track"
				? "Tracking this job. Your flight target has not changed."
				: "Stopped tracking. The job is still yours.",
		);

	const request = { ...existing };
	const terms = request.terms;

	if (action === "cancel") {
		request.status = "cancelled";
		return done(
			{
				...state,
				byId: { ...state.byId, [id]: request },
				trackedRequestId:
					state.trackedRequestId === id ? null : state.trackedRequestId,
			},
			entrustedItemOf(terms) &&
				Object.values(state.entrustedByLotId).some((l) => l.offerId === id)
				? "Cancelled. The goods still belong to the requester, so take them back."
				: "Cancelled, no fee. You can take the job again at the station that posted it.",
		);
	}

	if (action === "deliver") {
		const cargo = deliverableOf(terms);
		if (!cargo) return refuse("This job has nothing to deliver.");
		if (request.status !== "accepted")
			return refuse("This job is already done. Report to get paid.");
		if (!sameStation(ctx.docked, terms.reportAt))
			return refuse(`Dock at ${terms.reportName} to deliver.`);
		const { goodName, tonnes, entrusted } = cargo;
		const entrustedByLotId = { ...state.entrustedByLotId };
		let cargoDelta: Record<string, number> = {};
		if (entrusted) {
			const lot = Object.values(state.entrustedByLotId).find(
				(l) =>
					l.offerId === id && l.issuedOrdinal === request.acceptanceOrdinal,
			);
			if (!lot || lot.aboardT < tonnes)
				return refuse("The goods for this job are not in your hold.");
			if (
				terms.operand.kind === "salvage" &&
				!matchesSalvageItem(
					{
						id: lot.goodName,
						kind: lot.itemKind ?? "good",
						tonnes: lot.aboardT,
					},
					terms.operand.item,
				)
			)
				return refuse(
					"The recovered item does not match this job's container.",
				);
			delete entrustedByLotId[lot.lotId];
		} else {
			if ((ctx.cargo[goodName] ?? 0) < tonnes)
				return refuse(`You need ${tonnes} t of ${goodName} in your hold.`);
			cargoDelta = { [goodName]: -tonnes };
		}
		request.evidence = [
			...request.evidence,
			{ stageId: request.stageId, occurredAt: ctx.now, source: "delivery" },
		];
		const stages = stagesFor(terms);
		request.stageId =
			stages[Math.min(request.evidence.length, stages.length - 1)];
		if (request.evidence.length === stages.length)
			request.status = "ready-to-report";
		if (terms.operand.kind === "salvage") {
			request.status = "completed";
			request.settledAt = ctx.now;
			return done(
				{
					...state,
					byId: { ...state.byId, [id]: request },
					entrustedByLotId,
					trackedRequestId:
						state.trackedRequestId === id ? null : state.trackedRequestId,
				},
				`${tonnes} t of ${goodName} handed over at ${terms.reportName}. Paid ${terms.rewardCr} Cr.`,
				{ rewardCr: terms.rewardCr },
			);
		}
		return done(
			{ ...state, byId: { ...state.byId, [id]: request }, entrustedByLotId },
			entrusted
				? `${tonnes} t of ${goodName} handed over. Report to get paid.`
				: `${tonnes} t of ${goodName} delivered from your hold. Report to get paid.`,
			{ cargoDelta },
		);
	}

	if (action === "report") {
		if (request.status !== "ready-to-report")
			return refuse("Finish the job before you report.");
		if (!sameStation(ctx.docked, terms.reportAt))
			return refuse(`Dock at ${terms.reportName} to report.`);
		if (terms.family === "bounty" && ctx.standing !== "clean")
			return refuse(BOUNTY_NEEDS_CLEAN);
		request.status = "completed";
		request.settledAt = ctx.now;
		const cargo = cargoOf(terms);
		const reported: RequestsState = {
			...state,
			byId: { ...state.byId, [id]: request },
		};
		const arcs = ctx.arc
			? arcAfterReport(
					reported,
					id,
					{
						...ctx.arc.world,
						settledAt: (key) =>
							settledAt(reported, {
								galaxyIndex: terms.requester.galaxyIndex,
								carrierKey: key,
							}),
					},
					ctx.arc.site,
					ctx.now,
				)
			: null;
		const settled: RequestsState = arcs?.state ?? reported;
		const paid = cargo
			? settlementMessage({
					tonnes: cargo.tonnes,
					goodName: cargo.goodName,
					entrusted: cargo.entrusted,
					rewardCr: terms.rewardCr,
					remainingT: ctx.cargo[cargo.goodName] ?? 0,
				})
			: `Paid ${terms.rewardCr} Cr for destroying the ${targetNameOf(terms)}.`;
		return done(
			carriedTracking(settled, id),
			`${paid}${arcs?.message ? ` ${arcs.message}` : ""}`,
			{
				rewardCr: terms.rewardCr + (arcs?.answerCr ?? 0),
				mark: jobMark(terms),
			},
		);
	}

	return refuse("Unknown request action.");
}

function carriedTracking(
	state: RequestsState,
	reportedId: string,
): RequestsState {
	if (state.trackedRequestId !== reportedId) return state;
	if (liveArcNames(state.arcsById, reportedId)) return state;
	return { ...state, trackedRequestId: null };
}

/**
 * A carrier the player destroyed, recorded as evidence on every accepted
 * Bounty that names it (#508 D1).
 *
 * **Recorded when it happens, not read at report.** The kill is already in the
 * world as the target's `destroy` with the player's provenance, and that is the
 * mark (`ordinary-requests.md` §4) — but a causal episode is replaced by the
 * next one, and the request contract (§7) says payment may not depend on a
 * world episode summary surviving. §3: every accepted request listens for
 * qualifying progress whether or not it is tracked, and one act may satisfy
 * several distinct requests, so one kill readies each station's Bounty.
 *
 * H8 (`civilian-combat.md`): a kill before acceptance pays nothing, which is
 * why only an **accepted** row at or after its last acceptance listens. The
 * caller calls this only for a kill with the player's provenance; the journal
 * does not see world state.
 *
 * **The galaxy is part of the target** (sage round 2). A `CarrierKey` is a
 * system index and a local id with no galaxy in it, so matching the key alone
 * readied a Bounty accepted in one galaxy for a kill at the same system index
 * in another. The reference carries the galaxy the way a station's does, and
 * a caller cannot pass the key without it.
 *
 * Returns the same object when nothing listened, so a caller can tell a kill
 * that moved no request from one that did without diffing.
 */
export function recordKill(
	state: RequestsState,
	target: { galaxyIndex: number; carrierKey: CarrierKey },
	occurredAt: number,
): RequestsState {
	let byId: Record<string, AcceptedRequest> | null = null;
	for (const request of Object.values(state.byId)) {
		const { operand } = request.terms;
		if (
			request.status !== "accepted" ||
			operand.kind !== "target" ||
			operand.carrierKey !== target.carrierKey ||
			request.terms.requester.galaxyIndex !== target.galaxyIndex ||
			occurredAt < request.lastAcceptedAt
		)
			continue;
		const evidence: RequestEvidence[] = [
			...request.evidence,
			{ stageId: request.stageId, occurredAt, source: "kill" },
		];
		const stages = stagesFor(request.terms);
		byId ??= { ...state.byId };
		byId[request.offerId] = {
			...request,
			evidence,
			stageId: stages[Math.min(evidence.length, stages.length - 1)],
			status:
				evidence.length === stages.length ? "ready-to-report" : "accepted",
		};
	}
	return byId ? { ...state, byId } : state;
}

/**
 * Whether a step made some request ready to report (#546): the one change
 * the console announces. A kill can move a request to its next stage without
 * readying it, so "the state changed" is not the question.
 */
export function readiedBy(prev: RequestsState, next: RequestsState): boolean {
	return Object.values(next.byId).some(
		(request) =>
			request.status === "ready-to-report" &&
			prev.byId[request.offerId]?.status !== "ready-to-report",
	);
}

/** Reject an inconsistent journal; never silently discard settlement. */
export function parseRequests(raw: unknown, now: number): RequestsState {
	const bad = (): never => {
		throw new Error(
			"save: invalid Requests journal (identity, terms, time or stage)",
		);
	};
	const obj = (x: unknown): Record<string, any> =>
		x && typeof x === "object" && !Array.isArray(x)
			? (x as Record<string, any>)
			: bad();
	const s = obj(raw);
	const byId = obj(s.byId);
	const leads = obj(s.leadsById);
	const lots = obj(s.entrustedByLotId ?? {});
	const time = (x: unknown): boolean =>
		typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= now;
	const text = (x: unknown): boolean => typeof x === "string" && x.length > 0;
	const knownFamily = (x: unknown): x is JobFamily =>
		typeof x === "string" && Object.hasOwn(FAMILY_OPERAND_KIND, x);
	const operandOk = (
		family: unknown,
		raw: unknown,
		requester: RequestStation,
	): boolean => {
		if (!raw || typeof raw !== "object") return false;
		const operand = raw as Record<string, unknown>;
		if (!knownFamily(family)) return false;
		const kind = operand.kind as JobOperand["kind"];
		if (FAMILY_OPERAND_KIND[family] !== kind) return false;
		switch (kind) {
			case "cargo":
				return (
					text(operand.goodName) &&
					Number.isInteger(operand.tonnes) &&
					(operand.tonnes as number) > 0 &&
					typeof operand.entrusted === "boolean"
				);
			case "target": {
				const key = operand.carrierKey;
				const system = (k: string) => k.slice(0, k.indexOf(":"));
				return (
					typeof key === "string" &&
					isCarrierKey(key) &&
					system(key) === system(requester.carrierKey) &&
					text(operand.targetName)
				);
			}
			case "salvage": {
				const key = operand.slotKey;
				const item = operand.item as Record<string, unknown> | undefined;
				return (
					typeof key === "string" &&
					isCarrierKey(key) &&
					derelictOrdinalOf(localCarrierIdOfKey(key as CarrierKey)) !== null &&
					systemIndexOfKey(key as CarrierKey) ===
						systemIndexOfKey(requester.carrierKey) &&
					Number.isInteger(operand.instanceOrdinal) &&
					(operand.instanceOrdinal as number) >= 0 &&
					Number.isInteger(operand.containerIndex) &&
					(operand.containerIndex as number) >= 0 &&
					(operand.containerIndex as number) < DERELICT_MAX_CONTAINERS &&
					!!item &&
					typeof item === "object" &&
					text(item.id) &&
					(item.kind === "good"
						? COMMODITIES.some((c) => c.name === item.id && c.unit === "t")
						: item.kind === "fitting" &&
							DERELICT_FITTINGS.includes(item.id as string)) &&
					Number.isInteger(item.tonnes) &&
					(item.tonnes as number) > 0 &&
					typeof item.priceCr === "number" &&
					Number.isFinite(item.priceCr) &&
					item.priceCr >= 0
				);
			}
			default: {
				const unreachable: never = kind;
				void unreachable;
				return false;
			}
		}
	};
	const ref = (x: unknown): RequestStation => {
		const r = obj(x);
		if (
			!Number.isInteger(r.galaxyIndex) ||
			r.galaxyIndex < 0 ||
			r.galaxyIndex >= 8 ||
			typeof r.carrierKey !== "string" ||
			!isCarrierKey(r.carrierKey)
		)
			bad();
		return {
			galaxyIndex: r.galaxyIndex,
			carrierKey: r.carrierKey as CarrierKey,
		};
	};

	const offerOf = (rawOffer: unknown, id: string): RequestOffer => {
		const o = obj(rawOffer);
		const requester = ref(o.requester);
		const reportAt = ref(o.reportAt);
		if (
			o.id !== id ||
			!knownFamily(o.family) ||
			!text(o.rowId) ||
			!Array.isArray(o.stages) ||
			o.stages.length === 0 ||
			!o.stages.every((stage: unknown) => text(stage)) ||
			!Number.isInteger(o.revision) ||
			o.revision < 1 ||
			!Number.isInteger(o.episode) ||
			o.episode < (o.family === "salvage" ? 0 : 1) ||
			!text(o.requesterName) ||
			!text(o.reportName) ||
			!text(o.reportSystemName) ||
			!Number.isFinite(o.distanceLy) ||
			o.distanceLy < 0 ||
			!operandOk(o.family, o.operand, requester) ||
			!Number.isFinite(o.rewardCr) ||
			o.rewardCr < 0 ||
			!text(o.title) ||
			!text(o.purpose) ||
			!text(o.danger) ||
			!text(o.action) ||
			!text(o.consequence) ||
			!text(o.region) ||
			!text(o.source) ||
			!time(o.observedAt)
		)
			bad();
		if (
			o.operand.kind === "salvage" &&
			(reportAt.galaxyIndex !== requester.galaxyIndex ||
				reportAt.carrierKey !== requester.carrierKey ||
				o.stages.length !== 1 ||
				o.stages[0] !== "deliver")
		)
			bad();
		return {
			...(o as JobOffer),
			id,
			requester,
			reportAt,
			stages: [...o.stages],
		};
	};

	for (const row of Object.values(byId)) {
		const evidence = (row as { evidence?: unknown })?.evidence;
		if (
			Array.isArray(evidence) &&
			evidence.some((e) => (e as { source?: unknown })?.source === "ui-fixture")
		)
			throw new Error(
				'save: this journal holds retired fixture requests (source "ui-fixture") and cannot load; that content was replaced by live jobs in #411',
			);
	}

	const out = emptyRequests();
	for (const id of Object.keys(leads).sort())
		out.leadsById[id] = offerOf(leads[id], id);

	for (const id of Object.keys(byId).sort()) {
		const r = obj(byId[id]);
		const terms = offerOf(r.terms, id);
		const stages = stagesFor(terms);
		if (
			r.offerId !== id ||
			!time(r.acceptedAt) ||
			!time(r.lastAcceptedAt) ||
			r.lastAcceptedAt < r.acceptedAt ||
			!Number.isInteger(r.acceptanceOrdinal) ||
			r.acceptanceOrdinal < 1 ||
			![
				"accepted",
				"ready-to-report",
				"completed",
				"cancelled",
				"failed",
			].includes(r.status)
		)
			bad();
		if (!Array.isArray(r.evidence) || r.evidence.length > stages.length) bad();
		let previous = r.acceptedAt;
		for (let i = 0; i < r.evidence.length; i++) {
			const e = obj(r.evidence[i]);
			if (
				e.stageId !== stages[i] ||
				e.source !== EVIDENCE_SOURCE[terms.family] ||
				!time(e.occurredAt) ||
				e.occurredAt < previous
			)
				bad();
			previous = e.occurredAt;
		}
		const ready = r.evidence.length === stages.length;
		if (
			r.stageId !== stages[Math.min(r.evidence.length, stages.length - 1)] ||
			(r.status === "accepted" && ready) ||
			(["ready-to-report", "completed"].includes(r.status) && !ready)
		)
			bad();
		if (
			(r.status === "completed") !== (r.settledAt !== null) ||
			(r.settledAt !== null &&
				(!time(r.settledAt) ||
					r.settledAt < previous ||
					r.settledAt < r.lastAcceptedAt))
		)
			bad();
		if (r.outcomeReason !== null && !text(r.outcomeReason)) bad();
		out.byId[id] = {
			offerId: id,
			terms,
			acceptedAt: r.acceptedAt,
			lastAcceptedAt: r.lastAcceptedAt,
			acceptanceOrdinal: r.acceptanceOrdinal,
			status: r.status,
			stageId: r.stageId,
			evidence: r.evidence.map((e: any) => ({
				stageId: e.stageId,
				occurredAt: e.occurredAt,
				source: e.source as EvidenceSource,
			})),
			settledAt: r.settledAt,
			outcomeReason: r.outcomeReason ?? null,
		};
	}

	for (const lotId of Object.keys(lots).sort()) {
		const l = obj(lots[lotId]);
		if (typeof l.offerId !== "string" || !Object.hasOwn(out.byId, l.offerId))
			bad();
		const request = out.byId[l.offerId];
		const cargo = request ? entrustedItemOf(request.terms) : null;
		if (
			l.lotId !== lotId ||
			!request ||
			!cargo?.entrusted ||
			!text(l.goodName) ||
			l.goodName !== cargo.goodName ||
			!Number.isInteger(l.aboardT) ||
			l.aboardT <= 0 ||
			l.aboardT > cargo.tonnes ||
			!Number.isInteger(l.issuedOrdinal) ||
			l.issuedOrdinal < 1 ||
			l.issuedOrdinal > request.acceptanceOrdinal ||
			request.status === "completed"
		)
			bad();
		const fitting =
			request.terms.operand.kind === "salvage" &&
			request.terms.operand.item.kind === "fitting";
		if (
			(fitting ? l.itemKind !== "fitting" : l.itemKind !== undefined) ||
			(request.terms.operand.kind === "salvage" &&
				(l.aboardT !== cargo!.tonnes ||
					l.issuedOrdinal !== request.acceptanceOrdinal ||
					l.lotId !== lotIdFor(l.offerId, l.issuedOrdinal)))
		)
			bad();
		const returnTo = ref(l.returnTo);
		if (
			returnTo.galaxyIndex !== request.terms.requester.galaxyIndex ||
			returnTo.carrierKey !== request.terms.requester.carrierKey
		)
			bad();
		out.entrustedByLotId[lotId] = {
			lotId,
			offerId: l.offerId,
			returnTo,
			goodName: l.goodName,
			aboardT: l.aboardT,
			issuedOrdinal: l.issuedOrdinal,
			...(fitting ? { itemKind: "fitting" as const } : {}),
		};
	}

	out.arcsById = parseArcJournal(s.arcsById, out.byId, now);
	if (
		s.trackedRequestId !== null &&
		(typeof s.trackedRequestId !== "string" ||
			!out.byId[s.trackedRequestId] ||
			!(
				isAcceptedRequest(out.byId[s.trackedRequestId]) ||
				liveArcNames(out.arcsById, s.trackedRequestId)
			))
	)
		bad();
	out.trackedRequestId = s.trackedRequestId;
	return out;
}
