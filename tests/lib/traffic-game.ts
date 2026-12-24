import type { CarrierKey } from "../../src/carrier-key";
import { systemIndexOfKey } from "../../src/carrier-key";
import * as carrierKey from "../../src/carrier-key";
import * as interSystem from "../../src/inter-system-traffic";
import * as missingShipment from "../../src/missing-shipment";
import * as incidentTime from "../../src/incident-time";
import * as sim from "../../src/sim";
import * as stationRoute from "../../src/station-route";
import * as stationTraffic from "../../src/station-traffic";
import * as system from "../../src/system";
import * as trafficEngagement from "../../src/traffic-engagement";
import * as vec3 from "../../src/vec3";
import * as worldState from "../../src/world-state";
import { gameMethods } from "./game-methods";

const METHODS = [
	"updateTrafficAuthority",
	"advanceShipmentClock",
	"worldAtClock",
	"shipmentLossAllowed",
	"ensureTrafficActors",
	"refreshColdTraffic",
	"holdBerth",
	"berthHoldKey",
	"trafficCandidates",
	"trafficActorByKey",
	"trafficVoyages",
	"trafficContentsFor",
	"flyingTraffic",
	"divertedTraffic",
	"divertedProjections",
	"pruneTrafficTimelines",
	"recordCarrierTrafficLane",
	"openPlayerTrafficEvent",
	"closePlayerTrafficEvent",
	"trafficAuthorityReady",
	"clearTrafficPresentation",
	"carrierCondition",
	"occupiedAt",
];

const prototype = gameMethods(METHODS, {
	...carrierKey,
	...interSystem,
	...missingShipment,
	...incidentTime,
	...sim,
	...stationRoute,
	...stationTraffic,
	...system,
	...trafficEngagement,
	...vec3,
	...worldState,
	EMPTY_BERTHS: new Set<string>(),
	SETTLED_PHASES: ["parked-home", "docked-away", "launch-queued"],
});

/** `Game`'s shipped Traffic methods over a real world, with no page. */
export function trafficGame(seed: number, systemIndex: number | null): any {
	const world =
		systemIndex === null
			? sim.makeWorld(seed)
			: sim.makeWorldAtSystem(seed, systemIndex);
	return Object.assign(Object.create(prototype), {
		world,
		commerceWorld: worldState.newWorld(seed),
		dock: { phase: "flying", stationId: null },
		dockingStates: new Map(),
		playerLaneRequests: new Map(),
		launchHold: null,
		trafficEngagements: new Map(),
		trafficContacts: new Map(),
		markerLabels: { reset() {} },
		disposeTrafficPresentation() {},
		adoptWorld(this: { commerceWorld: unknown }, next: unknown) {
			this.commerceWorld = next;
		},
		trafficSystemIndex: -1,
		trafficTick: Number.NaN,
		trafficProjectionAtS: Number.NaN,
		trafficPreviousRoutes: new Map(),
		trafficPreviousProjectionAtS: Number.NaN,
		trafficActors: [],
		trafficInbound: [],
		trafficHaulers: new Map(),
		trafficContentsCache: new Map(),
		trafficCruiseCache: new Map(),
		trafficLanePointArrivalCache: new Map(),
		trafficBerthCache: new Map(),
		trafficColdActors: new Set(),
		trafficWarmIndex: 0,
		trafficRoutes: [],
		trafficPlayerTimeline: [],
		trafficCarrierTimeline: [],
		berthOccupancy: new Map(),
		trafficCombined: [],
		trafficByKey: new Map(),
	});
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
