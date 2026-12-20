import type { CarrierKey } from "../src/carrier-key";
import { carrierManifest, type ManifestLine } from "../src/carrier-manifest";
import { type Galaxy, generateGalaxy, type SystemRecord } from "../src/galaxy";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import { fittedCapacity } from "../src/loadout";
import { COMMODITIES } from "../src/market";
import { npcFitSeed, npcLoadout } from "../src/npc-loadout";
import {
	projectSystemTrafficAuthority,
	type SystemTrafficAuthorityInput,
	type SystemTrafficProjection,
} from "../src/station-route";
import {
	nextTrafficDepartureAtS,
	TRAFFIC_MIN_DOCKED_S,
	type TrafficActor,
	trafficScheduleAt,
} from "../src/station-traffic";
import { generateContents } from "../src/system";
import { flownVoyageOrdinal } from "../src/traffic-engagement";

export interface FreighterLeg {
	system: number;
	systemName: string;
	systemSeed: number;
	from: string;
	to: string;
	destinationType: string;
	key: CarrierKey;
	instance: number;
	voyage: number;
	direction: "outbound" | "return";
	scheduledDepartureAtS: number;
	departureAtS: number;
	arrivalAtS: number;
	completedAtS: number;
	manifest: readonly ManifestLine[];
}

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

export function freighterManifest(
	record: SystemRecord,
	actor: TrafficActor,
	instance: number,
	voyage: number,
) {
	return carrierManifest(record.seed, actor.key, instance, voyage, {
		holdT: fittedCapacity(
			actor.hullId,
			npcLoadout(actor.hullId, npcFitSeed(record.seed, actor.key, instance)),
		).holdT,
		government: record.government,
	});
}

function toLeg(
	route: SystemTrafficProjection,
	ctx: {
		record: SystemRecord;
		actor: TrafficActor;
		instance: number;
		voyage: number;
		departureAtS: number;
		outboundDestination: string | undefined;
		stations: ReturnType<typeof generateContents>["stations"];
	},
): FreighterLeg | undefined {
	const {
		record,
		actor,
		instance,
		voyage,
		departureAtS,
		outboundDestination,
		stations,
	} = ctx;
	const flownVoyage = flownVoyageOrdinal(route, voyage);
	if (
		route.visitAwayOrdinal === undefined ||
		flownVoyage !== voyage ||
		route.key !== actor.key
	)
		throw new Error(`missing production manifest/route join: ${actor.key}`);
	if (route.phase !== "docked-away" && route.phase !== "parked-home") return;
	if (
		route.completedAtS === undefined ||
		route.arrivalStartedAtS === undefined ||
		route.departureStartedAtS === undefined ||
		!route.terminalStationId
	)
		return;
	const direction = route.phase === "docked-away" ? "outbound" : "return";
	const to = route.terminalStationId;
	const station = stations.find((s) => s.id === to);
	if (!station) throw new Error(`missing production station join: ${to}`);
	const from =
		direction === "outbound" ? actor.homeStationId : outboundDestination;
	if (!from) throw new Error(`missing production outbound join: ${actor.key}`);
	return {
		system: record.index,
		systemName: record.name,
		systemSeed: record.seed,
		from,
		to,
		destinationType: station.type,
		key: actor.key,
		instance,
		voyage: flownVoyage,
		direction,
		scheduledDepartureAtS: departureAtS,
		departureAtS: route.departureStartedAtS,
		arrivalAtS: route.arrivalStartedAtS,
		completedAtS: route.completedAtS,
		manifest: freighterManifest(record, actor, instance, flownVoyage),
	};
}

export function flyFreighter(
	record: SystemRecord,
	actor: TrafficActor,
	roundTrips: number,
) {
	const stations = generateContents(record).stations;
	const legs: FreighterLeg[] = [];
	const instance = 0;
	let readyAtS = actor.schedule.departureAtS;
	let skippedIntervals = 0;
	let abstractTrips = 0;
	let previousVoyage = -1;
	let homeBerthId: string | undefined;
	for (let trip = 0; trip < roundTrips; trip++) {
		const departureAtS = nextTrafficDepartureAtS(actor.schedule, readyAtS);
		const schedule = trafficScheduleAt(actor, departureAtS + 1e-7);
		const voyage = schedule.awayOrdinal;
		skippedIntervals += voyage - previousVoyage - 1;
		previousVoyage = voyage;
		const activeVisit: NonNullable<SystemTrafficAuthorityInput["activeVisit"]> =
			{
				departureAtS,
				launchReadyAtS: departureAtS,
				awayOrdinal: voyage,
				homeBerthId,
			};
		const cruiseCache = new Map();
		const project = (
			gameTime: number,
			visit = activeVisit,
			cache = cruiseCache,
		) =>
			projectSystemTrafficAuthority({
				record,
				actor,
				gameTime,
				activeVisit: visit,
				cruiseCache: cache,
			});
		let route = project(departureAtS + actor.schedule.awayS - 1e-7);
		let outboundDestination = route.destinationStationId ?? undefined;
		const context = { record, actor, instance, voyage, departureAtS, stations };
		const seen = new Set<string>();

		const initial = toLeg(route, { ...context, outboundDestination });
		if (initial) {
			legs.push(initial);
			seen.add(initial.direction);
			if (initial.direction === "outbound") outboundDestination = initial.to;
		}
		const limit = departureAtS + 86400;
		for (let t = departureAtS + actor.schedule.awayS; t <= limit; t += 300) {
			route = project(t);
			// https://github.com/jcfischer/seelite/issues/1421 — retain each physical leg, including a short dwell between samples.
			if (
				route.visitOutboundArrivalAtS !== undefined &&
				!seen.has("outbound")
			) {
				const visit = {
					...activeVisit,
					outboundDepartureAtS: route.visitOutboundDepartureAtS,
					outboundArrivalAtS: route.visitOutboundArrivalAtS,
				};
				const cache = new Map();
				const arrival = project(
					route.visitOutboundArrivalAtS! + 1e-6,
					visit,
					cache,
				);
				const terminal =
					arrival.laneEndsAtS === undefined
						? arrival
						: project(arrival.laneEndsAtS + 1e-6, visit, cache);
				const outbound = toLeg(terminal, { ...context, outboundDestination });
				if (outbound && !seen.has(outbound.direction)) {
					legs.push(outbound);
					seen.add(outbound.direction);
					outboundDestination = outbound.to;
				}
			}
			const leg = toLeg(route, { ...context, outboundDestination });
			if (leg && !seen.has(leg.direction)) {
				legs.push(leg);
				seen.add(leg.direction);
				if (leg.direction === "outbound") outboundDestination = leg.to;
			}
			if (route.phase === "parked-home" && route.completedAtS !== undefined)
				break;
			if (t + 300 > limit)
				throw new Error(
					`unfinished physical visit after one day: ${actor.key} voyage ${voyage} phase ${route.phase}`,
				);
		}
		if (seen.size === 0) abstractTrips++;
		else if (seen.size !== 2)
			throw new Error(
				`incomplete round trip leg collection: ${actor.key} voyage ${voyage}`,
			);
		readyAtS = route.completedAtS! + TRAFFIC_MIN_DOCKED_S;
		homeBerthId = route.berthId ?? undefined;
	}
	return { legs, skippedIntervals, abstractTrips };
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
