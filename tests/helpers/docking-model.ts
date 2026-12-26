import { newDockSession } from "../../src/dock-session";
import type { DockSession } from "../../src/dock-session";
import {
	type DockingState,
	GRANT_WINDOW_S,
	apertureFrame,
	grantLive,
} from "../../src/docking";
import { DockingComputer } from "../../src/docking-computer";
import { HULL_SPECS } from "../../src/hull";
import type { LaunchHold } from "../../src/launch-hold";
import { STATION_GEOMETRY } from "../../src/station";
import { stationInterior } from "../../src/station-interior";
import { DIRECTOR_RANGE_KM } from "../../src/docking-director";
import { StationVisit, TURN_PATIENCE_S } from "../../src/station-visit";
import { v3 } from "../../src/vec3";
import { squareCrossing } from "./square-crossing";
import { exploreBreadthFirst } from "./model-check";

const STATION = "station-trade";
const INTERIOR = stationInterior(
	"trade",
	STATION_GEOMETRY.trade.aperturePlaneKm,
);
const HULL = HULL_SPECS.courier.env;
const FRAME = apertureFrame("trade", v3(0, 0, 1), 0, v3(1, 0, 0));
const RANGE_KM = 5;
const ADMITTED = { refusedByLaw: false, closed: false };
const BERTHS = INTERIOR.berths.map((berth) => berth.id);

/** How many of each bounded event one path may take. */
export interface DockingModelBounds {
	readonly requests: number;
	readonly waits: number;
	readonly grantWaits: number;
	readonly launches: number;
	readonly resets: number;
	readonly deaths: number;
	readonly moves: number;
	readonly idles: number;
}

/** The bounds `bun test` runs. */
export const UNIT_PROFILES: Readonly<Record<string, DockingModelBounds>> = {
	"three requests, two launches": {
		requests: 3,
		waits: 1,
		grantWaits: 1,
		launches: 2,
		resets: 1,
		deaths: 1,
		moves: 0,
		idles: 0,
	},
	"a pilot who closes, leaves and idles": {
		requests: 2,
		waits: 1,
		grantWaits: 0,
		launches: 0,
		resets: 0,
		deaths: 0,
		moves: 2,
		idles: 1,
	},
};

/** Wider bounds for a change to the clearance protocol, the computer or the hold. */
export const DEEP_PROFILES: Readonly<Record<string, DockingModelBounds>> = {
	"three requests, two short waits": {
		requests: 3,
		waits: 2,
		grantWaits: 1,
		launches: 2,
		resets: 1,
		deaths: 1,
		moves: 0,
		idles: 0,
	},
	"four requests, two grant windows": {
		requests: 4,
		waits: 1,
		grantWaits: 2,
		launches: 2,
		resets: 1,
		deaths: 1,
		moves: 0,
		idles: 0,
	},
	"a pilot who closes, leaves and idles twice": {
		requests: 2,
		waits: 1,
		grantWaits: 1,
		launches: 1,
		resets: 0,
		deaths: 1,
		moves: 2,
		idles: 2,
	},
};

export type DockingInvariant =
	| "live-grant-kept"
	| "engaged-shows-no-refusal"
	| "refused-launch-keeps-first-ready-at"
	| "docked-berth-kept"
	| "owned-arrival-turn-kept"
	| "closing-pilot-has-priority"
	| "launch-has-priority";

/** One broken promise and the shortest event sequence that breaks it. */
export interface DockingViolation {
	readonly invariant: DockingInvariant;
	readonly detail: string;
	readonly trace: readonly string[];
}

/** How often the explored paths reached each case an invariant guards; a zero
 *  means that check never ran on a case that could break it. */
export interface DockingObserved {
	requestsOnLiveGrant: number;
	requestsOnFullStation: number;
	engagesAfterRefusal: number;
	heldRetries: number;
	holdsCancelled: number;
	requestsInDockAfterLapse: number;
	crossingsTurnedBack: number;
	arrivalTurnsKept: number;
	priorityHeld: number;
	priorityRested: number;
	priorityRenewed: number;
	launchesHeldWithPriority: number;
	turnsEndedWithTheHold: number;
}

/** What a run of the checker saw. */
export interface DockingModelResult {
	readonly observed: DockingObserved;
	readonly states: number;
	readonly transitions: number;
	readonly maxDepth: number;
	readonly violations: readonly DockingViolation[];
}

const LANE_REFUSAL: LaunchHold["refusal"] = "carrier-in-lane";

class Run {
	readonly count: Record<keyof DockingModelBounds, number> = {
		requests: 0,
		waits: 0,
		grantWaits: 0,
		launches: 0,
		resets: 0,
		deaths: 0,
		moves: 0,
		idles: 0,
	};
	readonly found: { invariant: DockingInvariant; detail: string }[] = [];
	readonly observed: DockingObserved = {
		requestsOnLiveGrant: 0,
		requestsOnFullStation: 0,
		engagesAfterRefusal: 0,
		heldRetries: 0,
		holdsCancelled: 0,
		requestsInDockAfterLapse: 0,
		crossingsTurnedBack: 0,
		arrivalTurnsKept: 0,
		priorityHeld: 0,
		priorityRested: 0,
		priorityRenewed: 0,
		launchesHeldWithPriority: 0,
		turnsEndedWithTheHold: 0,
	};
	t = 0;
	rangeKm = RANGE_KM;
	approach: { grantedAt: number; closedAt: number; rested: boolean } | null =
		null;
	traffic = new Set<string>();
	laneBusy = false;
	computer = new DockingComputer();
	visit = this.newVisit();
	launchAskedFrom: number | null = null;
	firstPressAt: number | null = null;

	constructor(readonly bounds: DockingModelBounds) {}

	violate(invariant: DockingInvariant, detail: string) {
		this.found.push({ invariant, detail });
	}

	newVisit() {
		return new StationVisit({
			gameTime: () => this.t,
			flownEnvelope: () => HULL,
			interiorOf: () => INTERIOR,
			frameOf: () => FRAME,
			rangeKm: () => this.rangeKm,
			trafficBerths: () => this.traffic,
			laneRefusal: (_, readyAt, movement) => {
				if (movement === "launch") {
					this.launchAskedFrom = readyAt;
					if (!this.visit.hasPriority(STATION, "launch"))
						this.violate(
							"launch-has-priority",
							`a launch asked for the lane at t=${this.t} without priority`,
						);
				}
				return this.laneBusy ? LANE_REFUSAL : null;
			},
			exitBusy: () => false,
		});
	}

	get phase() {
		return this.visit.dock.phase;
	}

	get state(): DockingState {
		return this.visit.stateOf(STATION);
	}

	occupied(): ReadonlySet<string> {
		return this.visit.occupiedAt(STATION);
	}

	requestClearance() {
		if (grantLive(this.state, this.t)) this.observed.requestsOnLiveGrant += 1;
		if (this.occupied().size === BERTHS.length)
			this.observed.requestsOnFullStation += 1;
		if (this.phase !== "flying" && !grantLive(this.state, this.t))
			this.observed.requestsInDockAfterLapse += 1;
		this.visit.requestClearance(STATION, ADMITTED);
	}

	cancelApproach(how?: Parameters<DockingComputer["disengage"]>[0]) {
		this.computer.disengage(how);
		this.visit.dropArrivalTurns();
	}

	cross() {
		const pose = squareCrossing(FRAME);
		if (!this.visit.cross(STATION, FRAME, pose, ADMITTED).docked) {
			this.observed.crossingsTurnedBack += 1;
			this.closesIn();
		}
		this.computer.disengage();
	}

	closesIn() {
		if (this.approach) this.approach.closedAt = this.t;
	}

	trackApproach() {
		if (this.phase !== "flying" || !grantLive(this.state, this.t))
			this.approach = null;
		else
			this.approach ??= { grantedAt: this.t, closedAt: this.t, rested: false };
	}

	checkPriority() {
		const { approach } = this;
		if (!approach) return;
		const closing = this.t - approach.closedAt <= TURN_PATIENCE_S;
		const priority = this.visit.hasPriority(STATION, "arrival");
		if (priority !== closing)
			this.violate(
				"closing-pilot-has-priority",
				`a pilot cleared at t=${approach.grantedAt} who last closed at t=${approach.closedAt} ${priority ? "holds" : "has no"} priority at t=${this.t}`,
			);
		if (this.visit.arrivalReadyAt(STATION) !== approach.grantedAt)
			this.violate(
				"closing-pilot-has-priority",
				`a pilot cleared at t=${approach.grantedAt} is placed from t=${this.visit.arrivalReadyAt(STATION)}`,
			);
		if (!closing) this.observed.priorityRested += 1;
		else if (approach.rested) this.observed.priorityRenewed += 1;
		else this.observed.priorityHeld += 1;
		approach.rested = !closing;
	}

	endTraversal(session: DockSession) {
		const from = this.visit.dock;
		this.visit.dock = session;
		this.visit.endTraversal(from);
	}

	engage() {
		if (this.computer.refusal !== null) this.observed.engagesAfterRefusal += 1;
		this.computer.engage();
	}

	launch() {
		if (this.phase !== "docked") return;
		if (this.firstPressAt === null) this.firstPressAt = this.t;
		this.launchAskedFrom = null;
		const launch = this.visit.launch();
		if (this.launchAskedFrom !== this.firstPressAt)
			this.violate(
				"refused-launch-keeps-first-ready-at",
				`a launch first pressed at t=${this.firstPressAt} asked Traffic for the lane from t=${this.launchAskedFrom}`,
			);
		if (launch?.kind === "launched") this.firstPressAt = null;
	}

	cancelLaunch() {
		this.visit.cancelLaunch();
		this.firstPressAt = null;
		this.observed.holdsCancelled += 1;
	}

	frame() {
		if (this.visit.retryHeldLaunch()) {
			this.observed.heldRetries += 1;
			this.launch();
		}
		this.visit.stepClearance();
		if (this.phase === "flying") this.visit.stepArrivalTurns();
	}

	ownedTurn(): number | null {
		return this.phase === "flying" && grantLive(this.state, this.t)
			? this.visit.arrivalReadyAt(STATION)
			: null;
	}

	check(before: {
		t: number;
		state: DockingState;
		turn: number | null;
		launchTurn: boolean;
	}) {
		if (grantLive(before.state, before.t)) {
			if (this.state.clearance.kind === "queued")
				this.violate(
					"live-grant-kept",
					`a live grant on berth ${before.state.berthId} came back queued at position ${this.state.clearance.position}`,
				);
			else if (
				this.state.clearance.kind === "granted" &&
				this.state.berthId !== before.state.berthId
			)
				this.violate(
					"live-grant-kept",
					`a live grant moved from berth ${before.state.berthId} to ${this.state.berthId}`,
				);
		}
		if (
			before.turn !== null &&
			this.phase === "flying" &&
			this.state.berthId !== null &&
			grantLive(this.state, this.t)
		) {
			this.observed.arrivalTurnsKept += 1;
			if (this.ownedTurn() !== before.turn)
				this.violate(
					"owned-arrival-turn-kept",
					`an arrival turn held from t=${before.turn} is now held from t=${this.ownedTurn()}`,
				);
		}
		this.trackApproach();
		this.checkPriority();
		const { berthId } = this.visit.dock;
		if (this.phase !== "flying" && this.state.berthId !== berthId)
			this.violate(
				"docked-berth-kept",
				`a ship ${this.phase} in berth ${berthId} holds a reservation for ${this.state.berthId}`,
			);
		const { computerEngaged, computerRefusal } = this.computer.snapshot();
		if (computerEngaged && computerRefusal !== null)
			this.violate(
				"engaged-shows-no-refusal",
				`the computer is engaged and still shows the refusal "${computerRefusal}"`,
			);
		const { launchHold } = this.visit;
		const launchTurn = this.visit.hasPriority(STATION, "launch");
		if (launchTurn !== (launchHold !== null))
			this.violate(
				"launch-has-priority",
				launchTurn
					? `a launch turn is open at t=${this.t} with no launch held, ${this.phase}`
					: `a held launch has no priority at t=${this.t}`,
			);
		if (launchTurn) this.observed.launchesHeldWithPriority += 1;
		else if (before.launchTurn) this.observed.turnsEndedWithTheHold += 1;
		if (launchHold) {
			const request = this.visit.laneRequests.get(launchHold.stationId);
			if (request?.movement !== "launch")
				this.violate(
					"refused-launch-keeps-first-ready-at",
					"a held launch has no launch request at its station",
				);
		}
	}

	fingerprint(): string {
		return JSON.stringify([
			this.count,
			this.t,
			this.phase,
			this.visit.dock.berthId,
			this.state,
			[...this.traffic].sort(),
			this.laneBusy,
			this.computer.snapshot(),
			this.computer.phase,
			[...this.visit.laneRequests],
			this.rangeKm,
			this.approach,
			this.visit.launchHold,
			this.firstPressAt,
		]);
	}
}

type Event = {
	readonly name: string;
	readonly enabled: (run: Run) => boolean;
	readonly apply: (run: Run) => void;
};

const flying = (run: Run) => run.phase === "flying";

/** Every event the checker interleaves, named as a trace prints them. Each
 *  mirrors one `Game` path in `src/main.ts`; the skill's events table names it. */
export const EVENTS: readonly Event[] = [
	{
		name: "request",
		enabled: (run) => run.count.requests < run.bounds.requests,
		apply: (run) => {
			run.count.requests += 1;
			run.requestClearance();
		},
	},
	{
		name: "traffic-fills",
		enabled: (run) => BERTHS.some((id) => !run.occupied().has(id)),
		apply: (run) => {
			run.traffic = new Set(
				BERTHS.filter(
					(id) => id !== run.state.berthId && id !== run.visit.dock.berthId,
				),
			);
		},
	},
	{
		name: "traffic-frees",
		enabled: (run) => run.traffic.size > 0,
		apply: (run) => {
			const freed = [...run.traffic].sort()[0];
			run.traffic = new Set([...run.traffic].filter((id) => id !== freed));
		},
	},
	{
		name: "wait",
		enabled: (run) => run.count.waits < run.bounds.waits,
		apply: (run) => {
			run.count.waits += 1;
			run.t += 1;
		},
	},
	{
		name: "wait-out-grant",
		enabled: (run) => run.count.grantWaits < run.bounds.grantWaits,
		apply: (run) => {
			run.count.grantWaits += 1;
			run.t += GRANT_WINDOW_S;
		},
	},
	{
		name: "close-in",
		enabled: (run) => flying(run) && run.count.moves < run.bounds.moves,
		apply: (run) => {
			run.count.moves += 1;
			run.rangeKm /= 2;
			run.closesIn();
		},
	},
	{
		name: "leave-director-range",
		enabled: (run) =>
			flying(run) &&
			run.count.moves < run.bounds.moves &&
			run.rangeKm < DIRECTOR_RANGE_KM,
		apply: (run) => {
			run.count.moves += 1;
			run.rangeKm = 2 * DIRECTOR_RANGE_KM;
		},
	},
	{
		name: "idle",
		enabled: (run) => flying(run) && run.count.idles < run.bounds.idles,
		apply: (run) => {
			run.count.idles += 1;
			run.t += TURN_PATIENCE_S + 1;
		},
	},
	{
		name: "engage-toggle",
		enabled: (run) => flying(run) && !run.computer.engaged,
		apply: (run) => run.engage(),
	},
	{
		name: "disengage-toggle",
		enabled: (run) => run.computer.engaged,
		apply: (run) => run.cancelApproach({ idle: true }),
	},
	{
		name: "engage-dock-by-protocol",
		enabled: (run) => flying(run) && run.count.requests < run.bounds.requests,
		apply: (run) => {
			run.count.requests += 1;
			run.requestClearance();
			if (run.state.clearance.kind !== "granted") {
				run.visit.withdrawGrant(STATION);
				run.cancelApproach();
				return;
			}
			run.engage();
		},
	},
	{
		name: "engage-opening-order",
		enabled: (run) => flying(run),
		apply: (run) => run.engage(),
	},
	{
		name: "computer-refuses",
		enabled: (run) => flying(run) && run.computer.engaged,
		apply: (run) =>
			run.cancelApproach({
				refused: grantLive(run.state, run.t) ? "out-of-range" : "no-clearance",
			}),
	},
	{
		name: "control-input",
		enabled: (run) => run.computer.engaged,
		apply: (run) => run.cancelApproach(),
	},
	{
		name: "dock",
		enabled: (run) =>
			flying(run) && grantLive(run.state, run.t) && run.state.berthId !== null,
		apply: (run) => run.cross(),
	},
	{
		name: "arrive",
		enabled: (run) => run.phase === "arriving",
		apply: (run) =>
			run.endTraversal({ ...run.visit.dock, phase: "docked", law: null }),
	},
	{
		name: "lane-busy",
		enabled: (run) => !run.laneBusy,
		apply: (run) => {
			run.laneBusy = true;
		},
	},
	{
		name: "lane-frees",
		enabled: (run) => run.laneBusy,
		apply: (run) => {
			run.laneBusy = false;
		},
	},
	{
		name: "launch",
		enabled: (run) =>
			run.phase === "docked" && run.count.launches < run.bounds.launches,
		apply: (run) => {
			run.count.launches += 1;
			run.launch();
		},
	},
	{
		name: "cancel-launch",
		enabled: (run) => run.visit.launchHold !== null,
		apply: (run) => run.cancelLaunch(),
	},
	{
		name: "launch-out",
		enabled: (run) => run.phase === "launching",
		apply: (run) => run.endTraversal(newDockSession()),
	},
	{
		name: "reset",
		enabled: (run) => run.count.resets < run.bounds.resets,
		apply: (run) => {
			run.count.resets += 1;
			run.computer.disengage();
		},
	},
	{
		name: "death",
		enabled: (run) =>
			run.phase !== "docked" && run.count.deaths < run.bounds.deaths,
		apply: (run) => {
			run.count.deaths += 1;
			run.visit = run.newVisit();
			run.approach = null;
			run.computer = new DockingComputer();
			run.firstPressAt = null;
		},
	},
];

const step = (run: Run, event: Event) => {
	const before = {
		t: run.t,
		state: run.state,
		turn: run.ownedTurn(),
		launchTurn: run.visit.hasPriority(STATION, "launch"),
	};
	event.apply(run);
	run.frame();
	run.check(before);
};

const enabledIn = (run: Run) =>
	EVENTS.filter((e) => e.enabled(run)).map((e) => e.name);

const replay = (bounds: DockingModelBounds, trace: readonly string[]) => {
	const run = new Run(bounds);
	for (const name of trace)
		step(run, EVENTS.find((e) => e.name === name) as Event);
	return run;
};

/**
 * Breadth-first over every interleaving of EVENTS within the bounds, driving
 * the shipped `StationVisit` and `DockingComputer`.
 */
export async function checkDockingModel(
	bounds: DockingModelBounds,
): Promise<DockingModelResult> {
	return exploreBreadthFirst({
		replay: (path) => replay(bounds, path),
		enabled: enabledIn,
		fingerprint: (run) => run.fingerprint(),
		found: (run) => run.found,
		observed: (run) => run.observed,
	});
}

/** A violation as its sentence and numbered steps. */
export function describeDockingViolation(v: DockingViolation): string {
	return [
		`${v.invariant}: ${v.detail}`,
		...v.trace.map((name, i) => `  ${i + 1}. ${name}`),
	].join("\n");
}
