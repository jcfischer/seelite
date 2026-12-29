import type { IncidentPromise } from "./incident-memory";

/** How long a new exclusive promise binds, and how long a merchant withholds
 *  tips after hearing it was broken. */
export const EXCLUSIVE_WINDOW_S = 8 * 60 * 60;

/** When an exclusive promise ends: as agreed, or by today's window for one saved
 *  without its end. */
export const exclusiveUntilS = (p: IncidentPromise) =>
	p.untilS ?? p.atS + EXCLUSIVE_WINDOW_S;

/** Whether `p` keeps its recording from everyone but its beneficiary at `at`. */
export const bindsAt = (p: IncidentPromise, at: number) =>
	p.kind === "exclusive" && p.status !== "broken" && at < exclusiveUntilS(p);

/** When the beneficiary forgives a breach: never in the future while they have
 *  not heard of one. */
export const forgivenAtS = ({ breach }: IncidentPromise) =>
	(breach?.heardAtS ?? Number.NEGATIVE_INFINITY) + EXCLUSIVE_WINDOW_S;

export const distrustedAt = (p: IncidentPromise, at: number) =>
	at < forgivenAtS(p);

/** Whether `p` can still bind the pilot or cost them something after `at`. */
export const outstandingAt = (p: IncidentPromise, at: number) =>
	p.kind === "passage"
		? p.status === "pending"
		: p.status === "settled" ||
			bindsAt(p, at) ||
			(p.breach !== undefined && p.breach.heardAtS === undefined) ||
			distrustedAt(p, at);
