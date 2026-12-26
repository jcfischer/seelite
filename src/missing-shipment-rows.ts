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

/** Whether the pilot has been told of this loss, by report, relay or sweep. */
export const heardOf = (row: Pick<MissingShipmentRow, "observations">) =>
	row.observations.some((o) => o.channel !== undefined);

/** The envelope with the incident matching row's identity replaced. */
export function replaceShipment<T extends Incidents>(
	env: T,
	row: MissingShipmentRow,
): T {
	const id = memoryIncidentId(row);
	return {
		...env,
		missingShipments: env.missingShipments.map((old) =>
			memoryIncidentId(old) === id ? row : old,
		),
	};
}

/** `world` with the incident that has `row`'s identity replaced by `row`. */
export function withShipment(
	world: WorldState,
	galaxy: number,
	row: MissingShipmentRow,
): WorldState {
	const galaxies = [...world.galaxies];
	galaxies[galaxy] = replaceShipment(galaxies[galaxy], row);
	return { ...world, galaxies };
}
