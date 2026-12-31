import { type CarrierKey, carrierKey, systemIndexOfKey } from "./carrier-key";
import type { FreightState, FreightStation } from "./freight-state";
import { systemAt } from "./galaxy";
import { MARKET_PERIOD_MIN, NATIVE_GRAMS } from "./market";
import { ORE_GOODS } from "./ore-goods";
import { generateContents } from "./system";
import { moveRecovering } from "./stock-recovery";

export const REFINERY_POLICY = { freight: true, manufacture: true } as const;
const period = MARKET_PERIOD_MIN * 60;
const batch = 5;
const grades = ORE_GOODS.filter((g) => g.family === "metallic");
const backgroundGrams =
	(batch * grades.find((g) => g.grade === "standard")!.yieldGPerT) / 4;

export interface RefineryRun {
	galaxy: number;
	station: CarrierKey;
	atS: number;
	grades: { good: string; tonnes: number; outputG: number }[];
	machineryT: number;
	backgroundG: number;
	outputG: number;
}

export function isRefinery(seed: number, galaxy: number, key: CarrierKey) {
	const record = systemAt(seed, galaxy, systemIndexOfKey(key));
	return generateContents(record).stations.some(
		(s) =>
			s.type === "refinery" &&
			carrierKey(record.index, s.localCarrierId) === key,
	);
}

/** Only a newly dispatched route with manufacturing enabled starts a clock. The saved commitment then runs through reloads. */
export function scheduleRefining(
	state: FreightState,
	key: CarrierKey,
	now: number,
) {
	const row = (state.stations[key] ??= { goods: {} });
	if (row.refining) return;
	if (row.recovery?.Alloys) moveRecovering(row, "Alloys", 0, { atS: now, now });
	row.refining = true;
	row.nextEventAtS = nextPeriod(now);
	deadlines.delete(state);
}

function nextPeriod(now: number) {
	const next = now + period;
	if (next === now) throw Error("refinery clock precision");
	return next;
}

const deadlines = new WeakMap<FreightState, number>();

/** Live frames reuse the earliest deadline until a freight commit replaces the state. */
export function nextRefineryAt(state: FreightState | undefined): number {
	if (!state) return Infinity;
	const known = deadlines.get(state);
	if (known !== undefined) return known;
	let next = Infinity;
	for (const row of Object.values(state.stations)) {
		if (row.refining) next = Math.min(next, row.nextEventAtS!);
	}
	deadlines.set(state, next);
	return next;
}

export function refine(row: FreightStation, available: Record<string, number>) {
	const actual = batchOutput(row, available);
	if (
		row.missedMachineryDue === undefined ||
		row.missedMachineryDue > row.nextEventAtS!
	)
		return actual;
	const supplied = batchOutput(row, { ...available, Machinery: 1 });
	const missing = (supplied.goods.Alloys ?? 0) - (actual.goods.Alloys ?? 0);
	return { ...actual, shortOutputT: Math.max(0, missing) };
}

export function validateSupplyLinks(
	seed: number,
	galaxy: number,
	state: FreightState,
) {
	function validate(from: CarrierKey, to: CarrierKey) {
		const record = systemAt(seed, galaxy, systemIndexOfKey(to));
		if (
			!isRefinery(seed, galaxy, from) ||
			!generateContents(record).stations.some(
				(s) =>
					s.type === "shipyard" &&
					carrierKey(record.index, s.localCarrierId) === to,
			)
		)
			throw Error("invalid refinery supply link");
	}
	for (const load of state.loads)
		if (load.shortAlloysT) validate(load.from, load.to);
	for (const [key, row] of Object.entries(state.stations)) {
		if (row.yardNotice) validate(row.yardNotice.source, key as CarrierKey);
		if (
			!row.refining &&
			(row.missedMachineryDue !== undefined || row.shortOutputT)
		)
			throw Error("missing refinery clock for supply link");
	}
}

function batchOutput(row: FreightStation, available: Record<string, number>) {
	const full =
		available.Machinery >= 1 &&
		grades.reduce((n, g) => n + available[g.name], 0) >= batch;
	let remaining = full ? batch : 0;
	const goods: Record<string, number> = {};
	if (full) goods.Machinery = -1;
	const used = grades.map(({ name: good, yieldGPerT }) => {
		const tonnes = Math.min(available[good], remaining);
		if (tonnes) goods[good] = -tonnes;
		remaining -= tonnes;
		return { good, tonnes, outputG: tonnes * yieldGPerT };
	});
	const backgroundG = full ? 0 : backgroundGrams;
	const outputG = used.reduce((n, grade) => n + grade.outputG, backgroundG);
	const grams =
		outputG + Math.round((row.remainder?.Alloys ?? 0) * NATIVE_GRAMS.t);
	const whole = Math.floor(grams / NATIVE_GRAMS.t);
	if (whole) goods.Alloys = whole;
	return {
		goods,
		remainder: {
			...row.remainder,
			Alloys: (grams % NATIVE_GRAMS.t) / NATIVE_GRAMS.t,
		},
		nextEventAtS: nextPeriod(row.nextEventAtS!),
		report: { grades: used, machineryT: full ? 1 : 0, backgroundG, outputG },
	};
}
