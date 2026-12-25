import { type FreighterLeg, flyFreighter } from "../src/freighter-voyages";

import { type Galaxy, generateGalaxy } from "../src/galaxy";
import { offerIncidentAid } from "../src/incident-aid";
import {
	causeOf,
	type IncidentCause,
	incidentCauseWeights,
} from "../src/incident-cause";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import {
	deliveryDueS,
	INCIDENT_INTERVENTION_S,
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
import { STOCK_SCOOP } from "../src/raider-wreck";
import { makeSystem } from "../src/sim";
import { generateContents } from "../src/system";
import {
	advanceTo,
	newWorld,
	parseWorld,
	reserveMissingShipment,
	serializeWorld,
	shortageDueAtS,
	type WorldState,
} from "../src/world-state";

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
				"No lawful tradable tonne refinery arrival with a future flown final-approach pose outside all body and station exclusions in eight round trips per local freighter slot",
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
		replay.phase === "local-approach";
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
		const early = advanceTo(armed, binding.lossAtS + 20);
		const endAtS =
			Math.max(shortageDueAtS(binding), binding.lossAtS) + INCIDENT_WRECK_S + 1;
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
		const heardAtS = shortageDueAtS(binding) + 1;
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
		const offered = offerIncidentAid(
			met,
			system,
			ship,
			STOCK_SCOOP,
			early.gameTime,
		);
		const dueAtS = deliveryDueS(rowAt(offered.world))!;
		const arrived = advanceTo(offered.world, dueAtS + 1);
		found.set(cause, {
			...example,
			aided: {
				answer: offered.answer,
				repeat: offerIncidentAid(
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
