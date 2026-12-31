import type { Rehearsal, StationObstacles } from "./approach-route";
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
import { type NearSolids, nearSolids, toSweep } from "./near-solids";
import { type StationEnd, stagedMotion, stationMotions } from "./station-proxy";
import { type Vec3, length, normalizeOr, rotateAbout, sub, v3 } from "./vec3";

/** Where a rehearsed flight starts, and what flies it. */
export interface RehearsedFlight {
	frame: ApertureFrame;
	pose: EntryPose;
	rates: Angular;
	state: DockingState;
	previousPhase: ComputerPhase;
	gameTime: number;
	dt: number;
	follower: AttitudeFollower;
	perf: FlightPerformance;
	hull: readonly Primitive[];
	obstacles: StationObstacles;
}

/** The computer's command as a stick and a throttle: the one turning of it into
 *  controls, for the flight and for its rehearsal alike (#648). */
export function steer(
	{ nose, up, speedKms }: ComputerCommand,
	{
		pose,
		follower,
		perf,
		dt,
	}: Pick<RehearsedFlight, "pose" | "follower" | "perf" | "dt">,
): { stick: Angular; throttle: number } {
	return {
		stick: follower.stick(
			{ nose: pose.nose, up: pose.up },
			{ nose, up },
			perf,
			dt,
		),
		throttle: Math.min(1, speedKms / ASSIST_CAP_KMS),
	};
}

const REHEARSAL_LIMIT_S = 15;
const REHEARSAL_SWEEP_S = 0.05;

const roomy = (p: Primitive, roomKm: number): Primitive => {
	// Stryker disable next-line ConditionalExpression: `sweepShip` takes a hull of boxes only
	if (p.kind !== "box") return p;
	const across = Math.hypot(p.half[0], p.half[1]) + roomKm;
	return { ...p, half: [across, across, p.half[2] + roomKm] };
};

function solidsAhead({ frame, gameTime, obstacles }: RehearsedFlight) {
	const omega = (2 * Math.PI * obstacles.spinRpm) / 60;
	const rate = length(obstacles.swing);
	const about = normalizeOr(obstacles.swing, frame.axis);
	const swung = (v: Vec3, t: number) => rotateAbout(v, about, rate * t);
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
				stagedMotion(obstacles.staged, from, to),
			];
		},
	};
}

function solidsNear(
	{ obstacles }: RehearsedFlight,
	between: (t0: number, t1: number) => SolidMotion[],
) {
	const wheels = obstacles.proxy.wheels ?? [];
	const turnRate =
		(2 * Math.PI * Math.abs(obstacles.spinRpm)) / 60 +
		length(obstacles.swing) +
		Math.max(0, ...wheels.map(({ rate }) => Math.abs(rate)));
	const hubKm = Math.max(0, ...wheels.map(({ x, z }) => Math.hypot(x, z)));
	return nearSolids(between, turnRate, hubKm);
}

interface RoomyHull {
	roomKm: number;
	reachKm: number;
	primitives: readonly Primitive[];
}

function roomKept(
	hulls: readonly RoomyHull[],
	bare: readonly Primitive[],
	{ before, after }: { before: EntryPose; after: EntryPose },
	near: NearSolids,
	dt: number,
): { hull: RoomyHull; pos: Vec3; vel: Vec3 } | null {
	const sweep = (primitives: readonly Primitive[], roomKm: number) => {
		const ship: SolidMotion = {
			primitives,
			start: shipPose(before.rel, before.nose, before.up),
			end: shipPose(after.rel, after.nose, after.up),
			velStart: before.vRel,
			velEnd: after.vRel,
		};
		const { solids, inside } = toSweep(ship, near);
		const { pos, vel, impacts, ghosts } = sweepShip(ship, solids, dt);
		const held = length(sub(pos, after.rel)) > 0;
		const touched = impacts.length > 0 || (roomKm > 0 && held);
		return { pos, vel, touched, inside: inside || ghosts.length > 0 };
	};
	if (near.solids.length === 0)
		return { hull: hulls[0], pos: after.rel, vel: after.vRel };
	for (const hull of hulls) {
		const { touched, inside, pos, vel } = sweep(hull.primitives, hull.roomKm);
		if (touched) continue;
		// Stryker disable next-line ConditionalExpression,EqualityOperator: outside every solid the bare hull meets nothing the larger one did not, so the second sweep only costs
		if (inside && sweep(bare, hull.roomKm).touched) continue;
		return { hull, pos, vel };
	}
	return null;
}

/**
 * A leg flown ahead of time against a station's solids as they will stand
 * (node #1753): by the computer's own law, follower and Hull step, at the
 * caller's own `dt`, until `done` or the run-in.
 *
 * `sweepShip`'s rules hold, so what the ship already overlaps does not stop it
 * from leaving. The flight keeps the most room of `roomsKm` it can, at any roll
 * of the hull. A touch that only holds the hull back uses that room up; the bare
 * hull flies on as the sweep leaves it. Dropping through the aperture plane
 * from beside the corridor is a failed entry, and fails the rehearsal. With no
 * room to give, every step is swept, so that the rehearsal meets just what the
 * flight would.
 */
export function rehearseLeg(
	input: RehearsedFlight,
	leg: (frame: ApertureFrame, rel: Vec3, nose: Vec3) => Leg,
	done: (rel: Vec3, vRel: Vec3, frame: ApertureFrame) => boolean,
	roomsKm: readonly number[],
): Rehearsal {
	const { perf, obstacles, dt, state } = input;
	const ahead = solidsAhead(input);
	// Stryker disable next-line ConditionalExpression: sweeping every step meets the same solids and only costs more
	const sweepS = roomsKm[0] === 0 ? dt : REHEARSAL_SWEEP_S;
	const nearAt = solidsNear(input, ahead.between);
	const hulls: RoomyHull[] = roomsKm.map((roomKm) => {
		const primitives =
			roomKm > 0 ? input.hull.map((p) => roomy(p, roomKm)) : input.hull;
		return { roomKm, primitives, reachKm: reachKm(primitives) };
	});
	let room = 0;
	const follower = input.follower.copy();
	const ship = { pos: { ...input.pose.rel }, vel: { ...input.pose.vRel } };
	let { nose, up } = input.pose;
	let { rates, previousPhase } = input;
	let seconds = 0;
	const pose = (): EntryPose => ({
		rel: { ...ship.pos },
		vRel: { ...ship.vel },
		nose,
		up,
	});
	const cleared = (before: EntryPose, since: number): boolean => {
		const after = pose();
		const { coreRadiusKm } = obstacles;
		if (apertureCrossing(ahead.frameAt(seconds), before, after, coreRadiusKm))
			return false;
		const kept = roomKept(
			hulls.slice(room),
			input.hull,
			{ before, after },
			nearAt([before.rel, after.rel], [since, seconds], hulls[room].reachKm),
			seconds - since,
		);
		if (!kept) return false;
		room = hulls.indexOf(kept.hull);
		ship.pos = kept.pos;
		ship.vel = kept.vel;
		return true;
	};
	let before = pose();
	let since = 0;
	// Stryker disable next-line EqualityOperator: one step more or less at the limit is the same answer
	while (seconds < REHEARSAL_LIMIT_S) {
		const frame = ahead.frameAt(seconds);
		const command = dockingComputerStep({
			frame,
			pose: pose(),
			state,
			gameTime: input.gameTime,
			maxSpeedKms: ASSIST_CAP_KMS,
			previousPhase,
			lineUpLeg: () => leg(frame, ship.pos, nose),
		});
		const out = command.phase === "run-in" || done(ship.pos, ship.vel, frame);
		// Stryker disable next-line ArithmeticOperator: how often a flight with room is swept only changes its cost
		const flownS = seconds - since;
		// Stryker disable next-line ConditionalExpression,EqualityOperator,ArithmeticOperator: how often a flight with room is swept only changes its cost
		const due = flownS >= sweepS - dt / 2;
		// Stryker disable next-line ConditionalExpression: how often a flight with room is swept only changes its cost
		if (out || due) {
			if (!cleared(before, since)) return { roomKm: null, seconds };
			if (out) return { roomKm: hulls[room].roomKm, seconds };
			before = pose();
			since = seconds;
		}
		previousPhase = command.phase;
		const { stick, throttle } = steer(command, {
			pose: pose(),
			follower,
			perf,
			dt,
		});
		({ nose, up, rates } = stepHull(
			ship,
			{ nose, up, rates },
			{
				stick,
				turnAssist: true,
				translation: { demand: speedDemand(throttle), assist: true },
			},
			dt,
			perf,
		));
		seconds += dt;
	}
	return { roomKm: null, seconds };
}
