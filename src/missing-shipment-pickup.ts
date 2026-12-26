import { stoppedAtS } from "./incident-attack";
import type { Holdings, HoldEvent } from "./holdings";
import type { WorldState } from "./world-state";
import { scoopAttempt } from "./raider-wreck";
import { SCOOP_REFUSAL_TEXT } from "./cargo-notice";
import { commanderHold } from "./station-commerce";
import { withShipment } from "./missing-shipment-rows";
import { cargoStanding } from "./shipment-claim";
import { wreckGone } from "./incident-time";
import {
	SHIPMENT_ITEM_KEYS,
	SHIPMENT_ITEM_TONNES,
	shipmentItemLabel,
	custodyTonnesAboard,
} from "./missing-shipment-hold";

/** The incident owns custody; the production scoop gate owns physical admission. */
export function scoopShipmentItem(
	holdings: Holdings,
	world: WorldState,
	event: Extract<HoldEvent, { kind: "wreck-scoop" }>,
) {
	const row = world.galaxies[event.galaxyIndex].missingShipments.find(
		(r) =>
			r.resolvedAtS === undefined &&
			event.key === `${r.binding.system}:missing-freighter`,
	);
	if (!row) return null;
	const unchanged = (refusal: string | null = null) => ({
		holdings,
		world,
		signals: refusal
			? {
					wreckScoop: {
						commodity: "Wreck item",
						tonnes: 0,
						leftT: 1,
						freeT: 0,
						refusal,
					},
				}
			: {},
	});
	const key = SHIPMENT_ITEM_KEYS[event.containerIndex];
	if (
		!row.loss ||
		row.cause === "failure" ||
		row.binding.instance !== event.instanceOrdinal ||
		row.identifiedAtS === undefined ||
		event.at < stoppedAtS(row) ||
		wreckGone(row, event.at) ||
		!key ||
		row.items[key].state !== "wreck"
	)
		return unchanged();
	const attempt = scoopAttempt(
		event.container,
		event.ship,
		event.gear,
		event.bankE,
	);
	// Stryker disable next-line ConditionalExpression,StringLiteral: skipping this return reaches unchanged(undefined), whose default is the same quiet result; the branch narrows the refusal key. https://github.com/jcfischer/seelite/issues/1436
	if (attempt === "out") return unchanged();
	if (attempt !== "take") return unchanged(SCOOP_REFUSAL_TEXT[attempt]);
	const tonnes = SHIPMENT_ITEM_TONNES[key];
	const hold = commanderHold(
		holdings.commander,
		custodyTonnesAboard(holdings.requests, world),
	);
	const freeT = hold.capacityT - hold.usedT;
	const label = shipmentItemLabel(row, key, event.at);
	if (freeT < tonnes)
		return unchanged(
			`Hold full: ${freeT} t free; ${tonnes} t ${label} must be recovered whole.`,
		);
	const items = {
		...row.items,
		[key]: { ...row.items[key], state: "held" as const },
	};
	if (key === "cargo" && cargoStanding(row, event.at) !== "claimed")
		items.cargo = { ...items.cargo, title: "lapsed" };
	const taken = { ...row, items };
	return {
		holdings,
		world: withShipment(world, event.galaxyIndex, taken),
		signals: {
			wreckScoop: {
				commodity: shipmentItemLabel(taken, key, event.at),
				tonnes,
				data: key === "recorder",
				leftT: 0,
				freeT,
				refusal: null,
			},
		},
	};
}
