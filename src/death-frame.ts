import type { MarkStore } from "./boot-piece";

/** Session text consumed by the entry before importing the game. */
export const DEATH_FRAME_KEY = "seelite.death-frame";
/** Minimum reading time, including the page that died. */
export const DEATH_FRAME_MIN_MS = 2000;

/** The result of attempting to restore the commander. */
export type DeathFrameOutcome =
	| "restored"
	| "permadeath"
	| "unsaved"
	| { fault: string };
/** Text carried across one reload and the time it first appeared. */
export interface CarriedDeathFrame {
	lines: string[];
	startedAt: number;
}

/** Present the cause beside what actually happened to the save. */
export function deathFrame(
	cause: "destroyed" | "eject",
	outcome: DeathFrameOutcome,
	destruction?: string,
): {
	lines: string[];
	action: "reload" | "wait";
} {
	let causeLine = destruction ?? "Your ship was destroyed.";
	if (cause === "eject") causeLine = "You ejected.";
	const lines = [causeLine];
	if (outcome === "restored") lines.push("Your beacon is transmitting.");
	else if (outcome === "permadeath") lines.push("No one answers your beacon.");
	else if (typeof outcome === "object") lines.push(outcome.fault);
	return { lines, action: outcome === "restored" ? "reload" : "wait" };
}

/** Only reading time not already spent before or during reload is owed. */
export function deathFrameRemainingMs(startedAt: number, now: number): number {
	return Math.min(
		DEATH_FRAME_MIN_MS,
		Math.max(0, DEATH_FRAME_MIN_MS - (now - startedAt)),
	);
}

/** A refused carry must never prevent the durable restore and reload. */
export function leaveDeathFrame(
	store: MarkStore | null,
	frame: CarriedDeathFrame,
): void {
	try {
		store?.setItem(DEATH_FRAME_KEY, JSON.stringify(frame));
	} catch {}
}

/** Take once, refusing malformed text and a store that cannot consume it. */
export function takeDeathFrame(
	store: MarkStore | null,
): CarriedDeathFrame | null {
	try {
		const text = store?.getItem(DEATH_FRAME_KEY);
		store?.removeItem(DEATH_FRAME_KEY);
		if (!text) return null;
		const frame: unknown = JSON.parse(text);
		if (frame === null || typeof frame !== "object") return null;
		if (
			!("lines" in frame) ||
			!Array.isArray(frame.lines) ||
			frame.lines.length < 1 ||
			frame.lines.length > 2 ||
			!frame.lines.every((line) => typeof line === "string")
		)
			return null;
		if (
			!("startedAt" in frame) ||
			typeof frame.startedAt !== "number" ||
			!Number.isFinite(frame.startedAt)
		)
			return null;
		return { lines: frame.lines, startedAt: frame.startedAt };
	} catch {
		return null;
	}
}
