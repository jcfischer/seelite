import type { CarrierKey } from "../../src/carrier-key";
import * as carrierKey from "../../src/carrier-key";
import { systemIndexOfKey } from "../../src/carrier-key";
import * as interSystem from "../../src/inter-system-traffic";
import { chooseShipment } from "../../src/late-departure";
import type * as missingShipment from "../../src/missing-shipment";
import * as sim from "../../src/sim";
import * as stationRoute from "../../src/station-route";
import * as stationTraffic from "../../src/station-traffic";
import { StationVisit } from "../../src/station-visit";
import * as system from "../../src/system";
import { TrafficAuthority } from "../../src/traffic-authority";
import * as trafficEngagement from "../../src/traffic-engagement";
import * as vec3 from "../../src/vec3";
import * as worldState from "../../src/world-state";
import { idleIncident } from "../helpers/idle-incident";
import { gameFieldValue, gameMethods } from "./game-methods";

const METHODS = [
	"freightPending",
	"settleFreight",
	"updateTrafficAuthority",
	"advanceShipmentClock",
	"worldAtClock",
	"lossFacts",
	"ensureTrafficActors",
	"arriveShipmentSystem",
	"clearTrafficPresentation",
	"carrierCondition",
	"dock",
	"dockingStates",
	"playerLaneRequests",
	"launchHold",
	"occupiedAt",
	"trafficSystemIndex",
	"trafficTick",
	"trafficActors",
	"trafficInbound",
	"trafficWarmIndex",
	"trafficProjectionAtS",
	"trafficPreviousProjectionAtS",
	"trafficRoutes",
	"trafficPreviousRoutes",
	"trafficPlayerTimeline",
	"trafficCarrierTimeline",
	"trafficCruiseCache",
	"trafficBerthCache",
	"berthOccupancy",
	"trafficCandidates",
	"trafficActorByKey",
	"trafficVoyages",
	"flyingTraffic",
	"divertedTraffic",
	"trafficAuthorityReady",
];

const bindings = {
	...carrierKey,
	...interSystem,
	...sim,
	...stationRoute,
	...stationTraffic,
	...system,
	...trafficEngagement,
	...vec3,
	...worldState,
	TrafficAuthority,
	StationVisit,
	missingShipmentThread: (input: missingShipment.MissingShipmentInput) => ({
		found: {
			then: (arm: (s: missingShipment.MissingShipment | null) => void) =>
				arm(chooseShipment(input)),
		},
		close() {},
	}),
	EMPTY_BERTHS: new Set<string>(),
};
const prototype = gameMethods(METHODS, bindings);

/** `Game`'s shipped Traffic methods over a real world, with no page. */
export function trafficGame(seed: number, systemIndex: number | null): any {
	const world =
		systemIndex === null
			? sim.makeWorld(seed)
			: sim.makeWorldAtSystem(seed, systemIndex);
	const game = Object.assign(Object.create(prototype), {
		world,
		commerceWorld: worldState.newWorld(seed),
		shipmentSelection: null,
		trafficEngagements: new Map(),
		trafficContacts: new Map(),
		freighterIncident: idleIncident(),
		attackFacts: () => ({}),
		markerLabels: { reset() {} },
		disposeTrafficPresentation() {},
		adoptWorld(this: { commerceWorld: unknown }, next: unknown) {
			this.commerceWorld = next;
		},
	});
	game.visit = gameFieldValue("visit", game, bindings);
	game.traffic = gameFieldValue("traffic", game, bindings);
	game.openPlayerTrafficEvent = game.traffic.openPlayerEvent.bind(game.traffic);
	game.closePlayerTrafficEvent = game.traffic.closePlayerEvent.bind(
		game.traffic,
	);
	return game;
}

/** Put the clock at `atS` and run the shipped authority step once. */
export function trafficTickAt(game: any, atS: number): void {
	game.world.gameTime = atS;
	sim.advanceSystem(game.world.system, atS);
	game.updateTrafficAuthority();
}

/** Strike a home carrier: the disable and the repair `Game` writes for one. */
export function divertCarrier(game: any, key: CarrierKey): void {
	const actor = game.trafficActorByKey(key);
	const galaxy = game.world.system.record.galaxy;
	for (const event of trafficEngagement.trafficDiversion(
		systemIndexOfKey(key),
		actor,
		game.world.gameTime,
	))
		game.commerceWorld = worldState.applyTransition(
			game.commerceWorld,
			galaxy,
			key,
			event,
		);
}
