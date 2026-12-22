import type { Holdings, HoldEvent } from "./holdings";
import type { WorldState } from "./world-state";
import { scoopAttempt } from "./raider-wreck";
import { SCOOP_REFUSAL_TEXT } from "./cargo-notice";
import { commanderHold } from "./station-commerce";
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
	const row = world.galaxies[event.galaxyIndex].missingShipment;
	if (event.key !== `${row?.binding.system}:missing-freighter`) return null;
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
		// Stryker disable next-line OptionalChaining: the incident key guard above already excludes an absent row. https://github.com/jcfischer/seelite/issues/1436
		!row?.loss ||
		row.binding.instance !== event.instanceOrdinal ||
		row.identifiedAtS === undefined ||
		event.at < row.binding.lossAtS ||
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
	const label = shipmentItemLabel(row, key);
	if (freeT < tonnes)
		return unchanged(
			`Hold full: ${freeT} t free; ${tonnes} t ${label} must be recovered whole.`,
		);
	const galaxies = [...world.galaxies];
	galaxies[event.galaxyIndex] = {
		...galaxies[event.galaxyIndex],
		missingShipment: {
			...row,
			items: { ...row.items, [key]: { ...row.items[key], state: "held" } },
		},
	};
	return {
		holdings,
		world: { ...world, galaxies },
		signals: {
			wreckScoop: {
				commodity: label,
				tonnes,
				data: key === "recorder",
				leftT: 0,
				freeT,
				refusal: null,
			},
		},
	};
}
