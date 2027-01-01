import { PEOPLE_KEPT } from "./conversation";
import {
	DEALS,
	type KnownPerson,
	type Place,
	RESCUES,
	stationOfKey,
} from "./known-people";
import { parseRemarks } from "./meeting";
import { memoryIncidentId } from "./missing-shipment-rows";
import type { MissingShipmentRow } from "./missing-shipment-state";

const fail = (fault: string): never => {
	throw new Error(`known people: ${fault}`);
};

function record(
	raw: unknown,
	what: string,
	fields: readonly string[],
): Record<string, unknown> {
	if (!raw || typeof raw !== "object" || Array.isArray(raw))
		return fail(`${what} is not a record`);
	const extra = Object.keys(raw).find((key) => !fields.includes(key));
	return extra === undefined
		? (raw as Record<string, unknown>)
		: fail(`${what} has an unknown ${extra}`);
}

const within = (v: unknown, now: number): v is number =>
	typeof v === "number" && v >= 0 && v <= now;

/** A saved place, checked against the generated galaxies. */
export function parsePlace(
	raw: unknown,
	seed: number,
	refuse: (fault: string) => never,
): Place {
	if (!raw || typeof raw !== "object" || Array.isArray(raw))
		return refuse("a place is not a record");
	const { galaxy, system, stationId, ...rest } = raw as Record<string, unknown>;
	const known =
		Number.isInteger(galaxy) &&
		(galaxy as number) >= 0 &&
		(galaxy as number) < 8 &&
		Number.isInteger(system) &&
		stationOfKey(
			seed,
			galaxy as number,
			system as number,
			(s) => s.id === stationId,
		);
	if (!known || Object.keys(rest).length)
		return refuse("a place is no station");
	return {
		galaxy: galaxy as number,
		system: system as number,
		stationId: stationId as string,
	};
}

const STATION = /^(\d+):([^/]+)(?:\/(merchant|authority))?$/;
const SURVIVOR = /^((\d):\d+:.+:\d+:\d+)\/\S[^/]*$/;

/** The incident a survivor's id names, or null for anybody else. */
export const incidentOfSurvivor = (id: string): string | null =>
	SURVIVOR.exec(id)?.[1] ?? null;

const ofKind = <T extends string>(kinds: readonly T[], raw: unknown): T =>
	(kinds as readonly unknown[]).includes(raw)
		? (raw as T)
		: fail(`unknown ending ${String(raw)}`);

function parsePerson(
	raw: unknown,
	seed: number,
	galaxy: number,
	now: number,
): KnownPerson {
	const p = record(raw, "a person", [
		"id",
		"lastAtS",
		"remarks",
		"rescued",
		"dealt",
	]);
	const { id, lastAtS } = p;
	if (typeof id !== "string" || id.length > 256)
		return fail("a person has no id");
	if (!within(lastAtS, now)) return fail(`${id} was met out of time`);
	const remarks = parseRemarks(p.remarks, [0, now], (fault) =>
		fail(`${id}: ${fault}`),
	);
	const survivor = SURVIVOR.exec(id);
	const station = survivor ? null : STATION.exec(id);
	const role = station?.[3];
	const real = survivor
		? Number(survivor[2]) === galaxy
		: station !== null &&
			stationOfKey(
				seed,
				galaxy,
				Number(station[1]),
				(s) => s.localCarrierId === station[2],
			);
	if (!real) return fail(`${id} is nobody in galaxy ${galaxy}`);
	if ((p.rescued !== undefined) !== (survivor !== null))
		return fail(`${id} has the wrong kind of record`);
	if ((p.dealt !== undefined) !== (role !== undefined))
		return fail(`${id} has the wrong kind of record`);
	const met = { id, lastAtS, remarks };
	if (survivor) {
		const r = record(p.rescued, `the rescue of ${id}`, [
			"how",
			"place",
			"thanked",
		]);
		if (r.thanked !== undefined && r.thanked !== true)
			return fail(`${id} is thanked wrongly`);
		return {
			...met,
			rescued: {
				how: ofKind(RESCUES, r.how),
				...(r.place === undefined
					? {}
					: { place: parsePlace(r.place, seed, fail) }),
				...(r.thanked ? { thanked: true } : {}),
			},
		};
	}
	if (role !== undefined) {
		const d = record(p.dealt, `the deal of ${id}`, ["how", "atS"]);
		if (!within(d.atS, now)) return fail(`${id} dealt out of time`);
		return { ...met, dealt: { how: ofKind(DEALS, d.how), atS: d.atS } };
	}
	return remarks.length ? met : fail(`${id} remembers nothing`);
}

/** A galaxy's saved list. One refused person refuses them all. */
export function parseKnownPeople(
	raw: unknown,
	seed: number,
	galaxy: number,
	now: number,
	incidents: readonly MissingShipmentRow[],
): KnownPerson[] | undefined {
	if (raw === undefined) return undefined;
	if (!Array.isArray(raw)) return fail("the people are not a list");
	if (raw.length > PEOPLE_KEPT) return fail(`more than ${PEOPLE_KEPT} people`);
	const people = raw.map((each) => parsePerson(each, seed, galaxy, now));
	for (const [at, { id }] of people.entries()) {
		if (people.findIndex((other) => other.id === id) !== at)
			return fail(`${id} is kept twice`);
		if (incidents.some((row) => id.startsWith(`${memoryIncidentId(row)}/`)))
			return fail(`${id} is also in an incident`);
	}
	return people;
}
