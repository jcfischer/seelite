import {
	accountOf,
	displayAmount,
	encodeAccount,
} from "../../src/commodity-pools";
import { money } from "../../src/exact-amount";
import { readDeficit } from "../../src/deficits";
import { stationMarketScreen } from "../../src/station-console";
import { outfittingScreen } from "../../src/outfitting";
import {
	transactAtStation,
	commanderHold,
	hullOffer,
	shipyardScreen,
	type StationAction,
	type CommanderState,
	type ConsoleInput,
} from "../../src/station-commerce";
import {
	collectRefineryEnvelope,
	refineryQuoteAt,
	submitRefineryEnvelope,
} from "../../src/refinery-pricing";
import { REFINERY_SECONDS_PER_TONNE } from "../../src/refinery";
import { yardActionNamed, yardControls } from "../../src/yard-controls";
import { encodeYardProjects, yardUnits } from "../../src/yard-custody";
import { supplyChain } from "../measure-supply-step";
import { freighterPilot } from "./commander-fixture";
import { carrierKey } from "../../src/carrier-key";
import { LIVE_INDUSTRY } from "../../src/load-freight";
import {
	newCommanderRecord,
	parseSave,
	serializeSave,
	type SaveEnvelope,
} from "../../src/save-envelope";
import {
	WORLD_GENERATOR_VERSION,
	advanceTo,
	stationServices,
	type WorldState,
} from "../../src/world-state";
import { yardCommerceEnvelope } from "../../src/holdings";
import { hullReachFrom } from "../../src/hull-reach";
import { rungsOf } from "../../src/ladder";
import { marketStationOf } from "../../src/market";
import { freightVoyage } from "../../tests/helpers/freight-voyage";

export function marketSeedCheckpoint() {
	const { before, voyage } = freightVoyage();
	const world = structuredClone(before);
	world.gameTime -= 120;
	world.galaxies[0].deficits = {
		[voyage.from]: { goods: { Machinery: 2 }, updatedAt: world.gameTime / 60 },
		[voyage.to]: { goods: { Machinery: 10 }, updatedAt: world.gameTime / 60 },
	};
	const commander = newCommanderRecord("courier", {
		systemIndex: 2,
		firstDay: "guided",
	});
	commander.dockedAt = voyage.from;
	return { save: reload({ world, commander }), voyage };
}

const reload = (e: SaveEnvelope) =>
	parseSave(JSON.parse(JSON.stringify(serializeSave(e))));

function check(ok: unknown, why: string): asserts ok {
	if (!ok) throw Error("Industrial journey: " + why);
}

const ore = "Metallic ore RICH";

export function pilotSnapshot(
	state: CommanderState,
	station: string,
	hull: string,
) {
	return {
		station,
		hull,
		cargo: state.cargo,
		cash: state.credits,
		account: encodeAccount(accountOf(state)),
		projects: encodeYardProjects(state.yardProjects ?? []),
	};
}

function journeyPilot(route: ReturnType<typeof supplyChain>) {
	const { input, source, yard, record, galaxy, contents, stock, sail } = route;
	function consoleAt(e: SaveEnvelope): ConsoleInput {
		const { world, commander } = e;
		const stationKey = commander.dockedAt;
		const port = contents.stations.find(
			(s) => carrierKey(record.index, s.localCarrierId) === stationKey,
		);
		check(port && stationKey, "no berth");
		const { freight, deficits } = world.galaxies[0];
		return {
			stationKey,
			station: marketStationOf(port, world.seed),
			commander: commander.state,
			services: stationServices(world, 0, stationKey),
			manufacture: LIVE_INDUSTRY.manufacture,
			yardLocation: { seed: world.seed, galaxyIndex: 0 },
			stockMovements: freight?.stations[stationKey]?.goods,
			stockDeficits: freight?.stockDeficits,
			deficits,
			economy: record.economy,
			displayTL: record.displayTL,
			gameTimeMin: world.gameTime / 60,
			entrustedT: 0,
			rungs: rungsOf(commander.ladders),
			hullReach: (h) => hullReachFrom(galaxy.systems, record, h),
		};
	}
	function load(w: WorldState, step: typeof input, good: string) {
		const v = step.voyage;
		const row = w.galaxies[0].freight?.loads.find(
			(l) =>
				l.carrier === v.key &&
				l.instance === v.instance &&
				l.voyage === v.voyage &&
				l.direction === v.direction &&
				l.from === v.from &&
				l.to === v.to &&
				l.departedAtS === v.departureAtS,
		);
		const line = row?.lines.find((l) => l.good === good);
		check(line && line.unit === "t" && line.units > 0, "missing " + good);
		return line.units;
	}
	const ledger: { label: string; cash: number; delta: number }[] = [];
	function post(e: SaveEnvelope, action: StationAction, delta = 0n) {
		const result = reload(yardCommerceEnvelope(e, consoleAt(e), action));
		checkBalance(e, result, delta, action.type);
		return result;
	}
	function checkBalance(
		e: SaveEnvelope,
		result: SaveEnvelope,
		delta: bigint,
		label: string,
	) {
		const cash = accountOf(result.commander.state).cash;
		check(
			cash === accountOf(e.commander.state).cash + delta,
			"cash at " + label,
		);
		ledger.push({
			label,
			cash: displayAmount(cash),
			delta: displayAmount(delta),
		});
	}
	function trade(e: SaveEnvelope, commodity: string, n: number) {
		const i = consoleAt(e);
		const row = stationMarketScreen({
			...i,
			cargo: i.commander.cargo,
			holdT: commanderHold(i.commander, 0).capacityT,
			deficitOf: (good) =>
				readDeficit(i.deficits, i.stationKey, good, i.gameTimeMin),
		}).find((r) => r.commodity.name === commodity);
		const price = n > 0 ? row?.buyCr : row?.sellCr;
		check(price !== undefined, "missing price " + commodity);
		const action = {
			type: n > 0 ? "buy-commodity" : "sell-commodity",
			commodity,
			quantity: Math.abs(n),
		} as const;
		const result = post(e, action, -BigInt(n) * money.fromNumber(price));
		check(
			(result.commander.state.cargo[commodity] ?? 0) ===
				(e.commander.state.cargo[commodity] ?? 0) + n,
			"cargo at " + commodity,
		);
		return result;
	}
	function arrival(w: WorldState) {
		const sentWorld = sail(w, yard);
		const sent = load(sentWorld, yard, "Alloys");
		const pending = advanceTo(sentWorld, yard.at);
		const world = yard.arrive(pending);
		const available = stock(world, "Alloys", yard.voyage.to);
		const received = available - stock(pending, "Alloys", yard.voyage.to);
		check(
			sent === received && yard.arrive(world) === world,
			"unloading mismatch",
		);
		return { world, summary: { sent, received, available } };
	}

	function refine(e: SaveEnvelope) {
		check(e.commander.dockedAt === source, "wrong refinery");
		const quote = refineryQuoteAt(e, 0, source, ore, 10);
		check(quote.ok, "no quote");
		const job = submitRefineryEnvelope(e, 0, quote.quote);
		check(job.ok, "no job");
		const paid = reload(job.envelope);
		checkBalance(e, paid, -money.parse(quote.quote.fee), "refine");
		const done = {
			...paid,
			world: advanceTo(
				paid.world,
				paid.world.gameTime + 10 * REFINERY_SECONDS_PER_TONNE,
			),
		};
		const result = collectRefineryEnvelope(done, 0, source, "Alloys");
		check(result.ok && result.units === 8, "missing Alloys");
		const collected = reload(result.envelope);
		checkBalance(paid, collected, 0n, "collect");
		check(
			!collectRefineryEnvelope(collected, 0, source, "Alloys").ok,
			"double collection",
		);
		return collected;
	}
	function buttonAt(e: SaveEnvelope, label: string) {
		const i = consoleAt(e);
		const html = yardControls(i, shipyardScreen(i));
		const button = [
			...html.matchAll(
				/data-live-station-action="([^"]*)" data-live-station-name="([^"]*)">([^<]*)<\/button>/g,
			),
		].find((m) => m[3] === label);
		const action =
			button && yardActionNamed(button[1], button[2].replaceAll("&quot;", '"'));
		check(action, "missing " + label);
		return action;
	}
	function press(e: SaveEnvelope, label: string) {
		return post(e, buttonAt(e, label));
	}
	function ride(e: SaveEnvelope, step: typeof yard) {
		check(
			e.commander.dockedAt === step.voyage.from &&
				e.world.gameTime <= step.voyage.departureAtS,
			"missed departure",
		);
		const world = advanceTo(e.world, step.at);
		return reload({
			world,
			commander: { ...e.commander, dockedAt: step.voyage.to },
		});
	}
	function order(e: SaveEnvelope, useHold = true) {
		const offer = hullOffer(consoleAt(e), "freighter", undefined, useHold);
		check(offer.accepted, "hull unavailable " + offer.reason);
		const action = {
			type: "buy-hull",
			hull: "freighter",
			ticket: offer.ticket,
			useHold,
		} as const;
		return { action, save: post(e, action, -money.fromNumber(offer.netCr)) };
	}
	function refusal(e: SaveEnvelope, action: StationAction) {
		const result = transactAtStation({ ...consoleAt(e), action });
		check(
			!result.accepted &&
				result.commander === e.commander.state &&
				result.deficits === e.world.galaxies[0].deficits,
			"repeat changed state",
		);
		return result.reason;
	}

	return {
		consoleAt,
		load,
		trade,
		post,
		arrival,
		refine,
		buttonAt,
		press,
		ride,
		order,
		refusal,
		ledger,
	};
}

export function industrialJourney() {
	const route = supplyChain(LIVE_INDUSTRY);

	const { start, input, source, yard, record, contents, beforeBatch } = route;
	const {
		consoleAt,
		load,
		trade,
		post,
		arrival,
		refine,
		buttonAt,
		press,
		ride,
		order,
		refusal,
		ledger,
	} = journeyPilot(route);
	const initial = newCommanderRecord("courier", { systemIndex: record.index });
	initial.state.credits = 100000;
	initial.dockedAt = input.voyage.from;
	const pilot = reload({
		world: route.beforeLaunch,
		commander: freighterPilot(initial),
	});
	const bought = trade(trade(pilot, "Machinery", 1), ore, 10);
	const departed = { ...bought, world: route.sail(bought.world, input) };

	const missed = beforeBatch("missed", departed.world);
	const docked = reload({
		world: missed,
		commander: { ...bought.commander, dockedAt: source },
	});
	const restored = trade(docked, "Machinery", -1);
	const first = refine(restored);
	const shipment = arrival(first.world);
	const firstDock = reload({
		world: shipment.world,
		commander: { ...first.commander, dockedAt: yard.voyage.to },
	});
	const initialDeposit = press(
		press(firstDock, "START PROJECT · MINER"),
		"DEPOSIT 8 t Alloys · MINER",
	);
	const second = refine(ride(trade(initialDeposit, ore, 10), route.back));
	const secondDock = ride(second, route.resupply);
	const deposited = press(secondDock, "DEPOSIT 8 t Alloys · MINER");
	const loaded = trade(deposited, "Minerals", 15);
	const switched = press(loaded, "CONFIRM FREIGHTER");
	const room = trade(switched, "Minerals", -1);
	const collect = buttonAt(room, "RECLAIM 1 t Alloys");
	const reclaimed = post(room, collect);
	const purchased = order(reclaimed);
	const finish = purchased.save;
	const repeat = [
		refusal(reclaimed, collect),
		refusal(finish, purchased.action),
	];
	const deliveries = [initialDeposit, deposited].map((e) =>
		yardUnits(e.commander.state.yardProjects?.[0].deposited.Alloys),
	);
	const trace = {
		version: 1,
		worldVersion: WORLD_GENERATOR_VERSION,
		seed: start.seed,
		system: record.name,
		stations: contents.stations.map((p) => p.name),
		supplyAtS: restored.world.gameTime,
		legs: [input, yard, route.back, route.resupply].map(({ voyage, at }) => ({
			key: voyage.key,
			voyage: voyage.voyage,
			from: voyage.from,
			to: voyage.to,
			departureS: voyage.departureAtS,
			dockedS: at,
		})),
		machinery: load(departed.world, input, "Machinery"),
		intact: arrival(beforeBatch("intact", departed.world)).summary,
		missed: arrival(missed).summary,
		repaired: shipment.summary,
		deliveries,
		ledger: [...ledger],
		repeat,
	};
	const plain = order(firstDock, false).save;
	const gear = outfittingScreen(
		consoleAt(firstDock),
		"u1",
		"stock:docking-computer/1/E",
	);
	check(
		gear.offer?.accepted &&
			gear.offer.commander.loadout.u1?.module === "docking-computer",
		"essential unavailable",
	);
	return {
		trace,
		restored,
		firstDock,
		initialDeposit,
		secondDock,
		deposited,
		loaded,
		switched,
		reclaimed,
		finish,
		plain,
	};
}
