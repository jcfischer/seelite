import type { CarrierKey } from "./carrier-key";
import type { FreightState, FreightStation } from "./freight-state";
import { commodity, MARKET_PERIOD_MIN } from "./market";

export const RECOVERY_HALF_LIFE_S = MARKET_PERIOD_MIN * 60;
const SPENT = 1e-6;

/** The exact difference from the generated market at one moment, from which every later one is derived. */
export interface RecoveryAnchor {
	units: number;
	atS: number;
}

const decayed = (units: number, sinceS: number) =>
	units * 2 ** (-Math.max(0, sinceS) / RECOVERY_HALF_LIFE_S);

/** Half units round down, so a whole-unit movement shifts the result by exactly that much. */
export const wholeDifference = (units: number) => Math.ceil(units - 0.5) + 0;

function remaining(
	row: FreightStation,
	good: string,
	anchor: RecoveryAnchor,
	now: number,
) {
	// Stryker disable next-line EqualityOperator: recovery drops zero anchors. Both branches return zero for one. https://github.com/jcfischer/seelite/issues/1463
	if (row.refining && good === "Alloys" && anchor.units < 0)
		return anchor.units;
	return decayed(anchor.units, now - anchor.atS);
}

const setWhole = (row: FreightStation, good: string, units: number) => {
	if (units) row.goods[good] = units;
	else delete row.goods[good];
};

const setAnchor = (
	row: FreightStation,
	good: string,
	units: number,
	atS: number,
) => {
	row.recovery ??= {};
	// Stryker disable next-line EqualityOperator: no decayed float is relied on to equal the threshold exactly. https://github.com/jcfischer/seelite/issues/1461
	if (Math.abs(units) < SPENT) delete row.recovery[good];
	else row.recovery[good] = { units, atS };
	if (!Object.keys(row.recovery).length) delete row.recovery;
};

/** Law, not industry, decides where contraband is, so it never recovers. */
export const recovers = (good: string) => !commodity(good).illegal;

/** A movement of `units` that happened at `atS`, folded into the anchor at `now`. */
export function moveRecovering(
	row: FreightStation,
	good: string,
	units: number,
	{ atS, now }: { atS: number; now: number },
) {
	const anchor = row.recovery?.[good];
	const held = anchor
		? remaining(row, good, anchor, now)
		: (row.goods[good] ?? 0);
	const next = held + remaining(row, good, { units, atS }, now);
	setAnchor(row, good, next, now);
	setWhole(row, good, wholeDifference(next));
}

/** The first good whose saved whole units are not what its anchor reads at `now`. */
export const disagreeingGood = (row: FreightStation, now: number) =>
	Object.entries(row.recovery ?? {}).find(
		([good, anchor]) =>
			(row.goods[good] ?? 0) !==
			wholeDifference(remaining(row, good, anchor, now)),
	)?.[0];

/** Turns recovery on for one galaxy's freight; differences already there recover from `now`. */
export function startRecovery(
	state: FreightState | undefined,
	now: number,
): FreightState {
	if (state?.recovering) return state;
	const stations = structuredClone(state?.stations ?? {});
	for (const row of Object.values(stations))
		for (const [good, units] of Object.entries(row.goods))
			if (recovers(good)) setAnchor(row, good, units, now);
	return {
		activatedAtS: now,
		loads: [],
		cursors: {},
		...state,
		stations,
		recovering: true,
	};
}

const differs = (row: FreightStation, now: number) =>
	Object.entries(row.recovery ?? {}).some(([good, anchor]) => {
		const units = remaining(row, good, anchor, now);
		return (
			// Stryker disable next-line EqualityOperator: no decayed float is relied on to equal the threshold exactly. https://github.com/jcfischer/seelite/issues/1461
			Math.abs(units) < SPENT ||
			wholeDifference(units) !== (row.goods[good] ?? 0)
		);
	});

export const recoveryDue = (state: FreightState | undefined, now: number) =>
	!!state?.recovering &&
	Object.values(state.stations).some((row) => differs(row, now));

/** A row that holds nothing is left out of the save. */
export const isEmptyFreightStation = (row: FreightStation) =>
	!Object.keys(row.goods).length &&
	!row.yardNotice &&
	!row.recovery &&
	!row.remainder &&
	row.nextEventAtS === undefined;

/** The whole-unit differences at `now`; the same state when none has moved. */
export function recoverStock(state: FreightState, now: number): FreightState {
	if (!recoveryDue(state, now)) return state;
	const stations = { ...state.stations };
	for (const [key, held] of Object.entries(stations)) {
		if (!differs(held, now)) continue;
		const row = structuredClone(held);
		for (const [good, anchor] of Object.entries(held.recovery!)) {
			const units = remaining(row, good, anchor, now);
			setWhole(row, good, wholeDifference(units));
			// Stryker disable next-line EqualityOperator: no decayed float is relied on to equal the threshold exactly. https://github.com/jcfischer/seelite/issues/1461
			if (Math.abs(units) < SPENT) setAnchor(row, good, 0, now);
		}
		if (isEmptyFreightStation(row)) delete stations[key as CarrierKey];
		else stations[key as CarrierKey] = row;
	}
	return { ...state, stations };
}
