import { DockingComputer } from "../../src/docking-computer";
import {
	type DockingState,
	GRANT_WINDOW_S,
	grantLive,
	newDockingState,
	releaseBerth,
	requestClearance,
	tickDocking,
} from "../../src/docking";
import { HULL_SPECS } from "../../src/hull";
import * as launchHold from "../../src/launch-hold";
import type { LaunchHold, PlayerLaneRequest } from "../../src/launch-hold";
import { STATION_GEOMETRY } from "../../src/station";
import { stationInterior } from "../../src/station-interior";
import { exploreBreadthFirst } from "./model-check";

type Phase = "flying" | "arriving" | "docked" | "launching";

const STATION = "station-trade";
const INTERIOR = stationInterior(
	"trade",
	STATION_GEOMETRY.trade.aperturePlaneKm,
);
const HULL = HULL_SPECS.courier.env;
const RANGE_KM = 500;
const BERTHS = INTERIOR.berths.map((berth) => berth.id);

/** How many of each bounded event one path may take. */
export interface DockingModelBounds {
	readonly requests: number;
	readonly waits: number;
	readonly grantWaits: number;
	readonly launches: number;
	readonly resets: number;
	readonly deaths: number;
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
	},
	"four requests, two grant windows": {
		requests: 4,
		waits: 1,
		grantWaits: 2,
		launches: 2,
		resets: 1,
		deaths: 1,
	},
};

export type DockingInvariant =
	| "live-grant-kept"
	| "engaged-shows-no-refusal"
	| "refused-launch-keeps-first-ready-at"
	| "docked-berth-kept";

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
	};
	readonly found: { invariant: DockingInvariant; detail: string }[] = [];
	readonly observed: DockingObserved = {
		requestsOnLiveGrant: 0,
		requestsOnFullStation: 0,
		engagesAfterRefusal: 0,
		heldRetries: 0,
		holdsCancelled: 0,
		requestsInDockAfterLapse: 0,
	};
	t = 0;
	phase: Phase = "flying";
	dockBerth: string | null = null;
	state: DockingState = newDockingState();
	traffic = new Set<string>();
	laneBusy = false;
	computer = new DockingComputer();
	readonly requests = new Map<string, PlayerLaneRequest>();
	hold: LaunchHold | null = null;
	firstPressAt: number | null = null;

	constructor(readonly bounds: DockingModelBounds) {}

	violate(invariant: DockingInvariant, detail: string) {
		this.found.push({ invariant, detail });
	}

	occupied(): ReadonlySet<string> {
		const own = this.state.berthId;
		if (!own || this.traffic.has(own)) return this.traffic;
		return new Set([...this.traffic, own]);
	}

	requestClearance() {
		if (grantLive(this.state, this.t)) this.observed.requestsOnLiveGrant += 1;
		if (this.occupied().size === BERTHS.length)
			this.observed.requestsOnFullStation += 1;
		if (this.phase !== "flying" && !grantLive(this.state, this.t))
			this.observed.requestsInDockAfterLapse += 1;
		this.state = requestClearance(this.state, {
			gameTime: this.t,
			rangeKm: RANGE_KM,
			interior: INTERIOR,
			hull: HULL,
			occupied: this.occupied(),
			scanFails: false,
			refusedByLaw: false,
			closed: false,
			sessionHere: this.phase !== "flying",
		});
	}

	engage() {
		if (this.computer.refusal !== null) this.observed.engagesAfterRefusal += 1;
		this.computer.engage();
	}

	launch(): boolean {
		if (this.phase !== "docked") return false;
		if (this.firstPressAt === null) this.firstPressAt = this.t;
		let asked: number | null = null;
		const press = launchHold.pressLaunch(
			this.requests,
			STATION,
			this.t,
			(readyAt) => {
				asked = readyAt;
				return this.laneBusy ? LANE_REFUSAL : null;
			},
		);
		if (asked !== this.firstPressAt)
			this.violate(
				"refused-launch-keeps-first-ready-at",
				`a launch first pressed at t=${this.firstPressAt} asked Traffic for the lane from t=${asked}`,
			);
		if (press.kind === "held") {
			this.hold = press.hold;
			return false;
		}
		this.hold = null;
		this.firstPressAt = null;
		this.phase = "launching";
		return true;
	}

	cancelLaunch() {
		const hold = this.hold;
		if (!hold) return;
		this.hold = null;
		this.firstPressAt = null;
		this.observed.holdsCancelled += 1;
		launchHold.cancelHeldLaunch(this.requests, hold);
	}

	frame() {
		const hold = this.hold;
		if (hold) {
			const dock = {
				phase: this.phase,
				stationId: this.phase === "flying" ? null : STATION,
			};
			if (launchHold.heldLaunchStep(hold, dock) === "cancel")
				this.cancelLaunch();
			else {
				this.observed.heldRetries += 1;
				this.launch();
			}
		}
		this.state = tickDocking(this.state, this.t, {
			interior: INTERIOR,
			hull: HULL,
			occupied: this.occupied(),
			sessionHere: this.phase !== "flying",
		});
	}

	check(before: { t: number; state: DockingState }) {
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
		if (this.phase !== "flying" && this.state.berthId !== this.dockBerth)
			this.violate(
				"docked-berth-kept",
				`a ship ${this.phase} in berth ${this.dockBerth} holds a reservation for ${this.state.berthId}`,
			);
		const { computerEngaged, computerRefusal } = this.computer.snapshot();
		if (computerEngaged && computerRefusal !== null)
			this.violate(
				"engaged-shows-no-refusal",
				`the computer is engaged and still shows the refusal "${computerRefusal}"`,
			);
		if (this.hold) {
			const request = this.requests.get(this.hold.stationId);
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
			this.dockBerth,
			this.state,
			[...this.traffic].sort(),
			this.laneBusy,
			this.computer.snapshot(),
			this.computer.phase,
			[...this.requests],
			this.hold,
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
				BERTHS.filter((id) => id !== run.state.berthId && id !== run.dockBerth),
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
		name: "engage-toggle",
		enabled: (run) => flying(run) && !run.computer.engaged,
		apply: (run) => run.engage(),
	},
	{
		name: "disengage-toggle",
		enabled: (run) => run.computer.engaged,
		apply: (run) => run.computer.disengage({ idle: true }),
	},
	{
		name: "engage-dock-by-protocol",
		enabled: (run) => flying(run) && run.count.requests < run.bounds.requests,
		apply: (run) => {
			run.count.requests += 1;
			run.requestClearance();
			if (run.state.clearance.kind !== "granted") {
				run.computer.disengage();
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
			run.computer.disengage({
				refused: grantLive(run.state, run.t) ? "out-of-range" : "no-clearance",
			}),
	},
	{
		name: "control-input",
		enabled: (run) => run.computer.engaged,
		apply: (run) => run.computer.disengage(),
	},
	{
		name: "dock",
		enabled: (run) =>
			flying(run) && grantLive(run.state, run.t) && run.state.berthId !== null,
		apply: (run) => {
			run.phase = "arriving";
			run.dockBerth = run.state.berthId;
			run.computer.disengage();
		},
	},
	{
		name: "arrive",
		enabled: (run) => run.phase === "arriving",
		apply: (run) => {
			run.phase = "docked";
		},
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
		enabled: (run) => run.hold !== null,
		apply: (run) => run.cancelLaunch(),
	},
	{
		name: "launch-out",
		enabled: (run) => run.phase === "launching",
		apply: (run) => {
			run.phase = "flying";
			run.dockBerth = null;
			run.state = releaseBerth(run.state);
		},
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
			run.phase = "flying";
			run.dockBerth = null;
			run.state = newDockingState();
			run.computer = new DockingComputer();
			run.requests.clear();
			run.hold = null;
			run.firstPressAt = null;
		},
	},
];

const step = (run: Run, event: Event) => {
	const before = { t: run.t, state: run.state };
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
 * the real `requestClearance`, `tickDocking`, `DockingComputer` and the
 * launch hold of `src/launch-hold.ts`, wired as `Game` wires them.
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
