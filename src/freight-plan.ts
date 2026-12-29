import type { FreightLoad as CommittedFreightLoad } from "./freight-state";
import { type CarrierKey, carrierKey, compareCarrierKeys } from "./carrier-key";
import { MANIFEST_LINES, type ManifestLine } from "./carrier-manifest";
import { carrierInstanceSeed } from "./carrier-standing";
import { type DeficitMap, readDeficit } from "./deficits";
import { DOMAIN } from "./domains";
import {
	type FreighterLeg,
	freighterCapacityT,
	freighterManifest,
} from "./freighter-voyages";
import type { Galaxy, SystemRecord } from "./galaxy";
import { HULL_SPECS, type HullId } from "./hull";
import {
	commodity,
	hasMarket,
	marketRow,
	marketStationOf,
	shelfQuantity,
	stationCommodities,
	type StationTypeKey,
} from "./market";
import { oreGood } from "./ore-goods";
import { type HaulerPlan, haulerVoyage } from "./inter-system-traffic";
import { fnv1a, mix, seededRand } from "./rng";
import { generateContents } from "./system";

export type FreightDirection = "outbound" | "return";

export interface FreightStock {
	stock: number;
	baseline: number;
}

export interface FreightPort {
	type: StationTypeKey;
	goods: Record<string, FreightStock>;
	shut?: true;
}

/** A line an active incident has already bound to one voyage. `planned` marks a
 *  line a freight plan chose, rather than one the seeded manifest drew. */
export interface FrozenLoad {
	key: CarrierKey;
	instance: number;
	voyage: number;
	direction: FreightDirection;
	good: string;
	tonnes: number;
	planned?: true;
}

/** Stock at one moment. Plain data, never saved, and no pilot reads it. */
export interface FreightSnapshot {
	atS: number;
	ports: Record<CarrierKey, FreightPort>;
	frozen: readonly FrozenLoad[];
	committed?: readonly CommittedFreightLoad[];
}

/** One scheduled Traffic voyage. `voyage` is the flown ordinal. */
export interface FreightVoyage {
	key: CarrierKey;
	instance: number;
	voyage: number;
	direction: FreightDirection;
	hullId: HullId;
	systemSeed: number;
	from: CarrierKey;
	to: CarrierKey;
	departureAtS: number;
	arrivalAtS: number;
	holdT: number;
	legacy: readonly ManifestLine[];
}

export type FreightSkip =
	| "noncommercial"
	| "in-progress"
	| "not-flown"
	| "self-route"
	| "wrong-port"
	| "no-demand"
	| "no-stock"
	| "no-room";

export interface FreightLoad {
	voyage: FreightVoyage;
	manifest: readonly ManifestLine[];
	planned: boolean;
	skipped?: FreightSkip;
}

const PRIORITY: Record<StationTypeKey, (good: string) => boolean> = {
	refinery: (good) =>
		good === "Machinery" || oreGood(good)?.family === "metallic",
	shipyard: (good) => good === "Alloys" || good === "Computers",
	// Stryker disable next-line ArrowFunction: an undefined priority sorts and filters as no priority
	trade: () => false,
};

function portKey(record: SystemRecord, stationId: string) {
	const station = generateContents(record).stations.find(
		(s) => s.id === stationId,
	);
	return carrierKey(record.index, station!.localCarrierId);
}

const loadable = (name: string) => {
	const good = commodity(name);
	return good.unit === "t" && !good.illegal && !good.sellOnly;
};

/** Read the shelves of every market station in `records`. `open` says whether a
 *  station's market is trading; a shut one still wants what it is short of. */
export function freightSnapshot(input: {
	records: readonly SystemRecord[];
	deficits: DeficitMap;
	atS: number;
	frozen?: readonly FrozenLoad[];
	open?: (port: CarrierKey) => boolean;
}): FreightSnapshot {
	const { records, deficits, atS, frozen = [], open = () => true } = input;
	const ports: Record<CarrierKey, FreightPort> = {};
	for (const record of records)
		for (const station of generateContents(record).stations.filter(hasMarket)) {
			const key = carrierKey(record.index, station.localCarrierId);
			const market = marketStationOf(station, record.seed);
			const goods: Record<string, FreightStock> = {};
			for (const good of stationCommodities(market)) {
				if (!loadable(good.name)) continue;
				const baseline = marketRow(
					good,
					record.economy,
					market,
					atS / 60,
				).quantity;
				goods[good.name] = {
					baseline,
					stock: shelfQuantity(
						baseline,
						readDeficit(deficits, key, good.name, atS / 60),
					),
				};
			}
			ports[key] = {
				type: market.type,
				goods,
				...(open(key) ? {} : { shut: true as const }),
			};
		}
	return { atS, ports, frozen };
}

/** A flown leg of a local round trip, between two stations of one system. */
export function legVoyage(
	record: SystemRecord,
	hullId: HullId,
	leg: FreighterLeg,
): FreightVoyage {
	return {
		key: leg.key,
		instance: leg.instance,
		voyage: leg.voyage,
		direction: leg.direction,
		hullId,
		systemSeed: leg.systemSeed,
		from: portKey(record, leg.from),
		to: portKey(record, leg.to),
		departureAtS: leg.departureAtS,
		arrivalAtS: leg.arrivalAtS,
		holdT: freighterCapacityT(record.seed, leg.key, leg.instance, hullId),
		legacy: leg.manifest,
	};
}

/** Both legs of one hauler round trip between systems. */
export function haulerFreightVoyages(
	galaxy: Galaxy,
	plan: HaulerPlan,
	awayOrdinal: number,
	instance: number,
): readonly [FreightVoyage, FreightVoyage] {
	const { actor, homeRecord } = plan;
	const trip = haulerVoyage(plan, awayOrdinal);
	const home = portKey(homeRecord, actor.homeStationId);
	const away = portKey(
		galaxy.systems[trip.destinationSystemIndex],
		trip.destinationStationId,
	);
	const shared = {
		key: actor.key,
		instance,
		voyage: awayOrdinal,
		hullId: actor.hullId,
		systemSeed: homeRecord.seed,
		holdT: freighterCapacityT(
			homeRecord.seed,
			actor.key,
			instance,
			actor.hullId,
		),
		legacy: freighterManifest(homeRecord, actor, instance, awayOrdinal),
	};
	return [
		{
			...shared,
			direction: "outbound",
			from: home,
			to: away,
			departureAtS: trip.awayBoundaryS,
			arrivalAtS: trip.tOut,
		},
		{
			...shared,
			direction: "return",
			from: away,
			to: home,
			departureAtS: trip.parkedBoundaryS,
			arrivalAtS: trip.tBack,
		},
	];
}

const sameVoyage = (
	a: Pick<FrozenLoad, "key" | "instance" | "voyage" | "direction">,
	b: Pick<FrozenLoad, "key" | "instance" | "voyage" | "direction">,
) =>
	a.key === b.key &&
	a.instance === b.instance &&
	a.voyage === b.voyage &&
	a.direction === b.direction;

const homePortOf = (key: CarrierKey) => key.slice(0, key.lastIndexOf("/"));

const contrabandIn = (lines: readonly ManifestLine[]) =>
	lines.filter((line) => commodity(line.good).illegal);

const total = (lines: readonly ManifestLine[]) =>
	lines.reduce((sum, line) => sum + line.tonnes, 0);

function refusal(
	snapshot: FreightSnapshot,
	v: FreightVoyage,
): FreightSkip | null {
	if (
		!(Number.isFinite(v.departureAtS) && Number.isFinite(v.arrivalAtS)) ||
		v.arrivalAtS <= v.departureAtS
	)
		return "not-flown";
	if (v.from === v.to) return "self-route";
	const home = v.direction === "outbound" ? v.from : v.to;
	if (
		home !== homePortOf(v.key) ||
		!snapshot.ports[v.from] ||
		!snapshot.ports[v.to]
	)
		return "wrong-port";
	return null;
}

interface Ledger {
	stock: Map<string, number>;
	short: Map<string, number>;
}

const slot = (port: CarrierKey, good: string) => `${port}|${good}`;

function take(ledger: Ledger, v: FreightVoyage, good: string, tonnes: number) {
	const from = slot(v.from, good);
	ledger.stock.set(from, Math.max(0, (ledger.stock.get(from) ?? 0) - tonnes));
	const to = slot(v.to, good);
	ledger.short.set(to, Math.max(0, (ledger.short.get(to) ?? 0) - tonnes));
}

function choose(
	snapshot: FreightSnapshot,
	ledger: Ledger,
	v: FreightVoyage,
): FreightLoad {
	const contraband = contrabandIn(v.legacy);
	let room = Math.max(0, Math.floor(v.holdT) - total(contraband));
	const destination = snapshot.ports[v.to];
	const seed = mix(
		carrierInstanceSeed(
			v.systemSeed,
			v.key,
			v.instance,
			DOMAIN.CARRIER_MANIFEST,
		),
		v.voyage,
	);
	const wanted = Object.keys(destination.goods)
		.map((good) => ({
			good,
			priority: Number(PRIORITY[destination.type](good)),
			short: ledger.short.get(slot(v.to, good)) ?? 0,
			tie: seededRand(mix(seed, fnv1a(good)))(),
		}))
		.filter((w) => w.priority || w.short > 0)
		.sort(
			(a, b) => b.priority - a.priority || b.short - a.short || a.tie - b.tie,
		);
	const lines: ManifestLine[] = [];
	const roomAtStart = room;
	for (const { good, priority, short } of wanted) {
		if (lines.length + contraband.length >= MANIFEST_LINES.max) break;
		const stock = snapshot.ports[v.from].shut
			? 0
			: (ledger.stock.get(slot(v.from, good)) ?? 0);
		const tonnes = Math.min(room, stock, priority ? room : short);
		if (tonnes < 1) continue;
		lines.push({ good, tonnes });
		room -= tonnes;
		take(ledger, v, good, tonnes);
	}
	const load = {
		voyage: v,
		manifest: [...contraband, ...lines],
		planned: true,
	};
	if (lines.length) return load;
	return { ...load, skipped: emptyBecause(roomAtStart, wanted.length) };
}

function emptyBecause(room: number, wanted: number): FreightSkip {
	if (!room) return "no-room";
	return wanted ? "no-stock" : "no-demand";
}

function ledgerOf(snapshot: FreightSnapshot): Ledger {
	const ledger: Ledger = { stock: new Map(), short: new Map() };
	for (const [port, { goods }] of Object.entries(snapshot.ports))
		for (const [good, { stock, baseline }] of Object.entries(goods)) {
			ledger.stock.set(slot(port as CarrierKey, good), stock);
			ledger.short.set(
				slot(port as CarrierKey, good),
				Math.max(0, baseline - stock),
			);
		}
	return ledger;
}

function wavesOf(snapshot: FreightSnapshot, voyages: readonly FreightVoyage[]) {
	const ordinals = new Map<CarrierKey, Set<number>>();
	for (const v of voyages)
		if (v.departureAtS > snapshot.atS)
			ordinals.set(
				v.key,
				(ordinals.get(v.key) ?? new Set<number>()).add(v.voyage),
			);
	return (v: FreightVoyage) =>
		// Stryker disable next-line EqualityOperator: counting the voyage itself shifts every wave number by the same one
		[...ordinals.get(v.key)!].filter((n) => n < v.voyage).length;
}

const byDeparture = (a: FreightVoyage, b: FreightVoyage) =>
	a.departureAtS - b.departureAtS ||
	compareCarrierKeys(a.key, b.key) ||
	a.direction.localeCompare(b.direction);

/**
 * Plan the lawful cargo of every voyage still to depart. Voyages of one wave
 * share the snapshot's stock and shortfall, and nothing is written to a market.
 * The answer is in the order of `voyages`.
 */
export function planFreight(
	snapshot: FreightSnapshot,
	voyages: readonly FreightVoyage[],
): FreightLoad[] {
	const waveOf = wavesOf(snapshot, voyages);
	const ledgers = new Map<number, Ledger>();
	const ledgerFor = (v: FreightVoyage) => {
		const wave = waveOf(v);
		let ledger = ledgers.get(wave);
		if (!ledger) {
			ledger = ledgerOf(snapshot);
			ledgers.set(wave, ledger);
		}
		return ledger;
	};
	const loads = new Map<FreightVoyage, FreightLoad>();
	const open: FreightVoyage[] = [];
	const keep = (v: FreightVoyage, skipped: FreightSkip) =>
		loads.set(v, {
			voyage: v,
			manifest: v.legacy,
			planned: false,
			skipped,
		});
	const bound = new Map<FreightVoyage, ManifestLine>();
	for (const v of [...voyages].sort(byDeparture)) {
		const refused = refusal(snapshot, v);
		const frozen = snapshot.frozen.find((f) => sameVoyage(f, v));
		const committed = snapshot.committed?.find(
			(l) =>
				l.carrier === v.key &&
				l.instance === v.instance &&
				l.voyage === v.voyage,
		);
		if (HULL_SPECS[v.hullId].role !== "cargo") keep(v, "noncommercial");
		else if (refused)
			loads.set(v, {
				voyage: v,
				manifest: [],
				planned: false,
				skipped: refused,
			});
		else if (committed) {
			loads.set(v, {
				voyage: v,
				manifest:
					committed.manifest ??
					committed.lines.map((l) => ({ good: l.good, tonnes: l.units })),
				planned: true,
			});
		} else if (frozen?.planned) {
			const line = { good: frozen.good, tonnes: frozen.tonnes };
			loads.set(v, {
				voyage: v,
				manifest: [...contrabandIn(v.legacy), line],
				planned: true,
			});
			bound.set(v, line);
		} else if (frozen || !(v.departureAtS > snapshot.atS))
			keep(v, "in-progress");
		else open.push(v);
	}
	for (const [v, { good, tonnes }] of bound)
		if (v.departureAtS > snapshot.atS) take(ledgerFor(v), v, good, tonnes);
	for (const v of open) loads.set(v, choose(snapshot, ledgerFor(v), v));
	return voyages.map((v) => loads.get(v)!);
}
