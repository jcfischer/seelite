import type { CarrierKey } from "./carrier-key";
import { carrierKey } from "./carrier-key";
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
const DUE_LIMIT_S = 86_400;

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

function outboundStation({ record, actor, route }: MetShip): string | null {
	return projectSystemTrafficAuthority({
		record,
		actor,
		gameTime: route.visitOutboundDepartureAtS!,
		activeVisit: visitOf(route),
	}).destinationStationId;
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
	if (!away) return null;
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
	const here = record.index === ship.record.index;
	const ordinal = route.visitAwayOrdinal!;
	const end = leg.direction === "outbound" ? "docked-away" : "parked-home";
	const flown: TrafficCruiseCache = new Map(cruiseCache);
	const voyagesAt = (atS: number) =>
		plan &&
		routeVoyages(galaxy, plan, record.index, atS, contentsFor, ordinal).filter(
			(voyage) => voyage.awayOrdinal === ordinal,
		);
	const jumpsInAtS = voyagesAt(now)?.[0]?.arrival.atS ?? now;
	const from = Math.max(now, jumpsInAtS);
	for (let atS = from; atS <= from + DUE_LIMIT_S; atS += DUE_STEP_S) {
		const { phase, completedAtS } = projectSystemTrafficAuthority({
			record,
			actor,
			gameTime: atS,
			haulerVoyages: voyagesAt(atS),
			cruiseCache: flown,
			...(here ? { activeVisit: visitOf(route) } : {}),
		});
		if (phase === end && completedAtS !== undefined) return completedAtS;
	}
	return null;
}

/** A station a ship has been to on this voyage, and until when. */
export interface Call {
	readonly station: CarrierKey;
	readonly untilS: number;
}

/** Where a ship has docked on this voyage: its home, and then the far end. */
export function voyageCalls(ship: MetShip, now: number): Call[] {
	const { record, actor, route, plan, contentsFor } = ship;
	const at = ({ system, stationId }: Port, untilS: number): Call => ({
		station: carrierKey(
			system,
			contentsFor(system).stations.find((s) => s.id === stationId)!
				.localCarrierId,
		),
		untilS,
	});
	const here = (stationId: string) => ({ system: record.index, stationId });
	const homeSystem = plan ? plan.homeRecord.index : record.index;
	const home = { system: homeSystem, stationId: actor.homeStationId };
	const trip =
		plan &&
		route.visitAwayOrdinal !== undefined &&
		haulerVoyage(plan, route.visitAwayOrdinal);
	const leftHomeAtS =
		route.visitOutboundDepartureAtS ?? (trip ? trip.awayBoundaryS : undefined);
	if (IN_BERTH.includes(route.phase)) {
		const berthed = route.terminalStationId;
		if (!berthed) return [];
		const isHome = berthed === home.stationId && record.index === home.system;
		return isHome || leftHomeAtS === undefined
			? [at(here(berthed), now)]
			: [at(home, leftHomeAtS), at(here(berthed), now)];
	}
	const leg = flownLeg(ship);
	if (!leg || leftHomeAtS === undefined) return [];
	const calls = [at(home, leftHomeAtS)];
	if (leg.direction === "outbound") return calls;
	const leftAwayAtS =
		route.visitReturnDepartureAtS ?? (trip ? trip.parkedBoundaryS : undefined);
	return leftAwayAtS === undefined
		? calls
		: [...calls, at(leg.from, leftAwayAtS)];
}
