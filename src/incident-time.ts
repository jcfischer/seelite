import { clockDueS, lostAtS, stoppedAtS } from "./incident-attack";
import type {
	MissingShipmentRow,
	ShipmentObservation,
} from "./missing-shipment-state";
import { DERELICT_SALVAGER_S } from "./derelict-slots";
import { outstandingAt } from "./recording-promise";

/** https://github.com/jcfischer/seelite/issues/1438 */
export const INCIDENT_INTERVENTION_S = 2 * 60;
/** Saved expiry times are checked against this, so derelict tuning must not move it. */
export const INCIDENT_WRECK_S = 8 * 60 * 60;

/** How long a disabled freighter takes to repair with help. Its own figure:
 *  saved arrivals are checked against it, so other repairs must not move it. */
export const INCIDENT_REPAIR_S = 20 * 60;
/** How long it then takes, from rest, to reach its destination's corridor. */
export const INCIDENT_APPROACH_S = 60;

export const PASSAGE_PROMISE = "passage";
export const PASSAGE_DECLINED = "passage-declined";

export type IncidentPhase =
	| "scheduled"
	| "attacked"
	| "intervention"
	| "adrift"
	| "recovering"
	| "expired"
	| "settled";

type Row = MissingShipmentRow;

/**
 * When salvagers take this incident's unclaimed wreck, or undefined when they
 * never do: a row from before the timeline, or one the pilot had not heard of
 * by then.
 */
export function wreckExpiresAtS(row: Row): number {
	if (!row.timeline) return Number.POSITIVE_INFINITY;
	return wreckDueS(lostAtS(row), row.observations);
}

/** The expiry rule itself, shared with the save validator: infinite unless the
 *  pilot heard of the loss before the wreck was due to go. */
export function wreckDueS(
	lossAtS: number,
	observations: readonly ShipmentObservation[],
): number {
	const due = lossAtS + INCIDENT_WRECK_S;
	return observations.some((o) => (o.heardAtS ?? o.atS) < due)
		? due
		: Number.POSITIVE_INFINITY;
}

/** When a helped freighter is repaired, or undefined without help. One on its
 *  approach moves at once, one on its cruise spools its drive first. */
export const underWayAtS = (row: Row): number | undefined =>
	row.timeline?.aidAtS === undefined
		? undefined
		: row.timeline.aidAtS + INCIDENT_REPAIR_S;

/** When a helped freighter reaches its destination: the repair, then the rest
 *  of its route, or the last of its approach where that is all that was left. */
export function deliveryDueS(row: Row): number | undefined {
	if (row.phase === "freed") return row.attack!.arrivesAtS;
	const from = underWayAtS(row);
	return from === undefined
		? undefined
		: (row.timeline!.arrivesAtS ?? from + INCIDENT_APPROACH_S);
}

/** When an unhelped disabled freighter is towed: never while a pilot is there. */
export const towDueS = ({ binding, clock }: Row): number =>
	clock ? clockDueS(clock) : binding.lossAtS + INCIDENT_WRECK_S;

/** When a disabled freighter leaves the place it stopped at for good. */
export const adriftEndS = (row: Row): number =>
	deliveryDueS(row) ?? towDueS(row);

const aboard = (row: Row, state: "wreck" | "held") =>
	Object.values(row.items).some((item) => item.state === state);

/** True once salvagers have taken what was left at the wreck. */
export function wreckGone(row: Row, at: number): boolean {
	if (row.cause === "failure") return at >= adriftEndS(row);
	if (row.timeline?.expiredAtS !== undefined) return true;
	return at >= wreckExpiresAtS(row) && aboard(row, "wreck");
}

/** The incident's phase, from the row and game time alone. */
export function incidentPhaseAt(row: Row, at: number): IncidentPhase {
	if (at < stoppedAtS(row)) return "scheduled";
	if (row.phase === "attacked") return "attacked";
	if (row.phase === "freed")
		return row.resolvedAtS === undefined ? "recovering" : "settled";
	const helped = row.timeline?.aidAtS !== undefined;
	if (wreckGone(row, at)) return helped ? "settled" : "expired";
	if (helped) return "recovering";
	if (row.resolvedAtS !== undefined) return "settled";
	return at < lostAtS(row) + INCIDENT_INTERVENTION_S
		? "intervention"
		: "adrift";
}

/** An expired incident closes once the pilot holds nothing from it. */
export function settledByExpiry(row: Row): Row {
	const at = row.timeline?.expiredAtS;
	if (at === undefined || row.resolvedAtS !== undefined || aboard(row, "held"))
		return row;
	return { ...row, resolvedAtS: at };
}

function advanceAdrift(row: Row, at: number): Row {
	const resolvedAtS = adriftEndS(row);
	if (row.timeline!.outcome || at < resolvedAtS) return row;
	const helped = row.timeline!.aidAtS !== undefined;
	return {
		...row,
		timeline: {
			...row.timeline,
			intervention: helped ? "aid" : "none",
			outcome: helped ? "recovered" : "towed",
		},
		resolvedAtS,
	};
}

function advanceFreed(row: Row, at: number): Row {
	const { arrivesAtS } = row.attack!;
	if (row.resolvedAtS !== undefined || at < arrivesAtS!) return row;
	return {
		...row,
		timeline: { intervention: "none", outcome: "recovered" },
		resolvedAtS: arrivesAtS,
	};
}

/** `row` with everything game time has decided by `at`, or `row` itself. Every
 *  stamp is a time derived from the loss, never the time of the call. */
export function advanceIncident(row: Row, at: number): Row {
	if (row.phase === "freed") return advanceFreed(row, at);
	if (row.phase !== "lost" || !row.timeline) return row;
	if (row.cause === "failure") return advanceAdrift(row, at);
	let next = row;
	if (!row.timeline.outcome && at >= lostAtS(row) + INCIDENT_INTERVENTION_S)
		next = {
			...next,
			timeline: { ...next.timeline, intervention: "none", outcome: "lost" },
		};
	if (next.timeline!.expiredAtS === undefined && wreckGone(next, at))
		next = {
			...next,
			timeline: { ...next.timeline, expiredAtS: wreckExpiresAtS(next) },
		};
	return settledByExpiry(next);
}

/** Whether the pilot has accepted or declined the survivor's passage home. */
export const passageAnswered = ({ memory }: Row): boolean =>
	!!memory?.promises.some((p) => p.id === PASSAGE_PROMISE) ||
	!!memory?.facts.some((f) => f.id === PASSAGE_DECLINED);

/** True from the recorded rescue until the pilot answers or leaves the system. */
export const passageOpen = (row: Row) =>
	row.rescue !== undefined && !row.rescue.unanswered && !passageAnswered(row);

/** Whether somebody the pilot helped can still pass on a tip. */
export const mayStillTip = ({ memory }: Row, at: number): boolean =>
	memory !== undefined &&
	[
		...memory.facts.filter((f) => f.id === "introduction"),
		...memory.receipts,
	].some(({ atS }) => at - atS < DERELICT_SALVAGER_S);

const owesSomething = (row: Row, at: number) =>
	row.resolvedAtS === undefined ||
	row.marketAppliedAtS === undefined ||
	passageOpen(row) ||
	mayStillTip(row, at) ||
	(row.memory?.copies.length ?? 0) > 0 ||
	(row.memory?.promises.some((p) => outstandingAt(p, at)) ?? false);

/** The incidents a galaxy keeps when it takes a new one: the latest completed
 *  case and every case that still owes something at `at`. */
export function retainedIncidents(rows: readonly Row[], at: number): Row[] {
	const latest = rows.reduce<Row | undefined>(
		(best, row) =>
			row.resolvedAtS !== undefined &&
			(best === undefined || row.resolvedAtS >= best.resolvedAtS!)
				? row
				: best,
		undefined,
	);
	return rows.filter((row) => row === latest || owesSomething(row, at));
}
