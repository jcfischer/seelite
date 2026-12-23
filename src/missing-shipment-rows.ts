import type { MissingShipmentRow } from "./missing-shipment-state";
import type { WorldState } from "./world-state";

export const memoryIncidentId = (
	row: Pick<MissingShipmentRow, "binding">,
): string => {
	const b = row.binding;
	return `${b.galaxy}:${b.key}:${b.instance}:${b.voyage}`;
};

type Incidents = { readonly missingShipments: readonly MissingShipmentRow[] };

export const findShipment = (env: Incidents, incidentId: string) =>
	env.missingShipments.find((row) => memoryIncidentId(row) === incidentId);

/** The one unresolved incident of a system: clues and the wreck match by it. */
export const openShipmentIn = (env: Incidents, system: number) =>
	env.missingShipments.find(
		(row) => row.binding.system === system && row.resolvedAtS === undefined,
	);

/** `world` with the incident that has `row`'s identity replaced by `row`. */
export function withShipment(
	world: WorldState,
	galaxy: number,
	row: MissingShipmentRow,
): WorldState {
	const id = memoryIncidentId(row);
	const galaxies = [...world.galaxies];
	galaxies[galaxy] = {
		...galaxies[galaxy],
		missingShipments: galaxies[galaxy].missingShipments.map((old) =>
			memoryIncidentId(old) === id ? row : old,
		),
	};
	return { ...world, galaxies };
}
