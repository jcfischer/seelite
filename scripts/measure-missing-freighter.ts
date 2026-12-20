import { type FreighterLeg, flyFreighter } from "../src/freighter-voyages";

import { type Galaxy, generateGalaxy } from "../src/galaxy";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import { COMMODITIES } from "../src/market";
import {
	replayMissingShipment,
	selectMissingShipment,
} from "../src/missing-shipment";
import { generateContents } from "../src/system";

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

if (import.meta.main) {
	const seed = Number(process.env.FREIGHTER_SEED ?? 47);
	if (!Number.isInteger(seed)) throw new Error("invalid world seed");
	const galaxy = generateGalaxy(seed, 0);
	const corpus = process.argv.includes("--empty")
		? { ...galaxy, systems: [] }
		: galaxy;
	const first = measureMissingFreighter(corpus);
	console.log(
		JSON.stringify({
			kind: "first-round-trip",
			worldSeed: seed,
			galaxy: 0,
			instancePolicy: "pristine generated world, instance 0; fixture only",
			...first,
		}),
	);
	if (first.machineryArrivals === 0 && corpus.systems.length > 0)
		console.log(
			JSON.stringify({
				kind: "eight-round-trips",
				worldSeed: seed,
				galaxy: 0,
				...measureMissingFreighter(corpus, 8),
			}),
		);
}

export function measureShipmentBinding(galaxy: Galaxy) {
	const get = (index: number) => generateContents(galaxy.systems[index]);
	const attempts = [];
	for (const record of galaxy.systems) {
		const roster = buildHaulerPlans(galaxy, record.index, get)
			.filter((p) => p.vocation === "local")
			.map((p) => ({ actor: p.actor, instance: 0 }));
		const input = { galaxy: galaxy.index, record, roster, searchStartAtS: 0 };
		attempts.push({ input, candidate: selectMissingShipment(input) });
		if (
			attempts.some((a) => a.candidate) &&
			attempts.some(
				(a) =>
					!a.candidate &&
					!generateContents(a.input.record).stations.some(
						(s) => s.type === "refinery",
					),
			)
		)
			break;
	}
	const match = attempts.find((a) => a.candidate);
	const noMatch = attempts.find(
		(a) =>
			!a.candidate &&
			!generateContents(a.input.record).stations.some(
				(s) => s.type === "refinery",
			),
	);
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
	if (!stableIdentity || !matchingPose || !noMatch)
		throw new Error("shipment binding replay or no-match contract failed");
	return {
		kind: "shipment-binding",
		candidate,
		stableIdentity,
		matchingPose,
		noMatchSystem: noMatch.input.record.index,
		noMatchCandidate: noMatch.candidate,
		noMatchPredicate:
			"destination-refinery: generated system has no refinery station",
	};
}

if (import.meta.main) {
	const seed = Number(process.env.FREIGHTER_SEED ?? 47);
	const galaxy = generateGalaxy(seed, 0);
	console.log(
		JSON.stringify(
			measureShipmentBinding(
				process.argv.includes("--empty") ? { ...galaxy, systems: [] } : galaxy,
			),
		),
	);
}
