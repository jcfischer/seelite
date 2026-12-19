import type { MarkStore } from "./boot-piece";

/** Session text consumed by the entry before importing the game. */
// Stryker disable next-line StringLiteral: the key only has to match itself across one reload, so any other name reads back the same
export const DEATH_FRAME_KEY = "seelite.death-frame";
/** Minimum reading time, including the page that died. */
export const DEATH_FRAME_MIN_MS = 2000;

/** The result of attempting to restore the commander. */
export type DeathFrameOutcome =
	| "restored"
	| "permadeath"
	| "unsaved"
	| { fault: string };
/** Text carried across one reload; an unseen carry starts reading on its first show. */
export interface CarriedDeathFrame {
	lines: string[];
	startedAt: number;
	unseen?: true;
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
		// Stryker disable next-line OptionalChaining: a null store throws into the catch below, which ends the call the same way
		store?.setItem(DEATH_FRAME_KEY, JSON.stringify(frame));
	} catch {}
}

/** Take once, refusing malformed text and a store that cannot consume it. */
export function takeDeathFrame(
	store: MarkStore | null,
): CarriedDeathFrame | null {
	try {
		// Stryker disable next-line OptionalChaining: a null store throws into the catch, which answers null as the chain does
		const text = store?.getItem(DEATH_FRAME_KEY);
		// Stryker disable next-line OptionalChaining: reached only with a store, since a null one threw on the line above
		store?.removeItem(DEATH_FRAME_KEY);
		const { lines, startedAt, unseen } = JSON.parse(String(text));
		if (
			!Array.isArray(lines) ||
			lines.length < 1 ||
			lines.length > 2 ||
			!lines.every((line) => typeof line === "string") ||
			!Number.isFinite(startedAt)
		)
			return null;
		if (unseen === true) return { lines, startedAt, unseen: true };
		return { lines, startedAt };
	} catch {
		return null;
	}
}
