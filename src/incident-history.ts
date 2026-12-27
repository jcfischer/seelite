import { causeOf } from "./incident-cause";
import { deliveryDueS } from "./incident-time";
import type { MissingShipmentRow } from "./missing-shipment-state";
import type { CargoTitle } from "./shipment-claim";

const seconds = (atS: number) => `${Math.round(atS)} s`;
const atSeconds = (atS: number) => `at ${seconds(atS)}`;

const ago = (count: number, unit: string) =>
	`${count} ${unit}${count === 1 ? "" : "s"} ago`;

/** An age in whole minutes, hours or days, rounded down. */
export function agoWords(ageS: number): string {
	const minutes = Math.max(1, Math.floor(ageS / 60));
	const hours = Math.floor(minutes / 60);
	const days = Math.floor(hours / 24);
	if (days) return ago(days, "day");
	if (hours) return ago(hours, "hour");
	return ago(minutes, "minute");
}

const LOSS_TRACES = {
	piracy: "Lost to incoming fire; attacker unidentified.",
	accident: "Lost in a collision; no attacker recorded.",
} as const;

/** How an incident ended when its time ran out or its ship arrived, in one
 *  dated line, or null while it is open or when the pilot recovered it all. */
export function incidentEndLine(
	row: MissingShipmentRow,
	refinery: string,
	when: (atS: number) => string = atSeconds,
): string | null {
	const { tonnes, good } = row.binding;
	const { expiredAtS, outcome } = row.timeline ?? {};
	const seen = row.identifiedAtS !== undefined;
	const cause = causeOf(row);
	if (cause === "failure") {
		if (outcome === "recovered")
			return `Arrived ${when(row.resolvedAtS!)}: the freighter you helped delivered ${tonnes} t of ${good} to ${refinery}.`;
		if (outcome === "towed")
			return `Closed ${when(row.resolvedAtS!)}: the freighter was found disabled and towed home. Its crew is safe; its cargo was not delivered.`;
		return null;
	}
	if (expiredAtS === undefined) return null;
	return `Closed ${when(expiredAtS)}: ${seen ? `salvagers cleared the wreck. ${LOSS_TRACES[cause]}` : "the freighter was never found. Cause unknown."}`;
}

const returned = (tonne: string) => `returned ${tonne}`;
const TONNE: Record<CargoTitle, typeof returned> = {
	lapsed: returned,
	released: (tonne) => `took ${tonne} as the captain's payment`,
	salvage: (tonne) => `kept ${tonne} as salvage`,
	stolen: (tonne) => `sold ${tonne} to a fence`,
};

/** A closed incident in the one line it keeps among the past jobs, with its
 *  age at `nowS`. */
export function incidentPastLine(
	row: MissingShipmentRow,
	refinery: string,
	nowS: number,
): string {
	const when = (atS: number) => agoWords(nowS - atS);
	if (row.phase === "freed")
		return `Closed ${when(row.resolvedAtS!)}: the freighter got away. You fought off its attacker.`;
	const { pod, cargo, recorder } = row.items;
	const settled = cargo.title ? TONNE[cargo.title] : returned;
	const done = [
		pod.state === "handed-over" && "brought the survivor to safety",
		cargo.state === "handed-over" && settled(`1 t of ${row.binding.good}`),
		recorder.state === "handed-over" && "handed in the flight recorder",
	].filter((act) => act !== false);
	if (!done.length) return incidentEndLine(row, refinery, when)!;
	const last = done.pop();
	const acts = done.length ? `${done.join(", ")} and ${last}` : last;
	const rest =
		row.timeline?.expiredAtS === undefined ? "" : " Salvagers took the rest.";
	return `Closed ${when(row.resolvedAtS!)}: the freighter was lost. You ${acts}.${rest}`;
}

/** The repair the pilot's help started, until the freighter arrives. */
export function repairLine(
	row: MissingShipmentRow,
	refinery: string,
): string | null {
	const { aidAtS, outcome } = row.timeline ?? {};
	if (aidAtS === undefined || outcome) return null;
	return `You helped the disabled freighter at ${seconds(aidAtS)}. It is due at ${refinery} at ${seconds(deliveryDueS(row)!)}.`;
}
