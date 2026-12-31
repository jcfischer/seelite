import {
	carrierKey,
	compareCarrierKeys,
	systemIndexOfKey,
} from "./carrier-key";
import type { ManifestLine } from "./carrier-manifest";
import {
	type FreightSnapshot,
	type FreightVoyage,
	haulerFreightVoyages,
	planFreight,
} from "./freight-plan";
import { freighterCapacityT, freighterManifest } from "./freighter-voyages";
import { findLoad, loadManifest } from "./freight-state";
import type { Galaxy, SystemRecord } from "./galaxy";
import type { HaulerPlan } from "./inter-system-traffic";
import type { SystemTrafficProjection } from "./station-route";
import type { TrafficActor } from "./station-traffic";
import { generateContents } from "./system";
import { commodity } from "./market";
import { missingShipmentCargo } from "./missing-shipment";
import {
	commitFreight,
	loseLoad,
	freightStockNow,
	type IndustryPolicy,
	type Provenance,
	type WorldState,
} from "./world-state";

export const LIVE_INDUSTRY: IndustryPolicy = Object.freeze({
	freight: true,
	manufacture: true,
	recovery: true,
});

/** The physical launch carries its flown identity, including a late departure. */
export function departureVoyage(input: {
	galaxy: Galaxy;
	record: SystemRecord;
	actor: TrafficActor;
	route: SystemTrafficProjection;
	instance: number;
	hauler?: HaulerPlan;
}): FreightVoyage | undefined {
	const { galaxy, record, actor, route, instance, hauler } = input;
	const departureAtS = route.departureStartedAtS;
	const voyage = route.visitAwayOrdinal;
	if (
		route.phase !== "departing" ||
		departureAtS === undefined ||
		voyage === undefined ||
		!route.terminalStationId
	)
		return;
	if (hauler) {
		const direction =
			record.index === hauler.homeRecord.index ? "outbound" : "return";
		const planned = haulerFreightVoyages(galaxy, hauler, voyage, instance).find(
			(v) => v.direction === direction,
		)!;
		return {
			...planned,
			departureAtS,
			arrivalAtS: Math.max(departureAtS + 1, planned.arrivalAtS),
		};
	}
	const contents = generateContents(record);
	const from = contents.stations.find((s) => s.id === route.terminalStationId);
	const to = contents.stations.find((s) => s.id === route.destinationStationId);
	if (!from || !to) return;
	return {
		key: actor.key,
		instance,
		voyage,
		direction: from.id === actor.homeStationId ? "outbound" : "return",
		hullId: actor.hullId,
		systemSeed: record.seed,
		from: carrierKey(record.index, from.localCarrierId),
		to: carrierKey(record.index, to.localCarrierId),
		departureAtS,
		arrivalAtS: departureAtS + actor.schedule.awayS,
		holdT: freighterCapacityT(record.seed, actor.key, instance, actor.hullId),
		legacy: freighterManifest(record, actor, instance, voyage),
	};
}

/** A committed hold, including an empty one, wins over the legacy draw. */
export function committedManifest(
	world: WorldState,
	galaxy: number,
	v: Pick<FreightVoyage, "key" | "instance" | "voyage">,
): readonly ManifestLine[] | undefined {
	const load = findLoad(world.galaxies[galaxy].freight?.loads, {
		key: v.key,
		instance: v.instance,
		voyage: v.voyage,
	});
	if (!load) {
		const cursor = world.galaxies[galaxy].freight?.cursors[v.key];
		if (
			cursor &&
			(cursor.instance > v.instance ||
				(cursor.instance === v.instance && cursor.voyage >= v.voyage))
		)
			return [];
		return;
	}
	return loadManifest(load);
}

function shortAlloysOnLoad(
	snapshot: FreightSnapshot,
	v: FreightVoyage,
	missing: number | undefined,
	manifest: readonly ManifestLine[],
) {
	if (!missing || snapshot.ports[v.to].type !== "shipyard") return 0;
	const shipped = (lines: readonly ManifestLine[]) =>
		lines.find((l) => l.good === "Alloys")?.tonnes ?? 0;
	const copy = structuredClone(snapshot);
	copy.ports[v.from].goods.Alloys.stock += missing;
	return shipped(planFreight(copy, [v])[0].manifest) - shipped(manifest);
}

/** Commit only launch transitions supplied by Traffic, ordered before quoting stock. */
export function dispatchFreight(
	world: WorldState,
	galaxy: Galaxy,
	policy: IndustryPolicy | undefined,
	departures: readonly FreightVoyage[],
) {
	let current = world;
	const committed: {
		voyage: FreightVoyage;
		manifest: readonly ManifestLine[];
	}[] = [];
	for (const v of [...departures].sort(
		(a, b) =>
			a.departureAtS - b.departureAtS || compareCarrierKeys(a.key, b.key),
	)) {
		if (v.departureAtS > world.gameTime || v.departureAtS < 0) continue;
		const ports = portsWithReservedDemand(current, galaxy, v);
		// Stryker disable next-line ArrayDeclaration: the inserted string has no voyage identity and cannot bind a real departure. https://github.com/jcfischer/seelite/issues/1453
		const snapshot = { atS: v.departureAtS - 1e-7, ports, frozen: [] };
		const selected = planFreight(snapshot, [v])[0];
		if (!selected.planned) continue;
		const lines = selected.manifest
			.filter((l) => !commodity(l.good).illegal)
			.map((l) => ({
				good: l.good,
				units: l.tonnes,
				unit: commodity(l.good).unit,
			}));
		const available = Object.fromEntries(
			Object.entries(ports[v.from].goods).map(([good, row]) => [
				good,
				row.stock,
			]),
		);
		const ready =
			current.galaxies[galaxy.index].freight?.stockDeficits !== undefined
				? current
				: {
						...current,
						galaxies: current.galaxies.map((env, i) =>
							i === galaxy.index
								? {
										...env,
										freight: {
											activatedAtS: v.departureAtS,

											loads: [],
											cursors: {},
											stations: {},
											...current.galaxies[galaxy.index].freight,
											stockDeficits: structuredClone(
												current.galaxies[galaxy.index].deficits,
											),
										},
									}
								: env,
						),
					};
		const shortAlloysT = shortAlloysOnLoad(
			snapshot,
			v,
			ready.galaxies[galaxy.index].freight!.stations[v.from]?.shortOutputT,
			selected.manifest,
		);
		const out = commitFreight(ready, galaxy.index, policy, {
			kind: "load",
			load: {
				carrier: v.key,
				instance: v.instance,
				voyage: v.voyage,
				direction: v.direction,
				from: v.from,
				to: v.to,
				owner: v.from,
				departedAtS: v.departureAtS,
				arrivalAtS: v.arrivalAtS,
				lines,
				manifest: selected.manifest,
				...(shortAlloysT === 0 ? {} : { shortAlloysT }),
			},
			available,
		});
		if (out.refused) {
			if (
				out.refused !== "disabled" &&
				!findLoad(ready.galaxies[galaxy.index].freight!.loads, v)
			)
				current = bindLoadedIncident(current, galaxy.index, v);
			continue;
		}
		current = bindLoadedIncident(out.world, galaxy.index, v, selected.manifest);
		committed.push({ voyage: v, manifest: selected.manifest });
	}
	return { world: current, committed };
}

/** Loss spends the saved hold once; a replay cannot draw its cargo again. */
export function loseFreight(
	world: WorldState,
	galaxy: number,
	v: Pick<FreightVoyage, "key" | "instance" | "voyage">,
	cause: Provenance,
) {
	const load = findLoad(world.galaxies[galaxy].freight?.loads, v);
	if (!load) return { world, manifest: committedManifest(world, galaxy, v) };
	if (load.loss) return { world, manifest: [] };
	return {
		world: loseLoad(world, galaxy, v, cause),
		manifest: loadManifest(load),
	};
}

function portsWithReservedDemand(
	world: WorldState,
	galaxy: Galaxy,
	v: FreightVoyage,
) {
	const records = [
		...new Set([systemIndexOfKey(v.from), systemIndexOfKey(v.to)]),
	].map((i) => galaxy.systems[i]);
	const ports: FreightSnapshot["ports"] = Object.assign(
		{},
		...records.map(
			(record) =>
				freightStockNow({ ...world, gameTime: v.departureAtS }, record).ports,
		),
	);
	world.galaxies[galaxy.index].freight?.loads.forEach((load) => {
		if (load.loss || load.to !== v.to) return;
		for (const line of load.lines) {
			const row = ports[v.to]?.goods[line.good];
			if (row) row.baseline = Math.max(0, row.baseline - line.units);
		}
	});
	return ports;
}

function bindLoadedIncident(
	world: WorldState,
	galaxyIndex: number,
	v: FreightVoyage,
	manifest?: readonly ManifestLine[],
): WorldState {
	const env = world.galaxies[galaxyIndex];
	const cargo = manifest && missingShipmentCargo(manifest);
	let changed = false;
	const missingShipments = env.missingShipments.flatMap((row) => {
		const b = row.binding;
		if (
			row.phase !== "scheduled" ||
			b.key !== v.key ||
			b.instance !== v.instance ||
			b.voyage !== v.voyage
		)
			return [row];
		changed = true;
		if (!cargo || b.lossAtS <= v.departureAtS) return [];
		return [
			{
				...row,
				binding: {
					...b,
					...cargo,
					planned: true as const,
					loadedAtS: v.departureAtS,
				},
			},
		];
	});
	if (!changed) return world;
	return {
		...world,
		galaxies: world.galaxies.map((e, i) =>
			i === galaxyIndex ? { ...e, missingShipments } : e,
		),
	};
}
