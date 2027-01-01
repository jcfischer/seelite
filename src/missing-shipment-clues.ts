import { tipsWithheldUntilS } from "./breach-report";
import { lostAtS } from "./incident-attack";
import type { ShipmentCareerAction } from "./missing-shipment-careers";
import { type CarrierKey, carrierKey } from "./carrier-key";
import { readDeficit } from "./deficits";
import { targetAgeLabel } from "./display-contact";
import { DOMAIN } from "./domains";
import { memoryIncidentId, openShipmentIn } from "./missing-shipment-rows";
import { generateGalaxy } from "./galaxy";
import { DERELICT_VISUAL_FLOOR_KM } from "./long-range-scanner";
import {
	type MissingShipmentRow,
	type ShipmentChannel,
} from "./missing-shipment-state";
import { anchorFor } from "./incident-resume";
import { mix, seededRand } from "./rng";
import { makeSystem } from "./sim";
import { length } from "./vec3";
import {
	recordShipmentClue,
	shortageDueAtS,
	type WorldState,
} from "./world-state";

export const BEACON_SPREAD_KM = DERELICT_VISUAL_FLOOR_KM;
export const SEGMENT_SPREAD_KM = 3 * BEACON_SPREAD_KM;
/** The width of the beacon area of a loss far from every body, which is read in millions of km. */
export const FAR_BEACON_SPREAD_KM = 200_000;
const MILLION_KM = 1e6;

export type ShipmentRegionLevel = "corridor" | "segment" | "beacon";

const LEVELS: readonly ShipmentRegionLevel[] = [
	"corridor",
	"segment",
	"beacon",
];
const CHANNEL_LEVEL: Record<ShipmentChannel, ShipmentRegionLevel> = {
	report: "corridor",
	relay: "segment",
	sweep: "beacon",
};

export interface ShipmentBand {
	loKm: number;
	hiKm: number;
}

export interface ShipmentLead {
	incidentId?: string;
	actions?: ShipmentCareerAction[];
	system: number;
	level: ShipmentRegionLevel;
	title: string;
	detail: string;
	region: string;
	band: ShipmentBand | null;
	sources: { channel: ShipmentChannel; source: string; atS: number }[];
	report: string | null;
}

interface Places {
	from: string;
	to: string;
	anchorId: string;
	anchor: string;
	toCarrierId: string;
	segment: ShipmentBand;
	beacon: ShipmentBand;
}

type Bands = Pick<Places, "segment" | "beacon">;

function nearBands(km: number, rand: () => number): Bands {
	const beaconLo = Math.max(0, Math.floor(km - rand() * BEACON_SPREAD_KM));
	const slack = SEGMENT_SPREAD_KM - BEACON_SPREAD_KM;
	const segmentLo = Math.max(0, beaconLo - Math.floor(rand() * (slack + 1)));
	return {
		beacon: { loKm: beaconLo, hiKm: beaconLo + BEACON_SPREAD_KM + 1 },
		segment: { loKm: segmentLo, hiKm: segmentLo + SEGMENT_SPREAD_KM + 1 },
	};
}

function farBands(km: number, rand: () => number): Bands {
	const wide = FAR_BEACON_SPREAD_KM;
	const beaconLo = Math.floor(km / wide) * wide;
	const segmentLo = Math.max(0, beaconLo - Math.floor(rand() * 3) * wide);
	return {
		beacon: { loKm: beaconLo, hiKm: beaconLo + wide },
		segment: { loKm: segmentLo, hiKm: segmentLo + 3 * wide },
	};
}

const knownPlaces = new Map<string, Places>();

function places(world: WorldState, row: MissingShipmentRow): Places {
	const b = row.binding;
	const pos = row.loss!.pos;
	const id = JSON.stringify([world.seed, b, pos]);
	const known = knownPlaces.get(id);
	// Stryker disable next-line ConditionalExpression: a memo hit and a rebuild give equal places
	if (known) return known;
	const record = generateGalaxy(world.seed, b.galaxy).systems[b.system];
	const system = makeSystem(record, lostAtS(row));
	const anchored = anchorFor(system.bodies, pos, system.contents.star.id);
	const km = length(anchored.offset);
	const rand = seededRand(
		mix(mix(b.systemSeed >>> 0, DOMAIN.SHIPMENT_CLUE), b.voyage + 1),
	);
	const bands =
		anchored.bodyId === system.contents.star.id
			? farBands(km, rand)
			: nearBands(km, rand);
	const name = (bodyId: string) =>
		system.bodies.find((body) => body.id === bodyId)!.name;
	const found = {
		from: name(b.from),
		to: name(b.to),
		anchorId: anchored.bodyId,
		anchor: name(anchored.bodyId),
		toCarrierId: system.contents.stations.find((st) => st.id === b.to)!
			.localCarrierId,
		...bands,
	};
	// Stryker disable next-line CallExpression: without the memo the places are rebuilt equal
	knownPlaces.set(id, found);
	return found;
}

function openIncident(world: WorldState, galaxy: number, system: number) {
	const row = openShipmentIn(world.galaxies[galaxy], system);
	return row?.loss && row.identifiedAtS === undefined ? row : null;
}

export const bandFrom = ({ loKm, hiKm }: ShipmentBand, anchor: string) =>
	hiKm >= MILLION_KM
		? `${(loKm / MILLION_KM).toFixed(1)}–${(hiKm / MILLION_KM).toFixed(1)} million km from ${anchor}`
		: `${loKm}–${hiKm} km from ${anchor}`;

export interface BeaconArea extends ShipmentBand {
	anchorId: string;
}

/** The area a sweep of this system hears the damaged beacon in, or null. */
export function beaconArea(
	world: WorldState,
	galaxy: number,
	system: number,
): BeaconArea | null {
	const row = openIncident(world, galaxy, system);
	if (!row) return null;
	const { anchorId, beacon } = places(world, row);
	return { anchorId, ...beacon };
}

function recordHeardReport(
	world: WorldState,
	heard: {
		galaxy: number;
		system: number;
		channel: "report" | "relay";
		station?: string;
		carriers?: readonly { key: CarrierKey; name: string }[];
	},
	at: number,
): WorldState {
	const { galaxy, system, channel, station, carriers } = heard;
	const row = openIncident(world, galaxy, system);
	if (
		!row ||
		(station !== undefined && row.binding.to !== station) ||
		at < shortageDueAtS(row.binding)
	)
		return world;
	const report = `${places(world, row).to} refinery report`;
	let source = report;
	if (carriers) {
		const carrier = carriers.find((c) => c.key !== row.binding.key);
		if (!carrier) return world;
		source = `${report}, relayed by ${carrier.name}`;
	}
	return recordShipmentClue(
		world,
		galaxy,
		memoryIncidentId(row),
		{ channel, source, atS: shortageDueAtS(row.binding), heardAtS: at },
		at,
	);
}

/** The refinery's merchant tells a docked pilot of an overdue shipment, unless
 *  the pilot has lost their trust. */
export function recordDestinationReport(
	world: WorldState,
	docked: { galaxy: number; system: number; stationId: string },
	at: number,
): WorldState {
	if (tipsWithheldUntilS(world.galaxies[docked.galaxy], docked, at) !== null)
		return world;
	return recordHeardReport(
		world,
		{
			galaxy: docked.galaxy,
			system: docked.system,
			channel: "report",
			station: docked.stationId,
		},
		at,
	);
}

/** The first local carrier in contact passes the refinery's report on, under
 *  the report's own time. It saw nothing itself. */
export function recordCarrierRelay(
	world: WorldState,
	heard: {
		galaxy: number;
		system: number;
		carriers: readonly { key: CarrierKey; name: string }[];
	},
	at: number,
): WorldState {
	return recordHeardReport(world, { ...heard, channel: "relay" }, at);
}

export function recordBeaconSweep(
	world: WorldState,
	galaxy: number,
	system: number,
	at: number,
): WorldState {
	const row = openIncident(world, galaxy, system);
	if (!row) return world;
	return recordShipmentClue(
		world,
		galaxy,
		memoryIncidentId(row),
		{
			channel: "sweep",
			source: "own sensors, damaged beacon",
			atS: at,
			heardAtS: at,
		},
		at,
	);
}

const clues = (row: MissingShipmentRow) =>
	row.observations.flatMap(({ channel, source, atS, heardAtS }) =>
		channel ? [{ channel, source, atS, heardAtS: heardAtS ?? atS }] : [],
	);

function destinationReport(
	world: WorldState,
	row: MissingShipmentRow,
	route: string,
): string {
	const b = row.binding;
	if (b.loadedAtS !== undefined) return route;
	const short = Math.round(
		readDeficit(
			world.galaxies[b.galaxy].deficits,
			carrierKey(b.system, places(world, row).toCarrierId),
			b.good,
			world.gameTime / 60,
		),
	);
	const notice =
		short > 0
			? `This market is short of ${b.good} by ${short} t.`
			: `This market has since made up its ${b.good}.`;
	return `${route} ${notice}`;
}

/** What the pilot has heard, one lead for each incident still to search for. */
export function shipmentLeads(
	world: WorldState,
	galaxy: number,
	here: { system: number; stationId: string | null } | null = null,
	includeIdentified = false,
): (ShipmentLead & { incidentId: string })[] {
	return world.galaxies[galaxy].missingShipments.flatMap((row) => {
		if (!includeIdentified && row.identifiedAtS !== undefined) return [];
		const lead = leadFor(world, row, here);
		return lead ? [{ ...lead, incidentId: memoryIncidentId(row) }] : [];
	});
}

const BEACON_LISTED = "Its distress beacon is on the Navigation list.";

const foundLine = ({ cause }: MissingShipmentRow) =>
	cause === "failure"
		? "Disabled freighter found by approach."
		: "Wreck identified by approach.";

function leadFor(
	world: WorldState,
	row: MissingShipmentRow,
	here: { system: number; stationId: string | null } | null,
): ShipmentLead | null {
	// Stryker disable next-line ConditionalExpression: a row without a loss carries no clue to lead with
	if (!row.loss || row.timeline?.expiredAtS !== undefined) return null;
	if (row.cause === "failure" && row.resolvedAtS !== undefined) return null;
	const heard = clues(row);
	if (!heard.length) return null;
	const b = row.binding;
	const p = places(world, row);
	const level =
		LEVELS[
			Math.max(...heard.map((c) => LEVELS.indexOf(CHANNEL_LEVEL[c.channel])))
		];
	const reported = heard.some((c) => c.channel !== "sweep");
	const band =
		level === "corridor" || row.identifiedAtS !== undefined ? null : p[level];
	const away = band && bandFrom(band, p.anchor);
	const region = {
		corridor: `Route corridor, ${p.from} to ${p.to}`,
		segment:
			p.anchorId === b.to
				? `Final approach to ${p.to}, ${away}`
				: `Route segment, ${away}`,
		beacon: `Damaged beacon area, ${away}`,
	}[level];
	const route = `${b.tonnes} t of ${b.good} from ${p.from} never arrived. Last route ${p.from} → ${p.to}.`;
	const atDestination =
		here?.system === b.system &&
		here.stationId === b.to &&
		reported &&
		tipsWithheldUntilS(
			world.galaxies[b.galaxy],
			{ system: b.system, stationId: b.to },
			world.gameTime,
		) === null;
	const listed = here?.system === b.system && row.identifiedAtS === undefined;
	return {
		system: b.system,
		level,
		title: reported ? `Overdue: ${b.good}` : "Damaged beacon",
		detail: `${reported ? route : "A damaged beacon, ship and cargo unknown."}${listed ? ` ${BEACON_LISTED}` : ""}`,
		region: row.identifiedAtS === undefined ? region : foundLine(row),
		band,
		sources: heard.map(({ channel, source, atS }) => ({
			channel,
			source,
			atS,
		})),
		report: atDestination ? destinationReport(world, row, route) : null,
	};
}

/** The relayed reports on the Communications log, at the time each was heard. */
export function relayLogLines(
	world: WorldState,
	galaxy: number,
	system: number,
): { at: number; text: string }[] {
	return world.galaxies[galaxy].missingShipments
		.filter((row) => row.binding.system === system)
		.flatMap((row) =>
			clues(row)
				.filter((c) => c.channel === "relay")
				.map((c) => ({
					at: c.heardAtS,
					text: `${c.source}: ${row.binding.good} from ${places(world, row).from} is overdue. Report ${targetAgeLabel(c.heardAtS - c.atS)} old.`,
				})),
		);
}
