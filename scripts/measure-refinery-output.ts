import { freightVoyage } from "../tests/helpers/freight-voyage";
import { dispatchFreight, loseFreight } from "../src/load-freight";
import { unloadFreight } from "../src/unload-freight";
import { MARKET_PERIOD_MIN } from "../src/market";
import { REFINERY_POLICY, type RefineryRun } from "../src/refinery-output";
import {
	advanceTo,
	commitFreight,
	freightStockNow,
	parseWorld,
	serializeWorld,
	type WorldState,
} from "../src/world-state";

export function refineryOutputReport() {
	const f = freightVoyage(1);
	const delivery = freightVoyage(4);
	const policy = REFINERY_POLICY;
	const station = f.voyage.to;
	const observe = (world: WorldState) =>
		freightStockNow(world, f.record).ports[station].goods;
	const market = (
		world: WorldState,
		good: string,
		units: number,
		port = station,
	) =>
		commitFreight(world, 0, undefined, {
			kind: "trade",
			station: port,
			good,
			units,
		}).world;
	const begin = dispatchFreight(f.before, f.galaxy, policy, [f.voyage]).world;
	const lost = loseFreight(advanceTo(begin, begin.gameTime + 1), 0, f.voyage, {
		causeKind: "weapons",
		actorId: "raider",
		playerRole: "none",
	});
	const period = MARKET_PERIOD_MIN * 60;
	const runs: RefineryRun[] = [];
	const until = (world: WorldState, at: number) =>
		advanceTo(world, at, undefined, undefined, {
			policy,
			onStep: () => {},
			onRefinery: (r) => runs.push(r),
		});
	const due = begin.gameTime + period;
	const draw = advanceTo(lost.world, due - 1);
	const empty = market(draw, "Machinery", -observe(draw).Machinery.stock);
	const shortage = until(empty, due);
	const restored = parseWorld(serializeWorld(shortage));
	const dispatched = dispatchFreight(
		market(
			advanceTo(restored, delivery.voyage.departureAtS),
			"Machinery",
			10,
			delivery.voyage.from,
		),
		delivery.galaxy,
		policy,
		[delivery.voyage],
	).world;
	const arrival = advanceTo(dispatched, delivery.leg.completedAtS);
	const received = unloadFreight(arrival, delivery.record, [
		{ route: delivery.route, instance: 0 },
	]);
	const control = advanceTo(shortage, due + period - 1);
	let ready = advanceTo(received, control.gameTime);
	for (const [good, left] of Object.entries({
		"Metallic ore POOR": 1,
		"Metallic ore STD": 2,
		"Metallic ore RICH": 2,
	})) {
		const used = observe(ready)[good].stock - left;
		if (used < 1) throw Error("insufficient ore for refinery sample");
		ready = market(ready, good, -used);
	}
	const supplied = until(ready, due + period);
	const saved = parseWorld(serializeWorld(supplied));
	if (
		runs.length !== 2 ||
		!runs[0].backgroundG ||
		runs[1].backgroundG ||
		observe(control).Machinery.stock ||
		observe(ready).Machinery.stock - observe(saved).Machinery.stock !== 1 ||
		observe(saved).Alloys.stock - observe(ready).Alloys.stock !== 3 ||
		until(saved, due + period).galaxies[0].freight !== saved.galaxies[0].freight
	)
		throw Error("refinery comparison diverged");
	return {
		seed: f.before.seed,
		station,
		stockRecovery: !!shortage.galaxies[0].freight?.recovering,
		missedMachineryT: lost.manifest!.find((l) => l.good === "Machinery")!
			.tonnes,
		restoredMachineryT:
			observe(received).Machinery.stock - observe(arrival).Machinery.stock,
		withoutResupply: observe(control).Machinery.stock,
		runs,
		stockedAlloysT: observe(saved).Alloys.stock - observe(ready).Alloys.stock,
		remainderT:
			saved.galaxies[0].freight!.stations[station].remainder?.Alloys ?? 0,
	};
}
