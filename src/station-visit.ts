import { type ArrivalLaw, LAUNCH_CLEAR_HULL_LENGTHS } from "./arrival";
import {
	type DockSession,
	berthOf,
	canSkipTraversal,
	enterArrival,
	newDockSession,
	requestLaunch,
	skipTraversal,
} from "./dock-session";
import {
	type ApertureFrame,
	type ClearanceRequest,
	type DockingState,
	type EntryOutcome,
	type EntryPose,
	attemptEntry,
	grantLive,
	newDockingState,
	releaseBerth,
	requestClearance,
	tickDocking,
} from "./docking";
import { deliverHull } from "./flown-hull";
import type { HullEnvelope, HullId } from "./hull";
import {
	type LaunchHold,
	type PlayerLaneRequest,
	cancelHeldLaunch,
	heldLaunchStep,
	pressLaunch,
} from "./launch-hold";
import type { StationInterior } from "./station-interior";
import type { LaneRefusal } from "./station-traffic";

/**
 * How long a cleared pilot may stop closing before carriers go ahead again
 * (#1672). Closing is taking `CLOSING_SHARE` off the farthest range since the
 * last time, so the pace it asks for eases as the ship nears the gate.
 */
export const TURN_PATIENCE_S = 120;
const CLOSING_SHARE = 0.2;

interface ArrivalTurn {
	readyAt: number;
	fromKm: number;
	closedAtS: number;
}

/** What a visit reads of the ship, the station and Traffic. */
export interface StationVisitHost {
	gameTime(): number;
	flownEnvelope(): HullEnvelope;
	interiorOf(stationId: string): StationInterior;
	frameOf(stationId: string): ApertureFrame;
	rangeKm(stationId: string): number;
	trafficBerths(stationId: string): ReadonlySet<string>;
	laneRefusal(
		stationId: string,
		readyAt: number,
		movement: PlayerLaneRequest["movement"],
	): LaneRefusal | null;
	exitBusy(stationId: string): boolean;
}

/** Whether the law, or the station itself, admits this pilot at all. */
export type Admission = Required<
	Pick<ClearanceRequest, "refusedByLaw" | "closed">
>;

/** What a launch press came to. `readyAt` is the first press's time. */
export type VisitLaunch =
	| { kind: "held" }
	| { kind: "launched"; stationId: string; readyAt: number };

/** How a traversal ended, with the hull that takes over on a departure. */
export type TraversalEnd =
	| { kind: "parked"; stationId: string }
	| { kind: "departed"; stationId: string; hull: HullId | null };

/**
 * One visit to a station, from the clearance request to the outward crossing:
 * the grants, the pilot's turn through each lane, the dock session, a launch
 * waiting for the lane and a hull waiting for the launch.
 *
 * The caller applies what follows from an answer (sound, saves, notices,
 * damage, the drawn hull). The fields are open because `Game` hands them on
 * to Traffic and to the browser probes.
 */
export class StationVisit {
	dock: DockSession = newDockSession();
	readonly dockingStates = new Map<string, DockingState>();
	readonly laneRequests = new Map<string, PlayerLaneRequest>();
	private readonly turns = new Map<string, ArrivalTurn>();
	launchHold: LaunchHold | null = null;
	hullOnLaunch: HullId | null = null;
	private skipHeldFor: ArrivalLaw | null = null;

	constructor(private readonly host: StationVisitHost) {}

	stateOf(stationId: string): DockingState {
		const held = this.dockingStates.get(stationId);
		if (held) return held;
		const fresh = newDockingState();
		this.dockingStates.set(stationId, fresh);
		return fresh;
	}

	occupiedAt(stationId: string): ReadonlySet<string> {
		const traffic = this.host.trafficBerths(stationId);
		const own = this.dockingStates.get(stationId)?.berthId;
		if (!own || traffic.has(own)) return traffic;
		return new Set([...traffic, own]);
	}

	requestClearance(
		stationId: string,
		admission: Admission,
	): { prev: DockingState; next: DockingState } {
		const prev = this.stateOf(stationId);
		const next = requestClearance(prev, {
			gameTime: this.host.gameTime(),
			rangeKm: this.host.rangeKm(stationId),
			interior: this.host.interiorOf(stationId),
			hull: this.host.flownEnvelope(),
			occupied: this.occupiedAt(stationId),
			sessionHere: this.sessionAt(stationId),
			...admission,
		});
		this.dockingStates.set(stationId, next);
		this.stepArrivalTurn(stationId);
		return { prev, next };
	}

	withdrawGrant(stationId: string): void {
		const held = this.stateOf(stationId);
		if (held.clearance.kind !== "granted") return;
		this.dockingStates.set(
			stationId,
			releaseBerth({ ...held, clearance: { kind: "none" } }),
		);
	}

	stepClearance(): string[] {
		const leftQueue: string[] = [];
		for (const [id, state] of this.dockingStates) {
			const next = tickDocking(state, this.host.gameTime(), {
				interior: this.host.interiorOf(id),
				hull: this.host.flownEnvelope(),
				occupied: this.occupiedAt(id),
				sessionHere: this.sessionAt(id),
			});
			if (state.clearance.kind === "queued" && next.clearance.kind !== "queued")
				leftQueue.push(id);
			this.dockingStates.set(id, next);
		}
		return leftQueue;
	}

	arrivalReadyAt(stationId: string): number {
		return this.turns.get(stationId)?.readyAt ?? this.host.gameTime();
	}

	queueForLane(stationId: string): boolean {
		const { readyAt } = this.renewTurn(stationId);
		this.requestArrivalLane(stationId, readyAt);
		return !this.winsLane(stationId, readyAt, "arrival");
	}

	hasPriority(
		stationId: string,
		movement: PlayerLaneRequest["movement"],
	): boolean {
		const request = this.laneRequests.get(stationId);
		return request?.movement === movement && request.priority === true;
	}

	winsLane(
		stationId: string,
		readyAt: number,
		movement: PlayerLaneRequest["movement"],
	): boolean {
		return this.host.laneRefusal(stationId, readyAt, movement) === null;
	}

	dropArrivalTurns(): void {
		for (const stationId of this.turns.keys())
			if (!this.ownsArrivalTurn(stationId)) this.endTurn(stationId);
	}

	stepArrivalTurns(): void {
		this.dropArrivalTurns();
		for (const stationId of this.dockingStates.keys())
			this.stepArrivalTurn(stationId);
	}

	cross(
		stationId: string,
		frame: ApertureFrame,
		pose: EntryPose,
		admission: Admission,
	): EntryOutcome {
		const outcome = attemptEntry({
			frame,
			pose,
			state: this.stateOf(stationId),
			gameTime: this.host.gameTime(),
			laneAvailable: this.winsLane(
				stationId,
				this.arrivalReadyAt(stationId),
				"arrival",
			),
			...admission,
		});
		this.dockingStates.set(stationId, outcome.state);
		if (!outcome.docked) {
			if (this.turns.has(stationId)) this.renewTurn(stationId);
			return outcome;
		}
		this.endTurn(stationId);
		const reserved = outcome.state.berthId;
		if (!reserved)
			throw new Error(`docked at ${stationId} with no berth reserved`);
		const interior = this.host.interiorOf(stationId);
		this.dock = enterArrival(
			stationId,
			frame,
			interior,
			berthOf(interior, reserved),
			pose.rel,
			{ nose: pose.nose, up: pose.up },
			this.host.gameTime(),
		);
		return outcome;
	}

	launch(): VisitLaunch | null {
		const { phase, stationId } = this.dock;
		if (phase !== "docked" || !stationId) return null;
		const press = pressLaunch(
			this.laneRequests,
			stationId,
			this.host.gameTime(),
			(readyAt) => this.host.laneRefusal(stationId, readyAt, "launch"),
		);
		if (press.kind === "held") {
			this.launchHold = press.hold;
			return { kind: "held" };
		}
		this.launchHold = null;
		this.dock = requestLaunch(
			this.dock,
			this.host.frameOf(stationId),
			this.host.interiorOf(stationId),
			this.host.gameTime(),
			LAUNCH_CLEAR_HULL_LENGTHS * this.host.flownEnvelope().lengthKm,
		);
		return this.dock.phase === "launching"
			? { kind: "launched", stationId, readyAt: press.readyAt }
			: null;
	}

	cancelLaunch(): void {
		const hold = this.launchHold;
		if (!hold) return;
		this.launchHold = null;
		cancelHeldLaunch(this.laneRequests, hold);
	}

	retryHeldLaunch(): boolean {
		if (!this.launchHold) return false;
		if (heldLaunchStep(this.launchHold, this.dock) === "retry") return true;
		this.cancelLaunch();
		return false;
	}

	clearLane(): void {
		this.laneRequests.clear();
		this.turns.clear();
		this.launchHold = null;
	}

	skip(): string | null {
		const { phase, stationId, law } = this.dock;
		if (!stationId || !canSkipTraversal(this.dock)) return null;
		if (phase === "launching" && this.host.exitBusy(stationId)) {
			this.skipHeldFor = law;
			return null;
		}
		this.dock = skipTraversal(this.dock, this.host.gameTime());
		return stationId;
	}

	get skipHeld(): boolean {
		return this.skipHeldFor !== null && this.skipHeldFor === this.dock.law;
	}

	endTraversal(from: DockSession): TraversalEnd | null {
		const { stationId } = from;
		if (!stationId) return null;
		if (from.phase === "arriving" && this.dock.phase === "docked")
			return { kind: "parked", stationId };
		if (from.phase !== "launching" || this.dock.phase !== "flying") return null;
		const state = this.dockingStates.get(stationId);
		if (state) this.dockingStates.set(stationId, releaseBerth(state));
		const hull = this.hullOnLaunch;
		this.hullOnLaunch = null;
		return { kind: "departed", stationId, hull };
	}

	receiveHull(hull: HullId, envelope: HullEnvelope): "flown" | "waiting" {
		const { phase, stationId, berthId } = this.dock;
		if (phase === "docked" && stationId && berthId) {
			const delivery = deliverHull(
				this.host.interiorOf(stationId),
				berthId,
				envelope,
				this.occupiedAt(stationId),
				this.host.gameTime(),
			);
			if (delivery.kind === "on-launch") {
				this.hullOnLaunch = hull;
				return "waiting";
			}
			this.moveTo(stationId, delivery.berthId);
		}
		this.hullOnLaunch = null;
		return "flown";
	}

	private moveTo(stationId: string, berthId: string): void {
		this.dock = { ...this.dock, berthId };
		const state = this.dockingStates.get(stationId);
		if (state) this.dockingStates.set(stationId, { ...state, berthId });
	}

	private sessionAt(stationId: string): boolean {
		return this.dock.stationId === stationId && this.dock.phase !== "flying";
	}

	private ownsArrivalTurn(stationId: string): boolean {
		return (
			this.dock.phase === "flying" &&
			grantLive(this.stateOf(stationId), this.host.gameTime())
		);
	}

	private renewTurn(stationId: string): ArrivalTurn {
		const closedAtS = this.host.gameTime();
		const turn = {
			readyAt: this.arrivalReadyAt(stationId),
			fromKm: this.host.rangeKm(stationId),
			closedAtS,
		};
		this.turns.set(stationId, turn);
		return turn;
	}

	private endTurn(stationId: string): void {
		this.turns.delete(stationId);
		this.dropArrivalRequest(stationId);
	}

	private requestArrivalLane(stationId: string, readyAt: number): void {
		this.laneRequests.set(stationId, {
			readyAt,
			movement: "arrival",
			priority: true,
		});
	}

	private dropArrivalRequest(stationId: string): void {
		if (this.laneRequests.get(stationId)?.movement === "arrival")
			this.laneRequests.delete(stationId);
	}

	private stepArrivalTurn(stationId: string): void {
		if (!this.ownsArrivalTurn(stationId)) return;
		const rangeKm = this.host.rangeKm(stationId);
		let turn = this.turns.get(stationId);
		if (!turn || rangeKm <= turn.fromKm * (1 - CLOSING_SHARE))
			turn = this.renewTurn(stationId);
		turn.fromKm = Math.max(turn.fromKm, rangeKm);
		if (this.host.gameTime() - turn.closedAtS > TURN_PATIENCE_S)
			this.dropArrivalRequest(stationId);
		else if (!this.laneRequests.has(stationId))
			this.requestArrivalLane(stationId, turn.readyAt);
	}
}
