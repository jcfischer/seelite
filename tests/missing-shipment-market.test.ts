import { expect, test } from "bun:test";
import { carrierKey } from "../src/carrier-key";
import { readDeficit } from "../src/deficits";
import { freighterCapacityT } from "../src/freighter-voyages";
import { generateGalaxy } from "../src/galaxy";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import { addDeficit, decayDeficit, marketStationOf } from "../src/market";
import { TOP_RUNGS } from "../src/ladder";
import {
	isYardActionType,
	newCommander,
	transactAtStation,
} from "../src/station-commerce";
import {
	requestCommitRefusal,
	stationMarketScreen,
} from "../src/station-console";
import { generateContents } from "../src/system";
import {
	advanceTo,
	newWorld,
	parseWorld,
	reserveMissingShipment,
	serializeWorld,
	type WorldState,
} from "../src/world-state";
import { idleIncident } from "./helpers/idle-incident";
import { gameMethods } from "./lib/game-methods";

const galaxy = generateGalaxy(47, 0);
const record = galaxy.systems[2];
const roster = buildHaulerPlans(galaxy, 2, (i) =>
	generateContents(galaxy.systems[i]),
).map((p) => p.actor);
const reserved = reserveMissingShipment(newWorld(47), record, roster);
const binding = reserved.galaxies[0].missingShipments[0]!.binding;
const station = generateContents(record).stations.find(
	(s) => s.id === binding.to,
)!;
const key = carrierKey(record.index, station.localCarrierId);
const holdT = freighterCapacityT(
	record.seed,
	binding.key,
	binding.instance,
	"freighter",
);
const due = binding.arrivalAtS;
const dueMin = due / 60;

const start = () => structuredClone(reserved);
const units = (world: WorldState, atS: number) =>
	readDeficit(world.galaxies[0].deficits, key, binding.good, atS / 60);
const applied = (world: WorldState) =>
	world.galaxies[0].missingShipments[0]?.marketAppliedAtS;
const roundTrip = (world: WorldState) =>
	parseWorld(JSON.parse(JSON.stringify(serializeWorld(world))));
const quote = (world: WorldState, atS: number) => {
	const row = stationMarketScreen({
		station: marketStationOf(station, world.seed),
		economy: record.economy,
		gameTimeMin: atS / 60,
		deficitOf: (good) =>
			readDeficit(world.galaxies[0].deficits, key, good, atS / 60),
		cargo: {},
		holdT: 20,
		displayTL: record.displayTL,
	}).find((r) => r.commodity.name === binding.good)!;
	if (!row.listed) throw new Error(`${binding.good} is not traded here`);
	return row;
};

test("the fixture is a lost tonne line bound for a refinery", () => {
	expect(station.type).toBe("refinery");
	expect(binding.lossAtS).toBeLessThan(due);
	expect(binding.tonnes).toBeGreaterThan(1);
	expect(holdT).toBeGreaterThanOrEqual(binding.tonnes);
});

test("nothing changes before the scheduled arrival, lost or not", () => {
	for (const atS of [binding.lossAtS - 1, binding.lossAtS, due - 0.1]) {
		const world = advanceTo(start(), atS);
		expect(world.galaxies[0].deficits).toEqual({});
		expect(applied(world)).toBeUndefined();
	}
});

test("the missed arrival thins the refinery shelf in the step that marks it", () => {
	const lost = advanceTo(start(), due);
	const intact = advanceTo(newWorld(47), due);
	expect(applied(lost)).toBe(due);
	expect(lost.galaxies[0].deficits).toEqual({
		[key]: { goods: { [binding.good]: binding.tonnes }, updatedAt: dueMin },
	});
	expect(intact.galaxies[0].deficits).toEqual({});
	const without = quote(intact, due);
	const with_ = quote(lost, due);
	expect(with_.quantity).toBeLessThan(without.quantity!);
	expect(with_.buyCr).toBeGreaterThan(without.buyCr!);
});

test("a late catch-up dates the shortage at the arrival, not at the look", () => {
	const late = due + 1200;
	const jumped = advanceTo(start(), late);
	const stepped = advanceTo(advanceTo(start(), due), late);
	expect(units(jumped, late)).toBeCloseTo(decayDeficit(binding.tonnes, 20), 9);
	expect(jumped.galaxies[0].deficits).toEqual(stepped.galaxies[0].deficits);
	expect(applied(jumped)).toBe(due);
});

test("revisit, reload and replay after recovery never apply it twice", () => {
	const once = advanceTo(start(), due);
	expect(advanceTo(once, due).galaxies[0].deficits).toEqual(
		once.galaxies[0].deficits,
	);
	const reread = roundTrip(once);
	expect(applied(reread)).toBe(due);
	const recovered = due + 6 * 3600;
	const after = advanceTo(reread, recovered);
	expect(units(after, recovered)).toBe(0);
	const emptied = {
		...after,
		galaxies: after.galaxies.map((env, i) =>
			i === 0 ? { ...env, deficits: {} } : env,
		),
	};
	const replayed = advanceTo(roundTrip(emptied), recovered + 60);
	expect(replayed.galaxies[0].deficits).toEqual({});
});

const lostUnapplied = (atS: number) => {
	const world = advanceTo(start(), binding.lossAtS);
	return { ...world, gameTime: atS };
};

test("a row traded since the arrival is not rewound, and others stay", () => {
	const tradedMin = dueMin + 20;
	const world = lostUnapplied(tradedMin * 60);
	const other = carrierKey(record.index, "station-trade");
	world.galaxies[0].deficits = {
		[key]: { goods: { [binding.good]: -4, Food: 7 }, updatedAt: tradedMin },
		[other]: { goods: { [binding.good]: 3 }, updatedAt: dueMin },
	};
	const out = advanceTo(world, tradedMin * 60);
	expect(out.galaxies[0].deficits[key]).toEqual({
		goods: {
			[binding.good]: -4 + decayDeficit(binding.tonnes, 20),
			Food: 7,
		},
		updatedAt: tradedMin,
	});
	expect(out.galaxies[0].deficits[other]).toEqual(
		world.galaxies[0].deficits[other],
	);
});

test("the shortage saturates against the lost hull's cap", () => {
	const cap = addDeficit(0, 1e9, holdT);
	const world = lostUnapplied(binding.lossAtS);
	world.galaxies[0].deficits = {
		[key]: { goods: { [binding.good]: cap - 2 }, updatedAt: dueMin },
	};
	expect(units(advanceTo(world, due), due)).toBeCloseTo(cap, 9);
});

test("an ordinary replacement sale relieves it once, at normal pay", () => {
	const world = advanceTo(start(), due);
	const commander = newCommander("courier");
	const sell = (deficits: WorldState["galaxies"][number]["deficits"]) =>
		transactAtStation({
			commander: { ...commander, cargo: { [binding.good]: 1 } },
			deficits,
			station: marketStationOf(station, world.seed),
			stationKey: key,
			economy: record.economy,
			gameTimeMin: dueMin,
			displayTL: record.displayTL,
			entrustedT: 0,
			rungs: TOP_RUNGS,
			hullReach: () => ({ reachable: 1, total: 1 }) as never,
			action: { type: "sell-commodity", commodity: binding.good },
		});
	const result = sell(world.galaxies[0].deficits);
	if (!result.accepted) throw new Error(result.reason);
	expect(result.deficits[key].goods[binding.good]).toBe(binding.tonnes - 1);
	const earned = result.commander.credits - commander.credits;
	expect(earned).toBeCloseTo(quote(world, due).sellCr!, 9);
});

test("a shipment nobody lost leaves the market alone", () => {
	const world = start();
	const intact = advanceTo(world, due, undefined, () => false);
	expect(intact.galaxies[0].missingShipments[0]).toBeUndefined();
	expect(intact.galaxies[0].deficits).toEqual({});
});

const dockedPilot = () => {
	const commander = {
		...newCommander("courier"),
		cargo: { [binding.good]: 1 },
	};
	const seen: { event?: any; world?: WorldState } = {};
	const methods = gameMethods(
		[
			"transactStation",
			"actOnRequest",
			"advanceShipmentClock",
			"lossFacts",
			"freightPending",
			"dockedStationContext",
		],
		{
			isYardActionType,
			marketStationOf,
			transactAtStation,
			requestCommitRefusal,
			stationOf: () => station,
			applyHoldEvent: (_: unknown, world: WorldState, event: unknown) => {
				Object.assign(seen, { world, event });
				return { holdings: null };
			},
		},
	);
	const game = Object.assign(Object.create(methods), {
		commerceWorld: advanceTo(start(), binding.lossAtS),
		world: {
			gameTime: due,
			seed: reserved.seed,
			system: { record },
			ship: { pos: { x: 0, y: 0, z: 0 } },
		},
		trafficEngagements: new Map(),
		trafficContacts: new Map(),
		trafficCandidates: () => roster,
		freighterIncident: idleIncident(),
		attackFacts: () => ({}),
		dock: { phase: "docked", stationId: station.id },
		adoptWorld(world: WorldState) {
			this.commerceWorld = world;
		},
		stationKey: () => key,
		consoleInput: (context: any) => ({
			commander,
			deficits: context.envelope.deficits,
			station: context.market,
			stationKey: context.stationKey,
			economy: context.economy,
			gameTimeMin: context.gameTimeMin,
			displayTL: record.displayTL,
			entrustedT: 0,
			rungs: TOP_RUNGS,
			hullReach: () => ({ reachable: 1, total: 1 }) as never,
		}),
		requestsView: () => ({ offers: [], docked: false }),
		boardFacts: () => ({}),
		board: { pressed: () => ({ offer: null, arcId: undefined }) },
		requests: { byId: {}, leadsById: {} },
		holdings: () => null,
		adoptHoldings() {},
		clearStationRefusal() {},
		stationCommits: { pending: false },
		legalStanding: () => "clean",
	});
	return { game, seen, commander };
};

test("a sale pressed at the arrival is paid at the shortage price", () => {
	const { game, seen, commander } = dockedPilot();
	expect(
		game.transactStation({
			type: "sell-commodity",
			commodity: binding.good,
		}),
	).toBe(true);
	const { result } = seen.event;
	expect(result.commander.credits - commander.credits).toBeCloseTo(
		quote(advanceTo(start(), due), due).sellCr!,
		9,
	);
	expect(result.deficits[key].goods[binding.good]).toBe(binding.tonnes - 1);
});

test("a request action at the arrival reads the settled shortage", () => {
	const { game, seen } = dockedPilot();
	game.actOnRequest("cancel", "offer");
	expect(units(seen.world!, due)).toBe(binding.tonnes);
});
