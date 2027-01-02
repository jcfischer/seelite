import { FreighterIncident, REFINERY_BATCH } from "../src/freighter-incident";
import { outfittingScreen } from "../src/outfitting";
import { run as greedy, worldFor, START_CR } from "./lib/greedy-trader";
import { raiderDestruction } from "../src/raider-wreck";
import { RAIDER_HULL_ID } from "../src/raider-slots";
import { serviceAccess, yardJourney } from "./lib/industry-balance";
import { supplyStepReport } from "./measure-supply-step";
import { refineryOutputReport } from "./measure-refinery-output";
import { eager, sampleFlights, catchupReport } from "./measure-freight-catchup";
import {
	freightVoyage,
	fenceOutside,
	industrialIncident,
} from "../tests/helpers/freight-voyage";
import { unloadFreight } from "../src/unload-freight";
import {
	LIVE_INDUSTRY,
	dispatchFreight,
	loseFreight,
} from "../src/load-freight";
import { RECOVERY_HALF_LIFE_S } from "../src/stock-recovery";
import { freightLoadId, type FreightLoad } from "../src/freight-state";
import { systemIndexOfKey, carrierKey } from "../src/carrier-key";
import { accountOf, displayAmount } from "../src/commodity-pools";
import { readDeficit, recordTrade } from "../src/deficits";
import { flyFreighter } from "../src/freighter-voyages";
import {
	freightSnapshot,
	type FreightVoyage,
	haulerFreightVoyages,
	legVoyage,
	planFreight,
} from "../src/freight-plan";
import {
	type SystemRecord,
	generateGalaxy,
	startSystem,
	neighbours,
} from "../src/galaxy";
import {
	yardCommerceEnvelope,
	applyHoldEvent,
	handOverEnvelope,
} from "../src/holdings";
import { memoryIncidentId } from "../src/missing-shipment-rows";
import { PLAYER_BASELINE_HULL } from "../src/hull";
import { hullReachFrom } from "../src/hull-reach";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import { emptyPending, rungsOf } from "../src/ladder";
import {
	commodity,
	hasMarket,
	marketStationOf,
	marketRow,
	stationCommodities,
} from "../src/market";
import {
	missingShipmentCargo,
	MISSING_SHIPMENT_ROUND_TRIPS,
} from "../src/missing-shipment";
import { custodyTonnesAboard } from "../src/missing-shipment-hold";
import {
	newCommanderRecord,
	serializeSave,
	parseSave,
	type SaveEnvelope,
} from "../src/save-envelope";
import {
	commanderHold,
	commanderJumpRangeLy,
	transactAtStation,
	type StationAction,
	type ConsoleInput,
} from "../src/station-commerce";
import { stationMarketScreen } from "../src/station-console";
import { generateContents, type Station } from "../src/system";
import {
	advanceTo,
	freightStockNow,
	freightStock,
	identifyMissingShipment,
	newWorld,
	parseWorld,
	serializeWorld,
	reserveMissingShipment,
	shortageDueAtS,
	stationServices,
	type IndustryPolicy,
	type WorldState,
	WORLD_GENERATOR_VERSION,
} from "../src/world-state";
import {
	ALL_GALAXIES,
	forEachSystem,
	worldSeeds,
} from "../tests/helpers/station-rows";
import { compareYard } from "./lib/yard-comparison";

const HOUR = 3600;
const DAY = 24 * HOUR;
const fixtureVersion = 2;
const encoder = new TextEncoder();
function checked(value: unknown) {
	return JSON.stringify(value, (_key, x) => {
		if (typeof x === "number" && !Number.isFinite(x))
			throw new Error("non-finite industry sample");
		return x;
	});
}
function census(seed: number) {
	let stations = 0,
		stockouts = 0,
		quotes = 0;
	forEachSystem(seed, ALL_GALAXIES, (record, contents) => {
		for (const station of contents.stations) {
			if (!hasMarket(station)) continue;
			const market = marketStationOf(station, seed);
			for (const good of stationCommodities(market)) {
				const row = marketRow(good, record.economy, market, 0);
				if (row.quantity < 0 || !Number.isFinite(row.priceCr + row.quantity))
					throw new Error("non-finite market row");
				if (!good.sellOnly && row.quantity === 0) stockouts++;
				quotes++;
			}
			stations++;
		}
	});
	if (!stations || !quotes) throw new Error("incomplete market corpus");
	return { stations, stockouts, quotes };
}

function incident(seed: number) {
	const galaxy = generateGalaxy(seed, 0);
	for (const record of galaxy.systems) {
		const actors = buildHaulerPlans(galaxy, record.index, (i) =>
			generateContents(galaxy.systems[i]),
		).map((p) => p.actor);
		const world = reserveMissingShipment(newWorld(seed), record, actors);
		const binding = world.galaxies[0].missingShipments[0]?.binding;
		if (!binding) continue;
		const station = generateContents(record).stations.find(
			(s) => s.id === binding.to,
		);
		const actor = actors.find((a) => a.key === binding.key);
		if (!station || !actor) throw new Error("missing shipment endpoint");
		const { legs } = flyFreighter(record, actor, MISSING_SHIPMENT_ROUND_TRIPS, {
			instance: binding.instance,
		});
		const eligibleVoyages = legs.filter(
			(l) =>
				l.destinationType === "refinery" && missingShipmentCargo(l.manifest),
		).length;
		if (!eligibleVoyages) throw new Error("no eligible voyages");
		return {
			world,
			binding,
			key: carrierKey(record.index, station.localCarrierId),
			eligibleVoyages,
		};
	}
	throw new Error("no lost freighter");
}

type Advance = (world: WorldState, at: number) => WorldState;
function shortageRun(fixture: ReturnType<typeof incident>, advance: Advance) {
	const { binding, key, eligibleVoyages } = fixture;
	const due = shortageDueAtS(binding);
	const atLoss = advance(fixture.world, due);
	let world = atLoss;
	const deficit = () =>
		readDeficit(
			world.galaxies[0].deficits,
			key,
			binding.good,
			world.gameTime / 60,
		);
	const shortage = deficit();
	if (!(shortage > 0)) throw new Error("no shortage");
	let recoveryMinutes = 0;
	while (deficit() > 0 && recoveryMinutes < DAY / 60) {
		recoveryMinutes++;
		world = advance(world, due + recoveryMinutes * 60);
	}
	if (deficit() !== 0) throw new Error("unrecovered shortage");
	const lossSave = checked(serializeWorld(atLoss));
	world = advance(parseWorld(JSON.parse(lossSave)), due + 30 * DAY);
	return {
		eligibleVoyages,
		shortage,
		lossSave,
		destination: key,
		lostGood: binding.good,
		lossSaveBytes: encoder.encode(lossSave).length,
		recoveryMinutes,
		afterRevisit: deficit(),
	};
}

function consoleAt(
	save: SaveEnvelope,
	record: SystemRecord,
	station: Station,
): ConsoleInput {
	const { world, commander } = save;
	const stationKey = carrierKey(record.index, station.localCarrierId);
	return {
		commander: commander.state,
		stationKey,
		station: marketStationOf(station, world.seed),
		economy: record.economy,
		displayTL: record.displayTL,
		gameTimeMin: world.gameTime / 60,
		deficits: world.galaxies[0].deficits,
		stockDeficits: world.galaxies[0].freight?.stockDeficits,
		stockMovements: world.galaxies[0].freight?.stations[stationKey]?.goods,
		entrustedT: custodyTonnesAboard(commander.requests, world),
		rungs: rungsOf(commander.ladders),
		services: stationServices(world, 0, stationKey),
		hullReach: (h) =>
			hullReachFrom(generateGalaxy(world.seed, 0).systems, record, h),
	};
}
function rows(input: ConsoleInput) {
	return stationMarketScreen({
		...input,
		holdT: commanderHold(input.commander, input.entrustedT).capacityT,
		cargo: input.commander.cargo,
		stockDeficitOf:
			input.stockDeficits &&
			((name) =>
				readDeficit(
					input.stockDeficits!,
					input.stationKey,
					name,
					input.gameTimeMin,
				)),
		deficitOf: (name) =>
			readDeficit(input.deficits, input.stationKey, name, input.gameTimeMin),
	});
}
function route(seed: number) {
	const galaxy = generateGalaxy(seed, 0);
	const home = startSystem(galaxy);
	const commander = newCommanderRecord(PLAYER_BASELINE_HULL, {
		systemIndex: home.index,
		firstDay: "guided",
	});
	const markets = generateContents(home).stations.filter(hasMarket);
	const trade = markets.find((s) => s.type === "trade");
	const local = markets.find((s) => s !== trade);
	const neighbour = neighbours(
		galaxy.systems,
		home,
		commanderJumpRangeLy(commander.state),
	)[0];
	const remote = generateContents(neighbour).stations.find(hasMarket);
	if (!trade || !local || !remote) throw new Error("missing trade endpoint");
	const start: SaveEnvelope = { world: newWorld(seed), commander };
	const offers = rows(
		consoleAt(
			{ ...start, world: advanceTo(start.world, HOUR / 2) },
			home,
			trade,
		),
	);
	const good = offers.find(
		(r) =>
			r.listed &&
			!r.commodity.illegal &&
			!r.commodity.sellOnly &&
			r.quantity! >= 1 &&
			r.buyCr! <= commander.state.credits,
	);
	if (!good) throw new Error("no guided purchase");
	return {
		start,
		commodity: good.commodity.name,
		stops: [
			{ record: home, station: trade, hour: 0.5, buy: true },
			{ record: home, station: local, hour: 3, buy: false },
			{ record: home, station: trade, hour: 4, buy: true },
			{ record: neighbour, station: remote, hour: 8, buy: false },
		],
	};
}

function tradeDay(
	plan: ReturnType<typeof route>,
	advance: Advance,
	reload: boolean,
) {
	const { start, commodity } = plan;
	let save: SaveEnvelope = start;
	const saves: string[] = [];
	const trades = plan.stops.map(({ record, station, hour, buy }) => {
		const world = advance(save.world, hour * HOUR);
		const { commander } = save;
		const input = consoleAt({ world, commander }, record, station);
		const action: StationAction = {
			type: buy ? "buy-commodity" : "sell-commodity",
			commodity,
			quantity: 1,
		};
		const screen = rows(input).filter((r) => r.listed);
		const offer = screen.find((r) => r.commodity.name === commodity);
		if (offer?.buyCr === undefined || offer.sellCr === undefined)
			throw new Error("missing trade quote");
		const result = transactAtStation({ ...input, action });
		if (!result.accepted) throw new Error("trade refused " + result.reason);
		const out = applyHoldEvent(
			{
				...commander,
				commander: commander.state,
				ladderPending: emptyPending(),
			},
			world,
			{ kind: "market", action, result, galaxyIndex: 0, at: world.gameTime },
		);
		const state = out.holdings.commander;
		save = {
			world: out.world,
			commander: {
				...commander,
				state,
				ladders: out.holdings.ladders,
				systemIndex: record.index,
				dockedAt: input.stationKey,
			},
		};
		const wire = checked(serializeSave(save));
		saves.push(wire);
		if (reload && buy) save = parseSave(JSON.parse(wire));
		return {
			system: record.index,
			station: input.stationKey,
			hour,
			commodity,
			held: state.cargo[commodity] ?? 0,
			cashCr: displayAmount(accountOf(state).cash),
			saveBytes: encoder.encode(wire).length,
			askCr: offer.buyCr,
			bidCr: offer.sellCr,
			prices: screen.map((r) => [r.buyCr, r.sellCr, r.quantity]),
		};
	});
	const profit =
		accountOf(save.commander.state).cash -
		accountOf(start.commander.state).cash;
	return { trades, profitCr: displayAmount(profit), saves };
}

type Plan = ReturnType<typeof route>;
function priorSave(plan: Plan) {
	const { start } = plan;
	const dock = plan.stops
		.slice(0, 2)
		.find(
			({ record, station }) =>
				consoleAt(start, record, station).services?.market,
		);
	if (!dock) throw new Error("no open start market");
	const prior = tradeDay(
		{ ...plan, stops: [{ ...dock, hour: 0, buy: true }] },
		advanceTo,
		false,
	);
	return prior.saves[0];
}

function run(
	seed: number,
	policy: IndustryPolicy | undefined,
	plan: Plan,
	loss: ReturnType<typeof incident>,
	prior: string,
) {
	const work = { clock: 0, freight: 0, manufacture: 0 };
	const advance: Advance = (world, at) =>
		advanceTo(world, at, undefined, undefined, {
			policy,
			onStep: (time, step) => {
				if (!Number.isFinite(time)) throw new Error("invalid clock");
				work[step]++;
			},
		});
	const day = tradeDay(plan, advance, false);
	const resumed = tradeDay(plan, advance, true);
	if (checked(day) !== checked(resumed))
		throw new Error("save replay diverged");
	const existing = tradeDay(
		{ ...plan, start: parseSave(JSON.parse(prior)) },
		advance,
		true,
	);
	const shortage = shortageRun(loss, advance);
	if (
		work.freight !== (policy?.freight ? work.clock : 0) ||
		work.manufacture !== (policy?.manufacture ? work.clock : 0)
	)
		throw new Error("wrong simulation steps");
	const hours = plan.stops.at(-1)?.hour;
	if (!hours || hours < 0) throw new Error("empty trading day");
	const rate = (pilot: typeof day) => ({
		...pilot,
		profitPerGameHourCr: pilot.profitCr / hours,
	});
	return {
		seed,
		...census(seed),
		...rate(day),
		existing: rate(existing),
		...shortage,
		boundaries: work.clock,
	};
}

type Sample = ReturnType<typeof run>;
export function verifyIndustry(
	seeds: readonly number[],
	control: readonly Sample[],
	candidate: readonly Sample[],
) {
	if (
		!seeds.length ||
		control.length !== seeds.length ||
		candidate.length !== seeds.length
	)
		throw new Error("wrong scenario count");
	for (const [i, seed] of seeds.entries()) {
		let expectedStations = 0,
			expectedQuotes = 0;
		forEachSystem(seed, ALL_GALAXIES, (record, contents) => {
			for (const station of contents.stations.filter(hasMarket)) {
				expectedStations++;
				expectedQuotes += stationCommodities(
					marketStationOf(station, record.seed),
				).length;
			}
		});
		for (const sample of [control[i], candidate[i]]) {
			if (
				sample.seed !== seed ||
				!expectedStations ||
				sample.stations !== expectedStations ||
				!(
					sample.quotes === expectedQuotes &&
					sample.quotes > 0 &&
					sample.eligibleVoyages > 0 &&
					sample.boundaries > 0
				)
			)
				throw new Error("incomplete industry sample");
			for (const pilot of [sample, sample.existing]) {
				if (
					!pilot ||
					pilot.trades.length !== 4 ||
					pilot.saves.length !== 4 ||
					pilot.trades.some((t) => !t.prices.length || !t.saveBytes)
				)
					throw new Error("incomplete pilot day");
			}
		}
		if (checked(control[i]) !== checked(candidate[i]))
			throw new Error("industry comparison diverged");
	}
}

export function compareIndustry(seeds: readonly number[]) {
	if (!seeds.length) throw new Error("empty industry corpus");
	const control = [],
		candidate = [];
	for (const seed of seeds) {
		const plan = route(seed),
			loss = incident(seed),
			prior = priorSave(plan);
		control.push(run(seed, undefined, plan, loss, prior));
		candidate.push(
			run(seed, { freight: true, manufacture: true }, plan, loss, prior),
		);
	}
	verifyIndustry(seeds, control, candidate);
	return {
		fixtureVersion,
		worldGeneratorVersion: WORLD_GENERATOR_VERSION,
		control,
		candidate,
	};
}

const FREIGHT_AT_S = HOUR / 6;

function freightRoutes(seed: number) {
	const galaxy = generateGalaxy(seed, 0);
	for (const record of galaxy.systems) {
		const contentsFor = (i: number) => generateContents(galaxy.systems[i]);
		if (!contentsFor(record.index).stations.some((s) => s.type === "refinery"))
			continue;
		const voyages: FreightVoyage[] = [];
		const records = new Set([record]);
		for (const plan of buildHaulerPlans(galaxy, record.index, contentsFor)) {
			const { actor } = plan;
			if (plan.vocation === "hauler") {
				const ordinal = Math.max(
					0,
					Math.ceil(
						(FREIGHT_AT_S - actor.schedule.departureAtS) /
							actor.schedule.cycleS,
					),
				);
				const legs = haulerFreightVoyages(galaxy, plan, ordinal, 0);
				records.add(galaxy.systems[Number(legs[0].to.split(":")[0])]);
				voyages.push(...legs);
				continue;
			}
			for (const leg of flyFreighter(record, actor, 1, {
				searchStartAtS: FREIGHT_AT_S,
			}).legs)
				voyages.push(legVoyage(record, actor.hullId, leg));
		}
		const snapshot = freightSnapshot({
			seed,
			records: [...records],
			deficits: {},
			atS: FREIGHT_AT_S,
		});
		const loads = planFreight(snapshot, voyages);
		const example = loads.find(
			(l) =>
				l.planned &&
				l.manifest.length &&
				snapshot.ports[l.voyage.to].type === "refinery",
		);
		if (!example) continue;
		return {
			seed,
			system: record.index,
			atS: FREIGHT_AT_S,
			routes: loads.map(({ voyage, manifest, planned, skipped }) => ({
				carrier: voyage.key,
				voyage: voyage.voyage,
				origin: voyage.from,
				destination: voyage.to,
				holdT: voyage.holdT,
				allocation: manifest.map((l) => `${l.good} ${l.tonnes}`),
				planned,
				skipped: skipped ?? null,
			})),
			refineryExample: {
				origin: example.voyage.from,
				destination: example.voyage.to,
				allocation: example.manifest,
			},
		};
	}
	throw new Error("no refinery freight route");
}

export function freightReport(seeds: readonly number[]) {
	if (!seeds.length) throw new Error("empty freight corpus");
	return seeds.map(freightRoutes);
}

export function unloadFreightReport() {
	const f = freightVoyage();
	const original = f.world.galaxies[0].freight!.loads[0];
	const receipt = { route: f.route, instance: 0 };
	const docked = (world: WorldState) =>
		unloadFreight(advanceTo(world, f.leg.completedAtS), f.record, [receipt]);
	const intact = docked(f.world);
	const disrupt = (playerRole: "direct" | "none") =>
		loseFreight(advanceTo(f.world, f.world.gameTime + 1), 0, f.voyage, {
			causeKind: "weapons",
			actorId: playerRole === "direct" ? "player" : "raider",
			playerRole,
		}).world;
	const pirate = disrupt("none");
	const player = disrupt("direct");
	const commander = newCommanderRecord("courier");
	const line = original.lines[0];
	const partial = applyHoldEvent(
		{ ...commander, commander: commander.state, ladderPending: emptyPending() },
		player,
		{
			kind: "scoop",
			commodity: line.good,
			tonnes: line.units,
			freight: { galaxy: 0, id: freightLoadId(original) },
		},
	).world;
	const lateRoute = { ...f.route, completedAtS: f.leg.completedAtS + 600 };
	const waiting = advanceTo(f.world, f.leg.completedAtS);
	const delayed = unloadFreight(
		advanceTo(waiting, lateRoute.completedAtS),
		f.record,
		[{ route: lateRoute, instance: 0 }],
	);
	const restored = parseWorld(serializeWorld(intact));
	const retry = unloadFreight(restored, f.record, [receipt]);
	if (retry !== restored) throw Error("unload checkpoint replay wrote twice");
	const cases = {
		intact,
		pirate: advanceTo(pirate, f.leg.completedAtS),
		player: advanceTo(player, f.leg.completedAtS),
		partial: advanceTo(partial, f.leg.completedAtS),
		waiting,
		delayed,
		retry,
	};
	const matched = Object.entries(cases).map(([scenario, world]) => ({
		fixture: "seed 47 / system 2 / local freighter / first outbound",
		scenario,
		rows: unloadingRows(original, world),
	}));
	return [...matched, ...stolenUnloadingReport()];
}

export function unloadingRows(original: FreightLoad, world: WorldState) {
	const state = world.galaxies[0].freight!;
	const load = state.loads.find(
		(l) => freightLoadId(l) === freightLoadId(original),
	);
	return original.lines.map((line) => {
		const pending = load?.lines.find((l) => l.good === line.good);
		const origin = state.stations[original.from]?.goods[line.good] ?? 0;
		const destination = state.stations[original.to]?.goods[line.good] ?? 0;
		const carrier = load && !load.loss ? line.units : 0;
		const recovered = load?.loss ? (pending?.recovered ?? 0) : 0;
		const lost = load?.loss
			? line.units - (pending?.recovered ?? 0)
			: (state.cursors[original.carrier]?.losses?.[line.good] ?? 0);
		const unaccounted = -origin - carrier - destination - recovered - lost;
		if (unaccounted !== 0 || -origin !== line.units)
			throw Error("unaccounted freight unit");
		return {
			good: line.good,
			unit: line.unit,
			origin: { port: original.from, units: origin },
			carrier: { key: original.carrier, units: carrier },
			destination: { port: original.to, units: destination },
			recovered,
			lost,
			unaccounted,
		};
	});
}

function stolenUnloadingReport() {
	const f = industrialIncident();
	const original = f.world.galaxies[0].freight!.loads[0];
	const intact = unloadFreight(
		advanceTo(f.world, f.leg.completedAtS, undefined, () => false),
		f.record,
		[{ route: f.route, instance: 0 }],
	);
	if (
		intact.galaxies[0].freight!.loads.some(
			(l) => freightLoadId(l) === freightLoadId(original),
		)
	)
		throw Error("intact incident did not unload");
	const lost = advanceTo(f.world, f.binding.arrivalAtS + 1);
	let world = identifyMissingShipment(
		lost,
		0,
		memoryIncidentId(lost.galaxies[0].missingShipments[0]),
		lost.gameTime,
		"visual identification",
	);
	world = structuredClone(world);
	const row = world.galaxies[0].missingShipments[0];
	row.items.cargo.state = "held";
	const fence = fenceOutside(0, f.record.index);
	const transfer = {
		galaxy: 0,
		incidentId: memoryIncidentId(row),
		item: "cargo-fence" as const,
		port: {
			galaxy: 0,
			system: fence.record.index,
			stationId: fence.station.id,
			hostile: false,
		},
	};
	const moved = handOverEnvelope(
		{ world, commander: newCommanderRecord("courier") },
		transfer,
	);
	const restored = parseSave(serializeSave(moved));
	if (handOverEnvelope(restored, transfer) !== restored)
		throw Error("stolen resale replay wrote twice");
	const port = carrierKey(fence.record.index, fence.station.localCarrierId);
	return [
		{ scenario: "incident-intact", world: intact },
		{ scenario: "stolen-resale", world: restored.world },
	].map(({ scenario, world }) => ({
		fixture: "seed 47 / system 2 / first bound Machinery delivery",
		scenario,
		rows: unloadingRows(original, world).map((line) => {
			const units =
				world.galaxies[0].freight!.stations[port]?.goods[line.good] ?? 0;
			if (units !== line.recovered)
				throw Error("recovered freight missing from its receiving port");
			return { ...line, recoveredAt: { port, units } };
		}),
	}));
}

export function recoveryReport() {
	const f = freightVoyage();
	const port = f.voyage.from;
	const market = marketStationOf(
		generateContents(f.record).stations.find(
			(s) => carrierKey(f.record.index, s.localCarrierId) === port,
		)!,
		f.before.seed,
	);
	const shocked = (recovery: boolean) =>
		dispatchFreight(
			f.before,
			f.galaxy,
			{ freight: true, manufacture: false, recovery },
			[f.voyage],
		).world;
	const worlds = { control: shocked(false), candidate: shocked(true) };
	const overlayOf = (world: WorldState, good: string) =>
		world.galaxies[0].freight!.stations[port]?.goods[good] ?? 0;
	const [good] = Object.keys(
		worlds.control.galaxies[0].freight!.stations[port].goods,
	).sort((a, b) => overlayOf(worlds.control, a) - overlayOf(worlds.control, b));
	const shock = overlayOf(worlds.control, good);
	const samples = [0, 1, 2, 3, 4].map((periods) => {
		const sample = (start: WorldState) => {
			const world = advanceTo(
				start,
				f.leg.departureAtS + periods * RECOVERY_HALF_LIFE_S,
			);
			const baseline = marketRow(
				commodity(good),
				f.record.economy,
				market,
				world.gameTime / 60,
			).quantity;
			const overlay = overlayOf(world, good);
			return {
				baseline,
				overlay,
				supplied: overlay - shock,
				stock: freightStock(world, 0, port, good, baseline),
			};
		};
		return {
			periods,
			control: sample(worlds.control),
			candidate: sample(worlds.candidate),
		};
	});
	return {
		fixture: "seed 47 / system 2 / local freighter / first outbound origin",
		port,
		good,
		shock,
		samples,
	};
}

type LaunchFixture = ReturnType<typeof freightVoyage>;

function cockpitStock(
	{ world, commander }: SaveEnvelope,
	record: SystemRecord,
	key: LaunchFixture["voyage"]["from"],
	name: string,
) {
	const station = generateContents(record).stations.find(
		(s) => carrierKey(record.index, s.localCarrierId) === key,
	)!;
	const input = consoleAt({ world, commander }, record, station);
	const row = rows({
		...input,
		station: marketStationOf(station, world.seed),
	}).find((r) => r.commodity.name === name);
	if (row?.quantity === undefined) throw Error("missing cockpit stock");
	return row.quantity;
}

function debitMachinery(
	{ before: world, record, galaxy, voyage }: LaunchFixture,
	commander: SaveEnvelope["commander"],
) {
	const quantity = (at: WorldState) =>
		cockpitStock({ world: at, commander }, record, voyage.from, "Machinery");
	const pristine = quantity(world);
	const env = world.galaxies[0];
	env.deficits = recordTrade(env.deficits, voyage.from, {
		goodName: "Machinery",
		units: 2,
		gameTimeMin: world.gameTime / 60,
		holdT: commanderHold(commander.state, 0).capacityT,
	});
	const start = roundTrip({ world, commander });
	const before = quantity(start.world);
	const supply = (w: WorldState) =>
		freightStockNow(w, record).ports[voyage.from].goods.Machinery.stock;
	const available = supply(start.world);
	const launched = dispatchFreight(start.world, galaxy, LIVE_INDUSTRY, [
		voyage,
	]).world;
	const remaining = supply(launched);
	const after = quantity(launched);
	const loaded =
		launched.galaxies[0].freight!.loads[0].lines.find(
			(l) => l.good === "Machinery",
		)?.units ?? 0;

	if (
		before !== pristine - 2 ||
		available - remaining !== loaded ||
		after !== Math.max(0, before - loaded)
	)
		throw Error("wrong Machinery debit");
	return {
		start,
		launched,
		debit: { pristine, before, after, available, remaining, loaded },
	};
}

function refineryMonth(
	{ record, leg, voyage, route }: LaunchFixture,
	{ start, launched }: ReturnType<typeof debitMachinery>,
) {
	const { world, commander } = start;
	const quantity = (at: WorldState) =>
		cockpitStock({ world: at, commander }, record, voyage.to, "Alloys");
	const delivered = unloadFreight(
		advanceTo(launched, leg.completedAtS),
		record,
		[{ route, instance: 0 }],
	);
	const at = delivered.galaxies[0].freight!.stations[voyage.to].nextEventAtS!;
	const control = quantity(advanceTo(start.world, at));
	const first = advanceTo(roundTrip({ world: delivered, commander }).world, at);
	const alloys = quantity(first);
	const produced = first.galaxies[0].freight!.stations[voyage.to].goods.Alloys;
	let runs = 0;
	const month = advanceTo(
		delivered,
		world.gameTime + 30 * DAY,
		undefined,
		undefined,
		{ onRefinery: () => runs++, onStep: () => {} },
	);
	const saved = roundTrip({ world: month, commander });
	const revisited = quantity(saved.world);

	if (
		!(produced > 0) ||
		alloys - control !== produced ||
		saved.world.galaxies[1].freight ||
		!runs
	)
		throw Error("wrong refinery production or galaxy");
	return {
		firstDay: saved.commander.firstDay,
		control,
		alloys,
		produced,
		runs,
		revisited,
	};
}

export function launchTradeReport(firstDay: "guided" | "free") {
	const fixture = freightVoyage(1);
	const system = fixture.record.index;
	const commander = newCommanderRecord(PLAYER_BASELINE_HULL, {
		firstDay,
		systemIndex: system,
	});
	const launch = debitMachinery(fixture, commander);
	return {
		seed: fixture.before.seed,
		system,
		departure: fixture.before.gameTime,
		...launch.debit,
		...refineryMonth(fixture, launch),
	};
}

const legs = 24;
function scheduled(
	world: WorldState,
	active: boolean,
	flights: ReturnType<typeof sampleFlights>,
) {
	const galaxy = generateGalaxy(world.seed, 0);
	let loads = 0;
	for (const v of flights) {
		world = eager(world, v.departureAtS);
		if (active) {
			const out = dispatchFreight(world, galaxy, LIVE_INDUSTRY, [v]);
			loads += out.committed.length;
			world = out.world;
		}
	}
	return { world: eager(world, HOUR / 2), loads };
}

type Quotes = ReturnType<typeof rows>;
function bestTrade(i: ConsoleInput, offers: Quotes, bids: Quotes) {
	return offers
		.flatMap((o) => {
			const sell = bids.find(
				(b) => b.commodity.name === o.commodity.name,
			)?.sellCr;
			const quantity = Math.min(
				o.quantity!,
				commanderHold(i.commander, 0).capacityT,
				Math.floor(i.commander.credits / o.buyCr!),
			);
			const gain = quantity * ((sell ?? 0) - o.buyCr!);
			return gain > 0 ? [{ commodity: o.commodity.name, quantity, gain }] : [];
		})
		.sort((a, b) => b.gain - a.gain)[0];
}
function outageTracker() {
	const outages = new Map<string, number>();
	let quotes = 0,
		stockouts = 0,
		minimumStock = Infinity,
		longestRecoveryMin = 0;
	return {
		observe(i: ConsoleInput, offers: Quotes) {
			for (const o of offers) {
				quotes++;
				minimumStock = Math.min(minimumStock, o.quantity!);
				const key = i.stationKey + "/" + o.commodity.name;
				const since = outages.get(key);
				if (o.quantity === 0) {
					stockouts++;
					if (since === undefined) outages.set(key, i.gameTimeMin);
				} else if (since !== undefined) {
					longestRecoveryMin = Math.max(
						longestRecoveryMin,
						i.gameTimeMin - since,
					);
					outages.delete(key);
				}
			}
		},
		report: () => ({
			quotes,
			stockouts,
			minimumStock,
			longestRecoveryMin,
			stillOutAtLastVisit: outages.size,
		}),
	};
}
function tryFirstUpgrade(e: SaveEnvelope, i: ConsoleInput) {
	const name = "docking-computer/1/E";
	const { action, offer } = outfittingScreen(i, "u1", "stock:" + name);
	if (
		action?.type !== "buy-module" ||
		action.module.module !== "docking-computer" ||
		action.module.grade !== "E" ||
		!offer?.accepted
	)
		return null;
	const save = yardCommerceEnvelope(e, i, action);
	return {
		save,
		name,
		costCr: i.commander.credits - save.commander.state.credits,
	};
}
function holdingsOf(commander: SaveEnvelope["commander"]) {
	return {
		...commander,
		commander: commander.state,
		ladderPending: emptyPending(),
	};
}
function roundTrip(e: SaveEnvelope) {
	return parseSave(JSON.parse(checked(serializeSave(e))));
}

function localPilot(
	world: WorldState,
	record: SystemRecord,
	stations: Station[],
	manufacture: boolean,
	cockpit = false,
) {
	let e: SaveEnvelope = {
		world,
		commander: newCommanderRecord(PLAYER_BASELINE_HULL, {
			systemIndex: record.index,
			firstDay: "guided",
		}),
	};
	let serviceChecks = 0,
		upgradesCr = 0;
	const availability = outageTracker();
	let firstUpgrade: { minute: number; name: string } | null = null;
	const margins: number[] = [];
	const started = e.commander.state.credits;
	function market(s: Station) {
		const i = consoleAt(e, record, s);
		return cockpit ? i : { ...i, station: marketStationOf(s, record.seed) };
	}
	function port(s: Station) {
		const i = {
			...market(s),
			manufacture,
			yardLocation: { seed: world.seed, galaxyIndex: 0 },
		};
		e = { ...e, commander: { ...e.commander, dockedAt: i.stationKey } };
		return i;
	}
	let waitingMin = 0;
	function open(s: Station) {
		while (!port(s).services?.market) {
			if (waitingMin >= 1440) throw Error("market did not reopen");
			waitingMin += 5;
			e = { ...e, world: eager(e.world, e.world.gameTime + 300) };
		}
		return port(s);
	}
	for (let n = 0; n < legs; n++) {
		const here = stations[n % 2],
			next = stations[(n + 1) % 2];
		const i = open(here);
		const fuel = transactAtStation({
			...i,
			commander: { ...i.commander, fuelLy: 0 },
			action: { type: "buy-fuel" },
		});
		if (!fuel.accepted || !(fuel.commander.fuelLy > 0) || !i.services?.market)
			throw Error("essential service unavailable");
		serviceChecks++;
		const offers = rows(i).filter(
			(r) =>
				r.listed &&
				!r.commodity.sellOnly &&
				!r.commodity.illegal &&
				r.commodity.unit === "t",
		);
		availability.observe(i, offers);
		const best = bestTrade(i, offers, rows(market(next)));
		if (best)
			e = yardCommerceEnvelope(e, i, {
				type: "buy-commodity",
				commodity: best.commodity,
				quantity: best.quantity,
			});
		e = { ...e, world: eager(e.world, e.world.gameTime + 10 * 60) };
		const destination = open(next);
		if (best)
			e = yardCommerceEnvelope(e, destination, {
				type: "sell-commodity",
				commodity: best.commodity,
				quantity: best.quantity,
			});
		if (Object.keys(e.commander.state.cargo).length)
			throw Error("retained local cargo");
		margins.push(e.commander.state.credits - i.commander.credits);
		if (!firstUpgrade) {
			const upgrade = tryFirstUpgrade(e, port(next));
			if (upgrade) {
				e = upgrade.save;
				upgradesCr = upgrade.costCr;
				firstUpgrade = {
					minute: (e.world.gameTime - world.gameTime) / 60,
					name: upgrade.name,
				};
			}
		}
	}
	return {
		waitingMin,
		...availability.report(),
		marginPerHourCr:
			((e.commander.state.credits + upgradesCr - started) * HOUR) /
			(e.world.gameTime - world.gameTime),
		system: record.index,
		stations: stations.map((s) => s.id),
		firstUpgrade,
		upgradesCr,
		marginCr: e.commander.state.credits + upgradesCr - started,
		margins,
		serviceChecks,
	};
}

function careers(start: SaveEnvelope, plan: Plan) {
	const home = plan.stops[0].record;
	const remote = plan.stops[3];
	const { world, commander } = start;
	const h = holdingsOf(commander);
	const event = {
		kind: "carrier",
		galaxyIndex: 0,
		key: carrierKey(home.index, "raider-00"),
		hull: RAIDER_HULL_ID,
		transition: raiderDestruction(home.index, world.gameTime),
	} as const;
	const kill = applyHoldEvent(h, world, event);
	const bank = {
		kind: "dock",
		galaxyIndex: 0,
		station: carrierKey(home.index, plan.stops[0].station.localCarrierId),
		at: world.gameTime,
	} as const;
	const paid = applyHoldEvent(kill.holdings, kill.world, bank);
	const combatCr = paid.holdings.commander.credits - commander.state.credits;
	const restored = roundTrip({
		world: paid.world,
		commander: {
			...commander,
			state: paid.holdings.commander,
			ladders: paid.holdings.ladders,
		},
	});
	const restoredHoldings = holdingsOf(restored.commander);
	let refused = false;
	try {
		applyHoldEvent(restoredHoldings, restored.world, event);
	} catch (e) {
		if (
			!(
				e instanceof Error &&
				e.message === "world-state: cannot destroy a carrier that is destroyed"
			)
		)
			throw e;
		refused = true;
	}
	if (!refused) throw Error("duplicate destroy");
	const replay = applyHoldEvent(restoredHoldings, world, event);
	const repeated = applyHoldEvent(replay.holdings, replay.world, bank);
	if (
		combatCr !== kill.signals.raiderCash?.earnedCr ||
		repeated.holdings.commander.credits !== restored.commander.state.credits
	)
		throw Error("duplicate or missing combat payment");
	const jump = applyHoldEvent(h, world, {
		kind: "arrival",
		galaxyIndex: 0,
		systemIndex: remote.record.index,
		fromSystemIndex: home.index,
		fuelLy: 0,
	});
	const landed = applyHoldEvent(jump.holdings, jump.world, {
		...bank,
		station: carrierKey(remote.record.index, remote.station.localCarrierId),
	});
	return {
		combatCr,
		explorationCr: landed.holdings.commander.credits - commander.state.credits,
		explorationKinds:
			landed.holdings.ladders.banked.exploration - h.ladders.banked.exploration,
	};
}

export function balancePair(seed: number, yardOrders = true) {
	const flights = sampleFlights(seed);
	const plan = route(seed);
	const existing = parseSave(JSON.parse(priorSave(plan)));
	const systems = generateGalaxy(seed, 0).systems;
	const port = flights
		.map((v) => {
			const record = systems[systemIndexOfKey(v.to)];
			const stations = generateContents(record)
				.stations.filter(hasMarket)
				.sort(
					(a, b) =>
						Number(carrierKey(record.index, b.localCarrierId) === v.to) -
						Number(carrierKey(record.index, a.localCarrierId) === v.to),
				);
			return { record, stations };
		})
		.find((p) => p.stations.length >= 2)!;
	const pilot = (active: boolean) => {
		const orders = active && yardOrders;
		const { world, loads } = scheduled(plan.start.world, active, flights);
		const start = { ...plan.start, world };
		const day = tradeDay({ ...plan, start }, eager, true);
		const resumed = tradeDay(
			{
				...plan,
				start: {
					...existing,
					world: scheduled(existing.world, active, flights).world,
				},
			},
			eager,
			true,
		);
		return {
			loads,
			upgrade: upgradeRun(world, orders),
			...careers(start, plan),
			market: localPilot(world, port.record, port.stations.slice(0, 2), orders),
			cockpitMarket: localPilot(
				world,
				port.record,
				port.stations.slice(0, 2),
				orders,
				true,
			),
			guided: day.trades.map((t) => ({
				hour: t.hour,
				cashCr: t.cashCr,
				saveBytes: t.saveBytes,
			})),
			localCr: day.trades[1].cashCr - start.commander.state.credits,
			interstellarCr: day.trades[3].cashCr - day.trades[1].cashCr,
			existingCr: resumed.profitCr,
		};
	};
	const pair = { seed, control: pilot(false), candidate: pilot(true) };
	verifyPair(pair);
	return pair;
}

type Pair = ReturnType<typeof balancePair>;
function verifyMarket(m: Pair["control"]["market"]) {
	if (
		!(
			m.quotes > 0 &&
			m.stockouts >= 0 &&
			m.stockouts <= m.quotes &&
			m.minimumStock >= 0
		)
	)
		throw Error("invalid stock sample");
	if (m.serviceChecks !== legs || m.margins.length !== legs)
		throw Error("missing service or margin");
	if (!(Math.abs(m.margins.reduce((s, x) => s + x, 0) - m.marginCr) < 1e-6))
		throw Error("margin mismatch");
}
function verifyArm(arm: Pair["control"]) {
	if (
		!(
			arm.upgrade.first &&
			arm.upgrade.first.costCr > 0 &&
			arm.combatCr > 0 &&
			arm.explorationKinds > 0 &&
			arm.explorationCr === 0
		)
	)
		throw Error("missing career sample");
	if (
		!(
			arm.guided.length === 4 &&
			arm.guided.every((t) => t.saveBytes > 0 && Number.isFinite(t.cashCr))
		)
	)
		throw Error("missing guided stop");
	verifyMarket(arm.market);
	verifyMarket(arm.cockpitMarket);
}
export function verifyPair(pair: Pair) {
	checked(pair);
	if (pair.control.loads !== 0 || pair.candidate.loads !== 12)
		throw Error("missing departures");
	for (const key of ["market", "cockpitMarket"] as const) {
		const a = pair.control[key],
			b = pair.candidate[key];
		if (a.quotes !== b.quotes || a.waitingMin !== b.waitingMin)
			throw Error("unmatched " + key + " samples");
	}
	verifyArm(pair.control);
	verifyArm(pair.candidate);
}

function upgradeRun(world: WorldState, manufacture: boolean) {
	let cash = START_CR;
	let first:
		| { station: string; minute: number; name: string; costCr: number }
		| undefined;
	const result = greedy(worldFor(world.seed, 0), 1, {
		shop: false,
		onHop(h) {
			if (first) return;
			cash += h.profitCr - h.fuelCr;
			const commander = newCommanderRecord(PLAYER_BASELINE_HULL, {
				systemIndex: h.to.record.index,
			});
			commander.state.credits = cash;
			const save = {
				world: eager(world, world.gameTime + h.arriveS),
				commander: { ...commander, dockedAt: h.to.key },
			};
			const i = {
				...consoleAt(save, h.to.record, h.to.station),
				station: marketStationOf(h.to.station, h.to.record.seed),
				manufacture,
				yardLocation: { seed: world.seed, galaxyIndex: 0 },
			};
			const upgrade = tryFirstUpgrade(save, i);
			if (upgrade)
				first = {
					station: h.to.key,
					minute: h.arriveS / 60,
					name: upgrade.name,
					costCr: upgrade.costCr,
				};
		},
	});
	return {
		first: first ?? null,
		referenceHourCr: result.earnedCr,
		quoteAuthority: "record-seed reference income and fitting",
	};
}

export function verifySupply(report: ReturnType<typeof supplyStepReport>) {
	const { intact, missed, replaced } = report;
	const short = intact.receivedT - missed.receivedT;
	if (
		!(
			short > 0 &&
			short === intact.availableT - missed.availableT &&
			missed.afterReplacementT === intact.availableT &&
			replaced.availableT === intact.availableT &&
			missed.notices.length === 1 &&
			missed.afterReplacement.length === 0
		)
	)
		throw Error("supply not charged once");
	for (const arm of [intact, missed, replaced, report.local]) {
		if (
			!(
				arm.replay &&
				arm.receivedT >= 0 &&
				arm.availableT >= arm.receivedT &&
				!arm.second.length &&
				!arm.unconnected.length &&
				!arm.returned.length
			)
		)
			throw Error("second propagation or negative stock");
	}
}
function catchupCost() {
	const f = freightVoyage(1);
	function arm(active: boolean) {
		const w = active
			? dispatchFreight(f.before, f.galaxy, LIVE_INDUSTRY, [f.voyage]).world
			: f.before;
		const start = unloadFreight(advanceTo(w, f.leg.completedAtS), f.record, [
			{ route: f.route, instance: 0 },
		]);
		let runs = 0,
			steps = 0;
		const t = performance.now();
		const next = advanceTo(
			start,
			start.gameTime + 30 * DAY,
			undefined,
			undefined,
			{
				policy: active ? LIVE_INDUSTRY : undefined,
				onRefinery: () => runs++,
				onStep: (_, s) => {
					if (s === "clock") steps++;
				},
			},
		);
		const elapsedMs = performance.now() - t;
		const live = new FreighterIncident({} as never, {} as never);
		let slices = 0;
		let maxMs = 0;
		let result: WorldState | null = null;
		const began = performance.now();
		if (active) {
			do {
				const before = performance.now();
				result = live.advance({
					world: start,
					now: next.gameTime,
					record: f.record,
					lazyFreight: true,
					shipPos: { x: 0, y: 0, z: 0 },
					engaged: new Set(),
					actors: [],
				});
				maxMs = Math.max(maxMs, performance.now() - before);
				if (++slices > runs + 1) throw Error("refinery catch-up stalled");
			} while (live.refining);
		}
		const liveMs = performance.now() - began;
		if (
			active &&
			(!result ||
				checked(serializeWorld(result)) !== checked(serializeWorld(next)))
		)
			throw Error("refinery catch-up diverged");
		const bytes = (w: WorldState) =>
			encoder.encode(checked(serializeWorld(w))).length;
		if (!steps || !(elapsedMs > 0) || (active ? runs === 0 : runs !== 0))
			throw Error("missing catch-up");
		return {
			steps,
			runs,
			elapsedMs,
			...(active
				? {
						live: {
							slices,
							liveMs,
							maxMs,
							runLimit: REFINERY_BATCH,
							equivalent: true,
						},
					}
				: {}),
			startBytes: bytes(start),
			endBytes: bytes(next),
		};
	}
	return {
		days: 30,
		seed: f.before.seed,
		station: f.voyage.to,
		control: arm(false),
		candidate: arm(true),
	};
}
function distribution(
	pairs: ReturnType<typeof balancePair>[],
	arm: "control" | "candidate",
) {
	const range = (
		value: (row: (typeof pairs)[number]["candidate"]) => number,
	) => {
		const xs = pairs
			.map((p) => ({ seed: p.seed, value: value(p[arm]) }))
			.sort((a, b) => a.value - b.value);
		if (!xs.length || xs.some((x) => !Number.isFinite(x.value)))
			throw Error("incomplete distribution");
		const m = Math.floor(xs.length / 2);
		return {
			min: xs[0],
			median: (xs[m].value + xs[xs.length - 1 - m].value) / 2,
			max: xs.at(-1),
		};
	};
	return {
		cockpitStockouts: range((x) => x.cockpitMarket.stockouts),
		cockpitMarginCr: range((x) => x.cockpitMarket.marginCr),
		cockpitRecoveryMin: range((x) => x.cockpitMarket.longestRecoveryMin),
		stockouts: range((x) => x.market.stockouts),
		longestRecoveryMin: range((x) => x.market.longestRecoveryMin),
		marginPerHourCr: range((x) => x.market.marginPerHourCr),
		marginCr: range((x) => x.market.marginCr),
		localCr: range((x) => x.localCr),
		interstellarCr: range((x) => x.interstellarCr),
		firstUpgradeMinutes: range((x) => x.upgrade.first!.minute),
		savedBytes: range((x) => x.guided.at(-1)!.saveBytes),
	};
}
function saleComparison(active: boolean) {
	const f = freightVoyage(1);
	const load = f.world.galaxies[0].freight!.loads[0];
	const line = load.lines.find((l) => l.good === "Machinery")!;
	const sell = (piracy: boolean) => {
		const shipped = active
			? dispatchFreight(f.before, f.galaxy, LIVE_INDUSTRY, [f.voyage]).world
			: f.before;
		const world =
			piracy && active
				? loseFreight(advanceTo(shipped, f.world.gameTime + 1), 0, f.voyage, {
						causeKind: "weapons",
						actorId: "player",
						playerRole: "direct",
					}).world
				: advanceTo(shipped, f.world.gameTime + 1);
		const commander = newCommanderRecord("courier", {
			systemIndex: f.record.index,
		});
		const h = holdingsOf(commander);
		const commodity = piracy ? line.good : "Metallic ore RICH";
		const scoop = {
			kind: "scoop",
			commodity,
			tonnes: line.units,
			freight:
				piracy && active ? { galaxy: 0, id: freightLoadId(load) } : undefined,
		} as const;
		const took = applyHoldEvent(h, world, scoop);
		const saved = roundTrip({
			world: took.world,
			commander: { ...commander, state: took.holdings.commander },
		});
		const station = f.record;
		const destination = generateContents(station).stations.find(
			(s) => s.type === "refinery",
		)!;
		const start = {
			...saved,
			commander: { ...saved.commander, dockedAt: f.voyage.to },
		};
		const i = {
			...consoleAt(start, station, destination),
			yardLocation: { seed: world.seed, galaxyIndex: 0 },
		};
		const action = {
			type: "sell-commodity",
			commodity,
			quantity: line.units,
		} as const;
		const sold = roundTrip(yardCommerceEnvelope(start, i, action));
		const earnedCr = sold.commander.state.credits - commander.state.credits;
		if (
			!(earnedCr > 0) ||
			sold.commander.state.cargo[commodity] ||
			transactAtStation({ ...i, commander: sold.commander.state, action })
				.accepted
		)
			throw Error("missing sale or duplicate disposal");
		const after = {
			...h,
			commander: sold.commander.state,
			ladders: sold.commander.ladders,
		};
		if (
			piracy &&
			active &&
			applyHoldEvent(after, sold.world, scoop).holdings !== after
		)
			throw Error("duplicate shipment recovery");
		return { commodity, tonnes: line.units, earnedCr, station: i.stationKey };
	};
	return { machinery: sell(true), mining: sell(false) };
}

function balance(
	samples: Sample[],
	supply: ReturnType<typeof supplyStepReport>,
) {
	verifySupply(supply);
	const pairs = samples.map((s) => balancePair(s.seed));
	const corrupt = structuredClone(pairs[0]);
	corrupt.control.market.minimumStock = -1;
	let rejected = false;
	try {
		verifyPair(corrupt);
	} catch (error) {
		if (!(error instanceof Error && error.message === "invalid stock sample"))
			throw error;
		rejected = true;
	}
	if (!rejected) throw Error("accepted negative stock");
	return {
		version: 1,
		commands: [
			"bun scripts/measure-industry.ts",
			"SEELITE_PROBE_RENDERER=hardware node scripts/measure-industry-frames.mjs",
		],
		candidatePolicy: LIVE_INDUSTRY,
		negativeStockRejected: rejected,
		longestLegacyRecoveryMinutes: Math.max(
			...samples.map((s) => s.recoveryMinutes),
		),
		yard: yardJourney(),
		sales: { control: saleComparison(false), candidate: saleComparison(true) },
		access: [false, true].flatMap((on) =>
			[false, true].map((dry) => serviceAccess(on, dry)),
		),
		month: catchupCost(),
		pairs,
		control: distribution(pairs, "control"),
		candidate: distribution(pairs, "candidate"),
	};
}

function summarize(samples: Sample[]) {
	return samples.map(
		({ saves: _saves, lossSave: _lossSave, trades, existing, ...rest }) => ({
			...rest,
			route: trades.map((t) => [t.station, t.hour, t.commodity]),
			saveBytes: trades.map((t) => t.saveBytes),
			existingProfitPerGameHourCr: existing.profitPerGameHourCr,
			existingSaveBytes: existing.trades.map((t) => t.saveBytes),
		}),
	);
}
if (import.meta.main) {
	let rejected = false;
	try {
		compareIndustry([]);
	} catch (error) {
		if (!(error instanceof Error && error.message === "empty industry corpus"))
			throw error;
		rejected = true;
	}
	if (!rejected) throw new Error("empty corpus accepted");
	const { control, candidate, ...metadata } = compareIndustry(worldSeeds(8));
	const supplyStep = supplyStepReport();
	console.log(
		checked({
			balance: balance(control, supplyStep),
			launchTrade: [launchTradeReport("guided"), launchTradeReport("free")],
			freightOnly: distribution(
				control.map((s) => balancePair(s.seed, false)),
				"candidate",
			),
			...metadata,
			emptyCorpusRejected: rejected,
			yard: compareYard(),
			control: summarize(control),
			candidate: summarize(candidate),
			freight: freightReport(worldSeeds(2)),
			unloading: unloadFreightReport(),
			recovery: recoveryReport(),
			refineryOutput: refineryOutputReport(),
			supplyStep,
			catchup: catchupReport(worldSeeds(8)),
		}),
	);
}
