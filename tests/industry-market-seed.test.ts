import { expect, test } from "bun:test";
import { carrierKey } from "../src/carrier-key";
import { readDeficit, recordTrade } from "../src/deficits";
import { freightSnapshot, planFreight } from "../src/freight-plan";
import { generateGalaxy } from "../src/galaxy";
import { dispatchFreight, LIVE_INDUSTRY } from "../src/load-freight";
import { marketStationOf, MARKET_PERIOD_MIN } from "../src/market";
import { refineryInputs } from "../src/refinery-output";
import { newCommanderRecord } from "../src/save-envelope";
import { stationMarketScreen } from "../src/station-console";
import { generateContents } from "../src/system";
import {
	advanceTo,
	freightStockNow,
	parseWorld,
	serializeWorld,
	shipmentSearch,
	type WorldState,
} from "../src/world-state";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import { chooseShipment } from "../src/late-departure";
import { freightVoyage } from "./helpers/freight-voyage";
import { gameWith } from "./lib/game-methods";
import { unloadFreight } from "../src/unload-freight";
import { industrialJourney } from "../scripts/lib/industrial-journey";

test("the browser journey buys real stock before the commercial load empties its shelf", () => {
	const journey = industrialJourney();
	expect(journey.finish.commander.state.hull).toBe("freighter");
	expect(journey.trace.repaired).toEqual(journey.trace.intact);
	expect(journey.trace.missed.available).toBeLessThan(
		journey.trace.intact.available,
	);
});

function consoleAt(
	world: WorldState,
	galaxy = 0,
	system = 2,
	type: "trade" | "refinery" = "trade",
) {
	const record = generateGalaxy(world.seed, galaxy).systems[system];
	const station = generateContents(record).stations.find(
		(s) => s.type === type,
	)!;
	const key = carrierKey(system, station.localCarrierId);
	const saved = newCommanderRecord("courier");
	const game = gameWith(["dockedStationContext"], {
		stationOf: () => station,
		marketStationOf,
	});
	Object.assign(game, {
		world: { seed: world.seed, gameTime: world.gameTime, system: { record } },
		commerceWorld: world,
		dock: { phase: "docked", stationId: station.id },
		freightPending: () => false,
		stationKey: () => key,
	});
	const context = game.dockedStationContext();
	const env = context.envelope;
	const deficits = env.freight?.stockDeficits ?? env.deficits;
	const rows = stationMarketScreen({
		station: context.market,
		economy: context.economy,
		displayTL: record.displayTL,
		gameTimeMin: context.gameTimeMin,
		cargo: saved.state.cargo,
		holdT: 20,
		deficitOf: (good) =>
			readDeficit(env.deficits, key, good, world.gameTime / 60),
		stockDeficitOf: (good) =>
			readDeficit(deficits, key, good, world.gameTime / 60),
		stockMovements: env.freight?.stations[key]?.goods,
	});
	return { record, station, key, rows, deficits };
}

function marked() {
	const f = freightVoyage();
	const world = structuredClone(f.before);
	world.galaxies[0].deficits = recordTrade({}, f.voyage.from, {
		goodName: "Machinery",
		units: 2,
		gameTimeMin: world.gameTime / 60,
		holdT: 20,
	});
	world.galaxies[0].deficits = recordTrade(
		world.galaxies[0].deficits,
		f.voyage.to,
		{
			goodName: "Machinery",
			units: 10,
			gameTimeMin: world.gameTime / 60,
			holdT: 20,
		},
	);
	return { ...f, world: parseWorld(serializeWorld(world)) };
}

test("the saved two-tonne deficit leaves three tonnes in the console, planner and refinery reader", () => {
	const { world, record, voyage, galaxy } = marked();
	const visible = consoleAt(world);
	const row = visible.rows.find((r) => r.commodity.name === "Machinery")!;
	expect(row.quantity).toBe(3);
	expect(row.buyCr).toBe(62.2);
	expect(row.sellCr).toBe(54);
	const stock = freightStockNow(world, record).ports[voyage.from].goods
		.Machinery.stock;
	expect(stock).toBe(3);
	expect(
		refineryInputs(
			{ seed: world.seed, record },
			voyage.from,
			visible.deficits,
			world.gameTime,
			{ goods: {} },
		).Machinery,
	).toBe(3);
	const launched = dispatchFreight(world, galaxy, LIVE_INDUSTRY, [voyage]);
	const loaded = launched.committed[0].manifest.find(
		(l) => l.good === "Machinery",
	)!.tonnes;
	expect(loaded).toBe(3);
	expect(
		consoleAt(launched.world).rows.find(
			(r) => r.commodity.name === "Machinery",
		)!.quantity,
	).toBe(0);
	expect(
		dispatchFreight(launched.world, galaxy, LIVE_INDUSTRY, [voyage]).world,
	).toEqual(launched.world);
});

test("the rejected record-seed control still exposes the second draw", () => {
	const { world, record, voyage } = marked();
	const wrong = freightSnapshot({
		seed: record.seed,
		records: [record],
		deficits: world.galaxies[0].deficits,
		atS: world.gameTime,
	});
	expect(wrong.ports[voyage.from].goods.Machinery.stock).toBe(8);
	expect(wrong.ports[voyage.from].goods.Machinery.stock).not.toBe(
		consoleAt(world).rows.find((r) => r.commodity.name === "Machinery")!
			.quantity,
	);
});

test("a partial hold leaves the exact residual and an empty shelf refuses Machinery", () => {
	const { world, record, voyage, galaxy } = marked();
	const partial = dispatchFreight(world, galaxy, LIVE_INDUSTRY, [
		{ ...voyage, holdT: 2, legacy: [] },
	]);
	expect(partial.committed[0].manifest).toContainEqual({
		good: "Machinery",
		tonnes: 2,
	});
	expect(
		freightStockNow(partial.world, record).ports[voyage.from].goods.Machinery
			.stock,
	).toBe(1);
	expect(
		consoleAt(partial.world).rows.find((r) => r.commodity.name === "Machinery")!
			.quantity,
	).toBe(1);
	const snapshot = freightStockNow(world, record);
	for (const port of Object.values(snapshot.ports))
		for (const good of Object.values(port.goods)) good.stock = 0;
	const refused = planFreight({ ...snapshot, atS: world.gameTime - 1 }, [
		{ ...voyage, legacy: [] },
	])[0];
	expect(refused.manifest).toEqual([]);
	expect(refused.skipped).toBe("no-stock");
	const empty = structuredClone(world);
	empty.galaxies[0].deficits[voyage.from] = {
		updatedAt: empty.gameTime / 60,
		goods: Object.fromEntries(
			Object.entries(snapshot.ports[voyage.from].goods).map(([good, row]) => [
				good,
				row.baseline,
			]),
		),
	};
	const launched = dispatchFreight(empty, galaxy, LIVE_INDUSTRY, [
		{ ...voyage, legacy: [] },
	]);
	expect(launched.committed[0].manifest).toEqual([]);
	expect(
		consoleAt(launched.world).rows.find(
			(r) => r.commodity.name === "Machinery",
		)!.quantity,
	).toBe(0);
});

test("a historical eight-tonne manifest and its saved deficit survive reload and settle once", () => {
	const f = freightVoyage();
	const world = structuredClone(f.world);
	const env = world.galaxies[0];
	const freight = env.freight!;
	const load = freight.loads[0];
	load.manifest = [{ good: "Machinery", tonnes: 8 }];
	load.lines = [{ good: "Machinery", units: 8, unit: "t", recovered: 0 }];
	freight.stations = { [load.from]: { goods: { Machinery: -8 } } };
	env.deficits = {
		[load.from]: { goods: { Machinery: 2 }, updatedAt: world.gameTime / 60 },
	};
	freight.stockDeficits = structuredClone(env.deficits);
	const saved = serializeWorld(world);
	const restored = parseWorld(saved);
	expect(serializeWorld(restored)).toEqual(saved);
	expect(
		dispatchFreight(restored, f.galaxy, LIVE_INDUSTRY, [f.voyage]).world,
	).toEqual(restored);
	expect(
		freightStockNow(restored, f.record).ports[load.from].goods.Machinery.stock,
	).toBe(0);
	const received = unloadFreight(
		advanceTo(restored, f.leg.completedAtS),
		f.record,
		[{ route: f.route, instance: 0 }],
	);
	expect(received.galaxies[0].freight!.stations[load.to].goods.Machinery).toBe(
		8,
	);
	const reloaded = parseWorld(serializeWorld(received));
	expect(
		unloadFreight(reloaded, f.record, [{ route: f.route, instance: 0 }]),
	).toBe(reloaded);
});

test("world seed survives distant systems, galaxy namespaces, an epoch, recovery and reload", () => {
	const f = marked();
	let world = dispatchFreight(f.world, f.galaxy, LIVE_INDUSTRY, [
		f.voyage,
	]).world;
	world = parseWorld(
		serializeWorld(
			advanceTo(world, world.gameTime + MARKET_PERIOD_MIN * 60 * 2),
		),
	);
	for (const [galaxy, system, type] of [
		[0, 2, "trade"],
		[0, 2, "refinery"],
		[0, 59, "refinery"],
		[3, 2, "trade"],
	] as const) {
		const { record, key, rows, deficits } = consoleAt(
			world,
			galaxy,
			system,
			type,
		);
		const snapshot = freightStockNow(world, record);
		const available = refineryInputs(
			{ seed: world.seed, record },
			key,
			deficits,
			world.gameTime,
			world.galaxies[galaxy].freight?.stations[key] ?? { goods: {} },
		);
		for (const name of Object.keys(available)) {
			const quantity = rows.find((r) => r.commodity.name === name)!.quantity!;
			expect(snapshot.ports[key].goods[name].stock).toBe(quantity);
			expect(available[name]).toBe(quantity);
		}
	}
	expect(world.galaxies[3].freight).toBeUndefined();
});

test("a refinery market cache distinguishes quote worlds even with the same system record", () => {
	const { world, record, voyage } = marked();
	const input = (seed: number) =>
		refineryInputs(
			{ seed, record },
			voyage.from,
			world.galaxies[0].deficits,
			world.gameTime,
			{ goods: {} },
		);
	expect(input(world.seed).Machinery).toBe(3);
	expect(input(record.seed).Machinery).toBe(8);
	expect(input(world.seed).Machinery).toBe(3);
});

test("the module worker receives the same stock as the docked console", async () => {
	const { world, record } = marked();
	const actors = buildHaulerPlans(
		generateGalaxy(world.seed, 0),
		record.index,
		(i) => generateContents(generateGalaxy(world.seed, 0).systems[i]),
	).map((p) => p.actor);
	const input = shipmentSearch(world, record, actors, LIVE_INDUSTRY)!;
	expect(input).not.toBeNull();
	expect(input.freight!.ports[consoleAt(world).key].goods.Machinery.stock).toBe(
		3,
	);
	const worker = new Worker(
		new URL("../src/missing-shipment.worker.ts", import.meta.url).href,
	);
	try {
		const result = await new Promise((resolve, reject) => {
			worker.onmessage = (e) => resolve(e.data);
			worker.onerror = reject;
			worker.postMessage(input);
		});
		expect(result).not.toBeNull();
		expect(result).toEqual(chooseShipment(input));
	} finally {
		worker.terminate();
	}
});
