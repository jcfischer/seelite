import type { RequestStatus } from "./requests";

/**
 * Whether a request is still going (#445).
 *
 * An allow-list rather than a deny-list of the terminal states: a status added
 * later would otherwise default to "running", and a screen would tell a pilot
 * to carry goods to a station for a job that has ended.
 *
 * Here rather than in `requests.ts` because `arc-journal.ts` asks the same
 * question when it settles a tracking cursor (node #1392), and importing the
 * journal for it would close the cycle `requests -> arc-journal -> requests`.
 * The import back is type-only, so this leaf is not an import edge.
 */
export const isRunning = (status: RequestStatus): boolean =>
	status === "accepted" || status === "ready-to-report";

/** Whether the pilot is committed to this request; see `isRunning`. */
export const isAcceptedRequest = (r: { status: RequestStatus }): boolean =>
	isRunning(r.status);
