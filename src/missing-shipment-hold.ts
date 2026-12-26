import { lostAtS } from "./incident-attack";
import type { MissingShipmentRow } from "./missing-shipment-state";
import { cargoStanding } from "./shipment-claim";
import { entrustedTonnesAboard, type RequestsState } from "./requests";
import type { WorldState } from "./world-state";

/** Custody stays on the incident; these are projections, never a second inventory. */
export function shipmentHeldItems(world?: WorldState) {
	// Stryker disable next-line ArrayDeclaration: an absent world and a placeholder without an incident both flatten to no held items. https://github.com/jcfischer/seelite/issues/1436
	return (world?.galaxies ?? [])
		.flatMap((env) => env.missingShipments)
		.flatMap((r) => {
			const items = SHIPMENT_ITEM_KEYS.filter(
				(key) => r.items[key].state === "held",
			).map((key) => ({
				label: shipmentItemLabel(r, key, world!.gameTime),
				tonnes:
					key === "pod" && r.items.pod.berth
						? 0
						: (SHIPMENT_ITEM_TONNES[key] as number),
			}));
			if (pendingPassage(r))
				items.push({
					label: `Passenger — ${r.items.pod.name}`,
					tonnes: SHIPMENT_ITEM_TONNES.pod,
				});
			return items;
		});
}

/** The accepted, unfinished passage home of this incident's survivor. */
export const pendingPassage = (row: MissingShipmentRow) =>
	row.memory?.promises.find(
		(p) => p.kind === "passage" && p.status === "pending",
	);

export const custodyMassAboard = (
	requests: RequestsState,
	world?: WorldState,
): number =>
	custodyTonnesAboard(requests, world) + occupiedRescueBerths(world).length;

export const occupiedRescueBerths = (world?: WorldState): string[] =>
	(world?.galaxies ?? [])
		.flatMap((g) => g.missingShipments)
		.flatMap((r) => (r.items.pod.berth ? [r.items.pod.berth] : []));

export const shipmentHeldTonnes = (world?: WorldState) =>
	shipmentHeldItems(world).reduce((sum, i) => sum + i.tonnes, 0);

export const SHIPMENT_ITEM_KEYS = ["pod", "cargo", "recorder"] as const;
export const SHIPMENT_ITEM_TONNES = { pod: 1, cargo: 1, recorder: 0 } as const;

const CARGO_PREFIX = {
	claimed: "Claimed",
	survivor: "Captain's",
	abandoned: "Unclaimed",
} as const;

export function shipmentItemLabel(
	row: MissingShipmentRow,
	key: (typeof SHIPMENT_ITEM_KEYS)[number],
	at: number,
): string {
	if (key === "pod" && row.items.pod.berth)
		return `Rescue berth — ${row.items.pod.name}`;
	if (key === "pod") return `Sealed survivor pod — ${row.items.pod.name}`;
	if (key === "cargo")
		return `${CARGO_PREFIX[cargoStanding(row, at)]} ${row.binding.good}`;
	return `Flight recorder — loss ${lostAtS(row).toFixed(0)} s; ${row.cause === "accident" ? "collision" : "incoming fire"}; identification damaged`;
}

/** Non-owned mass aboard, projected from requests and incident custody. */
export const custodyTonnesAboard = (
	requests: RequestsState,
	world: WorldState | undefined,
): number => entrustedTonnesAboard(requests) + shipmentHeldTonnes(world);
