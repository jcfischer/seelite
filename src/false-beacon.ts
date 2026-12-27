import { DOMAIN } from "./domains";
import { INCIDENT_ATTACK_S } from "./incident-attack";
import { voyageDraw } from "./incident-cause";
import type { MissingShipmentRow } from "./missing-shipment-state";

/** The share of running attacks on a freighter that are a pirate's lure.
 *  https://github.com/jcfischer/seelite/issues/1452 */
export const TRAP_SHARE = 1 / 4;

/** What a drawn trap does to a new incident: every attack is real and no trap
 *  is drawn, a drawn trap comes, or a drawn trap is dropped and no attack comes
 *  in its place. */
export type TrapMode = "always-real" | "trap-may-come" | "trap-dropped";

/** Whether the distress call of this voyage is false. Only an attack that is
 *  under way at `now` can be: a lure starts while the pilot is there. */
export const drawTrap = (
	seed: number,
	binding: MissingShipmentRow["binding"],
	now: number,
): boolean =>
	binding.lossAtS <= now &&
	now < binding.lossAtS + INCIDENT_ATTACK_S &&
	// Stryker disable next-line EqualityOperator: a draw of exactly the share is one value among all a draw can take
	voyageDraw(seed, binding, DOMAIN.SHIPMENT_TRAP) < TRAP_SHARE;

/** Whether nobody is under attack behind this row's call. */
export const isTrap = ({ attack }: Pick<MissingShipmentRow, "attack">) =>
	attack?.trap === true;
