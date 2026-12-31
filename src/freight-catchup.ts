import type { SystemRecord } from "./galaxy";
import { generateContents } from "./system";

import {
	carrierKey,
	type CarrierKey,
	compareCarrierKeys,
	systemIndexOfKey,
} from "./carrier-key";
import { readDeficit, type DeficitMap } from "./deficits";
import type { FreightLoad } from "./freight-state";
import { settleFreightLoad } from "./settle-freight";
import type { WorldState } from "./world-state";

export const FREIGHT_BATCH = 4;

interface ServiceRoute {
	homeRecord: SystemRecord;
	eligible: readonly { systemIndex: number }[];
}
interface Touch {
	galaxy: number;
	stations: readonly CarrierKey[];
	liveSystem?: number;
	routes?: Set<number>;
}

function connected(loads: readonly FreightLoad[], touch: Touch) {
	const stations = new Set(touch.stations);
	let nextAt = Infinity;
	const endpoints = new Map<CarrierKey, FreightLoad[]>();
	for (const load of loads) {
		if (load.unload) {
			nextAt = Math.min(nextAt, load.unload.completedAtS);
			continue;
		}
		if (load.loss) continue;
		for (const key of [load.from, load.to]) {
			if (touch.routes?.has(systemIndexOfKey(key))) stations.add(key);
			const row = endpoints.get(key) ?? [];
			row.push(load);
			endpoints.set(key, row);
		}
	}

	const legs = new Set<FreightLoad>();
	for (const key of stations) {
		for (const load of endpoints.get(key) ?? []) {
			stations.add(load.to);
			stations.add(load.from);
			if (systemIndexOfKey(load.to) !== touch.liveSystem) legs.add(load);
		}
	}
	return {
		stations,
		nextAt,
		legs: [...legs].sort(
			(a, b) =>
				a.arrivalAtS - b.arrivalAtS || compareCarrierKeys(a.carrier, b.carrier),
		),
	};
}

function recovered(map: DeficitMap, stations: Set<CarrierKey>, now: number) {
	let next = map;
	for (const station of stations) {
		const row = map[station];
		if (
			!row ||
			Object.keys(row.goods).some(
				(g) => readDeficit(map, station, g, now / 60) !== 0,
			)
		)
			continue;
		if (next === map) next = { ...map };
		delete next[station];
	}
	return next;
}

function compact(world: WorldState, galaxy: number, stations: Set<CarrierKey>) {
	const env = world.galaxies[galaxy];
	const deficits = recovered(env.deficits, stations, world.gameTime);
	const freight = env.freight;
	const prices = freight?.stockDeficits;
	const stockDeficits = prices && recovered(prices, stations, world.gameTime);
	if (deficits === env.deficits && prices === stockDeficits) return world;
	const galaxies = [...world.galaxies];
	galaxies[galaxy] = {
		...env,
		deficits,
		...(stockDeficits ? { freight: { ...freight!, stockDeficits } } : {}),
	};
	return { ...world, galaxies };
}

function start(world: WorldState, touch: Touch) {
	const loads = world.galaxies[touch.galaxy].freight?.loads ?? [];
	return {
		world,
		touch,
		...connected(loads, touch),
		index: 0,
		indexed: loads.length,
	};
}

function invalidated(
	previous: ReturnType<typeof start>,
	world: WorldState,
	touch: Touch,
) {
	return (
		previous.touch.routes !== touch.routes ||
		previous.world.galaxies[touch.galaxy].freight?.loads !==
			world.galaxies[touch.galaxy].freight?.loads ||
		world.gameTime < previous.world.gameTime ||
		world.gameTime >= previous.nextAt ||
		previous.touch.galaxy !== touch.galaxy ||
		previous.touch.liveSystem !== touch.liveSystem ||
		touch.stations.some((port) => !previous.stations.has(port))
	);
}
export class FreightCatchup {
	private active?: ReturnType<typeof start>;
	step(world: WorldState, touch: Touch) {
		const previous = this.active;
		const batch =
			previous && !invalidated(previous, world, touch)
				? previous
				: start(world, touch);
		this.active = batch;
		const indexed = batch.indexed;
		batch.indexed = 0;
		let forecasts = 0;
		const first = batch.index;
		while (
			batch.index < batch.legs.length &&
			batch.index - first < FREIGHT_BATCH
		) {
			const load = batch.legs[batch.index++];
			const forecast: { until: number; nextAt?: number } = {
				until: world.gameTime + 3600,
			};
			const next = settleFreightLoad(world, touch.galaxy, load, forecast);
			if (next === world) {
				forecasts++;
				batch.nextAt = Math.min(
					batch.nextAt,
					forecast.nextAt ?? forecast.until,
				);
			}
			world = next;
		}
		const ready = batch.index === batch.legs.length;
		batch.world = ready ? compact(world, touch.galaxy, batch.stations) : world;
		return {
			world: batch.world,
			indexed,
			forecasts,
			ready,
			work: batch.index - first,
			nextAt: batch.nextAt,
		};
	}
}

export class FreightVisit {
	private readonly catchup = new FreightCatchup();
	private visit?: { record: SystemRecord; touch: Touch; entered: boolean };
	private current?: WorldState;
	private until = 0;
	enter(record: SystemRecord, haulers: Iterable<ServiceRoute>) {
		const stations = generateContents(record).stations.map((s) =>
			carrierKey(record.index, s.localCarrierId),
		);
		const routes = new Set<number>();
		for (const plan of haulers) {
			if (plan.homeRecord.index === record.index)
				for (const d of plan.eligible) routes.add(d.systemIndex);
			else routes.add(plan.homeRecord.index);
		}
		this.current = undefined;
		return (this.visit = {
			record,
			touch: { galaxy: record.galaxy, stations, routes },
			entered: false,
		});
	}
	atClock(world: WorldState, now: number) {
		return this.current === world && world.gameTime === now;
	}
	ready(world: WorldState, now: number) {
		if (!this.current || now >= this.until) return false;
		const galaxy = this.visit!.record.galaxy;
		return (
			this.current.galaxies[galaxy].freight?.loads ===
			world.galaxies[galaxy].freight?.loads
		);
	}
	advance(
		world: WorldState,
		record: SystemRecord,
		haulers: Iterable<ServiceRoute>,
	) {
		let visit = this.visit;
		if (visit?.record !== record) {
			visit = this.enter(record, haulers);
			visit.entered = true;
		}
		const result = this.catchup.step(world, {
			...visit.touch,
			liveSystem: visit.entered ? record.index : undefined,
		});
		this.current = result.world;
		this.until = result.ready ? result.nextAt : 0;
		const arrived = result.ready && !visit.entered;
		visit.entered ||= result.ready;
		return { ...result, arrived };
	}
}
