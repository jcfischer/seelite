import type { LaneRefusal } from "./station-traffic";

/** The player's turn through one station's lane, as Traffic orders it. */
export interface PlayerLaneRequest {
	readyAt: number;
	movement: "arrival" | "launch";
	priority?: true;
}

/** A launch Traffic refused, waiting for the lane (#314). */
export interface LaunchHold {
	stationId: string;
	refusal: LaneRefusal;
}

/** What one launch press came to: held with its reason, or the lane is the
 *  pilot's from `readyAt`. */
export type LaunchPress =
	| { kind: "held"; hold: LaunchHold }
	| { kind: "clear"; readyAt: number };

/**
 * One launch press at `stationId`, written into the player's lane requests
 * (#314).
 *
 * A press while a launch request is pending keeps that request's first
 * `readyAt`, its place in `playerWinsLane`'s order. A refused press is held,
 * not dropped: the request stays, so the retry `heldLaunchStep` asks for keeps
 * the place. Dropping it, or stamping a retry with the time of the retry, sent
 * the pilot to the back of the queue on every press. A press the lane admits removes the request, because the launch
 * it starts is Traffic's lane event from then on.
 */
export function pressLaunch(
	requests: Map<string, PlayerLaneRequest>,
	stationId: string,
	gameTime: number,
	refuse: (readyAt: number) => LaneRefusal | null,
): LaunchPress {
	const pending = requests.get(stationId);
	const readyAt = pending?.movement === "launch" ? pending.readyAt : gameTime;
	requests.set(stationId, { readyAt, movement: "launch" });
	const refusal = refuse(readyAt);
	if (refusal) return { kind: "held", hold: { stationId, refusal } };
	requests.delete(stationId);
	return { kind: "clear", readyAt };
}

/** Give up a held launch: its request goes with it, and an arrival turn at
 *  the same station is not the hold's to drop. */
export function cancelHeldLaunch(
	requests: Map<string, PlayerLaneRequest>,
	hold: LaunchHold,
): void {
	if (requests.get(hold.stationId)?.movement === "launch")
		requests.delete(hold.stationId);
}

/**
 * What one step does with a held launch: retry it while the ship is docked at
 * the station it was refused at, and cancel it in every other state, so no
 * request outlives the dock and starves Traffic's later turns.
 */
export function heldLaunchStep(
	hold: LaunchHold,
	dock: { phase: string; stationId: string | null },
): "retry" | "cancel" {
	return dock.phase === "docked" && dock.stationId === hold.stationId
		? "retry"
		: "cancel";
}
