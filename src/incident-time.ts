import type {
	MissingShipmentRow,
	ShipmentObservation,
} from "./missing-shipment-state";

/** https://github.com/jcfischer/seelite/issues/1438 */
export const INCIDENT_INTERVENTION_S = 2 * 60;
/** Saved expiry times are checked against this, so derelict tuning must not move it. */
export const INCIDENT_WRECK_S = 8 * 60 * 60;

export const PASSAGE_PROMISE = "passage";
export const PASSAGE_DECLINED = "passage-declined";

export type IncidentPhase =
	| "scheduled"
	| "intervention"
	| "adrift"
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
	return wreckDueS(row.binding.lossAtS, row.observations);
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

const aboard = (row: Row, state: "wreck" | "held") =>
	Object.values(row.items).some((item) => item.state === state);

/** True once salvagers have taken what was left at the wreck. */
export function wreckGone(row: Row, at: number): boolean {
	if (row.timeline?.expiredAtS !== undefined) return true;
	return at >= wreckExpiresAtS(row) && aboard(row, "wreck");
}

/** The incident's phase, from the row and game time alone. */
export function incidentPhaseAt(row: Row, at: number): IncidentPhase {
	const { lossAtS } = row.binding;
	if (at < lossAtS) return "scheduled";
	if (wreckGone(row, at)) return "expired";
	if (row.resolvedAtS !== undefined) return "settled";
	return at < lossAtS + INCIDENT_INTERVENTION_S ? "intervention" : "adrift";
}

/** An expired incident closes once the pilot holds nothing from it. */
export function settledByExpiry(row: Row): Row {
	const at = row.timeline?.expiredAtS;
	if (at === undefined || row.resolvedAtS !== undefined || aboard(row, "held"))
		return row;
	return { ...row, resolvedAtS: at };
}

/** `row` with everything game time has decided by `at`, or `row` itself. Every
 *  stamp is a time derived from the loss, never the time of the call. */
export function advanceIncident(row: Row, at: number): Row {
	if (row.phase !== "lost" || !row.timeline) return row;
	let next = row;
	if (
		!row.timeline.outcome &&
		at >= row.binding.lossAtS + INCIDENT_INTERVENTION_S
	)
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

/** True from the recorded rescue until the pilot accepts or declines. */
export const passageOpen = (row: Row) =>
	row.rescue !== undefined &&
	!row.memory?.promises.some((p) => p.id === PASSAGE_PROMISE) &&
	!row.memory?.facts.some((f) => f.id === PASSAGE_DECLINED);

const owesSomething = (row: Row) =>
	row.resolvedAtS === undefined ||
	row.marketAppliedAtS === undefined ||
	passageOpen(row) ||
	(row.memory?.copies.length ?? 0) > 0 ||
	(row.memory?.promises.some(
		(p) =>
			p.status === "pending" ||
			(p.kind === "exclusive" && p.status === "settled"),
	) ??
		false);

/** The incidents a galaxy keeps when it takes a new one: the latest completed
 *  case and every case that still owes something. */
export function retainedIncidents(rows: readonly Row[]): Row[] {
	const latest = rows.reduce<Row | undefined>(
		(best, row) =>
			row.resolvedAtS !== undefined &&
			(best === undefined || row.resolvedAtS >= best.resolvedAtS!)
				? row
				: best,
		undefined,
	);
	return rows.filter((row) => row === latest || owesSomething(row));
}
