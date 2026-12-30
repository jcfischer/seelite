import {
	compareCarrierKeys,
	systemIndexOfKey,
	type CarrierKey,
} from "../src/carrier-key";
import { FreightCatchup } from "../src/freight-catchup";
import { haulerFreightVoyages, type FreightVoyage } from "../src/freight-plan";
import { generateGalaxy } from "../src/galaxy";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import { dispatchFreight } from "../src/load-freight";
import {
	newCommanderRecord,
	parseSave,
	serializeSave,
} from "../src/save-envelope";
import { projectedDocking, settleFreightLoad } from "../src/settle-freight";
import { generateContents } from "../src/system";
import {
	advanceTo,
	freightStockNow,
	newWorld,
	type WorldState,
} from "../src/world-state";

const MONTH = 30 * 86400;
const ON = { freight: true, manufacture: false };
export function sampleFlights(seed: number) {
	const galaxy = generateGalaxy(seed, 0);
	const departures: FreightVoyage[] = [];
	for (const r of galaxy.systems) {
		const plans = buildHaulerPlans(galaxy, r.index, (i) =>
			generateContents(galaxy.systems[i]),
		);
		for (const p of plans) {
			if (p.vocation !== "hauler" || p.actor.hullId !== "freighter") continue;
			const [out, back] = haulerFreightVoyages(galaxy, p, 0, 0);
			if (out.departureAtS < 0) continue;
			const sampled = dispatchFreight(
				advanceTo(newWorld(seed), out.departureAtS),
				galaxy,
				ON,
				[out],
			).world;
			if (!sampled.galaxies[0].freight?.loads[0]?.lines.length) continue;
			departures.push(out, back);
			if (departures.length === 12)
				return departures.sort(
					(a, b) =>
						a.departureAtS - b.departureAtS || compareCarrierKeys(a.key, b.key),
				);
		}
	}
	throw Error("missing connected freight sample " + seed);
}

function eager(world: WorldState, at: number) {
	const pending = (world.galaxies[0].freight?.loads ?? [])
		.map((load) => ({
			load,
			when: projectedDocking({ seed: world.seed, gameTime: at }, 0, load),
		}))
		.filter((row) => row.when !== undefined)
		.sort(
			(a, b) =>
				a.when! - b.when! || compareCarrierKeys(a.load.carrier, b.load.carrier),
		);
	for (const { load, when } of pending)
		world = settleFreightLoad(advanceTo(world, when!), 0, load);
	return advanceTo(world, at);
}
export function catchupReport(seeds: readonly number[]) {
	return seeds.map((seed) => {
		const galaxy = generateGalaxy(seed, 0);
		const departures = sampleFlights(seed);
		const ports = departures.map((v) => v.to);
		const commander = newCommanderRecord("courier");
		const encode = (world: WorldState) => serializeSave({ world, commander });
		const bytes = (world: WorldState) =>
			new TextEncoder().encode(JSON.stringify(encode(world))).length;
		let reference = newWorld(seed),
			world = newWorld(seed),
			batchMax = 0,
			work = 0,
			frames = 0,
			peakBytes = 0;
		let outbound = 0,
			inbound = 0,
			indexedRows = 0,
			maxIndexedRows = 0,
			forecasts = 0,
			eagerChecks = 0,
			portChecks = 0;
		const visit = (at: number, stations: CarrierKey[]) => {
			eagerChecks += reference.galaxies[0].freight?.loads.length ?? 0;
			reference = eager(reference, at);
			world = advanceTo(world, at);
			const catchup = new FreightCatchup();
			while (true) {
				const batch = catchup.step(world, { galaxy: 0, stations });
				work += batch.work;
				forecasts += batch.forecasts;
				indexedRows += batch.indexed;
				maxIndexedRows = Math.max(maxIndexedRows, batch.indexed);
				frames++;
				batchMax = Math.max(batchMax, batch.work);
				world = batch.world;
				peakBytes = Math.max(peakBytes, bytes(world));
				if (batch.ready) break;
			}
			for (const key of stations) {
				const port = (w: WorldState) =>
					freightStockNow(w, galaxy.systems[systemIndexOfKey(key)]).ports[key];
				if (JSON.stringify(port(reference)) !== JSON.stringify(port(world)))
					throw Error("stock diverged " + seed + " " + key + " " + at);
				portChecks++;
			}
		};
		for (const voyage of departures) {
			visit(voyage.departureAtS, [voyage.to, voyage.from]);
			const a = dispatchFreight(reference, galaxy, ON, [voyage]);
			const b = dispatchFreight(world, galaxy, ON, [voyage]);
			if (
				!a.committed.length ||
				JSON.stringify(a.committed) !== JSON.stringify(b.committed)
			)
				throw Error(
					"departure diverged " +
						seed +
						" " +
						voyage.key +
						" " +
						voyage.direction,
				);
			world = b.world;
			reference = a.world;
			const hold = world.galaxies[0].freight!.loads.find(
				(l) => l.carrier === voyage.key,
			)!;
			const tonnes = hold.lines.reduce((sum, l) => sum + l.units, 0);
			if (voyage.direction === "return") inbound += tonnes;
			else outbound += tonnes;
			peakBytes = Math.max(peakBytes, bytes(world));
			world = parseSave(encode(world)).world;
		}
		visit(MONTH, ports.reverse());
		const sparseBytes = bytes(world),
			eagerBytes = bytes(reference);
		const delivered = Object.keys(world.galaxies[0].freight!.cursors).length;
		if (
			!inbound ||
			!outbound ||
			world.galaxies[0].freight!.loads.length ||
			JSON.stringify(encode(world)) !== JSON.stringify(encode(reference))
		)
			throw Error(
				"freight replay diverged " + seed + " " + inbound + " " + outbound,
			);
		return {
			seed,
			departures: departures.length,
			deliveredCarriers: delivered,
			portChecks,
			eagerChecks,
			outboundT: outbound,
			inboundT: inbound,
			batchMax,
			frames,
			work,
			forecasts,
			indexedRows,
			maxIndexedRows,
			peakBytes,
			sparseBytes,
			eagerBytes,
		};
	});
}
