/**
 * What the cockpit says when the charge for assault lands, for sustained fire
 * or a missile hit, and for how long (#457, on #447's ruling).
 *
 * **A charge had no voice a pilot could hear.** `civilian-combat.md` H4's third
 * rung is charged at `ASSAULT_FIRE_S` of landed fire, and until this module the
 * only thing written at that frame was `Game.lastExit` — which goes to `#hud`,
 * an element `index.html` clips to `1 px x 1 px`. `cargo-notice.ts:4-8` already
 * says out loud, for the scoop, that this is a probe-readable element and not a
 * display. The principal flew the rung blind and read the charge as `Standing:
 * Wanted`, which a single hull strike produces too; #447 ruled that a charge is
 * not paid until the pilot can tell they were charged.
 *
 * The words are here rather than in `main.ts` so the arithmetic tier can hold
 * them — the shape `cargo-notice.ts` set, and the shape a line inline at the
 * call site was let drift out of.
 *
 * **No figure, deliberately.** The pilot is told the act and who it was done
 * to, and not the heat it cost: `distress.ts`'s hail is held to the same rule
 * by `tests/distress.test.ts`, and a console that quotes a number invites a
 * pilot to fly the arithmetic instead of the fiction.
 */

/**
 * How long the charge notice stands on the glass, s.
 *
 * Longer than the scoop's 2.4 s (`cargo-notice.ts`) because this is the one
 * thing the pilot is told at that moment and it is the sentence #447 was opened
 * over — a scoop is also answered by the hold filling and the canister going,
 * and a charge is answered by nothing else on the glass. Short enough that it
 * is gone well before the divert it may lead to, so the two read as two events.
 */
export const CHARGE_NOTICE_S = 3.6;

/**
 * How long a standing notice may not be pushed off the glass, s.
 *
 * The charge is latched one per carrier per incident, so a second one is
 * another carrier — rare, and possible with a turret held across two of them.
 * A newer charge that replaced the line immediately would push a sentence off
 * the glass before it had been read.
 *
 * **So the newer charge is dropped from the glass, not deferred onto it.**
 * There is no queue here and this is the whole of the rule: inside the guard
 * the standing line keeps the glass and the second charge is seen only on the
 * Communications log, which is what the log is for. Past the guard the newer
 * charge takes the glass with a fresh life. A queue was not built because a
 * sentence shown late is a sentence about a moment that has gone — the scoop's
 * own refusal (`nextScoopNotice`) drops a line for the same reason rather than
 * holding it.
 */
export const CHARGE_READ_S = 1.2;

/** The acts the assault rung is charged for, in the words the pilot reads. */
export type AssaultAct = "sustained fire" | "missile hit";

/** One charge for assault, as the glass and the log both need it. */
export interface ChargeEvent {
	act: AssaultAct;
	/** The carrier the act was done to. */
	name: string;
}

/** The notice on the glass: its words, and what is left of its time. */
export interface ChargeNotice {
	text: string;
	left: number;
}

/**
 * The line on the glass. Upper case and two words wide, like the scoop's, and
 * in the law's voice rather than the victim's: the hail is the carrier speaking
 * (`distress.ts`), and this is what the pilot has been booked for.
 */
export const chargeNotice = (event: ChargeEvent): string =>
	`CHARGED  ${event.act.toUpperCase()} ON ${event.name.toUpperCase()}`;

/**
 * The same charge on the Communications log, in the log's own sentence shape
 * (`raider-log.ts`: `LETHARGY ONE destroyed`).
 *
 * The log is read by turning away from the glass (`hud-and-scanner.md`), so it
 * is the record and never the voice — it says the same thing the notice did,
 * because a record that says something else is a second claim.
 */
export const chargeLogText = (event: ChargeEvent): string =>
	`${event.name} — ${event.act}, charged as an offence`;

/**
 * The same event in the exit line's voice, for `#hud` and anything reading it.
 *
 * Here beside the notice rather than inline at the call site, which is where it
 * was when #447 found the claim that it was a voice. `charged` is false for a
 * act the target's own standing made lawful (F7): nothing was charged,
 * so nothing is said on the glass, and the exit line still records the act.
 */
export const chargeExit = (event: ChargeEvent, charged: boolean): string =>
	charged
		? `${event.name} — ${event.act} on a citizen, and that is an offence`
		: `${event.name} — ${event.act}`;

/**
 * The notice after one charge, given whatever is still standing.
 *
 * A standing notice younger than its read time keeps the glass and the newer
 * charge is **dropped** from it — it is on the log regardless, so what is lost
 * is a sentence and not a record, and what is kept is the one the pilot is
 * already halfway through.
 */
export function nextChargeNotice(
	standing: ChargeNotice,
	event: ChargeEvent,
): ChargeNotice {
	const read = CHARGE_NOTICE_S - standing.left;
	if (standing.left > 0 && read < CHARGE_READ_S) return standing;
	return { text: chargeNotice(event), left: CHARGE_NOTICE_S };
}
