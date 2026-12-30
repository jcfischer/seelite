import { type CarrierKey, carrierKey } from "./carrier-key";
import type { FreightDirection } from "./freight-plan";
import type { Galaxy, SystemRecord } from "./galaxy";
import {
	type ContentsQuery,
	type HaulerPlan,
	haulerVoyage,
	routeVoyages,
} from "./inter-system-traffic";
import {
	projectSystemTrafficAuthority,
	type SystemTrafficAuthorityInput,
	type SystemTrafficProjection,
	type TrafficCruiseCache,
	type TrafficRoutePhase,
} from "./station-route";
import { TRAFFIC_MIN_DOCKED_S, type TrafficActor } from "./station-traffic";

/** A station somewhere in this galaxy. */
export interface Port {
	readonly system: number;
	readonly stationId: string;
}

/** The leg a ship is flying, and where it left from. */
export interface FlownLeg {
	readonly direction: FreightDirection;
	readonly from: Port;
	readonly to: Port;
}

/** One ship on its voyage, as the pilot meets it. */
export interface MetShip {
	readonly galaxy: Galaxy;
	readonly record: SystemRecord;
	readonly actor: TrafficActor;
	readonly route: SystemTrafficProjection;
	readonly plan: HaulerPlan | undefined;
	readonly contentsFor: ContentsQuery;
}

const IN_BERTH: readonly TrafficRoutePhase[] = [
	"parked-home",
	"launch-queued",
	"docked-away",
];
const NOWHERE: readonly TrafficRoutePhase[] = [
	"abstract-away",
	"hyperspace-away",
];

const DUE_STEP_S = TRAFFIC_MIN_DOCKED_S / 2;
const DUE_LIMIT_S = 7_200;

type Visit = NonNullable<SystemTrafficAuthorityInput["activeVisit"]>;

const visitOf = (route: SystemTrafficProjection): Visit => ({
	departureAtS: route.visitDepartureAtS!,
	launchReadyAtS: route.visitLaunchReadyAtS!,
	awayOrdinal: route.visitAwayOrdinal!,
	homeBerthId: route.visitHomeBerthId,
	outboundDepartureAtS: route.visitOutboundDepartureAtS,
	outboundArrivalAtS: route.visitOutboundArrivalAtS,
	returnDepartureAtS: route.visitReturnDepartureAtS,
	returnArrivalAtS: route.visitReturnArrivalAtS,
});

function outboundStation({ record, actor, route }: MetShip): string {
	return projectSystemTrafficAuthority({
		record,
		actor,
		gameTime: route.visitOutboundDepartureAtS!,
		activeVisit: visitOf(route),
	}).destinationStationId!;
}

function haulerLeg(ship: MetShip, plan: HaulerPlan): FlownLeg {
	const { record, actor, route } = ship;
	const trip = haulerVoyage(plan, route.visitAwayOrdinal!);
	const home = {
		system: plan.homeRecord.index,
		stationId: actor.homeStationId,
	};
	const away = {
		system: trip.destinationSystemIndex,
		stationId: trip.destinationStationId,
	};
	const arriving = route.jump?.kind === "arrival";
	return arriving === (record.index === home.system)
		? { direction: "return", from: away, to: home }
		: { direction: "outbound", from: home, to: away };
}

/** The leg a ship is on, or null while it lies in a berth. */
export function flownLeg(ship: MetShip): FlownLeg | null {
	const { record, actor, route, plan } = ship;
	if (
		route.warmIncomplete ||
		route.visitAwayOrdinal === undefined ||
		IN_BERTH.includes(route.phase) ||
		NOWHERE.includes(route.phase)
	)
		return null;
	if (plan) return haulerLeg(ship, plan);
	const port = (stationId: string) => ({ system: record.index, stationId });
	const home = port(actor.homeStationId);
	const away = outboundStation(ship);
	return route.visitReturnDepartureAtS === undefined
		? { direction: "outbound", from: home, to: port(away) }
		: { direction: "return", from: port(away), to: home };
}

/**
 * When the ship is in its berth at the end of this leg, flying as it does now
 * and with nobody ahead of it there. It costs a replay of the rest of the leg,
 * so a caller keeps the answer.
 */
export function legDueAtS(
	ship: MetShip,
	leg: FlownLeg,
	now: number,
	cruiseCache: TrafficCruiseCache = new Map(),
): number | null {
	const { galaxy, actor, route, plan, contentsFor } = ship;
	const record = galaxy.systems[leg.to.system];
	const ordinal = route.visitAwayOrdinal!;
	const end = leg.direction === "outbound" ? "docked-away" : "parked-home";
	const flown: TrafficCruiseCache = new Map(cruiseCache);
	const voyagesAt = (atS: number) =>
		plan &&
		routeVoyages(galaxy, plan, record.index, atS, contentsFor, ordinal).filter(
			(voyage) => voyage.awayOrdinal === ordinal,
		);
	// Stryker disable next-line EqualityOperator: no leg ends on the last step of the search
	for (let atS = now; atS <= now + DUE_LIMIT_S; atS += DUE_STEP_S) {
		const { phase, completedAtS } = projectSystemTrafficAuthority({
			record,
			actor,
			gameTime: atS,
			haulerVoyages: voyagesAt(atS),
			cruiseCache: flown,
			activeVisit: visitOf(route),
		});
		if (phase === end) return completedAtS!;
	}
	return null;
}

/** A station a ship has docked at on this voyage, and until when it lay there. */
export interface Call {
	readonly station: CarrierKey;
	readonly untilS: number;
}

/** Where a ship has docked on this voyage: its home, then the far end. A ship
 *  still in a berth lies there until `now`. `leg` is what `flownLeg` gives. */
export function voyageCalls(
	{ record, actor, route, plan, contentsFor }: MetShip,
	leg: FlownLeg | null,
	now: number,
): Call[] {
	const call = ({ system, stationId }: Port, untilS: number): Call => {
		const { stations } = contentsFor(system);
		const { localCarrierId } = stations.find((s) => s.id === stationId)!;
		return { station: carrierKey(system, localCarrierId), untilS };
	};
	const ordinal = route.visitAwayOrdinal;
	const planned =
		plan && ordinal !== undefined ? haulerVoyage(plan, ordinal) : null;
	const leftHomeAtS = route.visitOutboundDepartureAtS ?? planned?.awayBoundaryS;
	if (leg) {
		const { direction, from, to } = leg;
		if (direction === "outbound") return [call(from, leftHomeAtS!)];
		const leftAwayAtS =
			route.visitReturnDepartureAtS ?? planned?.parkedBoundaryS;
		return [call(to, leftHomeAtS!), call(from, leftAwayAtS!)];
	}
	if (!IN_BERTH.includes(route.phase)) return [];
	const berth = { system: record.index, stationId: route.terminalStationId! };
	const home = {
		system: plan ? plan.homeRecord.index : record.index,
		stationId: actor.homeStationId,
	};
	const atHome =
		berth.system === home.system && berth.stationId === home.stationId;
	return atHome
		? [call(berth, now)]
		: [call(home, leftHomeAtS!), call(berth, now)];
}
