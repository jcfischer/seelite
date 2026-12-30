import { tipsWithheldUntilS } from "./breach-report";
import { type CarrierKey, carrierKey, systemIndexOfKey } from "./carrier-key";
import type { Report } from "./conversation";
import { isTrap } from "./false-beacon";
import { type IncidentReport, reportsOf, systemName } from "./incident-reports";
import type { ContentsQuery } from "./inter-system-traffic";
import {
	recordCarrierRelay,
	recordDestinationReport,
} from "./missing-shipment-clues";
import { findShipment, memoryIncidentId } from "./missing-shipment-rows";
import type { MissingShipmentRow } from "./missing-shipment-state";
import type { DockVisit } from "./pilot-voyage";
import type { Station } from "./system";
import {
	type GalaxyEnvelope,
	shortageDueAtS,
	type WorldState,
} from "./world-state";

function isOverdue(row: MissingShipmentRow, now: number): boolean {
	const { aidAtS, expiredAtS, outcome } = row.timeline ?? {};
	return (
		row.phase === "lost" &&
		!isTrap(row) &&
		row.resolvedAtS === undefined &&
		aidAtS === undefined &&
		expiredAtS === undefined &&
		outcome !== "recovered" &&
		outcome !== "towed" &&
		shortageDueAtS(row.binding) <= now
	);
}

function boundStation(
	contentsFor: ContentsQuery,
	{ binding }: MissingShipmentRow,
	end: "from" | "to",
): Station {
	const { stations } = contentsFor(binding.system);
	return stations.find((s) => s.id === binding[end])!;
}

function overdueReport(
	contentsFor: ContentsQuery,
	row: MissingShipmentRow,
): Report {
	const { system, from, good } = row.binding;
	return {
		id: `${memoryIncidentId(row)}|overdue`,
		kind: "overdue",
		system,
		source: boundStation(contentsFor, row, "to").name,
		atS: shortageDueAtS(row.binding),
		operands: {
			good: { text: good.toLowerCase(), fact: good },
			origin: {
				text: boundStation(contentsFor, row, "from").name,
				fact: from,
			},
		},
	};
}

const newestFirst = (a: Report, b: Report) => b.atS - a.atS;

/** The pilot of an ordinary ship, and the docks it has been to on this voyage. */
export interface Hearer {
	readonly galaxy: number;
	readonly system: number;
	readonly key: CarrierKey;
	readonly isLocal: boolean;
	readonly docks: readonly DockVisit[];
}

function heardOverdue(
	contentsFor: ContentsQuery,
	{ system, isLocal, docks }: Hearer,
	row: MissingShipmentRow,
): boolean {
	const { binding } = row;
	if (isLocal && binding.system === system) return true;
	const refinery = boundStation(contentsFor, row, "to");
	const key = carrierKey(binding.system, refinery.localCarrierId);
	return docks.some(
		({ station, untilS }) =>
			station === key && shortageDueAtS(binding) <= untilS,
	);
}

function takenAt(
	env: GalaxyEnvelope,
	{ station, untilS }: DockVisit,
): IncidentReport[] {
	return reportsOf(env)
		.filter(({ source }) => source === station)
		.flatMap((report) => {
			if (report.atS <= untilS) return [report];
			const row = findShipment(env, report.incidentId);
			return row && row.binding.lossAtS <= untilS
				? [{ ...report, kind: "mayday" as const, atS: row.binding.lossAtS }]
				: [];
		});
}

function carriedCalls(
	world: WorldState,
	contentsFor: ContentsQuery,
	{ galaxy, key, docks }: Hearer,
): Report[] {
	const env = world.galaxies[galaxy];
	const latest = new Map<string, IncidentReport>();
	for (const report of docks.flatMap((dock) => takenAt(env, dock))) {
		const row = findShipment(env, report.incidentId);
		if (row?.binding.key === key && !isTrap(row)) continue;
		const known = latest.get(report.incidentId);
		if (!known || report.atS > known.atS) latest.set(report.incidentId, report);
	}
	const nameOf = (source: CarrierKey) => {
		const at = systemIndexOfKey(source);
		return contentsFor(at).stations.find(
			(s) => carrierKey(at, s.localCarrierId) === source,
		)!.name;
	};
	return [...latest.values()].map(
		({ incidentId, kind, system, source, atS }) => ({
			id: `${incidentId}|${kind}`,
			kind,
			system,
			source: nameOf(source),
			atS,
			operands: {
				system: { text: systemName(world, galaxy, system), fact: system },
			},
		}),
	);
}

/** What a ship can pass on, newest first, each report under its own station and
 *  time: the distress calls that a station heard before the ship last left it,
 *  and the loads a refinery still waits for. Local ships know their own
 *  refinery's loads from the time each was due. Nobody reports themselves. */
export function shipReports(
	world: WorldState,
	contentsFor: ContentsQuery,
	hearer: Hearer,
	now: number,
): Report[] {
	const overdue = world.galaxies[hearer.galaxy].missingShipments
		.filter(
			(row) =>
				row.binding.key !== hearer.key &&
				isOverdue(row, now) &&
				heardOverdue(contentsFor, hearer, row),
		)
		.map((row) => overdueReport(contentsFor, row));
	return [...carriedCalls(world, contentsFor, hearer), ...overdue].sort(
		newestFirst,
	);
}

/** The loads a station is itself waiting for, or null while its merchant has
 *  one and will not tell this pilot. */
export function stationOverdue(
	world: WorldState,
	contentsFor: ContentsQuery,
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
		.map((row) => overdueReport(contentsFor, row))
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
