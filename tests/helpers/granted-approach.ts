import type { ArrivalLaw } from "../../src/arrival";
import { type DockingState, apertureFrame, grantLive } from "../../src/docking";
import { START_GALAXY, makeSystem, stationPose } from "../../src/sim";
import { HULL_SPECS, type HullId } from "../../src/hull";
import { newDockSession } from "../../src/dock-session";
import { STATION_GEOMETRY } from "../../src/station";
import { stationInterior } from "../../src/station-interior";
import { exitIsBusy, playerLaneRefusal } from "../../src/station-traffic";
import { StationVisit } from "../../src/station-visit";
import {
	type SystemTrafficProjection,
	projectSystemTrafficAuthority,
} from "../../src/station-route";
import { TrafficAuthority } from "../../src/traffic-authority";
import { generateGalaxy } from "../../src/galaxy";
import { squareCrossing } from "./square-crossing";

/** Live Traffic and the shipped `StationVisit` over one clock, with the pilot's range set by the test. */
export function approachWorld(input: {
	seed: number;
	systemIndex: number;
	stationId: string;
	atS: number;
	hull?: HullId;
	cold?: true;
}) {
	const galaxy = generateGalaxy(input.seed, START_GALAXY);
	const record = galaxy.systems[input.systemIndex];
	const start = Math.round(input.atS * 10);
	const pilot = { tick: start, rangeKm: 1_000 };
	const now = () => pilot.tick / 10;
	const system = makeSystem(record, input.atS);
	const station = system.contents.stations.find(
		(candidate) => candidate.id === input.stationId,
	);
	if (!station) throw new Error(`no ${input.stationId} in ${record.index}`);
	const interior = stationInterior(
		station.type,
		STATION_GEOMETRY[station.type].aperturePlaneKm,
		station.berthSeed,
	);
	const at = () => {
		const placed = makeSystem(record, now());
		const pose = stationPose(placed, station.id, now());
		const body = placed.byId.get(station.id);
		if (!body) throw new Error(`station ${station.id} has no placed body`);
		return {
			pos: body.pos,
			frame: apertureFrame(
				station.type,
				pose.axis,
				pose.phaseRad,
				pose.reference,
			),
		};
	};
	const frame = () => at().frame;
	const traffic: TrafficAuthority = new TrafficAuthority({
		gameTime: now,
		galaxy: () => galaxy,
		system: () => system,
		condition: () => ({
			instanceOrdinal: 0,
			condition: "operational",
			recovery: undefined,
		}),
		rejoinsAtS: () => 0,
		dockingStates: () => visit.dockingStates as Map<string, DockingState>,
		laneRequests: () => visit.laneRequests,
		dock: () => visit.dock,
	});
	const visit: StationVisit = new StationVisit({
		gameTime: now,
		flownEnvelope: () => HULL_SPECS[input.hull ?? "courier"].env,
		interiorOf: () => interior,
		frameOf: frame,
		rangeKm: () => pilot.rangeKm,
		trafficBerths: (id) => traffic.heldBerths.get(id) ?? new Set(),
		laneRefusal: (stationId, readyAt, movement) =>
			playerLaneRefusal({
				authorityReady: traffic.ready(),
				routes: traffic.routes,
				stationId,
				readyAt,
				movement,
				priority: visit.hasPriority(stationId, movement),
			}),
		exitBusy: (stationId) => exitIsBusy(traffic.routes, stationId, now()),
	});
	traffic.enter(() => {});
	if (!input.cold) {
		for (let i = 0; i < 4_000 && !traffic.ready(); i++) traffic.advance();
		if (!traffic.ready()) throw new Error("Traffic never warmed");
		traffic.advance();
	}
	const launch = () => {
		const launched = visit.launch();
		if (launched?.kind === "launched")
			traffic.openPlayerEvent(station.id, "lane", launched.readyAt, "launch");
	};
	let flownOut: ArrivalLaw | null = null;
	const stepTraversal = () => {
		const from = visit.dock;
		if (!from.law || now() < from.law.startedAtS + from.law.durationS) return;
		if (from.phase === "launching") flownOut = from.law;
		visit.dock =
			from.phase === "arriving"
				? { ...from, phase: "docked", law: null }
				: newDockSession();
		if (visit.endTraversal(from)) traffic.closePlayerEvent(station.id, "lane");
	};
	const step = () => {
		pilot.tick++;
		traffic.advance();
		if (visit.retryHeldLaunch()) launch();
		if (visit.skipHeld) visit.skip();
		stepTraversal();
		visit.stepClearance();
		if (visit.dock.phase === "flying") visit.stepArrivalTurns();
	};
	return {
		traffic,
		visit,
		pilot,
		station: { id: station.id, interior, at },
		flownOut: () => flownOut,
		now,
		step,
		request: () =>
			visit.requestClearance(station.id, {
				refusedByLaw: false,
				closed: false,
			}).next.clearance.kind,
		live: () => grantLive(visit.stateOf(station.id), now()),
		here: () =>
			traffic.routes.filter((r) => r.terminalStationId === station.id),
		route: (key: string): SystemTrafficProjection | undefined =>
			traffic.routes.find((r) => r.key === key),
		replay: (key: string, atS: number) => {
			const actor = traffic.candidates().find((a) => a.key === key);
			if (!actor) throw new Error(`no ${key}`);
			return projectSystemTrafficAuthority({
				record,
				actor,
				gameTime: atS,
				haulerVoyages: traffic.voyages(actor, atS),
				playerTimeline: [...traffic.playerTimeline, ...traffic.carrierTimeline],
				berthCache: traffic.berthCache,
			});
		},
		wins: () =>
			visit.winsLane(station.id, visit.arrivalReadyAt(station.id), "arrival"),
		cross: () => {
			const at = frame();
			const { docked } = visit.cross(station.id, at, squareCrossing(at), {
				refusedByLaw: false,
				closed: false,
			});
			if (docked) traffic.openPlayerEvent(station.id, "lane", now(), "arrival");
			return docked;
		},
		launch,
	};
}
