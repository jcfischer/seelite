import {
	type FreighterLeg,
	flyFreighter,
	UnfinishedVisitError,
} from "../src/freighter-voyages";

import { type Galaxy, generateGalaxy } from "../src/galaxy";
import {
	causeOf,
	type IncidentCause,
	incidentCauseWeights,
} from "../src/incident-cause";
import { resumedArrivalS } from "../src/incident-resume";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import {
	deliveryDueS,
	INCIDENT_INTERVENTION_S,
	INCIDENT_REPAIR_S,
	INCIDENT_WRECK_S,
	incidentPhaseAt,
} from "../src/incident-time";
import { COMMODITIES } from "../src/market";
import {
	replayMissingShipment,
	selectMissingShipment,
} from "../src/missing-shipment";
import { recordDestinationReport } from "../src/missing-shipment-clues";
import { shipmentHandoffs } from "../src/missing-shipment-handoff";
import {
	identifyShipmentWreck,
	missingShipmentWreck,
} from "../src/missing-shipment-wreck";
import { npcLoadout } from "../src/npc-loadout";
import { RAIDER_HULL_ID } from "../src/raider-slots";
import { STOCK_SCOOP } from "../src/raider-wreck";
import { isAlive } from "../src/ship-condition";
import { makeSystem } from "../src/sim";
import { arrivalPoint, generateContents } from "../src/system";
import { AU_KM } from "../src/units";
import { add, length, scale, sub, type Vec3 } from "../src/vec3";
import { HAIL_RANGE_KM } from "../src/conversation";
import { DEFAULT_CRUISE, legSeconds } from "../src/cruise";
import { DISTRESS_RANGE_KM } from "../src/distress";
import { TRAFFIC_MATERIALIZE_KM } from "../src/station-traffic";
import {
	advanceTo,
	newWorld,
	parseWorld,
	reserveMissingShipment,
	serializeWorld,
	shortageDueAtS,
	type WorldState,
} from "../src/world-state";
import { openAttack } from "../src/attack-site";
import { attackEncounter } from "../src/encounter";
import { INCIDENT_ATTACK_S, latestLossAtS } from "../src/incident-attack";
import { handOverIncident } from "../src/incident-handover";
import { fight } from "../tests/helpers/attack-fight";
import { offerAid } from "../tests/helpers/offer-aid";

export type { FreighterLeg } from "../src/freighter-voyages";
export { flyFreighter, freighterManifest } from "../src/freighter-voyages";

export function summarizeLegs(legs: readonly FreighterLeg[]) {
	const flown = legs.filter(
		(leg) =>
			leg.voyage >= 0 &&
			leg.departureAtS >= leg.scheduledDepartureAtS &&
			leg.arrivalAtS >= leg.departureAtS &&
			leg.completedAtS >= leg.arrivalAtS,
	);
	const refinery = flown.filter((leg) => leg.destinationType === "refinery");
	const machinery = refinery.filter((leg) =>
		leg.manifest.some((line) => line.good === "Machinery" && line.tonnes > 0),
	);
	const legal = refinery.filter((leg) =>
		leg.manifest.some(
			(line) =>
				line.tonnes > 0 &&
				COMMODITIES.some((good) => good.name === line.good && !good.illegal),
		),
	);
	const example = (leg: FreighterLeg | undefined) =>
		leg
			? {
					...leg,
					machineryTonnes: leg.manifest
						.filter((line) => line.good === "Machinery")
						.reduce((n, line) => n + line.tonnes, 0),
				}
			: null;
	return {
		freighterLegs: flown.length,
		refineryArrivals: refinery.length,
		machineryArrivals: machinery.length,
		legalCargoArrivals: legal.length,
		firstMachinery: example(machinery[0]),
		firstLegalCargo: example(legal[0]),
	};
}

export function measureMissingFreighter(galaxy: Galaxy, roundTrips = 1) {
	if (!Number.isInteger(roundTrips) || roundTrips < 1)
		throw new Error("invalid round trip count");
	const contents = new Map(
		galaxy.systems.map((r) => [r.index, generateContents(r)]),
	);
	const get = (index: number) => contents.get(index)!;
	let rosterSlots = 0,
		localSlots = 0,
		freighterSlots = 0,
		skippedIntervals = 0,
		abstractTrips = 0;
	const legs: FreighterLeg[] = [];
	for (const record of galaxy.systems) {
		for (const plan of buildHaulerPlans(galaxy, record.index, get)) {
			rosterSlots++;
			if (plan.vocation !== "local") continue;
			localSlots++;
			if (plan.actor.hullId !== "freighter") continue;
			freighterSlots++;
			const result = flyFreighter(record, plan.actor, roundTrips);
			legs.push(...result.legs);
			skippedIntervals += result.skippedIntervals;
			abstractTrips += result.abstractTrips;
		}
	}
	return {
		systems: galaxy.systems.length,
		rosterSlots,
		localSlots,
		freighterSlots,
		roundTripsPerSlot: roundTrips,
		skippedIntervals,
		abstractTrips,
		...summarizeLegs(legs),
	};
}

export function measureShipmentBinding(galaxy: Galaxy) {
	const get = (index: number) => generateContents(galaxy.systems[index]);
	let match:
		| {
				input: NonNullable<Parameters<typeof selectMissingShipment>[0]>;
				candidate: NonNullable<ReturnType<typeof selectMissingShipment>>;
		  }
		| undefined;
	let noMatch: number | undefined;
	for (const record of galaxy.systems) {
		const roster = buildHaulerPlans(galaxy, record.index, get)
			.filter((p) => p.vocation === "local")
			.map((p) => ({ actor: p.actor, instance: 0 }));
		const input = { galaxy: galaxy.index, record, roster, searchStartAtS: 0 };
		const candidate = selectMissingShipment(input);
		if (!match && candidate) match = { input, candidate };
		if (
			noMatch === undefined &&
			!candidate &&
			!get(record.index).stations.some((s) => s.type === "refinery")
		)
			noMatch = record.index;
		if (match && noMatch !== undefined) break;
	}
	if (!match?.candidate)
		return {
			kind: "shipment-binding",
			failedPredicate:
				"No lawful tradable tonne refinery arrival with a future cruise pose outside every body and far from every station in eight round trips per local freighter slot",
		};
	const candidate = match.candidate;
	const actor = match.input.roster.find(
		(p) => p.actor.key === candidate.key,
	)!.actor;
	const replay = replayMissingShipment(
		match.input.record,
		actor,
		candidate,
		candidate.lossAtS,
	);
	const repeated = selectMissingShipment(match.input);
	const stableIdentity = JSON.stringify(repeated) === JSON.stringify(candidate);
	const matchingPose =
		JSON.stringify(replay.pos) === JSON.stringify(candidate.lossPos) &&
		replay.visitAwayOrdinal === candidate.voyage &&
		replay.phase === "cruise";
	if (!stableIdentity || !matchingPose || noMatch === undefined)
		throw new Error("shipment binding replay or no-match contract failed");
	return {
		kind: "shipment-binding",
		candidate,
		stableIdentity,
		matchingPose,
		noMatchSystem: noMatch,
		noMatchCandidate: null,
		noMatchPredicate:
			"destination-refinery: generated system has no refinery station",
	};
}

const quantiles = (values: readonly number[]) => {
	const sorted = [...values].sort((a, b) => a - b);
	const at = (q: number) => sorted[Math.floor(q * (sorted.length - 1))] ?? null;
	return {
		least: at(0),
		tenth: at(0.1),
		median: at(0.5),
		ninth: at(0.9),
		most: at(1),
	};
};

/** How far the lost freighter of every system lies from its nearest station,
 *  and whether each one a pilot helps reaches its own.
 *  https://github.com/jcfischer/seelite/issues/1661 */
export function measureLossPlaces(
	seed: number,
	galaxy: Galaxy,
	systems = galaxy.systems.map(({ index }) => index),
) {
	const get = (index: number) => generateContents(galaxy.systems[index]);
	const stationKm: number[] = [];
	const restS: number[] = [];
	let withRoute = 0;
	for (const index of systems) {
		const record = galaxy.systems[index];
		const roster = buildHaulerPlans(galaxy, index, get)
			.filter((p) => p.vocation === "local")
			.map((p) => ({ actor: p.actor, instance: 0 }));
		const flies =
			roster.some(({ actor }) => actor.hullId === "freighter") &&
			get(index).stations.some(({ type }) => type === "refinery");
		if (flies) withRoute++;
		const binding = selectMissingShipment({
			galaxy: galaxy.index,
			record,
			roster,
			searchStartAtS: 0,
		});
		if (!binding) continue;
		stationKm.push(
			Math.min(
				...makeSystem(record, binding.lossAtS)
					.bodies.filter((b) => b.kind === "station")
					.map((b) => length(sub(b.pos, binding.lossPos))),
			),
		);
		const aidAtS = binding.lossAtS + 600;
		const arrivesAtS = resumedArrivalS(
			seed,
			{ binding, loss: { pos: binding.lossPos } },
			aidAtS,
		);
		restS.push(arrivesAtS - aidAtS - INCIDENT_REPAIR_S);
	}
	return {
		systems: systems.length,
		withFreighterAndRefinery: withRoute,
		eligible: stationKm.length,
		nearestStationKm: quantiles(stationKm),
		helpedShipsThatArrive: restS.length,
		restOfRouteS: quantiles(restS),
	};
}

const HELP_TIMES = 12;
const FIRST_HELP_S = 20;
const HELP_EVERY_S = 2_390;

/** Whether a helped freighter always arrives: the first and a later case of
 *  every system, helped at twelve times over the eight hours it lies there. */
export function measureHelpedArrivals(
	seed: number,
	galaxy: Galaxy,
	systems = galaxy.systems.map(({ index }) => index),
) {
	const get = (index: number) => generateContents(galaxy.systems[index]);
	const tookS: number[] = [];
	const unfinished: string[] = [];
	for (const index of systems) {
		const roster = buildHaulerPlans(galaxy, index, get)
			.filter((p) => p.vocation === "local")
			.map((p) => ({ actor: p.actor, instance: 0 }));
		for (const later of [undefined, true] as const) {
			const binding = selectMissingShipment({
				galaxy: galaxy.index,
				record: galaxy.systems[index],
				roster,
				searchStartAtS: 0,
				later,
			});
			if (!binding) continue;
			for (let n = 0; n < HELP_TIMES; n++) {
				const aidAtS = binding.lossAtS + FIRST_HELP_S + n * HELP_EVERY_S;
				const stop = { binding, loss: { pos: binding.lossPos } };
				try {
					const arrivesAtS = resumedArrivalS(seed, stop, aidAtS);
					tookS.push(arrivesAtS - aidAtS - INCIDENT_REPAIR_S);
				} catch (error) {
					if (!(error instanceof UnfinishedVisitError)) throw error;
					unfinished.push(`${binding.key}@${aidAtS}`);
				}
			}
		}
	}
	return {
		arrived: tookS.length,
		unfinished,
		spoolAndRouteS: quantiles(tookS),
	};
}

/** One voyage read at onset, after intervention time and after expiry, both in
 *  one step and in minute steps, heard and (as the control) unheard. */
export function measureIncidentTimeline(seed: number, galaxy: Galaxy) {
	const get = (index: number) => generateContents(galaxy.systems[index]);
	for (const record of galaxy.systems) {
		const roster = buildHaulerPlans(galaxy, record.index, get).map(
			(p) => p.actor,
		);
		const reserved = reserveMissingShipment(newWorld(seed), record, roster);
		const row = reserved.galaxies[galaxy.index].missingShipments[0];
		if (!row) continue;
		const { binding } = row;
		const heardAtS = shortageDueAtS(binding) + 1;
		const heard = recordDestinationReport(
			advanceTo(reserved, heardAtS),
			{ galaxy: galaxy.index, system: record.index, stationId: binding.to },
			heardAtS,
		);
		const rowAt = (world: WorldState) =>
			world.galaxies[galaxy.index].missingShipments[0];
		const sample = (start: WorldState, at: number) => {
			const single = advanceTo(start, at);
			let steps = start;
			while (steps.gameTime < at)
				steps = advanceTo(steps, Math.min(at, steps.gameTime + 60));
			const found = rowAt(single);
			return {
				atS: at,
				phase: incidentPhaseAt(found, at),
				cause: found.loss?.damage ?? null,
				timeline: found.timeline,
				resolvedAtS: found.resolvedAtS ?? null,
				steppedMatchesSingle:
					JSON.stringify(rowAt(steps)) === JSON.stringify(found),
			};
		};
		const times = [
			binding.lossAtS,
			binding.lossAtS + INCIDENT_INTERVENTION_S,
			binding.lossAtS + INCIDENT_WRECK_S,
		];
		return {
			system: record.index,
			key: binding.key,
			instance: binding.instance,
			voyage: binding.voyage,
			lossAtS: binding.lossAtS,
			heardAtS,
			unheard: times.map((at) => sample(reserved, at)),
			heard: times.map((at) => sample(at < heardAtS ? reserved : heard, at)),
		};
	}
	return null;
}

const reloaded = (world: WorldState) =>
	parseWorld(JSON.parse(JSON.stringify(serializeWorld(world))));
const same = (a: unknown, b: unknown) =>
	JSON.stringify(a) === JSON.stringify(b);

/** The first later voyage lost to each cause: read just after the loss, read
 *  only after its end, and replayed from a save made between the two. */
export function measureIncidentCauses(
	seed: number,
	galaxy: Galaxy,
	systems = galaxy.systems.map(({ index }) => index),
) {
	const get = (index: number) => generateContents(galaxy.systems[index]);
	const fresh = newWorld(seed);
	const later: WorldState = {
		...fresh,
		galaxies: fresh.galaxies.map((env) =>
			env.galaxyIndex === galaxy.index
				? { ...env, shipmentCadence: { heard: 1, jumpsLeft: 0 } }
				: env,
		),
	};
	const rowAt = (world: WorldState) =>
		world.galaxies[galaxy.index].missingShipments[0];
	const reportAt = (world: WorldState) =>
		shipmentHandoffs(world, null, world.gameTime).flatMap(({ lines }) => lines);
	const found = new Map<IncidentCause, object>();
	let searched = 0;
	for (const systemIndex of systems) {
		const record = galaxy.systems[systemIndex];
		if (found.size === 3) break;
		searched++;
		const roster = () =>
			buildHaulerPlans(galaxy, record.index, get).map((p) => p.actor);
		const armed = reserveMissingShipment(later, record, roster());
		const row = rowAt(armed);
		if (!row || found.has(causeOf(row))) continue;
		const { binding } = row;
		const cause = causeOf(row);
		const goneAtS = latestLossAtS(row);
		const early = advanceTo(armed, goneAtS + 20);
		const endAtS =
			Math.max(shortageDueAtS(binding), goneAtS) + INCIDENT_WRECK_S + 1;
		const hull = missingShipmentWreck(
			early,
			makeSystem(record, early.gameTime),
			early.gameTime,
		);
		const read = (world: WorldState) => ({
			atS: world.gameTime,
			phase: incidentPhaseAt(rowAt(world), world.gameTime),
			loss: rowAt(world).loss?.damage ?? null,
			outcome: rowAt(world).timeline?.outcome ?? null,
			report: reportAt(world),
		});
		const heardAtS = Math.max(shortageDueAtS(binding) + 1, early.gameTime);
		const heard = recordDestinationReport(
			advanceTo(early, heardAtS),
			{ galaxy: galaxy.index, system: record.index, stationId: binding.to },
			heardAtS,
		);
		const end = advanceTo(heard, endAtS);
		const example = {
			system: record.index,
			key: binding.key,
			voyage: binding.voyage,
			good: binding.good,
			tonnes: binding.tonnes,
			lossAtS: binding.lossAtS,
			weights: incidentCauseWeights(binding, record.government),
			hull: { damage: hull?.damage, containers: hull?.row.containers.length },
			early: read(early),
			lateHeard: read(end),
			lateUnheard: read(advanceTo(armed, endAtS)),
			sameDrawAgain: same(
				rowAt(reserveMissingShipment(later, record, roster())),
				row,
			),
			reloadKeepsRow: same(rowAt(reloaded(armed)), row),
			replayMatches: same(
				serializeWorld(advanceTo(reloaded(heard), endAtS)),
				serializeWorld(end),
			),
		};
		if (cause !== "failure" || !hull) {
			found.set(cause, example);
			continue;
		}
		const system = makeSystem(record, early.gameTime);
		const ship = {
			pos: { ...hull.pose.pos, x: hull.pose.pos.x + 0.06 },
			vel: { ...hull.pose.vel },
		};
		const met = identifyShipmentWreck(
			early,
			system,
			ship.pos,
			[],
			early.gameTime,
		);
		const offered = offerAid(met, system, ship, STOCK_SCOOP, early.gameTime);
		const dueAtS = deliveryDueS(rowAt(offered.world))!;
		const arrived = advanceTo(offered.world, dueAtS + 1);
		found.set(cause, {
			...example,
			aided: {
				answer: offered.answer,
				repeat: offerAid(
					offered.world,
					system,
					ship,
					STOCK_SCOOP,
					early.gameTime,
				).answer,
				beforeArrival: read(advanceTo(offered.world, dueAtS - 1)),
				arrived: read(arrived),
				replayMatches: same(
					serializeWorld(advanceTo(reloaded(offered.world), dueAtS + 1)),
					serializeWorld(arrived),
				),
			},
		});
	}
	return { searchedSystems: searched, ...Object.fromEntries(found) };
}

const laterWorld = (seed: number, galaxyIndex: number): WorldState => {
	const fresh = newWorld(seed);
	return {
		...fresh,
		galaxies: fresh.galaxies.map((env) =>
			env.galaxyIndex === galaxyIndex
				? { ...env, shipmentCadence: { heard: 1, jumpsLeft: 0 } }
				: env,
		),
	};
};

/** How far the caller of every later pirate attack is from the places a pilot
 *  could hear it, how long the cruise there takes, and how much of it is flown
 *  inside radio range. */
export function measureCallers(
	seed: number,
	galaxy: Galaxy,
	systems = galaxy.systems.map(({ index }) => index),
) {
	const get = (index: number) => generateContents(galaxy.systems[index]);
	const later = laterWorld(seed, galaxy.index);
	const heard = () => ({
		km: [] as number[],
		cruiseS: [] as number[],
		legAu: [] as number[],
		withinDistressRange: 0,
		withinHailRange: 0,
		insideAttackTime: 0,
	});
	const from = { arrival: heard(), station: heard() };
	const radioS: number[] = [];
	let callers = 0;
	let withAWitness = 0;
	for (const index of systems) {
		const record = galaxy.systems[index];
		const roster = buildHaulerPlans(galaxy, index, get).map((p) => p.actor);
		const armed = reserveMissingShipment(later, record, roster);
		const scheduled = armed.galaxies[galaxy.index].missingShipments[0];
		if (!scheduled?.attack) continue;
		const at = scheduled.binding.lossAtS;
		const system = makeSystem(record, at);
		const caller = missingShipmentWreck(advanceTo(armed, at), system, at);
		if (!caller) continue;
		callers++;
		const { pos, vel } = caller.pose;
		const masses = system.bodies
			.filter((b) => b.kind === "star" || b.kind === "planet")
			.map(({ id, kind, pos, radiusKm }) => ({ id, kind, pos, radiusKm }));
		const cruise = (start: Vec3) =>
			legSeconds(start, { pos, radiusKm: 0, vel }, masses, DEFAULT_CRUISE);
		const arrival = arrivalPoint(record, system.contents, null, at);
		const stations = system.bodies.filter((b) => b.kind === "station");
		const toArrival = sub(arrival, pos);
		const outBy = (km: number) =>
			cruise(add(pos, scale(toArrival, km / length(toArrival))));
		radioS.push(outBy(HAIL_RANGE_KM) - outBy(TRAFFIC_MATERIALIZE_KM));
		const read = (into: ReturnType<typeof heard>, start: Vec3) => {
			const km = length(sub(start, pos));
			const cruiseS = cruise(start);
			into.km.push(km);
			into.cruiseS.push(cruiseS);
			into.legAu.push(km / AU_KM);
			if (km <= DISTRESS_RANGE_KM) into.withinDistressRange++;
			if (km <= HAIL_RANGE_KM) into.withinHailRange++;
			if (cruiseS < INCIDENT_ATTACK_S) into.insideAttackTime++;
		};
		read(from.arrival, arrival);
		for (const { pos: berth } of stations) read(from.station, berth);
		if (stations.some((s) => length(sub(s.pos, pos)) <= DISTRESS_RANGE_KM))
			withAWitness++;
	}
	const summed = ({ km, cruiseS, legAu, ...counts }: typeof from.arrival) => ({
		places: km.length,
		km: quantiles(km),
		legAu: quantiles(legAu),
		cruiseS: quantiles(cruiseS),
		...counts,
	});
	return {
		callers,
		attackS: INCIDENT_ATTACK_S,
		withAStationInDistressRange: withAWitness,
		insideHailRangeOnTheWayS: quantiles(radioS),
		fromArrivalPoint: summed(from.arrival),
		fromStations: summed(from.station),
	};
}

/** Every later pirate case of a galaxy: whether a raider is free to attack, how
 *  soon after the attack begins the freighter was due, how long the fight lasts
 *  when local flight owns all of it, and how many of the freighters die when the
 *  raider fires whenever it can. */
export function measureAttacks(seed: number, galaxy: Galaxy) {
	const get = (index: number) => generateContents(galaxy.systems[index]);
	const later = laterWorld(seed, galaxy.index);
	const rowAt = (world: WorldState) =>
		world.galaxies[galaxy.index].missingShipments[0];
	const dueInS: number[] = [];
	const pacedS: number[] = [];
	let killedUnpaced = 0;
	let cases = 0;
	for (const record of galaxy.systems) {
		const roster = buildHaulerPlans(galaxy, record.index, get).map(
			(p) => p.actor,
		);
		const armed = reserveMissingShipment(later, record, roster);
		const scheduled = rowAt(armed);
		if (!scheduled?.attack) continue;
		cases++;
		const { binding } = scheduled;
		const at = binding.lossAtS;
		const world = advanceTo(armed, at);
		if (rowAt(world)?.phase !== "attacked") continue;
		dueInS.push(binding.arrivalAtS - at);
		const system = makeSystem(record, at);
		const taken = handOverIncident(world, {
			system,
			shipPos: missingShipmentWreck(world, system, at)!.pose.pos,
			now: at,
			free: true,
			scene: null,
		});
		const loadout = npcLoadout(RAIDER_HULL_ID, record.seed);
		const opened = openAttack(
			taken,
			system,
			{ victim: record.seed, raider: record.seed + 1 },
			{ raider: loadout },
			at,
		)!;
		const { raider, site } = opened;
		const encounter = attackEncounter(record, site.raider, raider, loadout, at);
		const flown = (paced: boolean) =>
			fight({ ...opened, encounter }, 3 * INCIDENT_ATTACK_S, paced);
		const shipped = flown(true);
		if (!isAlive(shipped.victim.condition)) pacedS.push(shipped.flownS);
		if (!isAlive(flown(false).victim.condition)) killedUnpaced++;
	}
	return {
		pirateCases: cases,
		withAFreeRaider: dueInS.length,
		attackS: INCIDENT_ATTACK_S,
		scheduledArrivalAfterOnsetS: quantiles(dueInS),
		killedInLocalFight: pacedS.length,
		localFightS: quantiles(pacedS),
		killedWithoutPacing: killedUnpaced,
	};
}

if (import.meta.main) {
	const seed = Number(process.env.FREIGHTER_SEED ?? 47);
	if (!Number.isInteger(seed)) throw new Error("invalid world seed");
	const galaxy = generateGalaxy(seed, 0);
	const corpus = process.argv.includes("--empty")
		? { ...galaxy, systems: [] }
		: galaxy;
	let report;
	if (process.argv.includes("--binding")) {
		report = measureShipmentBinding(corpus);
	} else if (process.argv.includes("--places")) {
		report = { worldSeed: seed, galaxy: 0, ...measureLossPlaces(seed, corpus) };
	} else if (process.argv.includes("--attacks")) {
		report = { worldSeed: seed, galaxy: 0, ...measureAttacks(seed, corpus) };
	} else if (process.argv.includes("--callers")) {
		report = { worldSeed: seed, galaxy: 0, ...measureCallers(seed, corpus) };
	} else if (process.argv.includes("--arrivals")) {
		report = {
			worldSeed: seed,
			galaxy: 0,
			...measureHelpedArrivals(seed, corpus),
		};
	} else {
		const first = measureMissingFreighter(corpus);
		report = {
			kind: "first-round-trip",
			worldSeed: seed,
			galaxy: 0,
			instancePolicy: "pristine generated world, instance 0; fixture only",
			...first,
			...(first.machineryArrivals === 0 && corpus.systems.length > 0
				? { eightRoundTrips: measureMissingFreighter(corpus, 8) }
				: {}),
			incidentTimeline: measureIncidentTimeline(seed, corpus),
			incidentCauses: measureIncidentCauses(seed, corpus),
		};
	}
	console.log(JSON.stringify(report));
}
