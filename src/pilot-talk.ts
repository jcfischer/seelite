import { chartedField } from "./asteroid-field";
import type { CarrierKey } from "./carrier-key";
import type { ManifestLine } from "./carrier-manifest";
import type { SpeakerFacts } from "./conversation";
import type { SystemRecord } from "./galaxy";
import { stationReportFacts } from "./incident-reports";
import type { Standing } from "./legal";
import {
	cargoFacts,
	pilotFacts,
	stationShortage,
	withStationFacts,
} from "./pilot-facts";
import { shipReports, stationOverdue } from "./pilot-news";
import {
	type FlownLeg,
	flownLeg,
	legDueAtS,
	type MetShip,
	voyageDocks,
} from "./pilot-voyage";
import type { TrafficCruiseCache } from "./station-route";
import type { Station } from "./system";
import type { WorldState } from "./world-state";

/** An ordinary ship the pilot is talking to. */
export interface TalkingShip extends MetShip {
	readonly instance: number;
	readonly voyage: number;
	readonly manifest: readonly ManifestLine[];
	readonly homeSeed: number;
}

/** What the game knows at the moment of asking. */
export interface TalkMoment {
	readonly world: WorldState;
	readonly now: number;
	readonly standing: Standing;
	readonly cruiseCache?: TrafficCruiseCache;
}

/** What ordinary ships and stations answer from. It keeps each leg's arrival
 *  time, because working one out replays the rest of the leg. */
export class PilotTalk {
	private flown: {
		readonly id: string;
		readonly leg: FlownLeg | null;
		readonly dueAtS: number | null;
	} | null = null;

	station(
		{
			world,
			now,
			contentsFor,
		}: Pick<TalkMoment, "world" | "now"> & Pick<MetShip, "contentsFor">,
		record: SystemRecord,
		station: Pick<Station, "id" | "localCarrierId">,
		key: CarrierKey,
	): SpeakerFacts {
		const place = {
			galaxy: record.galaxy,
			system: record.index,
			stationId: station.id,
		};
		return withStationFacts(stationReportFacts(world, record.galaxy, key), {
			shortage: stationShortage(world, record, station),
			overdue: stationOverdue(world, contentsFor, place, now),
		});
	}

	ship(moment: TalkMoment, ship: TalkingShip): SpeakerFacts {
		const { world, now, standing } = moment;
		const { record, actor, contentsFor } = ship;
		const { leg, dueAtS } = this.legOf(moment, ship);
		const host = chartedField(record, contentsFor(record.index))?.hostId;
		return pilotFacts({
			heading: leg && {
				station: stationName(ship, leg.to.system, leg.to.stationId),
				dueAtS: (dueAtS ?? 0) > now ? dueAtS : null,
			},
			cargo: cargoFacts({
				systemSeed: ship.homeSeed,
				key: actor.key,
				instance: ship.instance,
				voyage: ship.voyage,
				homeward: leg?.direction === "return",
				manifest: ship.manifest,
			}),
			standing,
			rockNear: host ? stationName(ship, record.index, host) : null,
			reports: shipReports(
				world,
				contentsFor,
				{
					galaxy: record.galaxy,
					system: record.index,
					key: actor.key,
					isLocal: actor.vocation === "local",
					docks: voyageDocks(ship, leg, now),
				},
				now,
			),
			now,
		});
	}

	private legOf({ now, cruiseCache }: TalkMoment, ship: TalkingShip) {
		const { record, actor, route, instance, voyage } = ship;
		const id = JSON.stringify([
			record.seed,
			record.galaxy,
			record.index,
			actor.key,
			instance,
			voyage,
			route.phase,
			route.visitReturnDepartureAtS,
		]);
		// Stryker disable next-line ConditionalExpression: a memo hit and a rebuild name the same leg and berth time
		if (this.flown?.id === id) return this.flown;
		const leg = flownLeg(ship);
		const dueAtS = leg && legDueAtS(ship, leg, now, cruiseCache);
		this.flown = { id, leg, dueAtS };
		return this.flown;
	}
}

const stationName = (
	{ contentsFor }: Pick<MetShip, "contentsFor">,
	system: number,
	stationId: string,
): string => contentsFor(system).stations.find((s) => s.id === stationId)!.name;
