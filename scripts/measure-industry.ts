import { supplyStepReport } from "./measure-supply-step";
import { refineryOutputReport } from "./measure-refinery-output";
import { catchupReport } from "./measure-freight-catchup";
import {
	freightVoyage,
	fenceOutside,
	industrialIncident,
} from "../tests/helpers/freight-voyage";
import { unloadFreight } from "../src/unload-freight";
import { dispatchFreight, loseFreight } from "../src/load-freight";
import { RECOVERY_HALF_LIFE_S } from "../src/stock-recovery";
import { freightLoadId, type FreightLoad } from "../src/freight-state";
import { carrierKey } from "../src/carrier-key";
import { accountOf, displayAmount } from "../src/commodity-pools";
import { readDeficit } from "../src/deficits";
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
import { applyHoldEvent, handOverEnvelope } from "../src/holdings";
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
const fixtureVersion = 1;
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
			const market = marketStationOf(station, record.seed);
			for (const good of stationCommodities(market)) {
				const row = marketRow(good, record.economy, market, 0);
				if (!Number.isFinite(row.priceCr + row.quantity))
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
		station: marketStationOf(station, record.seed),
		economy: record.economy,
		displayTL: record.displayTL,
		gameTimeMin: world.gameTime / 60,
		deficits: world.galaxies[0].deficits,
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
		f.record.seed,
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
	console.log(
		checked({
			...metadata,
			emptyCorpusRejected: rejected,
			yard: compareYard(),
			control: summarize(control),
			candidate: summarize(candidate),
			freight: freightReport(worldSeeds(2)),
			unloading: unloadFreightReport(),
			recovery: recoveryReport(),
			refineryOutput: refineryOutputReport(),
			supplyStep: supplyStepReport(),
			catchup: catchupReport(worldSeeds(8)),
		}),
	);
}
