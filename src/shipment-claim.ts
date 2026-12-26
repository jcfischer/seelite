import { DERELICT_SALVAGER_S } from "./derelict-slots";
import { lostAtS } from "./incident-attack";
import type { MissingShipmentRow } from "./missing-shipment-state";

export const CARGO_TITLES = [
	"lapsed",
	"released",
	"salvage",
	"stolen",
] as const;

/** What became of the refinery's claim on the tonne. Absent, it still stands. */
export type CargoTitle = (typeof CARGO_TITLES)[number];

/** Whose the tonne still aboard or at the wreck is. */
export type CargoStanding = "claimed" | "survivor" | "abandoned";

/** An unaccepted claim's end. A row from before the timeline never expires. */
export const claimExpiresAtS = (row: MissingShipmentRow): number =>
	row.timeline
		? lostAtS(row) + DERELICT_SALVAGER_S / 2
		: Number.POSITIVE_INFINITY;

const survivorOwed = ({ items, timeline }: MissingShipmentRow) =>
	items.pod.state === "held" ||
	(items.pod.state === "wreck" &&
		// Stryker disable next-line OptionalChaining: only a row with a timeline has a claim that expires
		timeline?.expiredAtS === undefined);

/** A tonne taken while the claim stood stays bound to it until settled. */
export function cargoStanding(
	row: MissingShipmentRow,
	at: number,
): CargoStanding {
	const { state, title } = row.items.cargo;
	const stands =
		row.claim !== undefined ||
		(state === "wreck" ? at < claimExpiresAtS(row) : title !== "lapsed");
	if (stands) return "claimed";
	return survivorOwed(row) ? "survivor" : "abandoned";
}
