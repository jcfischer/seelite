import {
	FIELD_SLOT,
	type FieldPlan,
	fieldCentre,
	fieldId,
} from "./asteroid-field";
import { BELT_FIELD_IDS } from "./belt-field";
import type { FieldKey } from "./deposit-state";
import { SYSTEMS_PER_GALAXY, type SystemRecord } from "./galaxy";
import { liveFields } from "./live-fields";
import type { SystemContents } from "./system";
import { add, dot, length, scale, sub, type Vec3 } from "./vec3";

/** Per-galaxy discovered field identities, independent of deposits and their generator pins. */
export type FieldDiscoveries = readonly FieldKey[];
export const FIELD_DISCOVERY_RADIUS_KM = 1000;
export interface FieldDiscoveryMotion {
	shipPos: Vec3;
	gameTime: number;
}
export interface FieldDiscoveryInput extends FieldDiscoveryMotion {
	record: SystemRecord;
	contents: SystemContents;
	radiusKm: number;
	previous?: FieldDiscoveryMotion;
}

export const discoveryKey = (systemIndex: number, fieldId: string): FieldKey =>
	`${systemIndex}:${fieldId}` as FieldKey;
const compareKeys = (a: FieldKey, b: FieldKey): number => {
	const [systemA, fieldA] = a.split(":");
	const [systemB, fieldB] = b.split(":");
	return Number(systemA) - Number(systemB) || fieldA.localeCompare(fieldB);
};
const fail = (): never => {
	throw new Error("world-state: invalid field discovery identity or geometry");
};

/** Charted fields are public; discovery of a rare field belongs to its system. */
export function fieldIsKnown(
	known: FieldDiscoveries,
	systemIndex: number,
	plan: FieldPlan,
): boolean {
	return (
		plan.profile === "charted" ||
		known.includes(discoveryKey(systemIndex, plan.id))
	);
}

const candidates = new WeakMap<
	SystemContents,
	{ record: SystemRecord; plans: FieldPlan[] }
>();
export function discoverableFields(
	record: SystemRecord,
	contents: SystemContents,
): readonly FieldPlan[] {
	const current = candidates.get(contents);
	if (current?.record === record) return current.plans;
	const plans = liveFields(record, contents).filter(
		(p) => p.profile === "rare",
	);
	candidates.set(contents, { record, plans });
	return plans;
}

/** Discover within the caller's radius; the production radius is FIELD_DISCOVERY_RADIUS_KM. */
export function discoverFieldsWithin(
	known: FieldDiscoveries,
	{
		record,
		contents,
		shipPos,
		gameTime,
		radiusKm,
		previous,
	}: FieldDiscoveryInput,
): FieldDiscoveries {
	if (
		![shipPos.x, shipPos.y, shipPos.z, gameTime, radiusKm].every(
			Number.isFinite,
		) ||
		gameTime < 0 ||
		radiusKm <= 0
	)
		return fail();
	if (
		previous &&
		(![
			previous.shipPos.x,
			previous.shipPos.y,
			previous.shipPos.z,
			previous.gameTime,
		].every(Number.isFinite) ||
			previous.gameTime < 0 ||
			previous.gameTime > gameTime)
	)
		return fail();
	const distance = (plan: FieldPlan) => {
		const end = sub(shipPos, fieldCentre(plan, gameTime));
		if (!previous) return length(end);
		const start = sub(previous.shipPos, fieldCentre(plan, previous.gameTime));
		const delta = sub(end, start);
		const squared = dot(delta, delta);
		const t =
			squared === 0
				? 0
				: Math.max(0, Math.min(1, -dot(start, delta) / squared));
		return length(add(start, scale(delta, t)));
	};
	const found = discoverableFields(record, contents)
		.filter(
			(plan) =>
				!fieldIsKnown(known, record.index, plan) && distance(plan) <= radiusKm,
		)
		.map((plan) => discoveryKey(record.index, plan.id));
	return found.length ? [...known, ...found].sort(compareKeys) : known;
}

/** Empty discoveries omit the domain so legacy save integrity bytes stay unchanged. */
export function canonicalFieldDiscoveries(
	known: FieldDiscoveries,
): FieldKey[] | undefined {
	return known.length ? [...known].sort(compareKeys) : undefined;
}

const stableSlots = new Set([fieldId(FIELD_SLOT.rare), ...BELT_FIELD_IDS]);
export const discoverableId = (id: string) => stableSlots.has(id);

/** Validate stable rare slots, retaining discoveries when a generator stops populating them. */
export function parseFieldDiscoveries(raw: unknown): FieldDiscoveries {
	if (raw === undefined) return [];
	if (!Array.isArray(raw) || raw.length > SYSTEMS_PER_GALAXY * stableSlots.size)
		return fail();
	const known: FieldKey[] = [];
	const seen = new Set<string>();
	for (const value of raw) {
		if (typeof value !== "string" || seen.has(value)) return fail();
		const match = /^(0|[1-9]\d*):field-(\d{2,})$/.exec(value);
		if (!match) return fail();
		if (
			Number(match[1]) >= SYSTEMS_PER_GALAXY ||
			!discoverableId(`field-${match[2]}`)
		)
			return fail();
		seen.add(value);
		known.push(value as FieldKey);
	}
	return known.sort(compareKeys);
}

export function nextBeltSite(
	record: SystemRecord,
	contents: SystemContents,
	known: FieldDiscoveries,
) {
	return discoverableFields(record, contents).find(
		(p) => p.kind === "belt-site" && !fieldIsKnown(known, record.index, p),
	);
}
