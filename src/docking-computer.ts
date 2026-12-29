/**
 * The docking computer's session (#596): whether it is flying, why it last let
 * go, and the corridor phase its next step is fed.
 *
 * `docking.ts` holds the law — `dockingComputerStep` decides what the computer
 * does on one step. This holds the four values that step reads and writes
 * between frames, and it holds them behind one engage and one disengage.
 * They were four fields on `Game`, and three of the four sites that engaged the
 * computer set the flag and left the last refusal standing, so the snapshot
 * reported a refusal beside `computerEngaged: true`. None of the four has a
 * setter here, so tsc refuses a write that skips the pair.
 *
 * Clearing the pilot's arrival-lane requests is not in here. It is `Game`'s
 * lane state, and two disengages do not clear them: the dock or bounce that
 * ends a flight, and the flight-session teardown. `Game.cancelComputerApproach`
 * pairs the two for every other site.
 *
 * `flyComputer` is the computer flown one step (#648): the controller, the
 * attitude follower and the throttle, for `Game` and the docking harness
 * alike, so the figures `docking.md` quotes come from the computer the game
 * runs.
 */
import {
	ApproachRoute,
	type Rehearsal,
	type StationObstacles,
} from "./approach-route";
import type { AttitudeFollower } from "./attitude-hold";
import {
	type Primitive,
	type SolidMotion,
	reachKm,
	shipPose,
	sweepShip,
} from "./collision";
import {
	type ApertureFrame,
	type ComputerCommand,
	type ComputerPhase,
	type DockingState,
	type EntryPose,
	type Leg,
	apertureCrossing,
	dockingComputerStep,
	frameAtPhase,
} from "./docking";
import {
	ASSIST_CAP_KMS,
	type Angular,
	type FlightPerformance,
	speedDemand,
	stepHull,
} from "./sim";
import { type StationEnd, proxyPoses, stationMotions } from "./station-proxy";
import { type Vec3, length, rotateAbout, scale, sub, v3 } from "./vec3";

export type ComputerRefusal = ComputerCommand["refused"];

/** How `disengage` stops the computer: see its docblock. */
export type DisengageHow = { refused?: ComputerRefusal; idle?: boolean };

export class DockingComputer {
	#engaged = false;
	#refusal: ComputerRefusal = null;
	#phase: ComputerPhase = "idle";
	#stationId: string | null = null;
	/** The phase this step started from, kept by `beginStep`. */
	#taken: ComputerPhase = "idle";
	readonly route = new ApproachRoute();

	/** Whether it is flying. Any control input cancels it (§7). */
	get engaged(): boolean {
		return this.#engaged;
	}

	/**
	 * Why the computer last stopped flying, or `null`.
	 *
	 * Held rather than dropped because a disengagement the player cannot see is
	 * the same defect §8 records about invisible tolerances.
	 */
	get refusal(): ComputerRefusal {
		return this.#refusal;
	}

	/**
	 * The phase the last step returned, fed back into the next one (#315).
	 * `"idle"` whenever it did not fly on the last step, so a run-in always
	 * starts on the tight side of the corridor hysteresis.
	 */
	get phase(): ComputerPhase {
		return this.#phase;
	}

	/** Start flying. A refusal from an earlier approach no longer applies. */
	engage(): void {
		this.#engaged = true;
		this.#refusal = null;
		this.#phase = "idle";
		this.route.reset();
	}

	/**
	 * Stop flying. `refused` records why, when the computer let go on its own;
	 * a dock, a bounce, control input or a reset names nothing and keeps the
	 * last reason. `idle` forgets the recorded phase at once, which only the
	 * pilot's toggle asks for — every other site leaves it for the next step.
	 */
	disengage(how: DisengageHow = {}): void {
		this.#engaged = false;
		if (how.refused !== undefined) this.#refusal = how.refused;
		if (how.idle) this.#phase = "idle";
	}

	/** What `dockingSnapshot` reports, under the names the probes read. */
	snapshot(): { computerEngaged: boolean; computerRefusal: ComputerRefusal } {
		return { computerEngaged: this.#engaged, computerRefusal: this.#refusal };
	}

	/**
	 * Called at the top of every step, before anything can return: it keeps
	 * the phase the last step recorded for `phaseAt` and leaves idle in its
	 * place, so every early exit leaves the corridor.
	 */
	beginStep(): void {
		this.#taken = this.#phase;
		this.#phase = "idle";
	}

	/**
	 * The phase `beginStep` kept, if the computer is still at the station that
	 * phase was flown at, else idle. A phase belongs to one station's corridor;
	 * carried to another it would start that run-in on the wide side of the
	 * hysteresis.
	 */
	phaseAt(stationId: string): ComputerPhase {
		if (stationId === this.#stationId) return this.#taken;
		this.#stationId = stationId;
		return "idle";
	}

	/** The phase this step's command returned. */
	recordPhase(phase: ComputerPhase): void {
		this.#phase = phase;
	}
}

/** What `flyComputer` is handed: one station's approach, and the pilot's
 *  follower and hull. */
export interface ComputerFlightInput {
	frame: ApertureFrame;
	/** The ship against the station, and its attitude: what the follower turns
	 *  from. */
	pose: EntryPose;
	state: DockingState;
	gameTime: number;
	/** `DockingComputer.phaseAt`'s, or `"idle"` on the first step (#315). */
	previousPhase: ComputerPhase;
	/** The follower's memory is the caller's: `Game` resets it on every frame
	 *  the computer does not fly. */
	follower: AttitudeFollower;
	perf: FlightPerformance;
	dt: number;
	/**
	 * Whether the caller's lane holds this run-in at the corridor entrance.
	 * Asked once, and only on a run-in under a live grant: `Game` registers
	 * its arrival request with Traffic then, and the route spec gives the lane
	 * to Traffic alone, so this step owns no queue and no allocator.
	 */
	runInHeld: () => boolean;
	route: ApproachRoute;
	obstacles: StationObstacles;
	hull: readonly Primitive[];
	rates: Angular;
}

/** One step of the computer, flown: refused with its reason, or a stick for
 *  the Hull step and a throttle for the assist. */
export type ComputerFlight =
	| { engaged: false; refused: ComputerRefusal; phase: ComputerPhase }
	| { engaged: true; phase: ComputerPhase; stick: Angular; throttle: number };

const REHEARSAL_LIMIT_S = 15;
const REHEARSAL_SWEEP_S = 0.05;

const roomy = (p: Primitive, roomKm: number): Primitive => {
	if (p.kind !== "box") return { ...p, radiusKm: p.radiusKm + roomKm };
	const across = Math.hypot(p.half[0], p.half[1]) + roomKm;
	return { ...p, half: [across, across, p.half[2] + roomKm] };
};

function solidsAhead({ frame, gameTime, obstacles }: ComputerFlightInput) {
	const omega = (2 * Math.PI * obstacles.spinRpm) / 60;
	const rate = length(obstacles.swing);
	const swung = (v: Vec3, t: number) =>
		rate > 0 ? rotateAbout(v, scale(obstacles.swing, 1 / rate), rate * t) : v;
	const at = (t: number): StationEnd => ({
		gameTime: gameTime + t,
		frame: {
			...frameAtPhase(frame, frame.phaseRad + omega * t),
			axis: swung(frame.axis, t),
			reference: swung(frame.reference, t),
		},
		origin: v3(),
		vel: v3(),
	});
	return {
		frameAt: (t: number) => at(t).frame,
		between(t0: number, t1: number): SolidMotion[] {
			const from = at(t0);
			const to = at(t1);
			return [
				...stationMotions(obstacles.proxy, from, to),
				{
					primitives: obstacles.staged,
					start: proxyPoses(from.frame, from.origin).static,
					end: proxyPoses(to.frame, to.origin).static,
					velStart: from.vel,
					velEnd: to.vel,
				},
			];
		},
	};
}

function rehearseLeg(
	input: ComputerFlightInput,
	state: DockingState,
	leg: (frame: ApertureFrame, rel: Vec3, nose: Vec3) => Leg,
	done: (rel: Vec3) => boolean,
	roomsKm: readonly number[],
): Rehearsal {
	const { perf, obstacles, dt } = input;
	const ahead = solidsAhead(input);
	const sweepS = roomsKm[0] > 0 ? REHEARSAL_SWEEP_S : dt;
	const hulls = roomsKm.map((roomKm) => ({
		roomKm,
		primitives:
			roomKm > 0 ? input.hull.map((p) => roomy(p, roomKm)) : input.hull,
	}));
	let room = 0;
	const follower = input.follower.copy();
	const ship = { pos: { ...input.pose.rel }, vel: { ...input.pose.vRel } };
	let { nose, up } = input.pose;
	let { rates } = input;
	let seconds = 0;
	const pose = (): EntryPose => ({
		rel: { ...ship.pos },
		vRel: { ...ship.vel },
		nose,
		up,
	});
	const met = (before: EntryPose, since: number): boolean => {
		const after = pose();
		const { coreRadiusKm } = obstacles;
		if (apertureCrossing(ahead.frameAt(seconds), before, after, coreRadiusKm))
			return true;
		const solids = ahead.between(since, seconds);
		const sweep = (primitives: readonly Primitive[], roomKm: number) => {
			const swept = sweepShip(
				{
					primitives,
					start: shipPose(before.rel, before.nose, before.up),
					end: shipPose(after.rel, after.nose, after.up),
					velStart: before.vRel,
					velEnd: after.vRel,
				},
				solids,
				seconds - since,
			);
			const shifted = length(sub(swept.pos, after.rel)) > 0;
			const touched = swept.impacts.length > 0 || (roomKm > 0 && shifted);
			return { ...swept, touched };
		};
		for (; room < hulls.length; room++) {
			const { roomKm, primitives } = hulls[room];
			const swept = sweep(primitives, roomKm);
			if (swept.touched) continue;
			if (
				roomKm > 0 &&
				swept.ghosts.length > 0 &&
				sweep(input.hull, roomKm).touched
			)
				continue;
			ship.pos = swept.pos;
			ship.vel = swept.vel;
			return false;
		}
		return true;
	};
	let before = pose();
	let since = 0;
	while (seconds < REHEARSAL_LIMIT_S) {
		const frame = ahead.frameAt(seconds);
		const command = dockingComputerStep({
			frame,
			pose: pose(),
			state,
			gameTime: input.gameTime,
			maxSpeedKms: ASSIST_CAP_KMS,
			previousPhase: "line-up",
			lineUpLeg: () => leg(frame, ship.pos, nose),
		});
		const out = command.phase === "run-in" || done(ship.pos);
		if (out || seconds - since >= sweepS - dt / 2) {
			if (seconds > since && met(before, since))
				return { roomKm: null, seconds };
			if (out) return { roomKm: hulls[room].roomKm, seconds };
			before = pose();
			since = seconds;
		}
		({ nose, up, rates } = stepHull(
			ship,
			{ nose, up, rates },
			{
				stick: follower.stick(
					{ nose, up },
					{ nose: command.nose, up: command.up },
					perf,
					dt,
				),
				turnAssist: true,
				translation: {
					demand: speedDemand(Math.min(1, command.speedKms / ASSIST_CAP_KMS)),
					assist: true,
				},
			},
			dt,
			perf,
		));
		seconds += dt;
	}
	return { roomKm: null, seconds };
}

/**
 * The docking computer flown one step (#648, `docking.md` §7, §13.2).
 *
 * - **A queued clearance lines up and waits.** It is permission to line up,
 *   not to enter, so the controller is fed a live grant to track the rotating
 *   corridor and the run-in speed is held at zero until a berth is named.
 * - **The run-in otherwise asks the caller's lane** (`runInHeld`).
 * - **Through the hull's vents** (#619, `flight-model.md` §3.6): the follower
 *   asks for a stick toward the commanded attitude, on the assist's rate law
 *   whatever the pilot's toggle says, and the Hull step turns the hull by it.
 * - **The line-up goes round the station** (node #1753): `route`, whose memory
 *   is the caller's as the follower's is, names the point it aims at, and lets
 *   the computer go when no way is clear.
 * - **What `route` rehearses is flown here too:** by the same law, follower and
 *   Hull step, at the caller's own `dt`, with the hull's solid and its rates,
 *   against the solids as they will stand. `sweepShip`'s rules hold, so what
 *   the ship already overlaps does not stop it from leaving. It keeps the most
 *   room it can, at any roll of the hull. A touch that only holds or shifts the
 *   hull uses that room up; the bare hull flies on as the sweep leaves it.
 *   Dropping through the aperture plane from beside the corridor is a failed
 *   entry, and fails the rehearsal. With no room to give, every step is swept,
 *   so that the rehearsal meets just what the flight would.
 * - The throttle is the commanded speed over the assist's cap.
 */
export function flyComputer(input: ComputerFlightInput): ComputerFlight {
	const awaitingBerth = input.state.clearance.kind === "queued";
	const state: DockingState = awaitingBerth
		? {
				...input.state,
				clearance: { kind: "granted", expiresAtS: Number.POSITIVE_INFINITY },
			}
		: input.state;
	const command = dockingComputerStep({
		frame: input.frame,
		pose: input.pose,
		state,
		gameTime: input.gameTime,
		maxSpeedKms: ASSIST_CAP_KMS,
		previousPhase: input.previousPhase,
		lineUpLeg: () =>
			input.route.leg({
				frame: input.frame,
				rel: input.pose.rel,
				nose: input.pose.nose,
				up: input.pose.up,
				gameTime: input.gameTime,
				dt: input.dt,
				obstacles: input.obstacles,
				hullReachKm: reachKm(input.hull),
				rehearse: (leg, done, roomsKm) =>
					rehearseLeg(input, state, leg, done, roomsKm),
			}),
	});
	if (!command.engaged)
		return { engaged: false, refused: command.refused, phase: command.phase };
	const stick = input.follower.stick(
		{ nose: input.pose.nose, up: input.pose.up },
		{ nose: command.nose, up: command.up },
		input.perf,
		input.dt,
	);
	const held =
		command.phase === "run-in" && (awaitingBerth || input.runInHeld());
	const speedKms = held ? 0 : command.speedKms;
	return {
		engaged: true,
		phase: command.phase,
		stick,
		throttle: Math.min(1, speedKms / ASSIST_CAP_KMS),
	};
}
