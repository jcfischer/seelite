import { DERELICT_SALVAGER_S } from "./derelict-slots";
import { compareCarrierKeys, systemIndexOfKey } from "./carrier-key";
import type { ManifestLine } from "./carrier-manifest";
import {
	type FreighterLeg,
	flyFreighter,
	UnfinishedVisitError,
} from "./freighter-voyages";
import type { SystemRecord } from "./galaxy";
import { COMMODITIES } from "./market";
import { makeSystem } from "./sim";
import {
	CANONICAL_ROUTE_DT_S,
	type SystemTrafficProjection,
	projectSystemTrafficAuthority,
} from "./station-route";
import {
	TRAFFIC_STATION_EXCLUSION_KM,
	type TrafficActor,
} from "./station-traffic";
import { length, sub, type Vec3 } from "./vec3";

export const MISSING_SHIPMENT_ROUND_TRIPS = 8;

/** The bounded replay budget shared by selection and save validation. */
export function missingShipmentRoundTrips(
	start: number,
	bound: number,
	cycleS: number,
) {
	return MISSING_SHIPMENT_ROUND_TRIPS + Math.ceil((bound - start) / cycleS);
}

export interface MissingShipment extends Omit<FreighterLeg, "manifest"> {
	galaxy: number;
	searchStartAtS?: number;
	good: string;
	tonnes: number;
	lossAtS: number;
	lossPos: Vec3;
}

export function poseMatchesBinding(
	pose: SystemTrafficProjection,
	binding: Omit<MissingShipment, "lossPos">,
): boolean {
	return (
		pose.visitAwayOrdinal === binding.voyage &&
		pose.visitDepartureAtS === binding.scheduledDepartureAtS &&
		pose.destinationStationId === binding.to &&
		pose.phase === "local-approach"
	);
}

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
}

/** Replays the selected visit; no schedule ordinal can replace its flown identity. */
export function replayMissingShipment(
	record: SystemRecord,
	actor: TrafficActor,
	leg: Pick<FreighterLeg, "scheduledDepartureAtS" | "voyage" | "homeBerthId">,
	atS: number,
) {
	return projectSystemTrafficAuthority({
		record,
		actor,
		gameTime: atS,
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

export function lossPoint(
	record: SystemRecord,
	actor: TrafficActor,
	leg: FreighterLeg,
	searchStartAtS: number,
	clampToSearchStart = true,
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
	const lossAtS =
		(clampToSearchStart ? Math.max(hi, searchStartAtS) : hi) +
		CANONICAL_ROUTE_DT_S;
	if (!clampToSearchStart && lossAtS <= searchStartAtS) return null;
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
	const candidates: MissingShipment[] = [];
	for (const {
		actor,
		instance,
		notBeforeAtS,
		departureNotBeforeAtS,
	} of input.roster) {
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
		if (!result) continue;
		for (const leg of result.legs) {
			if (leg.destinationType !== "refinery") continue;
			const line = missingShipmentCargo(leg.manifest);
			if (!line) continue;
			if (
				leg.scheduledDepartureAtS <
				(departureNotBeforeAtS ?? Number.NEGATIVE_INFINITY)
			)
				continue;
			if (input.bindingAtS !== undefined && leg.arrivalAtS > input.bindingAtS)
				continue;
			const loss = lossPoint(
				input.record,
				actor,
				leg,
				input.searchStartAtS,
				input.bindingAtS === undefined,
			);
			if (!loss) continue;
			if (
				input.bindingAtS !== undefined &&
				loss.lossAtS <= (notBeforeAtS ?? Number.NEGATIVE_INFINITY)
			)
				continue;
			const { manifest: _manifest, ...identity } = leg;
			candidates.push({
				...identity,
				galaxy: input.galaxy,
				searchStartAtS: input.searchStartAtS,
				good: line.good,
				tonnes: line.tonnes,
				...loss,
			});
		}
	}
	if (input.bindingAtS !== undefined) {
		candidates.sort(
			(a, b) => b.lossAtS - a.lossAtS || compareCarrierKeys(a.key, b.key),
		);
		return (
			candidates[0] ??
			selectMissingShipment({
				...input,
				bindingAtS: undefined,
				searchStartAtS: input.bindingAtS,
			})
		);
	}
	const machinery = input.later
		? []
		: candidates.filter((c) => c.good === "Machinery");
	const eligible = machinery.length ? machinery : candidates;
	eligible.sort(
		(a, b) => a.arrivalAtS - b.arrivalAtS || compareCarrierKeys(a.key, b.key),
	);
	return eligible[0] ?? null;
}
