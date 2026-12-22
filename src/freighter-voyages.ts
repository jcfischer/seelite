import type { CarrierKey } from "./carrier-key";
import { carrierManifest, type ManifestLine } from "./carrier-manifest";
import { type SystemRecord } from "./galaxy";
import { fittedCapacity } from "./loadout";
import { npcFitSeed, npcLoadout } from "./npc-loadout";
import {
	projectSystemTrafficAuthority,
	type SystemTrafficAuthorityInput,
	type SystemTrafficProjection,
} from "./station-route";
import {
	nextTrafficDepartureAtS,
	TRAFFIC_MIN_DOCKED_S,
	type TrafficActor,
	trafficScheduleAt,
} from "./station-traffic";
import { generateContents } from "./system";
import { flownVoyageOrdinal } from "./traffic-engagement";

/** Thrown when a flown visit has not returned home a day after departure. */
export class UnfinishedVisitError extends Error {}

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
	homeBerthId?: string;
	manifest: readonly ManifestLine[];
}

/** The fitted cargo capacity of one carrier instance, tonnes. */
export function freighterCapacityT(
	systemSeed: number,
	key: CarrierKey,
	instance: number,
	hullId: TrafficActor["hullId"],
) {
	const loadout = npcLoadout(hullId, npcFitSeed(systemSeed, key, instance));
	return fittedCapacity(hullId, loadout).holdT;
}

export function freighterManifest(
	record: SystemRecord,
	actor: TrafficActor,
	instance: number,
	voyage: number,
) {
	return carrierManifest(record.seed, actor.key, instance, voyage, {
		holdT: freighterCapacityT(record.seed, actor.key, instance, actor.hullId),
		government: record.government,
	});
}

export function toLeg(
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
		homeBerthId: route.visitHomeBerthId,
		manifest: freighterManifest(record, actor, instance, flownVoyage),
	};
}

export function flyFreighter(
	record: SystemRecord,
	actor: TrafficActor,
	roundTrips: number,
	options: { instance?: number; searchStartAtS?: number } = {},
) {
	const stations = generateContents(record).stations;
	const legs: FreighterLeg[] = [];
	const instance = options.instance ?? 0;
	const start = options.searchStartAtS ?? 0;
	const cycle = Math.max(
		0,
		Math.floor((start - actor.schedule.departureAtS) / actor.schedule.cycleS),
	);
	let readyAtS = actor.schedule.departureAtS + cycle * actor.schedule.cycleS;
	let skippedIntervals = 0;
	let abstractTrips = 0;
	let previousVoyage: number | undefined;
	let homeBerthId: string | undefined;
	for (let trip = 0; trip < roundTrips; trip++) {
		const departureAtS = nextTrafficDepartureAtS(actor.schedule, readyAtS);
		const schedule = trafficScheduleAt(actor, departureAtS + 1e-7);
		const voyage = schedule.awayOrdinal;
		if (previousVoyage !== undefined)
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
		const project = (gameTime: number) =>
			projectSystemTrafficAuthority({
				record,
				actor,
				gameTime,
				activeVisit,
				cruiseCache,
			});
		let route = project(departureAtS + actor.schedule.awayS - 1e-7);
		let outboundDestination: string | undefined;
		const context = { record, actor, instance, voyage, departureAtS, stations };
		const seen = new Set<string>();

		const initial = toLeg(route, { ...context, outboundDestination });
		if (initial) {
			legs.push(initial);
			seen.add(initial.direction);
			// Stryker disable next-line ConditionalExpression: the sample one tick before the away interval ends is outbound, and a return leg would be the last of its round trip
			if (initial.direction === "outbound") outboundDestination = initial.to;
		}
		const limit = departureAtS + 86400;
		const sampleS = TRAFFIC_MIN_DOCKED_S / 2;
		for (
			// Stryker disable next-line ArithmeticOperator: sampling from before the away boundary only visits flight phases, where toLeg yields no leg
			let t = departureAtS + actor.schedule.awayS;
			// Stryker disable next-line EqualityOperator: a sample landing exactly on the one-day limit is a float tie, and the throw below catches the same visit one sample later
			t <= limit;
			t += sampleS
		) {
			route = project(t);

			const leg = toLeg(route, { ...context, outboundDestination });
			if (leg && !seen.has(leg.direction)) {
				legs.push(leg);
				seen.add(leg.direction);
				// Stryker disable next-line ConditionalExpression: a return leg is the last of its round trip, so overwriting the outbound destination after it changes nothing
				if (leg.direction === "outbound") outboundDestination = leg.to;
			}
			// Stryker disable next-line ConditionalExpression: a parked-home projection is the completed arrival, so completedAtS is always set there
			if (route.phase === "parked-home" && route.completedAtS !== undefined)
				break;
			// Stryker disable next-line EqualityOperator: t plus a whole number of samples equals the one-day limit only as a float tie
			if (t + sampleS > limit)
				throw new UnfinishedVisitError(
					`unfinished physical visit after one day: ${actor.key} voyage ${voyage} phase ${route.phase}`,
				);
		}
		if (seen.size === 0) abstractTrips++;
		// Stryker disable next-line ConditionalExpression,EqualityOperator: sampling every half dock dwell sees both docked phases before parked-home, so one direction alone does not occur
		if (seen.size === 1)
			// Stryker disable next-line CallExpression: the throw that no flown visit reaches
			throw new Error(
				// Stryker disable next-line StringLiteral: the message of a throw that no flown visit reaches
				`incomplete round trip leg collection: ${actor.key} voyage ${voyage}`,
			);
		readyAtS = route.completedAtS! + TRAFFIC_MIN_DOCKED_S;
		homeBerthId = route.berthId ?? undefined;
	}
	return { legs, skippedIntervals, abstractTrips };
}
