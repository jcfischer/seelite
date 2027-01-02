import { finishedRoute } from "../tests/helpers/freight-voyage";
import { generateGalaxy } from "../src/galaxy";
import { generateContents } from "../src/system";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import { flyFreighter } from "../src/freighter-voyages";
import { legVoyage } from "../src/freight-plan";
import { dispatchFreight, loseFreight } from "../src/load-freight";
import { unloadFreight } from "../src/unload-freight";
import { REFINERY_POLICY } from "../src/refinery-output";
import { stationNotices } from "../src/incident-reports";
import { applyHoldEvent } from "../src/holdings";
import { emptyPending, rungsOf } from "../src/ladder";
import { newCommanderRecord } from "../src/save-envelope";
import { transactAtStation } from "../src/station-commerce";
import { MARKET_PERIOD_MIN, marketStationOf } from "../src/market";
import {
	advanceTo,
	commitFreight,
	freightStockNow,
	parseWorld,
	serializeWorld,
	newWorld,
	type WorldState,
	type IndustryPolicy,
} from "../src/world-state";

const reload = (w: WorldState) => parseWorld(serializeWorld(w));
const INPUT_DEMAND_T = 63;

export function supplyChain(policy: IndustryPolicy = REFINERY_POLICY) {
	const galaxy = generateGalaxy(47, 0);
	const record = galaxy.systems[59];
	const contents = generateContents(record);
	const actors = buildHaulerPlans(galaxy, record.index, (i) =>
		generateContents(galaxy.systems[i]),
	);
	function route(
		home: string,
		n: number,
		direction: "outbound" | "return" = "outbound",
	) {
		const actor = actors.find(
			(p) =>
				p.vocation === "local" &&
				p.actor.hullId === "freighter" &&
				p.actor.homeStationId === home &&
				p.actor.ordinal === 1,
		)!.actor;
		const legs = flyFreighter(record, actor, n + 1).legs;
		const leg = legs.find((l) => l.voyage === n && l.direction === direction)!;
		const voyage = legVoyage(record, actor.hullId, leg);
		const arrival = finishedRoute(
			record,
			actor,
			leg,
			legs.find((l) => l.voyage === n && l.direction === "outbound")!,
		);
		return {
			voyage,
			arrive: (world: WorldState) =>
				unloadFreight(world, record, [{ route: arrival, instance: 0 }]),
			at: leg.completedAtS,
		};
	}
	const input = route("station-trade", 1);
	const yard = route("station-refinery", 3);
	const back = route("station-refinery", 3, "return");
	const second = route("station-refinery", 4);
	const resupply = route("station-refinery", 5);
	const source = input.voyage.to;
	const stock = (world: WorldState, good: string, station = source) =>
		freightStockNow(world, record).ports[station].goods[good].stock;
	const trade = (
		world: WorldState,
		good: string,
		units: number,
		station = source,
	) =>
		units
			? commitFreight(world, 0, undefined, {
					kind: "trade",
					station,
					good,
					units,
				}).world
			: world;
	function replace(
		world: WorldState,
		good: "Machinery" | "Alloys",
		quantity: number,
	) {
		if (!quantity) return world;
		const stationKey = good === "Machinery" ? source : yard.voyage.to;
		const type = good === "Machinery" ? "refinery" : "shipyard";
		const station = contents.stations.find((s) => s.type === type)!;
		const pilot = newCommanderRecord("freighter", {
			systemIndex: record.index,
		});
		const { holdings } = applyHoldEvent(
			{ ...pilot, commander: pilot.state, ladderPending: emptyPending() },
			world,
			{ kind: "scoop", commodity: good, tonnes: quantity },
		);
		const action = {
			type: "sell-commodity",
			commodity: good,
			quantity,
		} as const;
		const env = world.galaxies[0];
		const result = transactAtStation({
			action,
			commander: holdings.commander,
			stationKey,
			station: marketStationOf(station, world.seed),
			economy: record.economy,
			displayTL: record.displayTL,
			gameTimeMin: world.gameTime / 60,
			deficits: env.deficits,
			stockDeficits: env.freight!.stockDeficits,
			stockMovements: env.freight!.stations[stationKey]?.goods,
			rungs: rungsOf(holdings.ladders),
			entrustedT: 0,
			hullReach: () => {
				throw Error("no hull quote during a supply run");
			},
		});
		if (!result.accepted) throw Error(result.reason);
		return applyHoldEvent(holdings, world, {
			kind: "market",
			action,
			result,
			galaxyIndex: 0,
			at: world.gameTime,
		}).world;
	}
	const sail = (world: WorldState, step: typeof input) =>
		dispatchFreight(
			advanceTo(world, step.voyage.departureAtS),
			galaxy,
			policy,
			[step.voyage],
		).world;
	const initial = advanceTo(newWorld(47), input.voyage.departureAtS);
	initial.galaxies[0].deficits[source] = {
		goods: { Machinery: INPUT_DEMAND_T },
		updatedAt: initial.gameTime / 60,
	};
	const start = sail(initial, input);
	const destroy = (w: WorldState) =>
		loseFreight(advanceTo(w, w.gameTime + 1), 0, input.voyage, {
			causeKind: "weapons",
			actorId: "raider",
			playerRole: "none",
		});
	const loss = destroy(start);
	const machineryT = loss.manifest!.find((l) => l.good === "Machinery")!.tonnes;
	const due = start.gameTime + MARKET_PERIOD_MIN * 60;
	const drawn = stock(advanceTo(loss.world, due - 1), "Machinery");
	function beforeBatch(
		mode: "intact" | "missed" | "local" | "replaced",
		departure = start,
	) {
		const delivered = input.arrive(advanceTo(departure, input.at));
		let w = advanceTo(
			mode === "intact" || mode === "local"
				? delivered
				: destroy(departure).world,
			due - 1,
		);
		w = trade(w, "Machinery", -drawn);
		if (mode === "local") w = trade(w, "Machinery", -machineryT);
		if (mode === "replaced") w = replace(w, "Machinery", machineryT);
		for (const [good, left] of Object.entries({
			"Metallic ore POOR": 0,
			"Metallic ore STD": 0,
			"Metallic ore RICH": 5,
		}))
			w = trade(w, good, left - stock(w, good));
		return reload(w);
	}
	function prepare(mode: Parameters<typeof beforeBatch>[0]) {
		return advanceTo(beforeBatch(mode), yard.voyage.departureAtS);
	}
	return {
		galaxy,
		beforeLaunch: initial,
		contents,
		record,
		resupply,
		start,
		input,
		beforeBatch,
		prepare,
		stock,
		trade,
		replace,
		sail,
		yard,
		back,
		second,
		source,
		machineryT,
	};
}

export function supplyStepReport() {
	const {
		contents,
		prepare,
		stock,
		replace,
		sail,
		yard,
		back,
		second,
		source,
		machineryT,
	} = supplyChain();
	const notices = (
		world: WorldState,
		system = 59,
		stationId = "station-shipyard",
	) => stationNotices(world, { galaxy: 0, system, stationId });
	const sample = (mode: Parameters<typeof prepare>[0]) => {
		const ready = prepare(mode);
		const loaded = reload(sail(ready, yard));
		const arrival = yard.at;
		const pending = advanceTo(loaded, arrival);
		const delivered = reload(yard.arrive(pending));
		const observed = advanceTo(delivered, arrival + 60);
		const availableT = stock(delivered, "Alloys", yard.voyage.to);
		const receivedT = availableT - stock(pending, "Alloys", yard.voyage.to);
		const report = notices(observed);
		const returned = back.arrive(advanceTo(sail(observed, back), back.at));
		const next = second.arrive(advanceTo(sail(returned, second), second.at));
		return {
			refinery: contents.stations.find((s) => s.type === "refinery")!.name,
			arrival,
			receivedT,
			availableT,
			notices: report,
			ageS: report.length ? observed.gameTime - report[0].atS : null,
			before: notices(pending),
			unconnected: notices(observed, 42),
			returned: notices(returned, 59, "station-refinery"),
			second: notices(next, 59, "station-trade"),
			replay: yard.arrive(delivered) === delivered,
			source,
			delivered,
		};
	};
	const intact = sample("intact");
	const result = (s: ReturnType<typeof sample>) => {
		const { delivered, ...measure } = s;
		const restored = replace(
			delivered,
			"Alloys",
			intact.availableT - s.availableT,
		);
		return {
			...measure,
			afterReplacementT: stock(restored, "Alloys", yard.voyage.to),
			afterReplacement: notices(restored),
		};
	};
	return {
		fixtureVersion: 2,
		inputDemandT: INPUT_DEMAND_T,
		fixture:
			"seed 47 / galaxy 0 / system 59 / trade freighter 1 voyage 1 to refinery freighter 1 voyage 3",
		machineryT,
		intact: result(intact),
		missed: result(sample("missed")),
		replaced: result(sample("replaced")),
		local: result(sample("local")),
	};
}
