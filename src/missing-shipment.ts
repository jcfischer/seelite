import { DERELICT_SALVAGER_S } from "./derelict-slots";
import { compareCarrierKeys, systemIndexOfKey } from "./carrier-key";
import { carrierInstanceSeed } from "./carrier-standing";
import type { ManifestLine } from "./carrier-manifest";
import { DOMAIN } from "./domains";
import {
	type FreighterLeg,
	flyFreighter,
	freighterCapacityT,
	UnfinishedVisitError,
} from "./freighter-voyages";
import { type FreightSnapshot, legVoyage, planFreight } from "./freight-plan";
import type { SystemRecord } from "./galaxy";
import { COMMODITIES } from "./market";
import { mix, seededRand } from "./rng";
import { makeSystem } from "./sim";
import { generateContents, placeBodies } from "./system";
import {
	CANONICAL_ROUTE_DT_S,
	type TrafficCruiseCache,
	type SystemTrafficProjection,
	projectSystemTrafficAuthority,
} from "./station-route";
import {
	TRAFFIC_STATION_EXCLUSION_KM,
	type TrafficActor,
} from "./station-traffic";
import { length, sub, type Vec3 } from "./vec3";

export const MISSING_SHIPMENT_ROUND_TRIPS = 8;
/** How far from every station a freighter is lost, at least. https://github.com/jcfischer/seelite/issues/1661 */
export const LOSS_CLEARANCE_KM = 100_000;
const LOSS_SAMPLE_S = 1;

/** The bounded replay budget shared by selection and save validation. */
export function missingShipmentRoundTrips(
	start: number,
	bound: number,
	cycleS: number,
) {
	return MISSING_SHIPMENT_ROUND_TRIPS + Math.ceil((bound - start) / cycleS);
}

/** `enRoute` marks a loss on the cruise. A loss without it lies on the final
 *  approach, the rule of older saves. `lateS` is how long after its schedule a
 *  late freighter left; every time of the voyage includes it. */
export interface MissingShipment extends Omit<FreighterLeg, "manifest"> {
	galaxy: number;
	searchStartAtS?: number;
	good: string;
	tonnes: number;
	lossAtS: number;
	lossPos: Vec3;
	enRoute?: true;
	lateS?: number;
	planned?: true;
}

export function poseMatchesBinding(
	pose: SystemTrafficProjection,
	binding: Omit<MissingShipment, "lossPos">,
): boolean {
	return (
		pose.visitAwayOrdinal === binding.voyage &&
		pose.visitDepartureAtS === binding.scheduledDepartureAtS &&
		pose.destinationStationId === binding.to &&
		pose.phase === (binding.enRoute ? "cruise" : "local-approach")
	);
}

/** What a search for an incident reads. `late` is there when a freighter may
 *  have left late: the world's seed, and when the pilot last left this system. */
export interface MissingShipmentInput {
	galaxy: number;
	record: SystemRecord;
	roster: readonly {
		actor: TrafficActor;
		instance: number;
		notBeforeAtS?: number;
		departureNotBeforeAtS?: number;
	}[];
	bindingAtS?: number;
	searchStartAtS: number;
	later?: true;
	freight?: FreightSnapshot;
	late?: { seed: number; leftAtS?: number };
}

/** Replays the selected visit; no schedule ordinal can replace its flown identity. */
export function replayMissingShipment(
	record: SystemRecord,
	actor: TrafficActor,
	leg: Pick<FreighterLeg, "scheduledDepartureAtS" | "voyage" | "homeBerthId">,
	atS: number,
	cruiseCache?: TrafficCruiseCache,
) {
	return projectSystemTrafficAuthority({
		record,
		actor,
		gameTime: atS,
		cruiseCache,
		activeVisit: {
			departureAtS: leg.scheduledDepartureAtS,
			launchReadyAtS: leg.scheduledDepartureAtS,
			awayOrdinal: leg.voyage,
			homeBerthId: leg.homeBerthId,
		},
	});
}

export function clearOfBodies(
	pos: Vec3,
	bodies: readonly { kind: string; radiusKm: number; pos: Vec3 }[],
) {
	return !bodies.some(
		(body) =>
			length(sub(pos, body.pos)) <=
			body.radiusKm +
				(body.kind === "station" ? TRAFFIC_STATION_EXCLUSION_KM : 0),
	);
}

/** The loss of a save from before losses lay on the route: the first tick of the final approach. */
export function lossPoint(
	record: SystemRecord,
	actor: TrafficActor,
	leg: FreighterLeg,
	searchStartAtS: number,
) {
	let lo = leg.departureAtS;
	let hi = leg.arrivalAtS;
	// Stryker disable next-line EqualityOperator: one more halving of a 40-step bisection moves the boundary by under a nanosecond
	for (let i = 0; i < 40; i++) {
		const mid = (lo + hi) / 2;
		const pose = replayMissingShipment(record, actor, leg, mid);
		if (pose.phase === "local-approach") hi = mid;
		else lo = mid;
	}
	const lossAtS = Math.max(hi, searchStartAtS) + CANONICAL_ROUTE_DT_S;
	const before = replayMissingShipment(
		record,
		actor,
		leg,
		lo - CANONICAL_ROUTE_DT_S,
	);
	// Stryker disable next-line EqualityOperator: the pose one tick before local approach is deep in its cruise, so its flown path is never 0
	if (!(before.cruisePathKm! > 0)) return null;
	const pose = replayMissingShipment(record, actor, leg, lossAtS);
	if (pose.phase !== "local-approach") return null;
	if (pose.destinationStationId !== leg.to) return null;
	// Stryker disable next-line ConditionalExpression: the replay hands leg.voyage to the projection as the active visit's ordinal, which it echoes back
	if (pose.visitAwayOrdinal !== leg.voyage) return null;
	if (!clearOfBodies(pose.pos, makeSystem(record, lossAtS).bodies)) return null;
	return { lossAtS, lossPos: pose.pos };
}

/** Whether a freighter may be lost at `pos`: away from every station and outside every body. */
export const clearForLoss = (
	pos: Vec3,
	bodies: Parameters<typeof clearOfBodies>[1],
) =>
	clearOfBodies(pos, bodies) &&
	bodies.every(
		(body) =>
			body.kind !== "station" ||
			length(sub(pos, body.pos)) >= LOSS_CLEARANCE_KM,
	);

/** Where this voyage is lost: one draw over the seconds of its cruise that are
 *  clear, or null when none is. It never depends on when it is asked for. */
export function routeLossPoint(
	record: SystemRecord,
	actor: TrafficActor,
	leg: FreighterLeg,
) {
	const cache: TrafficCruiseCache = new Map();
	const contents = generateContents(record);
	const clear: number[] = [];
	// Stryker disable next-line EqualityOperator: at arrivalAtS the ship is already on its final approach
	for (let at = leg.departureAtS; at < leg.arrivalAtS; at += LOSS_SAMPLE_S) {
		const { phase, pos } = replayMissingShipment(record, actor, leg, at, cache);
		// Stryker disable next-line ConditionalExpression: every other phase of a measured voyage lies beside a station, which the clearance excludes
		if (phase === "cruise" && clearForLoss(pos, placeBodies(contents, at)))
			clear.push(at);
	}
	if (!clear.length) return null;
	const ship = carrierInstanceSeed(
		leg.systemSeed,
		leg.key,
		leg.instance,
		DOMAIN.SHIPMENT_PLACE,
	);
	const draw = seededRand(mix(ship, leg.voyage))();
	const lossAtS = clear[Math.floor(draw * clear.length)];
	return {
		lossAtS,
		lossPos: replayMissingShipment(record, actor, leg, lossAtS).pos,
	};
}

/** Select an existing lawful tradable tonne line without altering the manifest. */
export function missingShipmentCargo(manifest: readonly ManifestLine[]) {
	const legal = manifest.filter(
		(line) =>
			Number.isInteger(line.tonnes) &&
			line.tonnes > 0 &&
			COMMODITIES.some(
				(good) => good.name === line.good && good.unit === "t" && !good.illegal,
			),
	);
	return legal.find((line) => line.good === "Machinery") ?? legal[0] ?? null;
}

function flownRoundTrips(
	input: MissingShipmentInput,
	actor: TrafficActor,
	instance: number,
) {
	try {
		return flyFreighter(
			input.record,
			actor,
			missingShipmentRoundTrips(
				input.searchStartAtS,
				input.bindingAtS ?? input.searchStartAtS,
				actor.schedule.cycleS,
			),
			{
				instance,
				searchStartAtS: input.searchStartAtS,
			},
		);
	} catch (error) {
		if (error instanceof UnfinishedVisitError) return null;
		throw error;
	}
}

interface Candidate {
	actor: TrafficActor;
	leg: FreighterLeg;
	line: ManifestLine;
	afterAtS: number;
	planned: boolean;
}

function bindLoss(
	input: MissingShipmentInput,
	{ actor, leg, line, afterAtS, planned }: Candidate,
): MissingShipment | null {
	const loss = routeLossPoint(input.record, actor, leg);
	if (!loss || loss.lossAtS <= afterAtS) return null;
	const { manifest: _manifest, ...identity } = leg;
	return {
		...identity,
		galaxy: input.galaxy,
		...(input.bindingAtS === undefined
			? {}
			: { searchStartAtS: input.searchStartAtS }),
		good: line.good,
		tonnes: line.tonnes,
		...(planned ? { planned: true as const } : {}),
		...loss,
		enRoute: true,
	};
}

function latestLoss(input: MissingShipmentInput, candidates: Candidate[]) {
	let latest: MissingShipment | null = null;
	// Stryker disable next-line MethodExpression: the order only spares replays
	candidates.sort(
		// Stryker disable next-line ArrowFunction,ArithmeticOperator: the order only spares replays
		(a, b) => b.leg.arrivalAtS - a.leg.arrivalAtS,
	);
	for (const candidate of candidates) {
		// Stryker disable next-line ConditionalExpression,EqualityOperator: only spares replays, since a loss comes before its arrival
		if (latest && candidate.leg.arrivalAtS <= latest.lossAtS) break;
		const found = bindLoss(input, candidate);
		// Stryker disable next-line EqualityOperator: two voyages are never lost at the same float time
		if (found && (!latest || found.lossAtS > latest.lossAtS)) latest = found;
	}
	return latest;
}

function plannedLoads(
	{ freight, record }: MissingShipmentInput,
	flown: readonly { actor: TrafficActor; legs: readonly FreighterLeg[] }[],
) {
	const loads = new Map<FreighterLeg, ReturnType<typeof planFreight>[number]>();
	if (!freight) return loads;
	const legs = flown.flatMap(({ actor, legs }) =>
		legs.map((leg) => ({
			leg,
			voyage: legVoyage(
				record,
				actor.hullId,
				leg,
				freighterCapacityT(record.seed, actor.key, leg.instance, actor.hullId),
			),
		})),
	);
	planFreight(
		freight,
		legs.map((l) => l.voyage),
	).forEach((load, i) => loads.set(legs[i].leg, load));
	return loads;
}

/** Bounded local-entry query over supplied live roster instances, never a galaxy scan. */
export function selectMissingShipment(
	input?: MissingShipmentInput,
): MissingShipment | null {
	if (
		!input ||
		!input.record ||
		!input.roster ||
		!Number.isFinite(input.searchStartAtS) ||
		input.searchStartAtS < 0 ||
		(input.bindingAtS !== undefined &&
			(!Number.isFinite(input.bindingAtS) ||
				input.bindingAtS < input.searchStartAtS ||
				input.bindingAtS - input.searchStartAtS > DERELICT_SALVAGER_S)) ||
		!Number.isInteger(input.galaxy) ||
		input.galaxy < 0
	)
		return null;
	const flown: (MissingShipmentInput["roster"][number] & {
		legs: readonly FreighterLeg[];
	})[] = [];
	for (const entry of input.roster) {
		const { actor, instance } = entry;
		if (
			actor.vocation !== "local" ||
			actor.hullId !== "freighter" ||
			!Number.isFinite(actor.schedule.cycleS) ||
			actor.schedule.cycleS <= 0 ||
			!Number.isFinite(actor.schedule.departureAtS) ||
			systemIndexOfKey(actor.key) !== input.record.index ||
			!Number.isInteger(instance) ||
			instance < 0
		)
			continue;
		const result = flownRoundTrips(input, actor, instance);
		if (result) flown.push({ ...entry, legs: result.legs });
	}
	const loads = plannedLoads(input, flown);
	const candidates: Candidate[] = [];
	for (const { actor, notBeforeAtS, departureNotBeforeAtS, legs } of flown) {
		for (const leg of legs) {
			if (leg.destinationType !== "refinery") continue;
			const load = loads.get(leg);
			const line = missingShipmentCargo(load?.manifest ?? leg.manifest);
			if (!line) continue;
			if (
				leg.scheduledDepartureAtS <
				(departureNotBeforeAtS ?? Number.NEGATIVE_INFINITY)
			)
				continue;
			if (leg.arrivalAtS > (input.bindingAtS ?? Number.POSITIVE_INFINITY))
				continue;
			candidates.push({
				actor,
				leg,
				line,
				planned: load?.planned ?? false,
				afterAtS: Math.max(
					input.searchStartAtS,
					notBeforeAtS ?? Number.NEGATIVE_INFINITY,
				),
			});
		}
	}
	if (input.bindingAtS !== undefined)
		return (
			latestLoss(input, candidates) ??
			selectMissingShipment({
				...input,
				bindingAtS: undefined,
				searchStartAtS: input.bindingAtS,
			})
		);
	const wanted = ({ line }: Candidate) =>
		Number(!input.later && line.good === "Machinery");
	candidates.sort(
		(a, b) =>
			wanted(b) - wanted(a) ||
			a.leg.arrivalAtS - b.leg.arrivalAtS ||
			compareCarrierKeys(a.leg.key, b.leg.key),
	);
	for (const candidate of candidates) {
		const shipment = bindLoss(input, candidate);
		if (shipment) return shipment;
	}
	return null;
}
