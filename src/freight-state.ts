import {
	compareCarrierKeys,
	type CarrierKey,
	isCarrierKey,
	systemIndexOfKey,
} from "./carrier-key";
import { SYSTEMS_PER_GALAXY } from "./galaxy";
import { CARGO_COMMODITIES, type Commodity, QUANTITY_CAP } from "./market";
import { MANIFEST_LINES, type ManifestLine } from "./carrier-manifest";
import type { Provenance } from "./world-state";
import { type DeficitMap, parseDeficits } from "./deficits";
import {
	disagreeingGood,
	isEmptyFreightStation,
	moveRecovering,
	recovers,
	type RecoveryAnchor,
} from "./stock-recovery";

/** Rows a galaxy may hold at once: loads in transit plus unrecovered losses. */
export const FREIGHT_LOAD_LIMIT = 256;

export type FreightDirection = "outbound" | "return";

/** One dated leg of one carrier instance, which is what a load is known by. */
export interface FreightLeg {
	carrier: CarrierKey;
	instance: number;
	voyage: number;
	direction: FreightDirection;
}

export interface FreightCargo {
	good: string;
	units: number;
	unit: Commodity["unit"];
}

export interface FreightLine extends FreightCargo {
	recovered: number;
}

export interface FreightLoad extends FreightLeg {
	shortAlloysT?: number;
	from: CarrierKey;
	to: CarrierKey;
	owner: CarrierKey;
	departedAtS: number;
	arrivalAtS: number;
	lines: FreightLine[];
	manifest?: readonly ManifestLine[];
	interruptedAtS?: number;
	unload?: { station: CarrierKey; completedAtS: number };
	loss?: { atS: number; cause: Provenance };
}

/** The last leg of a carrier that reached a terminal outcome. */
export interface FreightCursor extends Omit<FreightLeg, "carrier"> {
	losses?: Record<string, number>;
	outcome: "delivered" | "lost";
	atS: number;
}

/** How one station differs from its generated market. */
export interface FreightStation {
	missedMachineryDue?: number;
	shortOutputT?: number;
	yardNotice?: { source: CarrierKey; atS: number; missingT: number };
	goods: Record<string, number>;
	remainder?: Record<string, number>;
	nextEventAtS?: number;
	refining?: true;
	recovery?: Record<string, RecoveryAnchor>;
}

/** One galaxy's freight. Absent from the envelope until the first commit. */
export interface FreightState {
	stockDeficits?: DeficitMap;
	recovering?: true;
	activatedAtS: number;
	loads: FreightLoad[];
	cursors: Record<CarrierKey, FreightCursor>;
	stations: Record<CarrierKey, FreightStation>;
}

export type FreightEvent =
	| {
			kind: "load";
			load: FreightLeg &
				Pick<
					FreightLoad,
					"from" | "to" | "owner" | "departedAtS" | "arrivalAtS"
				> & {
					lines: readonly FreightCargo[];
					shortAlloysT?: number;
					manifest?: readonly ManifestLine[];
				};
			available: Readonly<Record<string, number>>;
	  }
	| { kind: "receive"; id: string; station?: CarrierKey; completedAtS?: number }
	| { kind: "lose"; id: string; cause: Provenance }
	| { kind: "interrupt"; id: string }
	| {
			kind: "book-unload";
			id: string;
			station: CarrierKey;
			completedAtS: number;
	  }
	| {
			kind: "recover";
			id: string;
			receivingGalaxy?: number;
			good: string;
			units: number;
			station?: CarrierKey;
	  }
	| { kind: "trade"; station: CarrierKey; good: string; units: number }
	| { kind: "write-off"; id: string }
	| {
			kind: "produce";
			shortOutputT?: number;
			station: CarrierKey;
			goods: Readonly<Record<string, number>>;
			available: Readonly<Record<string, number>>;
			remainder?: Readonly<Record<string, number>>;
			nextEventAtS?: number | null;
	  };

export type FreightRefusal =
	| "duplicate"
	| "carrier-busy"
	| "full"
	| "short-stock"
	| "unknown-load"
	| "early"
	| "wrong-port"
	| "lost"
	| "interrupted"
	| "not-lost"
	| "excess";

export const freightLoadId = (leg: FreightLeg): string =>
	`${leg.carrier}#${leg.instance}/${leg.voyage}/${leg.direction}`;

/** A bound shipment names a direction; a scan can read the currently sailing hold. */
export interface FreightIdentity {
	key: CarrierKey;
	instance: number;
	voyage: number;
	direction?: FreightDirection;
}

/** The shared join from a carrier instance's dated voyage to its cargo leg. */
export const matchesFreightLeg = (
	load: FreightLeg,
	identity: FreightIdentity,
) =>
	load.carrier === identity.key &&
	load.instance === identity.instance &&
	load.voyage === identity.voyage &&
	(identity.direction === undefined || load.direction === identity.direction);

/** The single sailing hold of this carrier instance, without a loss or an old instance's cargo. */
export function activeFreightLoad(
	loads: readonly FreightLoad[] | undefined,
	identity: Pick<FreightIdentity, "key" | "instance">,
): FreightLoad | undefined {
	return loads?.find(
		(load) =>
			load.carrier === identity.key &&
			load.instance === identity.instance &&
			!load.loss,
	);
}

/** Prefer the sailing hold unless the caller names one direction explicitly. */
export function findLoad(
	loads: readonly FreightLoad[] | undefined,
	identity: FreightIdentity,
): FreightLoad | undefined {
	const matches = (l: FreightLoad) => matchesFreightLeg(l, identity);
	return loads?.find((l) => matches(l) && !l.loss) ?? loads?.find(matches);
}

/** Read saved lines, falling back to lawful quantities for an older load. */
export function loadManifest(load: FreightLoad): readonly ManifestLine[] {
	return (
		load.manifest ?? load.lines.map((l) => ({ good: l.good, tonnes: l.units }))
	);
}

const DIRECTIONS: readonly string[] = ["outbound", "return"];

const compareLegs = (
	a: Omit<FreightLeg, "carrier">,
	b: Omit<FreightLeg, "carrier">,
) =>
	a.instance - b.instance ||
	a.voyage - b.voyage ||
	DIRECTIONS.indexOf(a.direction) - DIRECTIONS.indexOf(b.direction);

type YardNotice = NonNullable<FreightStation["yardNotice"]>;
function earlierNotice(existing: YardNotice | undefined, incoming: YardNotice) {
	// Stryker disable next-line ConditionalExpression: skipping this fast path also selects incoming because Array.sort puts undefined last. https://github.com/jcfischer/seelite/issues/1465
	if (!existing) return incoming;
	return [existing, incoming].sort(
		(a, b) =>
			a.atS - b.atS ||
			compareCarrierKeys(a.source, b.source) ||
			b.missingT - a.missingT,
	)[0];
}

function coverShortage(
	row: FreightStation,
	good: string,
	units: number,
	receiptAtS = Infinity,
) {
	if (good === "Machinery") delete row.missedMachineryDue;
	if (good !== "Alloys") return;
	if (row.shortOutputT) {
		row.shortOutputT -= units;
		if (row.shortOutputT <= 0) delete row.shortOutputT;
	}
	if (row.yardNotice && row.yardNotice.atS < receiptAtS) {
		row.yardNotice.missingT -= units;
		if (row.yardNotice.missingT <= 0) delete row.yardNotice;
	}
}

const addGoods = (
	state: FreightState,
	station: CarrierKey,
	deltas: Readonly<Record<string, number>>,
	when: { atS: number; now: number; receiptAtS?: number },
) => {
	const row = state.stations[station] ?? { goods: {} };
	for (const [good, units] of Object.entries(deltas)) {
		if (units > 0) coverShortage(row, good, units, when.receiptAtS);
		if (state.recovering && recovers(good)) {
			moveRecovering(row, good, units, when);
			continue;
		}
		const next = (row.goods[good] ?? 0) + units;
		if (next === 0) delete row.goods[good];
		else row.goods[good] = next;
	}
	state.stations[station] = row;
};

const compact = (state: FreightState) => {
	state.loads = state.loads.filter(
		(l) => !l.loss || l.lines.some((line) => line.recovered !== line.units),
	);
	for (const [key, row] of Object.entries(state.stations)) {
		if (row.remainder)
			for (const [good, part] of Object.entries(row.remainder))
				if (part === 0) delete row.remainder[good];
		if (row.remainder && !Object.keys(row.remainder).length)
			delete row.remainder;
		if (isEmptyFreightStation(row)) delete state.stations[key as CarrierKey];
	}
};

const terminal = (
	state: FreightState,
	load: FreightLoad,
	outcome: FreightCursor["outcome"],
	atS: number,
) => {
	const { carrier, instance, voyage, direction } = load;
	const losses = state.cursors[carrier]?.losses;
	state.cursors[carrier] = {
		instance,
		voyage,
		direction,
		outcome,
		atS,
		...(losses ? { losses } : {}),
	};
};

const short = (
	state: FreightState,
	station: CarrierKey,
	wanted: number,
	available: Readonly<Record<string, number>>,
	good: string,
) =>
	wanted > (available[good] ?? 0) ||
	(state.stations[station]?.goods[good] ?? 0) - wanted < -QUANTITY_CAP;

function loadCargo(
	state: FreightState,
	{ load, available }: Extract<FreightEvent, { kind: "load" }>,
	now: number,
): FreightRefusal | undefined {
	if (load.manifest === undefined && load.lines.every((l) => l.units === 0))
		fail("a load holds nothing outstanding");
	const id = freightLoadId(load);
	const cursor = state.cursors[load.carrier];
	if (
		state.loads.some((l) => freightLoadId(l) === id) ||
		(cursor && compareLegs(load, cursor) <= 0)
	)
		return "duplicate";
	if (
		state.loads.some((l) => l.carrier === load.carrier && (!l.loss || l.unload))
	)
		return "carrier-busy";
	if (state.loads.length >= FREIGHT_LOAD_LIMIT) return "full";
	if (
		load.lines.some((l) => short(state, load.from, l.units, available, l.good))
	)
		return "short-stock";
	if (load.shortAlloysT) delete state.stations[load.from].shortOutputT;
	state.loads.push({
		...load,
		lines: load.lines.map((l) => ({ ...l, recovered: 0 })),
	});
	addGoods(
		state,
		load.from,
		Object.fromEntries(load.lines.map((l) => [l.good, -l.units])),
		{ atS: now, now },
	);
}

function settleLoad(
	state: FreightState,
	event: Extract<FreightEvent, { id: string }>,
	now: number,
): FreightRefusal | undefined {
	const at = state.loads.findIndex((l) => freightLoadId(l) === event.id);
	const load = state.loads[at];
	if (!load) return "unknown-load";
	if (event.kind === "book-unload") {
		if (load.interruptedAtS !== undefined) return "interrupted";
		load.unload = { station: event.station, completedAtS: event.completedAtS };
		return;
	}
	if (event.kind === "interrupt") {
		if (load.loss && !load.unload) return "lost";
		if (load.interruptedAtS !== undefined) return "interrupted";
		delete load.unload;
		load.interruptedAtS = now;
		return;
	}
	if (event.kind === "receive" || event.kind === "lose") {
		if (load.loss) return "lost";
		if (event.kind === "lose") {
			delete load.unload;
			load.loss = { atS: now, cause: event.cause };
			const row = state.stations[load.to];
			if (row?.refining && load.lines.some((l) => l.good === "Machinery")) {
				row.missedMachineryDue = Math.min(
					row.missedMachineryDue ?? Infinity,
					load.arrivalAtS,
				);
			}
			terminal(state, load, "lost", now);
			return;
		}
		if (load.unload && (event.completedAtS ?? now) < load.unload.completedAtS)
			return "early";
		if (load.unload && (event.station ?? load.to) !== load.unload.station)
			return "wrong-port";
		if (load.interruptedAtS !== undefined && !event.station)
			return "interrupted";
		if (event.completedAtS === undefined) {
			if (now < load.arrivalAtS) return "early";
		} else if (
			!(event.completedAtS > load.departedAtS && event.completedAtS <= now)
		)
			return "early";
		const port = event.station ?? load.to;
		const atS = event.completedAtS ?? now;
		addGoods(
			state,
			port,
			Object.fromEntries(load.lines.map((l) => [l.good, l.units])),
			{ atS, now, receiptAtS: atS },
		);
		if (load.shortAlloysT && port === load.to) {
			const notice = { source: load.from, missingT: load.shortAlloysT, atS };
			const row = state.stations[port];
			row.yardNotice = earlierNotice(row.yardNotice, notice);
		}
		terminal(state, load, "delivered", atS);
		state.loads.splice(at, 1);
		return;
	}
	if (!load.loss) return "not-lost";
	if (event.kind === "write-off") {
		const cursor = state.cursors[load.carrier];
		for (const line of load.lines) {
			const units = line.units - line.recovered;
			if (!units) continue;
			cursor.losses ??= {};
			cursor.losses[line.good] = (cursor.losses[line.good] ?? 0) + units;
		}
		state.loads.splice(at, 1);
		return;
	}
	if (event.kind === "recover") return recover(state, load, event, now);
	return fail(`unknown settlement ${JSON.stringify(event satisfies never)}`);
}

function recover(
	state: FreightState,
	load: FreightLoad,
	event: Extract<FreightEvent, { kind: "recover" }>,
	now: number,
): FreightRefusal | undefined {
	const line = load.lines.find((l) => l.good === event.good);
	if (!line || event.units > line.units - line.recovered) return "excess";
	if (!(Number.isInteger(event.units) && event.units > 0))
		fail("a recovery is a positive whole number of units");
	line.recovered += event.units;
	if (event.station)
		addGoods(
			state,
			event.station,
			{ [event.good]: event.units },
			{ atS: now, now },
		);
}

function produce(
	state: FreightState,
	event: Extract<FreightEvent, { kind: "produce" }>,
	now: number,
): FreightRefusal | undefined {
	const { station, goods, available, remainder, nextEventAtS } = event;
	if (
		Object.entries(goods).some(([good, units]) =>
			short(state, station, -units, available, good),
		)
	)
		return "short-stock";
	addGoods(state, station, goods, { atS: now, now });
	const row = state.stations[station];
	delete row.shortOutputT;
	if (event.shortOutputT !== undefined) {
		delete row.missedMachineryDue;
		if (event.shortOutputT) row.shortOutputT = event.shortOutputT;
	}
	if (remainder) row.remainder = { ...remainder };
	if (nextEventAtS === null) delete row.nextEventAtS;
	else if (nextEventAtS !== undefined) row.nextEventAtS = nextEventAtS;
}

/** Applies one event to a copy of `state`; a refusal changes nothing. */
export function reduceFreight(
	state: FreightState | undefined,
	event: FreightEvent,
	now: number,
): { state: FreightState } | { refused: FreightRefusal } {
	const next: FreightState = state
		? structuredClone(state)
		: {
				activatedAtS: now,
				loads: [],
				cursors: {},
				stations: {},
			};
	let refused: FreightRefusal | undefined;
	if (event.kind === "load") refused = loadCargo(next, event, now);
	else if (event.kind === "produce") refused = produce(next, event, now);
	else if (event.kind === "trade")
		addGoods(
			next,
			event.station,
			{ [event.good]: event.units },
			{ atS: now, now },
		);
	else refused = settleLoad(next, event, now);
	if (refused) return { refused };
	compact(next);
	return { state: next };
}

function fail(message: string): never {
	throw new Error(`freight: ${message}`);
}

const record = (raw: unknown, what: string): Record<string, unknown> => {
	if (raw === null || typeof raw !== "object" || Array.isArray(raw))
		fail(`${what} is not an object`);
	return raw as Record<string, unknown>;
};

const fields = (raw: unknown, what: string, allowed: string) => {
	const o = record(raw, what);
	const names = allowed.split(" ");
	for (const name of Object.keys(o))
		if (!names.includes(name)) fail(`${what}: ${name} is not a declared field`);
	return o;
};

const list = (raw: unknown, what: string): unknown[] => {
	if (!Array.isArray(raw)) fail(`${what} is not a list`);
	return raw;
};

const within = (raw: unknown, from: number, to: number, what: string) => {
	if (typeof raw !== "number" || !(raw >= from && raw <= to))
		fail(`${what} is out of order or range`);
	return raw;
};

const count = (raw: unknown, what: string, min = 0) => {
	if (!Number.isSafeInteger(raw) || (raw as number) < min)
		fail(`${what} is not a whole number of at least ${min}`);
	return raw as number;
};

const place = (raw: unknown, what: string): CarrierKey => {
	if (
		typeof raw !== "string" ||
		!isCarrierKey(raw) ||
		systemIndexOfKey(raw as CarrierKey) >= SYSTEMS_PER_GALAXY
	)
		fail(`${what} names no carrier or station in this galaxy`);
	return raw as CarrierKey;
};

const commodity = (name: unknown): Commodity =>
	CARGO_COMMODITIES.find((c) => c.name === name) ??
	fail(`${String(name)} is not a commodity`);

const sorted = <T>(
	raw: unknown,
	what: string,
	each: (value: unknown, key: string) => T,
): Record<string, T> => {
	const o = record(raw, what);
	return Object.fromEntries(
		Object.keys(o)
			.sort()
			.map((key) => [key, each(o[key], key)]),
	);
};

const leg = (o: Record<string, unknown>): Omit<FreightLeg, "carrier"> => {
	if (!DIRECTIONS.includes(o.direction as string)) fail("unknown direction");
	return {
		instance: count(o.instance, "instance"),
		voyage: count(o.voyage, "voyage"),
		direction: o.direction as FreightDirection,
	};
};

const parseLine = (raw: unknown): FreightLine => {
	const o = fields(raw, "cargo line", "good units unit recovered");
	const good = commodity(o.good);
	if (o.unit !== good.unit) fail(`${good.name} is not measured in that unit`);
	const units = count(o.units, "units", 1);
	const recovered = count(o.recovered, "recovered");
	if (recovered > units) fail("more recovered than was loaded");
	return { good: good.name, units, unit: good.unit, recovered };
};

type ParseCause = (raw: unknown, what: string) => Provenance;

const parseLoad = (
	raw: unknown,
	activatedAtS: number,
	now: number,
	parseCause: ParseCause,
): FreightLoad => {
	const o = fields(
		raw,
		"load",
		"carrier instance voyage direction from to owner departedAtS arrivalAtS lines loss manifest interruptedAtS unload shortAlloysT",
	);
	const from = place(o.from, "source");
	const to = place(o.to, "destination");
	if (from === to) fail("a load goes somewhere else");
	if (o.owner !== from && o.owner !== to) fail("a third party holds title");
	const departedAtS = within(o.departedAtS, activatedAtS, now, "departure");
	const arrivalAtS = within(
		o.arrivalAtS,
		departedAtS,
		Number.MAX_VALUE,
		"arrival",
	);
	if (arrivalAtS === departedAtS) fail("arrival is out of order or range");
	const lines = list(o.lines, "cargo")
		.map(parseLine)
		.sort((a, b) => a.good.localeCompare(b.good));
	if (new Set(lines.map((l) => l.good)).size !== lines.length)
		fail("one good is loaded twice");
	if (o.manifest === undefined && lines.every((l) => l.recovered === l.units))
		fail("a load holds nothing outstanding");
	const load: FreightLoad = {
		carrier: place(o.carrier, "carrier"),
		...leg(o),
		from,
		to,
		owner: o.owner as CarrierKey,
		departedAtS,
		arrivalAtS,
		lines,
		...(o.manifest === undefined
			? {}
			: { manifest: parseFreightManifest(o.manifest) }),
	};
	if (o.shortAlloysT !== undefined)
		load.shortAlloysT = count(o.shortAlloysT, "short Alloys", 1);
	if (o.interruptedAtS !== undefined)
		load.interruptedAtS = within(
			o.interruptedAtS,
			departedAtS,
			now,
			"interruption",
		);
	if (o.unload !== undefined) {
		const receipt = fields(o.unload, "unload", "station completedAtS");
		load.unload = {
			station: place(receipt.station, "receiving port"),
			completedAtS: within(
				receipt.completedAtS,
				departedAtS,
				Number.MAX_VALUE,
				"unload completion",
			),
		};
		if (load.interruptedAtS !== undefined)
			fail("an interrupted load cannot unload");
	}

	if (load.manifest !== undefined) {
		const legal = load.manifest.filter((l) => !commodity(l.good).illegal);
		if (
			legal.length !== lines.length ||
			legal.some(
				(m) =>
					!lines.some(
						(l) => l.good === m.good && l.unit === "t" && l.units === m.tonnes,
					),
			)
		)
			fail("manifest differs from committed cargo");
	}
	if (o.loss === undefined) {
		if (lines.some((l) => l.recovered)) fail("recovery without a loss");
		return load;
	}
	const loss = fields(o.loss, "loss", "atS cause");
	load.loss = {
		atS: within(loss.atS, departedAtS, now, "loss"),
		cause: parseCause(loss.cause, "freight loss"),
	};
	return load;
};

const parseAnchors = (raw: unknown, activatedAtS: number, now: number) =>
	sorted(raw, "recovery", (value, name): RecoveryAnchor => {
		commodity(name);
		if (!recovers(name)) fail(`${name} does not recover`);
		const o = fields(value, "recovery anchor", "units atS");
		return {
			units: within(
				o.units,
				-QUANTITY_CAP - 0.5,
				Number.MAX_VALUE,
				`${name} recovery`,
			),
			atS: within(o.atS, activatedAtS, now, "recovery time"),
		};
	});

const parseStation = (
	raw: unknown,
	activatedAtS: number,
	now: number,
	recovering: boolean,
): FreightStation => {
	const o = fields(
		raw,
		"station",
		"goods remainder nextEventAtS recovery refining missedMachineryDue shortOutputT yardNotice",
	);
	const goods = sorted(o.goods, "station goods", (units, name) => {
		commodity(name);
		if (!Number.isSafeInteger(units) || !units)
			fail(`${name} is not a whole difference`);
		if ((units as number) < -QUANTITY_CAP) fail(`${name} stock is negative`);
		return units as number;
	});
	const row: FreightStation = { goods };
	if (o.remainder !== undefined)
		row.remainder = sorted(o.remainder, "remainder", (part, name) => {
			commodity(name);
			if (typeof part !== "number" || !(part > 0 && part < 1))
				fail(`${name} remainder is not part of a unit`);
			return part;
		});
	if (o.nextEventAtS !== undefined)
		row.nextEventAtS = within(
			o.nextEventAtS,
			activatedAtS,
			Number.MAX_VALUE,
			"next event",
		);
	if (o.refining !== undefined) {
		if (o.refining !== true || row.nextEventAtS === undefined)
			fail("invalid refinery clock");
		row.refining = true;
	}
	if (o.missedMachineryDue !== undefined)
		row.missedMachineryDue = within(
			o.missedMachineryDue,
			activatedAtS,
			Number.MAX_VALUE,
			"missed Machinery",
		);
	if (o.shortOutputT !== undefined)
		row.shortOutputT = count(o.shortOutputT, "short output", 1);
	if (o.yardNotice !== undefined) {
		const n = fields(o.yardNotice, "yard notice", "source atS missingT");
		row.yardNotice = {
			source: place(n.source, "refinery"),
			atS: within(n.atS, activatedAtS, now, "yard receipt"),
			missingT: count(n.missingT, "short receipt", 1),
		};
	}
	if (o.recovery !== undefined) {
		if (!recovering) fail("recovery needs a recovering galaxy");
		row.recovery = parseAnchors(o.recovery, activatedAtS, now);
	}
	const wrong = disagreeingGood(row, now);
	if (wrong) fail(`${wrong} difference disagrees with its recovery anchor`);
	if (recovering)
		for (const good of Object.keys(goods))
			if (recovers(good) && !row.recovery?.[good])
				fail(`${good} difference has no recovery anchor`);
	if (isEmptyFreightStation(row)) fail("a station row says nothing");
	return row;
};

/** The save boundary: a canonical copy of a well-formed state, or a throw. */
export function parseFreight(
	raw: unknown,
	now: number,
	parseCause: ParseCause,
): FreightState {
	const o = fields(
		raw,
		"state",
		"activatedAtS loads cursors stations stockDeficits recovering",
	);
	const activatedAtS = within(o.activatedAtS, 0, now, "activation");
	const cursors = sorted(o.cursors, "cursors", (value, key) => {
		place(key, "cursor");
		const c = fields(
			value,
			"cursor",
			"instance voyage direction outcome atS losses",
		);
		if (c.outcome !== "delivered" && c.outcome !== "lost")
			fail("unknown outcome");
		return {
			...leg(c),
			...(c.losses === undefined
				? {}
				: {
						losses: sorted(c.losses, "recorded losses", (units, good) => {
							commodity(good);
							return count(units, "recorded loss", 1);
						}),
					}),
			outcome: c.outcome as FreightCursor["outcome"],
			atS: within(c.atS, activatedAtS, now, "cursor"),
		};
	}) as FreightState["cursors"];
	const rows = list(o.loads, "loads");
	if (rows.length > FREIGHT_LOAD_LIMIT) fail("too many loads");
	const loads = rows
		.map((value) => parseLoad(value, activatedAtS, now, parseCause))
		.sort((a, b) => freightLoadId(a).localeCompare(freightLoadId(b)));
	if (new Set(loads.map(freightLoadId)).size !== loads.length)
		fail("duplicate load");
	const sailing = new Set<CarrierKey>();
	for (const load of loads) {
		const cursor = cursors[load.carrier];
		const completed = cursor !== undefined && compareLegs(load, cursor) <= 0;
		if (completed !== (load.loss !== undefined))
			fail("a load contradicts its carrier's cursor");
		if (load.loss) {
			if (
				compareLegs(load, cursor) === 0 &&
				(cursor.outcome !== "lost" || cursor.atS !== load.loss.atS)
			)
				fail("a load contradicts its carrier's own loss");
			continue;
		}
		if (sailing.has(load.carrier)) fail("one carrier holds two loads");
		sailing.add(load.carrier);
	}
	if (o.recovering !== undefined && o.recovering !== true)
		fail("recovering is not a switch");
	return {
		activatedAtS,
		...(o.recovering ? { recovering: true as const } : {}),
		...(o.stockDeficits === undefined
			? {}
			: { stockDeficits: parseDeficits(o.stockDeficits) }),
		loads,
		cursors,
		stations: sorted(o.stations, "stations", (value, key) => {
			place(key, "station");
			return parseStation(value, activatedAtS, now, o.recovering === true);
		}) as FreightState["stations"],
	};
}

/** A bounded manifest retained by a committed load or a dated scan. */
export function parseFreightManifest(raw: unknown): ManifestLine[] {
	const rows = list(raw, "manifest");
	if (rows.length > MANIFEST_LINES.max) fail("too many manifest lines");
	const lines = rows.map((raw) => {
		const o = fields(raw, "manifest line", "good tonnes");
		const good = commodity(o.good);
		return { good: good.name, tonnes: count(o.tonnes, "tonnes", 1) };
	});
	if (new Set(lines.map((l) => l.good)).size !== lines.length)
		fail("duplicate manifest good");
	return lines;
}
