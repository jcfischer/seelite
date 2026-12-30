import { tipsWithheldUntilS } from "./breach-report";
import type { CarrierKey } from "./carrier-key";
import type { Report } from "./conversation";
import { isTrap } from "./false-beacon";
import { generateGalaxy } from "./galaxy";
import {
	recordCarrierRelay,
	recordDestinationReport,
} from "./missing-shipment-clues";
import { memoryIncidentId } from "./missing-shipment-rows";
import type { MissingShipmentRow } from "./missing-shipment-state";
import { generateContents } from "./system";
import { shortageDueAtS, type WorldState } from "./world-state";

function isOverdue(row: MissingShipmentRow, now: number): boolean {
	const { expiredAtS, outcome } = row.timeline ?? {};
	return (
		row.phase === "lost" &&
		!isTrap(row) &&
		row.resolvedAtS === undefined &&
		expiredAtS === undefined &&
		outcome !== "recovered" &&
		outcome !== "towed" &&
		shortageDueAtS(row.binding) <= now
	);
}

function overdueReport(world: WorldState, row: MissingShipmentRow): Report {
	const { galaxy, system, from, to, good } = row.binding;
	const record = generateGalaxy(world.seed, galaxy).systems[system];
	const { stations } = generateContents(record);
	const name = (id: string) => stations.find((s) => s.id === id)!.name;
	return {
		id: `${memoryIncidentId(row)}|overdue`,
		kind: "overdue",
		source: name(to),
		atS: shortageDueAtS(row.binding),
		operands: {
			good: { text: good.toLowerCase(), fact: good },
			origin: { text: name(from), fact: from },
		},
	};
}

const newestFirst = (a: Report, b: Report) => b.atS - a.atS;

/** The overdue loads that a local pilot has heard of: the refinery's own
 *  reports, under the time each load was due. Nobody reports themselves. */
export function localOverdue(
	world: WorldState,
	place: { readonly galaxy: number; readonly system: number },
	pilot: CarrierKey,
	now: number,
): Report[] {
	return world.galaxies[place.galaxy].missingShipments
		.filter(
			(row) =>
				row.binding.system === place.system &&
				row.binding.key !== pilot &&
				isOverdue(row, now),
		)
		.map((row) => overdueReport(world, row))
		.sort(newestFirst);
}

/** The loads a station is itself waiting for, or null while its merchant has
 *  one and will not tell this pilot. */
export function stationOverdue(
	world: WorldState,
	place: {
		readonly galaxy: number;
		readonly system: number;
		readonly stationId: string;
	},
	now: number,
): Report[] | null {
	const env = world.galaxies[place.galaxy];
	const reports = env.missingShipments
		.filter(
			({ binding }) =>
				binding.system === place.system && binding.to === place.stationId,
		)
		.filter((row) => isOverdue(row, now))
		.map((row) => overdueReport(world, row))
		.sort(newestFirst);
	return reports.length > 0 && tipsWithheldUntilS(env, place, now) !== null
		? null
		: reports;
}

/** Who told the pilot: the station itself, or a ship that passed it on. */
export type Teller =
	| { readonly stationId: string }
	| { readonly key: CarrierKey; readonly name: string };

/** `world` once the pilot has been told of an overdue load on the radio: a
 *  station's own report, or a passing ship's relay of it. */
export function hearOverdue(
	world: WorldState,
	place: { readonly galaxy: number; readonly system: number },
	by: Teller,
	now: number,
): WorldState {
	return "stationId" in by
		? recordDestinationReport(world, { ...place, stationId: by.stationId }, now)
		: recordCarrierRelay(world, { ...place, carriers: [by] }, now);
}
