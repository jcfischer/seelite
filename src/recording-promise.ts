import type { IncidentPromise } from "./incident-memory";

/** How long an exclusive promise binds, and how long a merchant withholds tips
 *  after hearing it was broken. Its own figure: saved breaches are checked
 *  against it, so derelict tuning must not move it. */
export const EXCLUSIVE_WINDOW_S = 8 * 60 * 60;

export const exclusiveUntilS = (p: IncidentPromise) =>
	p.atS + EXCLUSIVE_WINDOW_S;

/** Whether `p` keeps its recording from everyone but its beneficiary at `at`. */
export const bindsAt = (p: IncidentPromise, at: number) =>
	p.kind === "exclusive" && p.status !== "broken" && at < exclusiveUntilS(p);

/** When the beneficiary forgives a breach, or undefined until they hear of it. */
export const forgivenAtS = ({ breach }: IncidentPromise) =>
	breach?.heardAtS === undefined
		? undefined
		: breach.heardAtS + EXCLUSIVE_WINDOW_S;

export const distrustedAt = (p: IncidentPromise, at: number) => {
	const until = forgivenAtS(p);
	return until !== undefined && at < until;
};

/** Whether `p` can still bind the pilot or cost them something after `at`. */
export const outstandingAt = (p: IncidentPromise, at: number) =>
	p.kind === "passage"
		? p.status === "pending"
		: p.status === "settled" ||
			bindsAt(p, at) ||
			(p.breach !== undefined && p.breach.heardAtS === undefined) ||
			distrustedAt(p, at);
