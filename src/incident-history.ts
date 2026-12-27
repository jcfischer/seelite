import { causeOf } from "./incident-cause";
import { deliveryDueS } from "./incident-time";
import type { MissingShipmentRow } from "./missing-shipment-state";

const seconds = (atS: number) => `${Math.round(atS)} s`;

const LOSS_TRACES = {
	piracy: "Lost to incoming fire; attacker unidentified.",
	accident: "Lost in a collision; no attacker recorded.",
} as const;

/** How an incident ended when its time ran out or its ship arrived, in one
 *  dated line, or null while it is open or when the pilot recovered it all. */
export function incidentEndLine(
	row: MissingShipmentRow,
	refinery: string,
): string | null {
	const { tonnes, good } = row.binding;
	const { expiredAtS, outcome } = row.timeline ?? {};
	const seen = row.identifiedAtS !== undefined;
	const cause = causeOf(row);
	if (cause === "failure") {
		if (outcome === "recovered")
			return `Arrived at ${seconds(row.resolvedAtS!)}: the freighter you helped delivered ${tonnes} t of ${good} to ${refinery}.`;
		if (outcome === "towed")
			return `Closed at ${seconds(row.resolvedAtS!)}: the freighter was found disabled and towed home. Its crew is safe; its cargo was not delivered.`;
		return null;
	}
	if (expiredAtS === undefined) return null;
	return `Closed at ${seconds(expiredAtS)}: ${seen ? `salvagers cleared the wreck. ${LOSS_TRACES[cause]}` : "the freighter was never found. Cause unknown."}`;
}

const TONNE = {
	returned: (tonne: string) => `returned ${tonne}`,
	released: (tonne: string) => `took ${tonne} as the captain's payment`,
	salvage: (tonne: string) => `kept ${tonne} as salvage`,
	stolen: (tonne: string) => `sold ${tonne} to a fence`,
};

/** A closed incident in the one dated line it keeps among the past jobs. */
export function incidentPastLine(
	row: MissingShipmentRow,
	refinery: string,
): string {
	const { pod, cargo, recorder } = row.items;
	const title = (cargo.title ?? "returned") as keyof typeof TONNE;
	const done = [
		pod.state === "handed-over" && "brought the survivor to safety",
		cargo.state === "handed-over" && TONNE[title](`1 t of ${row.binding.good}`),
		recorder.state === "handed-over" && "handed in the flight recorder",
	].filter((act) => act !== false);
	if (!done.length) return incidentEndLine(row, refinery)!;
	const last = done.pop();
	const acts = done.length ? `${done.join(", ")} and ${last}` : last;
	const rest =
		row.timeline?.expiredAtS === undefined ? "" : " Salvagers took the rest.";
	return `Closed at ${seconds(row.resolvedAtS!)}: the freighter was lost. You ${acts}.${rest}`;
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
