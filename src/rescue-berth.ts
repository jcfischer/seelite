import type { Loadout } from "./loadout";
import { occupiedRescueBerths } from "./missing-shipment-hold";
import type { WorldState } from "./world-state";

export const BERTH_STEPS = ["berth-board", "berth-pod"] as const;
export type BerthStep = (typeof BERTH_STEPS)[number];
export const isBerthStep = (step: string): step is BerthStep =>
	(BERTH_STEPS as readonly string[]).includes(step);

export const freeRescueBerth = (
	world: WorldState,
	loadout: Loadout = {},
): string | undefined =>
	Object.keys(loadout).find(
		(slot) =>
			loadout[slot].module === "rescue-berth" &&
			!occupiedRescueBerths(world).includes(slot),
	);

/** Invalid occupancy falls back to the survivor's sealed pod, preserving custody. */
export function reconcileRescueBerths(
	world: WorldState,
	loadout: Loadout,
): WorldState {
	const used = new Set<string>();
	return {
		...world,
		galaxies: world.galaxies.map((g) => ({
			...g,
			missingShipments: g.missingShipments.map((r) => {
				const slot = r.items.pod.berth;
				// Stryker disable next-line ConditionalExpression: cloning a pod without a berth preserves every serialized value. https://github.com/jcfischer/seelite/issues/1445
				if (!slot) return r;
				if (loadout[slot]?.module === "rescue-berth" && !used.has(slot)) {
					used.add(slot);
					return r;
				}
				const pod = { ...r.items.pod };
				delete pod.berth;
				return { ...r, items: { ...r.items, pod } };
			}),
		})),
	};
}
