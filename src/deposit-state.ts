import { ringRockAt } from "./ring-field";
/**
 * Sparse asteroid depletion and survey facts (node #967, #951 D1–D6).
 * Contents remain seed-derived. Times are seconds on the game's clock.
 * Recovery and reading lifetime are the table node #923 ratified
 * (https://github.com/jcfischer/seelite/issues/923): 10 t/h per rock and a
 * 24 h reading.
 */
import { FIELD_GENERATOR_VERSION, fieldFingerprintRow } from "./asteroid-field";
import { liveFields, liveRocks } from "./live-fields";
import { generateGalaxy } from "./galaxy";
import { fnv1a } from "./rng";
import { generateContents } from "./system";

export const RECOVERY_T_PER_H = 10;
export const SURVEY_LIFETIME_H = 24;

export type DepositKey = `${number}:field-${string}:${number}`;
export type FieldKey = `${number}:field-${string}`;
export interface DepositRow {
	surface?: number;
	deep?: number;
	water?: number;
	at?: number;
	surveyedAt?: number;
}
export interface DepositState {
	rows: Record<DepositKey, DepositRow>;
}
export const emptyDeposits = (): DepositState => ({ rows: {} });
export const depositKey = (
	system: number,
	fieldId: string,
	slot: number,
): DepositKey => `${system}:${fieldId}:${slot}` as DepositKey;
const KEY = /^(0|[1-9]\d*):field-(\d{2,}):(0|[1-9]\d*)$/;
export function isDepositKey(
	key: string,
	systemCount: number,
): key is DepositKey {
	const m = KEY.exec(key);
	return (
		!!m &&
		Number.isSafeInteger(Number(m[1])) &&
		Number(m[1]) < systemCount &&
		Number.isSafeInteger(Number(m[3]))
	);
}
const fieldOf = (key: DepositKey): FieldKey =>
	key.slice(0, key.lastIndexOf(":")) as FieldKey;

function bad(message: string): never {
	throw new Error(`world-state: deposits: ${message}`);
}
const time = (raw: unknown, what: string): number => {
	if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0)
		bad(`${what} is not a game time`);
	return raw as number;
};
const object = (raw: unknown, what: string): Record<string, unknown> => {
	if (!raw || typeof raw !== "object" || Array.isArray(raw))
		bad(`${what} is not an object`);
	return raw as Record<string, unknown>;
};
const declared = (
	o: Record<string, unknown>,
	keys: readonly string[],
	what: string,
) => {
	for (const key of Object.keys(o))
		if (!keys.includes(key)) bad(`${what}.${key} is not declared`);
};

/** Reading a clock earlier than the debit must never manufacture extra tonnes. */
export function debitAt(taken: number, at: number, t: number): number {
	time(at, "at");
	time(t, "t");
	if (!Number.isSafeInteger(taken) || taken < 0)
		bad("debit is not whole tonnes");
	if (t < at) bad("debit read before its time");
	return Math.max(0, taken - Math.floor(((t - at) / 3600) * RECOVERY_T_PER_H));
}
export const surveyLive = (row: DepositRow, t: number): boolean =>
	row.surveyedAt !== undefined && t - row.surveyedAt < SURVEY_LIFETIME_H * 3600;
/**
 * A deposit row rebuilt from debits already rebased to `t`, dropping a debit
 * that has fully recovered. A row never carries a zero debit: the save parser
 * refuses one, so a rock cut and then drilled after its surface debit had
 * recovered would fail its next commit.
 */
export function rebasedRow(
	surface: number | undefined,
	deep: number | undefined,
	surveyedAt: number | undefined,
	t: number,
	water?: number,
): DepositRow {
	const next: DepositRow = {
		...(surface !== undefined && surface > 0 ? { surface } : {}),
		...(deep !== undefined && deep > 0 ? { deep } : {}),
		...((water ?? 0) > 0 ? { water } : {}),
		...(surveyedAt === undefined ? {} : { surveyedAt }),
	};
	if (hasDebit(next)) next.at = t;
	return next;
}
const hasDebit = (row: DepositRow): boolean =>
	row.surface !== undefined ||
	row.deep !== undefined ||
	row.water !== undefined;
export const isDerivable = (row: DepositRow, t: number): boolean =>
	debitAt(row.surface ?? 0, row.at ?? 0, t) === 0 &&
	debitAt(row.deep ?? 0, row.at ?? 0, t) === 0 &&
	debitAt(row.water ?? 0, row.at ?? 0, t) === 0 &&
	!surveyLive(row, t);
export const compactDeposits = (d: DepositState, t: number): DepositState => ({
	rows: Object.fromEntries(
		Object.entries(d.rows).filter(([, row]) => !isDerivable(row, t)),
	),
});

/** Only touched systems are generated; repeated rocks in one field share a pin. */
function catalog(
	seed: number,
	galaxy: number,
	version = FIELD_GENERATOR_VERSION,
) {
	const systems = generateGalaxy(seed, galaxy).systems;
	const seen = new Map<number, ReturnType<typeof liveFields>>();
	const fields = new Map<
		FieldKey,
		{ fingerprint: number; has: (slot: number) => boolean }
	>();
	return {
		systemCount: systems.length,
		field(key: DepositKey) {
			const s = Number(key.split(":")[0]);
			// Stryker disable next-line ConditionalExpression: rebuilding a cached field gives the same deterministic slots and pin
			if (!fields.has(fieldOf(key))) {
				const record = systems[s];
				const plans =
					seen.get(s) ?? liveFields(record, generateContents(record));
				// Stryker disable next-line CallExpression: without memoization the same seed and system regenerate identical plans
				seen.set(s, plans);
				const plan = plans.find((p) => p.id === key.split(":")[1]);
				if (plan) {
					const rocks = liveRocks(record, plan);
					const slots = new Set(rocks.map((r) => r.slot));
					const lines = rocks.map((r) => fieldFingerprintRow(s, plan, r));
					if (plan.ring && version >= 3) {
						const { radiusKm, seedOffset } = plan.ring;
						lines.push(
							`ring-lattice-v1|${radiusKm}|${seedOffset}|${record.seed}`,
						);
					}
					fields.set(`${s}:${plan.id}` as FieldKey, {
						fingerprint: fnv1a(lines.join("\n")),
						has: (slot) =>
							slots.has(slot) ||
							!!(plan.ring && ringRockAt(record, plan, slot)),
					});
				}
			}
			return fields.get(fieldOf(key));
		},
	};
}

export interface SavedDeposits {
	fieldGeneratorVersion: number;
	/** Previous generator's per-field pins, carried with the rows they identify.
	 * This works for every world seed without shipping an old generator. */
	fingerprints: Record<FieldKey, number>;
	rows: Record<DepositKey, DepositRow>;
}

/** Empty means absent: adding this domain changes no pre-deposit save bytes. */
export function canonicalDeposits(
	d: DepositState,
	seed: number,
	galaxy: number,
): SavedDeposits | undefined {
	const keys = Object.keys(d.rows).sort() as DepositKey[];
	if (!keys.length) return undefined;
	const generated = catalog(seed, galaxy);
	const fingerprints: Record<FieldKey, number> = {};
	const rows: Record<DepositKey, DepositRow> = {};
	for (const key of keys) {
		if (!isDepositKey(key, generated.systemCount))
			bad(`${key} is not a deposit key`);
		const field = generated.field(key);
		if (!field || !field.has(Number(key.split(":")[2])))
			bad(`${key} is not a generated rock`);
		fingerprints[fieldOf(key)] = field.fingerprint;
		const r = d.rows[key];
		rows[key] = {
			...(r.surface === undefined ? {} : { surface: r.surface }),
			...(r.deep === undefined ? {} : { deep: r.deep }),
			...(r.water === undefined ? {} : { water: r.water }),
			...(r.at === undefined ? {} : { at: r.at }),
			...(r.surveyedAt === undefined ? {} : { surveyedAt: r.surveyedAt }),
		};
	}
	return { fieldGeneratorVersion: FIELD_GENERATOR_VERSION, fingerprints, rows };
}

function parseRow(raw: unknown, key: string, t: number): DepositRow {
	const o = object(raw, key);
	declared(o, ["surface", "deep", "water", "at", "surveyedAt"], key);
	const row: DepositRow = {};
	for (const kind of ["surface", "deep", "water"] as const) {
		if (o[kind] === undefined) continue;
		if (!Number.isSafeInteger(o[kind]) || (o[kind] as number) <= 0)
			bad(`${key}.${kind} is not positive whole tonnes`);
		row[kind] = o[kind] as number;
	}
	if (hasDebit(row)) row.at = time(o.at, `${key}.at`);
	else if (o.at !== undefined) bad(`${key} has a time and no debit`);
	if (o.surveyedAt !== undefined)
		row.surveyedAt = time(o.surveyedAt, `${key}.surveyedAt`);
	if (row.at === undefined && row.surveyedAt === undefined)
		bad(`${key} records nothing`);
	if ((row.at ?? 0) > t || (row.surveyedAt ?? 0) > t)
		bad(`${key} is after the game clock`);
	return row;
}

export function parseDeposits(
	raw: unknown,
	seed: number,
	galaxy: number,
	t: number,
): DepositState {
	if (raw === undefined) return emptyDeposits();
	const o = object(raw, `galaxy ${galaxy}`);
	declared(o, ["fieldGeneratorVersion", "fingerprints", "rows"], "domain");
	if (
		!Number.isSafeInteger(o.fieldGeneratorVersion) ||
		(o.fieldGeneratorVersion as number) < 1
	)
		bad("invalid fieldGeneratorVersion");
	const pins = object(o.fingerprints, "fingerprints");
	const savedRows = object(o.rows, "rows");
	const generated = catalog(seed, galaxy, o.fieldGeneratorVersion as number);
	const out = emptyDeposits();
	const used = new Set<FieldKey>();
	for (const [key, rawRow] of Object.entries(savedRows)) {
		if (!isDepositKey(key, generated.systemCount))
			bad(`${key} is not a deposit key`);
		const row = parseRow(rawRow, key, t);
		const fieldKey = fieldOf(key);
		used.add(fieldKey);
		const pin = pins[fieldKey];
		if (
			!Number.isInteger(pin) ||
			(pin as number) < 0 ||
			(pin as number) > 0xffffffff
		)
			bad(`${fieldKey} fingerprint is missing or invalid`);
		const field = generated.field(key);
		// D5: compare the previous version's pin before checking current rock
		// membership. A removed or re-slotted field is exactly what must drop.
		if (
			o.fieldGeneratorVersion !== FIELD_GENERATOR_VERSION &&
			pin !== field?.fingerprint
		)
			continue;
		// Same-version additions may fill empty rock slots without moving any
		// existing identity (#948's relabel). Only a version mismatch rebases.
		if (!field?.has(Number(key.split(":")[2])))
			bad(`${key} is not a generated rock`);
		out.rows[key] = row;
	}
	if (Object.keys(pins).some((key) => !used.has(key as FieldKey)))
		bad("fingerprint without rows");
	return out;
}
