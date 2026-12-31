import {
	type CarrierKey,
	carrierKey,
	isCarrierKey,
	systemIndexOfKey,
} from "./carrier-key";
import { HAIL_RANGE_KM, type SpeakerFacts } from "./conversation";
import { stationsInEarshot } from "./distress";
import { generateGalaxy } from "./galaxy";
import { lostAtS } from "./incident-attack";
import { attackedPos } from "./incident-attack-place";
import { INCIDENT_INTERVENTION_S } from "./incident-time";
import { stationRemembers } from "./known-people";
import { remarkOf } from "./meeting";
import { memoryIncidentId } from "./missing-shipment-rows";
import type { MissingShipmentRow } from "./missing-shipment-state";
import { STATION_LAWFUL } from "./station";
import { generateContents, placeBodies, type Station } from "./system";
import type { GalaxyEnvelope, WorldState } from "./world-state";

export const INCIDENT_REPORT_LIMIT = 48;
/** The pilot's ship, as the holder of a report it has yet to deliver. */
export const COURIER = "courier";

const KINDS = ["mayday", "unanswered"] as const;

export interface IncidentReport {
	incidentId: string;
	system: number;
	source: CarrierKey;
	holder: CarrierKey | typeof COURIER;
	kind: (typeof KINDS)[number];
	atS: number;
}

const slot = (r: IncidentReport) => `${r.holder}|${r.incidentId}|${r.source}`;

const order = (a: IncidentReport, b: IncidentReport) =>
	a.atS - b.atS || slot(a).localeCompare(slot(b), "en");

/**
 * `reports` with `incoming` filed: one for each holder, incident and source, a
 * later observation replacing an earlier one and a repeat changing nothing.
 * Returns `reports` itself when nothing is new.
 */
export function fileReports(
	reports: readonly IncidentReport[],
	incoming: readonly IncidentReport[],
): readonly IncidentReport[] {
	const bySlot = new Map(reports.map((r) => [slot(r), r]));
	for (const report of incoming) {
		const known = bySlot.get(slot(report));
		if (!known || report.atS > known.atS) bySlot.set(slot(report), report);
	}
	const next = [...bySlot.values()].sort(order).slice(-INCIDENT_REPORT_LIMIT);
	return next.every((r) => reports.includes(r)) ? reports : next;
}

function withReports(
	world: WorldState,
	galaxy: number,
	reports: readonly IncidentReport[],
): WorldState {
	const env = world.galaxies[galaxy];
	if (reports === (env.incidentReports ?? NONE)) return world;
	const galaxies = [...world.galaxies];
	galaxies[galaxy] = { ...env, incidentReports: [...reports] };
	return { ...world, galaxies };
}

const NONE: readonly IncidentReport[] = [];
export const reportsOf = (env: GalaxyEnvelope) => env.incidentReports ?? NONE;

const heard = new Map<string, readonly CarrierKey[]>();

function hearers(seed: number, row: MissingShipmentRow): readonly CarrierKey[] {
	const { galaxy, system, lossAtS } = row.binding;
	const id = JSON.stringify([seed, row.binding]);
	const known = heard.get(id);
	// Stryker disable next-line ConditionalExpression: a memo hit and a rebuild name equal stations
	if (known) return known;
	const record = generateGalaxy(seed, galaxy).systems[system];
	const contents = generateContents(record);
	const bodies = placeBodies(contents, lossAtS);
	const from = row.attack
		? attackedPos(seed, { binding: row.binding, attack: {} }, lossAtS)
		: row.loss!.pos;
	const keys = stationsInEarshot(
		contents.stations.map((s) => ({
			key: carrierKey(system, s.localCarrierId),
			type: s.type,
			pos: bodies.find((b) => b.id === s.id)!.pos,
		})),
		from,
		HAIL_RANGE_KM,
	);
	// Stryker disable next-line CallExpression: without the memo the stations are found again
	heard.set(id, keys);
	return keys;
}

const called = (row: MissingShipmentRow) =>
	row.phase !== "scheduled" &&
	row.cause === undefined &&
	!(row.attack?.byPilot && row.attack.endedAtS! <= row.binding.lossAtS);

function observed(
	seed: number,
	row: MissingShipmentRow,
	at: number,
): IncidentReport[] {
	if (!called(row)) return [];
	const unanswered =
		row.timeline?.outcome === "lost" && !row.attack?.byPilot
			? lostAtS(row) + INCIDENT_INTERVENTION_S
			: Number.POSITIVE_INFINITY;
	const silent = unanswered <= at;
	const atS = silent ? unanswered : row.binding.lossAtS;
	return hearers(seed, row).map((station) => ({
		incidentId: memoryIncidentId(row),
		system: row.binding.system,
		source: station,
		holder: station,
		kind: silent ? "unanswered" : "mayday",
		atS,
	}));
}

/** `world` with what its stations have heard by `at`. */
export function hearIncidents(world: WorldState, at: number): WorldState {
	let next = world;
	for (const env of world.galaxies) {
		const incoming = env.missingShipments.flatMap((row) =>
			observed(world.seed, row, at),
		);
		next = withReports(
			next,
			env.galaxyIndex,
			fileReports(reportsOf(env), incoming),
		);
	}
	return next;
}

export interface Berth {
	galaxy: number;
	system: number;
	stationId: string;
}

function stationAt(
	seed: number,
	galaxy: number,
	system: number,
	matches: (s: Station) => boolean,
) {
	const record = generateGalaxy(seed, galaxy).systems[system];
	return generateContents(record).stations.find(matches);
}

/**
 * The pilot's ship as messenger: it files what it carries at the station it
 * has docked at, then takes on what that station heard for itself, to file at
 * the next one. An unlawful station neither gives nor takes a report.
 */
export function visitStation(
	world: WorldState,
	{ galaxy, system, stationId }: Berth,
): WorldState {
	const reports = reportsOf(world.galaxies[galaxy]);
	// Stryker disable next-line ConditionalExpression: with no reports every step below leaves the world as it is
	if (!reports.length) return world;
	const station = stationAt(
		world.seed,
		galaxy,
		system,
		(s) => s.id === stationId,
	);
	if (!station || !STATION_LAWFUL[station.type]) return world;
	const here = carrierKey(system, station.localCarrierId);
	const delivered = reports.filter(
		(r) => r.holder === COURIER && r.source !== here,
	);
	const kept = delivered.length
		? reports.filter((r) => !delivered.includes(r))
		: reports;
	const filed = fileReports(
		kept,
		delivered.map((r) => ({ ...r, holder: here })),
	);
	const picked = fileReports(
		filed,
		filed
			.filter((r) => r.holder === here && r.source === here)
			.map((r) => ({ ...r, holder: COURIER })),
	);
	const told = delivered.length
		? stationRemembers(
				world,
				galaxy,
				here,
				remarkOf("report-carried", world.gameTime),
			)
		: world;
	return withReports(told, galaxy, picked);
}

/** `world` without what the pilot's ship was carrying, for a ship that is lost. */
export function loseRecording(world: WorldState): WorldState {
	let next = world;
	for (const env of world.galaxies) {
		const reports = reportsOf(env);
		const kept = reports.filter((r) => r.holder !== COURIER);
		if (kept.length < reports.length)
			next = withReports(next, env.galaxyIndex, kept);
	}
	return next;
}

export interface Alert {
	incidentId: string;
	system: number;
	atS: number;
}

/** The incidents two stations each heard for themselves. A copy of one
 *  station's report, however often carried, confirms nothing. */
export function galacticAlerts(reports: readonly IncidentReport[]): Alert[] {
	const byIncident = new Map<string, IncidentReport[]>();
	for (const r of reports) {
		if (r.holder !== r.source) continue;
		byIncident.set(r.incidentId, [...(byIncident.get(r.incidentId) ?? []), r]);
	}
	return [...byIncident.values()].flatMap((direct) => {
		const [, second] = direct;
		return second
			? [
					{
						incidentId: second.incidentId,
						system: second.system,
						atS: second.atS,
					},
				]
			: [];
	});
}

export interface Notice {
	text: string;
	source: string;
	atS: number;
}

const HEARD: Record<IncidentReport["kind"], string> = {
	mayday: "Mayday from an unknown freighter under fire",
	unanswered: "An unknown freighter's Mayday went silent, unanswered",
};

function originOf(world: WorldState, galaxy: number, source: CarrierKey) {
	const system = systemIndexOfKey(source);
	const station = stationAt(
		world.seed,
		galaxy,
		system,
		(s) => carrierKey(system, s.localCarrierId) === source,
	)!;
	return station.name;
}

/** The name of the system a report is about. */
export const systemName = (
	world: WorldState,
	galaxy: number,
	system: number,
): string => generateGalaxy(world.seed, galaxy).systems[system].name;

/** The station's own bulletin and the galactic news, newest first. */
export function stationNotices(
	world: WorldState,
	{ galaxy, system, stationId }: Berth,
): Notice[] {
	const reports = reportsOf(world.galaxies[galaxy]);
	const freight = world.galaxies[galaxy].freight;
	// Stryker disable next-line ConditionalExpression: without reports or freight a valid berth has an empty bulletin either way. https://github.com/jcfischer/seelite/issues/1465
	if (!reports.length && !freight) return [];
	const station = stationAt(
		world.seed,
		galaxy,
		system,
		(s) => s.id === stationId,
	)!;
	const here = carrierKey(system, station.localCarrierId);
	const bulletin = reports
		.filter((r) => r.holder === here)
		.map((r) => ({
			text: `${HEARD[r.kind]}, near ${systemName(world, galaxy, r.system)}.`,
			source: `${originOf(world, galaxy, r.source)}${r.source === here ? "" : ", carried here by your ship"}`,
			atS: r.atS,
		}));
	const notice = freight?.stations[here]?.yardNotice;
	if (notice)
		bulletin.push({
			text: "Alloys delivery short after a missed Machinery shipment.",
			source: originOf(world, galaxy, notice.source),
			atS: notice.atS,
		});
	const news = galacticAlerts(reports).map((a) => ({
		text: `Shipping disrupted near ${systemName(world, galaxy, a.system)}. Two stations confirm it.`,
		source: "Galactic news",
		atS: a.atS,
	}));
	return [...bulletin, ...news].sort((a, b) => b.atS - a.atS);
}

/** What a station's radio can answer from, newest first. */
export function stationReportFacts(
	world: WorldState,
	galaxy: number,
	station: string,
): SpeakerFacts {
	const reports = reportsOf(world.galaxies[galaxy])
		.filter((r) => r.holder === station)
		.reverse()
		.map((r) => ({
			id: `${r.incidentId}|${r.source}|${r.kind}`,
			source: originOf(world, galaxy, r.source),
			atS: r.atS,
			operands: { heard: { text: HEARD[r.kind], fact: r.kind } },
		}));
	return { own: {}, record: {}, reports, found: new Set() };
}

const within = (v: unknown, from: number, to: number) =>
	typeof v === "number" && v >= from && v <= to;

const FIELDS = ["incidentId", "system", "source", "holder", "kind", "atS"];

function namesStation(seed: number, galaxy: number, key: CarrierKey) {
	const system = systemIndexOfKey(key);
	const station =
		system < generateGalaxy(seed, galaxy).systems.length
			? stationAt(
					seed,
					galaxy,
					system,
					(s) => carrierKey(system, s.localCarrierId) === key,
				)
			: undefined;
	return station !== undefined && STATION_LAWFUL[station.type];
}

function isReport(raw: unknown, now: number): raw is IncidentReport {
	if (!raw) return false;
	if (Object.keys(raw).some((k) => !FIELDS.includes(k))) return false;
	const r = raw as IncidentReport;
	return (
		typeof r.incidentId === "string" &&
		r.incidentId.length > 0 &&
		r.incidentId.length <= 128 &&
		Number.isSafeInteger(r.system) &&
		within(r.system, 0, 255) &&
		isCarrierKey(r.source) &&
		(r.holder === COURIER || isCarrierKey(r.holder)) &&
		KINDS.includes(r.kind) &&
		within(r.atS, 0, now)
	);
}

export function parseIncidentReports(
	raw: unknown,
	now: number,
	seed: number,
	galaxy: number,
): IncidentReport[] | undefined {
	if (raw === undefined) return undefined;
	if (
		!Array.isArray(raw) ||
		raw.length > INCIDENT_REPORT_LIMIT ||
		!raw.every((r) => isReport(r, now)) ||
		new Set(raw.map(slot)).size !== raw.length ||
		!raw
			.flatMap((r) =>
				r.holder === COURIER ? [r.source] : [r.source, r.holder],
			)
			.every((key) => namesStation(seed, galaxy, key))
	)
		throw new Error("incident reports: inconsistent record");
	return structuredClone(raw);
}
