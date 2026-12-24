/** System-scale sensor provenance (node #482). No knowledge writer, position,
 * contact or target is exposed by this module. */
import { carrierKey } from "./carrier-key";
import { derelictSlots } from "./derelict-slots";
import {
	discoverableFields,
	discoverableId,
	discoveryKey,
	type FieldDiscoveries,
	fieldIsKnown,
} from "./field-discovery";
import { generateGalaxy, type SystemRecord } from "./galaxy";
import { type BeaconArea, beaconArea } from "./missing-shipment-clues";
import { relayActive } from "./pirate-relay";
import { raiderLegMeetChance, raiderSlots } from "./raider-slots";
import { relayPlan, relaySlot } from "./relay-slot"; // glossary-ignore: slot
import { generateContents, placeBodies, type SystemContents } from "./system";
import {
	DEATH_WRECK_ID,
	effectiveCarrier,
	effectiveDerelict,
	type WorldState,
} from "./world-state";

export const SWEEP_CHARGE_S = 10;
export const SWEEP_STALE_S = 3600;
export interface SweepContext {
	fitted: boolean;
	flying: boolean;
	cruise: boolean;
}
export interface SweepCharge {
	startedAt: number;
}
export const sweepRemainingS = (
	charge: SweepCharge | null,
	now: number,
): number | null =>
	charge
		? Math.max(0, Math.ceil(SWEEP_CHARGE_S - (now - charge.startedAt)))
		: null;
export const sweepRefusal = (c: SweepContext): string | null =>
	!c.fitted
		? "Long-Range Scanner required"
		: !c.flying
			? "Launch to sweep"
			: c.cruise
				? "Leave cruise to sweep"
				: null;
export const beginSweep = (
	charge: SweepCharge | null,
	now: number,
	context: SweepContext,
): SweepCharge | null =>
	sweepRefusal(context) ? null : (charge ?? { startedAt: now });
export function stepSweep(
	charge: SweepCharge | null,
	now: number,
	context: SweepContext,
): { charge: SweepCharge | null; completed: boolean } {
	if (!charge || sweepRefusal(context))
		return { charge: null, completed: false };
	const completed = now - charge.startedAt >= SWEEP_CHARGE_S;
	return { charge: completed ? null : charge, completed };
}

/** Named areas, never point geometry. A wreck reads as system-space: node
 * #732 gave a derelict a pose beside a planet or moon (`derelictPose`), but the
 * sweep does not name that body; it is deliberately broad. Raider pressure
 * without an outpost reads as the system's cruise lanes (node #769): a cruise
 * leg is the only place the leg law brings a raider. */
export type SweepRegion =
	| { kind: "station-surrounds"; stationId: string }
	| { kind: "system-space" }
	| { kind: "cruise-lanes" }
	| ({ kind: "beacon-area" } & BeaconArea);

/** How much raider pressure a sweep read, as a bucket and never a count
 * (node #769; #468 D5: "a region of pressure, not a roster of ships"). */
export type PressureStrength = "light" | "moderate" | "heavy";
export const PRESSURE_STRENGTHS: readonly PressureStrength[] = [
	"light",
	"moderate",
	"heavy",
];
/** Bucket edges on `raiderLegMeetChance`. At full strength they split the
 * governments 0–2 heavy, 3–5 moderate, 6–7 light; each down slot can drop a
 * system a bucket. Every reachable chance sits clear of both edges
 * (`tests/system-sweep.test.ts`), so float rounding cannot pick a bucket. */
export const PRESSURE_HEAVY_CHANCE = 0.44;
export const PRESSURE_MODERATE_CHANCE = 0.28;
export function pressureStrength(
	government: number,
	operational: number,
): PressureStrength {
	const chance = raiderLegMeetChance(government, operational);
	return chance >= PRESSURE_HEAVY_CHANCE
		? "heavy"
		: chance >= PRESSURE_MODERATE_CHANCE
			? "moderate"
			: "light";
}
/** The save version whose pressure rows carry a strength. A pressure row read
 * from an older save keeps its region as observed and loads with `null`: its
 * strength was never recorded, and today's slots cannot say what it was. */
export const SWEEP_STRENGTH_SCHEMA = 15;
/** The save version that admits a damaged beacon reading (node #1517). */
export const SWEEP_BEACON_SCHEMA = 24;
const BEACON_SUBJECT = "beacon";

export interface SweepReading {
	id: string;
	galaxyIndex: number;
	systemIndex: number;
	kind: "relay" | "wreck" | "pressure" | "field" | "beacon";
	source: "own-sensors";
	observedAt: number;
	region: SweepRegion;
	/** Pressure rows only, recorded at observation like the region. */
	strength?: PressureStrength | null;
}
const readingId = (galaxy: number, system: number, subject: string) =>
	`sweep:${galaxy}:${system}:${subject}`;

/** Generated subjects and the region each reports in this build.
 * Their carrier identities are persistence rows, never docking berths. */
type SweepSubject =
	| {
			kind: "field";
			subject: string;
			region: { kind: "system-space" };
	  }
	| {
			kind: Exclude<SweepReading["kind"], "field" | "beacon">;
			subject: string;
			region: SweepRegion;
			carriers: ReturnType<typeof raiderSlots>;
	  };
function nextBeltSite(
	record: SystemRecord,
	contents: SystemContents,
	known: FieldDiscoveries,
) {
	return discoverableFields(record, contents).find(
		(p) => p.kind === "belt-site" && !fieldIsKnown(known, record.index, p),
	);
}
export function recordBeltSweep(
	world: WorldState,
	galaxy: number,
	system: number,
): WorldState {
	const record = generateGalaxy(world.seed, galaxy).systems[system];
	const known = world.galaxies[galaxy].fieldDiscoveries;
	const site = nextBeltSite(record, generateContents(record), known);
	if (!site) return world;
	const fieldDiscoveries = [...known, discoveryKey(system, site.id)];
	return {
		...world,
		galaxies: world.galaxies.map((g, i) =>
			i === galaxy ? { ...g, fieldDiscoveries } : g,
		),
	};
}
function sweepSubjects(
	record: SystemRecord,
	contents: SystemContents,
	known: FieldDiscoveries = [],
): SweepSubject[] {
	const subjects: SweepSubject[] = [];
	const next = nextBeltSite(record, contents, known);
	for (const field of discoverableFields(record, contents))
		if (field.kind !== "belt-site" || field === next)
			subjects.push({
				kind: "field",
				subject: field.id,
				region: { kind: "system-space" },
			});
	const plan = relayActive(record) ? relayPlan(contents, record.seed) : null;
	if (plan)
		subjects.push({
			kind: "relay",
			subject: "relay-00",
			region: { kind: "station-surrounds", stationId: plan.watchedStationId },
			carriers: [relaySlot(record.index)], // glossary-ignore: slot
		});
	for (const carrier of derelictSlots(record.index, record.government))
		subjects.push({
			kind: "wreck",
			subject: carrier.localCarrierId,
			region: { kind: "system-space" },
			carriers: [carrier],
		});
	subjects.push({
		kind: "wreck",
		subject: DEATH_WRECK_ID,
		region: { kind: "system-space" },
		carriers: [
			{
				localCarrierId: DEATH_WRECK_ID,
				key: carrierKey(record.index, DEATH_WRECK_ID),
			},
		],
	});
	const raiders = raiderSlots(record.index, record.government);
	if (raiders.length) {
		const outpost = contents.stations.find((s) => s.type === "outpost");
		subjects.push({
			kind: "pressure",
			subject: "pressure",
			carriers: raiders,
			region: outpost
				? { kind: "station-surrounds", stationId: outpost.id }
				: { kind: "cruise-lanes" },
		});
	}
	return subjects;
}

/** Read live sources only after the charge completes. No disabled home-berth
 * carrier is a source. Pressure is one regional reading, never a ship roster:
 * its strength reads the same operational slots that decide whether it appears,
 * and records only the bucket. */
export function sweepSources(
	world: WorldState,
	galaxyIndex: number,
	systemIndex: number,
): SweepReading[] {
	const record = generateGalaxy(world.seed, galaxyIndex).systems[systemIndex];
	const contents = generateContents(record);
	const env = world.galaxies[galaxyIndex];
	const now = world.gameTime;
	const readings: SweepReading[] = [];
	for (const s of sweepSubjects(record, contents, env.fieldDiscoveries)) {
		const live =
			s.kind === "field"
				? 1
				: s.carriers.filter((c) =>
						s.kind === "wreck"
							? effectiveDerelict(world, galaxyIndex, c.key, now).condition ===
								"destroyed"
							: effectiveCarrier(env, c.key, now).condition === "operational",
					).length;
		if (live === 0) continue;
		const reading: SweepReading = {
			id: readingId(galaxyIndex, systemIndex, s.subject),
			galaxyIndex,
			systemIndex,
			kind: s.kind,
			source: "own-sensors",
			observedAt: now,
			region: s.region,
		};
		if (s.kind === "pressure")
			reading.strength = pressureStrength(record.government, live);
		readings.push(reading);
	}
	readings.sort((a, b) => a.id.localeCompare(b.id));
	const area = beaconArea(world, galaxyIndex, systemIndex);
	if (area)
		readings.unshift({
			id: readingId(galaxyIndex, systemIndex, BEACON_SUBJECT),
			galaxyIndex,
			systemIndex,
			kind: "beacon",
			source: "own-sensors",
			observedAt: now,
			region: { kind: "beacon-area", ...area },
		});
	return readings;
}

/** A new reading replaces this system's reports, including absences (S22).
 * Between deliberate sweeps old rows remain unchanged, even if a source dies. */
export const replaceSystemReadings = (
	old: readonly SweepReading[],
	found: readonly SweepReading[],
	galaxyIndex: number,
	systemIndex: number,
): SweepReading[] => [
	...old.filter(
		(r) => r.galaxyIndex !== galaxyIndex || r.systemIndex !== systemIndex,
	),
	...found,
];

const READING_KEYS = [
	"galaxyIndex",
	"id",
	"kind",
	"observedAt",
	"region",
	"source",
	"systemIndex",
];

/** A saved pressure row's strength agrees with the build that recorded it. A
 * recorded strength was read by a build that names the cruise lanes, so it
 * never stands beside system space; a `null` one is a migrated row, which
 * predates the cruise lanes and so never names them. */
function validStrength(r: SweepReading): boolean {
	if (r.strength === null) return r.region?.kind !== "cruise-lanes";
	return (
		PRESSURE_STRENGTHS.includes(r.strength as PressureStrength) &&
		r.region?.kind !== "system-space"
	);
}

/** Historical provenance can predate current placement. Check its area shape
 * and station reference, never compare it with today's generated region. */
function validRegion(
	value: unknown,
	contents: SystemContents,
	cruiseLanes: boolean,
): value is SweepRegion {
	if (!value || typeof value !== "object" || Array.isArray(value)) return false;
	const region = value as SweepRegion;
	if (
		region.kind === "system-space" ||
		(cruiseLanes && region.kind === "cruise-lanes")
	)
		return Object.keys(region).join() === "kind";
	return (
		region.kind === "station-surrounds" &&
		Object.keys(region).sort().join() === "kind,stationId" &&
		contents.stations.some((s) => s.id === region.stationId)
	);
}
function validBeaconArea(value: unknown, contents: SystemContents): boolean {
	const area = Object(value) as BeaconArea & { kind: string };
	return (
		area.kind === "beacon-area" &&
		Object.keys(area).sort().join() === "anchorId,hiKm,kind,loKm" &&
		Number.isSafeInteger(area.loKm) &&
		Number.isSafeInteger(area.hiKm) &&
		area.loKm >= 0 &&
		area.hiKm > area.loKm &&
		placeBodies(contents, 0).some((b) => b.id === area.anchorId)
	);
}

/** Pre-sweep saves migrate to an empty ledger. Every nonempty row is
 * validated against its named galaxy/system; it cannot acquire point geometry
 * or an identified reference through a crafted save. From
 * `SWEEP_STRENGTH_SCHEMA` a pressure row carries a strength and only a pressure
 * row may name the cruise lanes; an older pressure row loads with its region
 * unchanged and a `null` strength, and one carrying either field was assembled.
 * `version` is required, for `holdT`'s reason: a caller that forgot it would
 * silently read a legacy ledger as current. */
export function parseSweepReadings(
	value: unknown,
	world: WorldState,
	version: number,
): SweepReading[] {
	const strengthRecorded = version >= SWEEP_STRENGTH_SCHEMA;
	if (value === undefined) return [];
	const fail = (): never => {
		throw new Error(
			"save: invalid system sweep provenance, region, identity or clock",
		);
	};
	if (!Array.isArray(value) || value.length > 8 * 256 * 9) return fail();
	const seen = new Set<string>();
	const galaxies = new Map<number, ReturnType<typeof generateGalaxy>>();
	return value.map((v) => {
		if (!v || typeof v !== "object" || Array.isArray(v)) return fail();
		const r = v as SweepReading;
		if (
			r.kind === "field" &&
			(version < 19 || r.region?.kind !== "system-space")
		)
			return fail();
		if (r.kind === "beacon" && version < SWEEP_BEACON_SCHEMA) return fail();
		const strengthKey = strengthRecorded && r.kind === "pressure";
		if (
			Object.keys(r).sort().join() !==
				[...READING_KEYS, ...(strengthKey ? ["strength"] : [])].sort().join() ||
			(strengthKey && !validStrength(r)) ||
			!Number.isInteger(r.galaxyIndex) ||
			r.galaxyIndex < 0 ||
			r.galaxyIndex >= world.galaxies.length ||
			!Number.isInteger(r.systemIndex) ||
			r.systemIndex < 0 ||
			r.systemIndex >= 256 ||
			!Number.isFinite(r.observedAt) ||
			r.observedAt < 0 ||
			r.observedAt > world.gameTime ||
			r.source !== "own-sensors" ||
			typeof r.id !== "string" ||
			seen.has(r.id)
		)
			return fail();
		let galaxy = galaxies.get(r.galaxyIndex);
		if (!galaxy) {
			galaxy = generateGalaxy(world.seed, r.galaxyIndex);
			galaxies.set(r.galaxyIndex, galaxy);
		}
		const record = galaxy.systems[r.systemIndex];
		const contents = generateContents(record);
		const subject = r.id.slice(
			readingId(r.galaxyIndex, r.systemIndex, "").length,
		);
		const generated =
			r.kind === "field"
				? discoverableId(subject)
				: sweepSubjects(record, contents).find(
						(s) => s.kind === r.kind && s.subject === subject,
					);
		const known = r.kind === "beacon" ? subject === BEACON_SUBJECT : generated;
		if (!known || r.id !== readingId(r.galaxyIndex, r.systemIndex, subject))
			return fail();
		const regionOk =
			r.kind === "beacon"
				? validBeaconArea(r.region, contents)
				: validRegion(r.region, contents, strengthKey);
		if (!regionOk) return fail();
		// Validate generated identity, never current condition: dated readings survive
		// a source's disappearance and loading is not a fresh observation.
		// The subject is provenance only, not a contact lookup.
		seen.add(r.id);
		const row = structuredClone(r);
		if (r.kind === "pressure" && !strengthRecorded) row.strength = null;
		return row;
	});
}
