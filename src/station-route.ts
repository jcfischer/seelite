/** Pure in-system Traffic route selection and canonical cruise replay. */

import {
	arrivalAttitude,
	arrivalProgress,
	arrivalRel,
	arrivalRelVelocity,
	beginArrival,
	beginLaunch,
	slerpAttitude,
} from "./arrival";
import { type CarrierKey, systemIndexOfKey } from "./carrier-key";
import {
	advanceCruise,
	CHARGE_PER_AU,
	type CruiseParams,
	chargeAfterRegen,
	chargeAfterTravel,
	DEFAULT_CRUISE,
	type Mass,
} from "./cruise";
import { cruiseRouteBlocker, planCruiseDetour } from "./cruise-detour";
import {
	beginCruiseGuidance,
	type CruiseGuidanceError,
	type CruiseGuidanceState,
	stepCruiseGuidance,
} from "./cruise-guidance";
import { apertureFrame, slotBasis } from "./docking";
import type { SystemRecord } from "./galaxy";
import type { HullEnvelope, HullId } from "./hull";
import { HULL_SPECS } from "./hull";
import {
	CROSSING,
	crossingDistanceKm,
	emergenceOffset,
	emergenceVelocity,
} from "./witchspace-crossing";
import {
	advanceSystem,
	bodyAccelerationBound,
	bodyVelocity,
	makeSystem,
	type System,
	stationOf,
	stationPose,
} from "./sim";
import { STATION_GEOMETRY, STATION_LAWFUL } from "./station";
import {
	berthFits,
	fittingTrafficBerths,
	stationInterior,
	trafficBerths,
} from "./station-interior";
import {
	type ClearanceQueueRequest,
	clearancePromotion,
	type LaneRequest,
	laneWinner,
	parkedTrafficProjection,
	type StationParticipant,
	TRAFFIC_MIN_DOCKED_S,
	TRAFFIC_STATION_EXCLUSION_KM,
	TRAFFIC_STATION_LOCAL_SPEED_KM_S,
	TRAFFIC_STATION_RELEASE_MARGIN_KM,
	type TrafficActor,
	type TrafficProjection,
	trafficHoldProjection,
	trafficScheduleAt,
} from "./station-traffic";
import { JUMP_CHARGE_S } from "./hyperspace";
import { AU_KM } from "./units";
import { add, dot, length, scale, sub, v3, type Vec3 } from "./vec3";

export const CANONICAL_ROUTE_DT_S = 0.1;

const budgetOf = (ticks?: number) =>
	ticks === undefined
		? undefined
		: { remainingTicks: Math.max(0, Math.floor(ticks)) };

export interface RouteActorIdentity {
	key: CarrierKey;
	ordinal: number;
	hullId: HullId;
}

export interface RouteDestinationCandidate {
	id: string;
	fits: boolean;
	hold: Vec3;
	parentId?: string | null;
}

export interface SelectedTrafficDestination extends RouteDestinationCandidate {
	chain: readonly Vec3[];
	plannedKm: number;
}

const chainLength = (points: readonly Vec3[]): number => {
	let total = 0;
	for (let i = 1; i < points.length; i++)
		total += length(sub(points[i], points[i - 1]));
	return total;
};

export function selectTrafficDestination(input: {
	actor: RouteActorIdentity;
	homeStationId: string;
	from: Vec3;
	candidates: readonly RouteDestinationCandidate[];
	masses: readonly Mass[];
	capacityAu: number;
	awayOrdinal: number;
}): SelectedTrafficDestination | null {
	const eligible: SelectedTrafficDestination[] = [];
	for (const candidate of [...input.candidates].sort((a, b) =>
		a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
	)) {
		if (candidate.id === input.homeStationId || !candidate.fits) continue;
		const blocker = cruiseRouteBlocker(
			input.from,
			candidate.hold,
			input.masses,
			candidate.parentId ?? null,
		);
		let chain: Vec3[] = [input.from, candidate.hold];
		if (blocker) {
			const detour = planCruiseDetour({
				from: input.from,
				target: candidate.hold,
				blocker,
				masses: input.masses,
				targetParentId: candidate.parentId ?? null,
			});
			if (!detour) continue;
			chain = [input.from, ...detour.waypoints, candidate.hold];
		}
		const plannedKm = chainLength(chain);
		if ((plannedKm / AU_KM) * CHARGE_PER_AU > input.capacityAu + 1e-12)
			continue;
		eligible.push({ ...candidate, chain, plannedKm });
	}
	if (eligible.length === 0) return null;
	const index =
		(((input.actor.ordinal + input.awayOrdinal) % eligible.length) +
			eligible.length) %
		eligible.length;
	return eligible[index];
}

export type TrafficCruisePhase =
	| "cruise"
	| "local-approach"
	| "regenerating"
	| "blocked";

export interface TrafficCruiseState {
	/** Integrated path from this physical cruise leg's start (powered and passive). */
	pathKm?: number;
	/** Independent sum of the exact cruise segment displacement vectors. */
	displacementKm?: Vec3;
	phase: TrafficCruisePhase;
	pos: Vec3;
	vel: Vec3;
	nose: Vec3;
	up: Vec3;
	chargeAu: number;
	startedAtS: number;
	atS: number;
	workTicks: number;
	initialPos?: Vec3;
	initialNose?: Vec3;
	initialUp?: Vec3;
	initialChargeAu?: number;
	completedAtS?: number;
	guidance?: CruiseGuidanceState | null;
	initialGuidance?: CruiseGuidanceState | null;
	initialPhase?: "cruise" | "blocked";
	initialBlockedById?: string;
	blockedById?: string;
}

/** Bounded to 256 physical legs by deterministic oldest-entry eviction. */
export type TrafficCruiseCache = Map<string, TrafficCruiseState>;

export interface TrafficCruiseEnvironment {
	params?: CruiseParams;
	targetAt(gameTime: number): Mass;
	massesAt(gameTime: number): readonly Mass[];
	targetParentId: string | null;
	/** The actor hull's `chargeAu`. Required: a default would regenerate every
	 *  carrier to the courier's charge (#554). */
	capacityAu: number;
	guide?: (
		state: Readonly<TrafficCruiseState>,
		gameTime: number,
		dt: number,
		target: Mass,
		masses: readonly Mass[],
	) => {
		nose: Vec3;
		throttle: number;
		guidance?: CruiseGuidanceState | null;
		error?: CruiseGuidanceError | null;
	};
}

const normal = (v: Vec3, fallback: Vec3): Vec3 => {
	const n = length(v);
	return n > 0 ? scale(v, 1 / n) : fallback;
};

/** Carry roll through a small steering correction by projecting the previous
 * up direction onto the new nose plane. Canonical guidance turns by only a few
 * degrees per tick, so this is continuous and cannot hit the degenerate case
 * that a fresh forward-to-nose quaternion does near its antipode. */
const transportedUp = (up: Vec3, nose: Vec3): Vec3 =>
	normal(sub(up, scale(nose, dot(up, nose))), up);

const reachableChargeAu = (
	from: Vec3,
	target: Mass,
	masses: readonly Mass[],
	targetParentId: string | null,
): number => {
	const blocker = cruiseRouteBlocker(from, target.pos, masses, targetParentId);
	if (!blocker) return (length(sub(target.pos, from)) / AU_KM) * CHARGE_PER_AU;
	const detour = planCruiseDetour({
		from,
		target: target.pos,
		blocker,
		masses,
		targetParentId,
	});
	if (!detour) return Number.POSITIVE_INFINITY;
	return (
		(chainLength([from, ...detour.waypoints, target.pos]) / AU_KM) *
		CHARGE_PER_AU
	);
};

const advanceTrafficCruiseStep = (
	state: TrafficCruiseState,
	dt: number,
	environment: TrafficCruiseEnvironment,
): TrafficCruiseState => {
	if (state.phase === "regenerating") {
		const atS = state.atS + dt;
		const chargeAu = chargeAfterRegen(
			state.chargeAu,
			dt,
			environment.capacityAu,
		);
		const target = environment.targetAt(atS);
		const required = reachableChargeAu(
			state.pos,
			target,
			environment.massesAt(atS),
			environment.targetParentId,
		);
		if (chargeAu + 1e-12 >= required) {
			const resumed: TrafficCruiseState = {
				...state,
				phase: "cruise",
				chargeAu,
				atS,
				workTicks: state.workTicks + 1,
			};
			const next = advanceTrafficCruiseStep(
				resumed,
				CANONICAL_ROUTE_DT_S,
				environment,
			);
			return {
				...resumed,
				vel: scale(sub(next.pos, resumed.pos), 1 / CANONICAL_ROUTE_DT_S),
			};
		}
		return {
			...state,
			phase: "regenerating",
			chargeAu,
			atS,
			workTicks: state.workTicks + 1,
		};
	}
	const target = environment.targetAt(state.atS);
	const masses = environment.massesAt(state.atS);
	const guidance = environment.guide?.(
		state,
		state.atS,
		dt,
		target,
		masses,
	) ?? {
		nose: normal(sub(target.pos, state.pos), state.nose),
		throttle: 1,
	};
	if (guidance.error) {
		const blocker = masses.find(
			(candidate) => candidate.id === guidance.error?.blockerId,
		);
		return {
			...state,
			phase: "blocked",
			vel: blocker?.vel ? { ...blocker.vel } : { x: 0, y: 0, z: 0 },
			guidance: null,
			blockedById: guidance.error.blockerId,
			atS: state.atS + dt,
			workTicks: state.workTicks + 1,
		};
	}
	let stepPathKm = 0;
	let stepDisplacementKm = { x: 0, y: 0, z: 0 };
	const step = advanceCruise({
		onSegment: (segment) => {
			stepPathKm += length(segment.velocity) * segment.duration;
			stepDisplacementKm = add(
				stepDisplacementKm,
				scale(segment.velocity, segment.duration),
			);
		},
		pos: state.pos,
		nose: guidance.nose,
		throttle: guidance.throttle,
		dt,
		masses,
		target,
		params: environment.params ?? DEFAULT_CRUISE,
		chargeAu: state.chargeAu,
		targetParentId: environment.targetParentId,
	});
	const completedAtS = state.atS + dt;
	const stoppedBy = masses.find((mass) => mass.id === step.exitBodyId);
	const up = transportedUp(state.up, guidance.nose);
	return {
		...state,
		phase:
			step.exit === "arrival"
				? "local-approach"
				: step.exit === "proximity"
					? "blocked"
					: step.starved
						? "regenerating"
						: "cruise",
		pos: step.pos,
		pathKm: (state.pathKm ?? 0) + stepPathKm,
		displacementKm: add(
			state.displacementKm ?? { x: 0, y: 0, z: 0 },
			stepDisplacementKm,
		),
		vel:
			step.exit === "proximity"
				? stoppedBy?.vel
					? { ...stoppedBy.vel }
					: { x: 0, y: 0, z: 0 }
				: scale(guidance.nose, step.speedKms),
		nose: guidance.nose,
		up,
		guidance:
			step.exit === "proximity"
				? null
				: guidance.guidance === undefined
					? state.guidance
					: guidance.guidance,
		chargeAu: chargeAfterTravel(state.chargeAu, step.travelledKm),
		atS: completedAtS,
		workTicks: state.workTicks + 1,
		blockedById: step.exit === "proximity" ? step.exitBodyId : undefined,
		...(step.exit === "arrival" ? { completedAtS } : {}),
	};
};

/**
 * Re-evaluate from the physical leg boundary on canonical 0.1 s ticks. A state
 * on a canonical boundary resumes incrementally; fractional/non-monotonic
 * queries replay from the boundary so render cadence never changes the result.
 */
export function evaluateTrafficCruise(
	state: TrafficCruiseState,
	queryTimeS: number,
	environment: TrafficCruiseEnvironment,
): TrafficCruiseState {
	const initialPos = state.initialPos ?? state.pos;
	const initialNose = state.initialNose ?? state.nose;
	const initialUp = state.initialUp ?? state.up;
	const initialChargeAu = state.initialChargeAu ?? state.chargeAu;
	const initialGuidance =
		state.initialGuidance === undefined
			? (state.guidance ?? null)
			: state.initialGuidance;
	const initialPhase =
		state.initialPhase ??
		(state.atS === state.startedAtS && state.phase === "blocked"
			? "blocked"
			: "cruise");
	const initialBlockedById =
		state.initialBlockedById ??
		(initialPhase === "blocked" ? state.blockedById : undefined);
	const elapsed = Math.max(0, queryTimeS - state.startedAtS);
	const fullTicks = Math.floor((elapsed + 1e-10) / CANONICAL_ROUTE_DT_S);
	const fullDuration = fullTicks * CANONICAL_ROUTE_DT_S;
	const fractional = Math.max(0, elapsed - fullDuration);
	const stateTick = Math.round(
		(state.atS - state.startedAtS) / CANONICAL_ROUTE_DT_S,
	);
	const stateIsCanonical =
		state.atS >= state.startedAtS &&
		Math.abs(
			state.atS - (state.startedAtS + stateTick * CANONICAL_ROUTE_DT_S),
		) < 1e-8;
	const resume =
		stateIsCanonical && state.atS > state.startedAtS && state.atS <= queryTimeS;
	let current: TrafficCruiseState = resume
		? {
				...state,
				pos: { ...state.pos },
				vel: { ...state.vel },
				nose: { ...state.nose },
				up: { ...state.up },
			}
		: {
				phase: initialPhase,
				pos: { ...initialPos },
				vel: { x: 0, y: 0, z: 0 },
				nose: { ...initialNose },
				up: { ...initialUp },
				chargeAu: initialChargeAu,
				startedAtS: state.startedAtS,
				atS: state.startedAtS,
				workTicks: 0,
				initialPos: { ...initialPos },
				initialNose: { ...initialNose },
				initialUp: { ...initialUp },
				initialChargeAu,
				guidance: initialGuidance,
				initialGuidance,
				initialPhase,
				initialBlockedById,
				blockedById: initialBlockedById,
			};
	for (let tick = resume ? stateTick : 0; tick < fullTicks; tick++) {
		if (current.phase === "local-approach") break;
		current = advanceTrafficCruiseStep(
			current,
			CANONICAL_ROUTE_DT_S,
			environment,
		);
	}
	if (fractional > 1e-9 && current.phase !== "local-approach")
		current = advanceTrafficCruiseStep(current, fractional, environment);
	return { ...current, atS: queryTimeS };
}

export type TrafficRoutePhase =
	| "parked-home"
	| "launch-queued"
	| "departing"
	| "local-departure"
	| "cruise"
	| "regenerating"
	| "local-approach"
	| "clearance-queued"
	| "lane-queued"
	| "yielding"
	| "arriving"
	| "docked-away"
	| "abstract-away"
	| "lane-point-hold"
	| "jump-windup"
	| "hyperspace-away";

/**
 * How a Traffic carrier stands toward collision in one route phase
 * (`collision.md` §5, §6, §7; node #664).
 *
 * - **`exempt`** — §5's mirror of `collisionExempt`'s three `DockPhase` states
 *   (`dock-session.ts`), keyed on the route
 *   phase (derived: C4a makes Traffic collide like the player, so it takes the
 *   player's exemption). Parked in a berth (`parked-home`, `launch-queued`,
 *   `docked-away`), the scripted launch (`departing`, which ends twenty metres
 *   past the plane — `beginLaunch`'s release with Traffic's `clearKm` of 0, so
 *   the centre has cleared the plane outward as §12.3 asks) and the scripted
 *   hold-to-plane and traversal (`arriving`, which starts the tick the lane is
 *   granted at the hold), or backs out to it again
 *   when a player turn with priority opens (`yielding`, #1672). A position law with a known start and end, inside a
 *   lane the clearance protocol keeps clear.
 * - **`cruise`** — `cruise` and `regenerating` are the cruise regime, and C5
 *   evaluates collision in normal flight only (derived for Traffic: the same
 *   two regimes the player has, each with its own guard).
 * - **`absent`** — `abstract-away` and `hyperspace-away` have no place in this
 *   system to collide at.
 * - **`collides`** — every normal-flight phase: the local departure and
 *   approach, the two queues' holds, and a hauler's lane point and wind-up.
 */
export type TrafficCollision = "exempt" | "cruise" | "absent" | "collides";

const TRAFFIC_COLLISION: Readonly<Record<TrafficRoutePhase, TrafficCollision>> =
	{
		"parked-home": "exempt",
		"launch-queued": "exempt",
		departing: "exempt",
		arriving: "exempt",
		"docked-away": "exempt",
		cruise: "cruise",
		regenerating: "cruise",
		"abstract-away": "absent",
		"hyperspace-away": "absent",
		"local-departure": "collides",
		"local-approach": "collides",
		"clearance-queued": "collides",
		"lane-queued": "collides",
		yielding: "exempt",
		"lane-point-hold": "collides",
		"jump-windup": "collides",
	};

/** A carrier's standing toward collision in `phase` (§5). */
export const trafficCollisionClass = (
	phase: TrafficRoutePhase,
): TrafficCollision => TRAFFIC_COLLISION[phase];

/** Whether a carrier in `phase` is a collidable body now. */
export const trafficCollides = (phase: TrafficRoutePhase): boolean =>
	TRAFFIC_COLLISION[phase] === "collides";

export interface TrafficArbitrationEvent {
	stationId: string;
	kind: "clearance" | "lane";
	fromS: number;
	toS: number;
	participant: StationParticipant;
	movement?: "arrival" | "launch";
	/** A movement already in the shared lane is non-preemptive. */
	committed?: boolean;
	priority?: true;
	/** Required for a shared Clearance queue contender. */
	hull?: HullEnvelope;
}

/** Session cache for berth decisions already made by one physical visit. */
export type TrafficBerthCache = Map<string, string>;

export interface SystemTrafficProjection extends TrafficProjection {
	cruisePathKm?: number;
	cruiseDisplacementKm?: Vec3;
	cruiseStartedAtS?: number;
	phase: TrafficRoutePhase;
	jump?: { kind: "arrival" | "departure"; atS: number; pos: Vec3; nose: Vec3 };
	/**
	 * False for a hauler in another system: it has no place in this one, and
	 * its `pos` is a placeholder no reader may draw, measure or aim at.
	 */
	present?: false;
	destinationStationId: string | null;
	chargeAu: number;
	pendingIntent: { desired: "parked" | "away"; readyAt: number } | null;
	queueRequest: ClearanceQueueRequest | null;
	laneRequest: LaneRequest | null;
	/** Actual start of an active non-preemptive lane traversal. */
	laneStartedAtS: number | null;
	/**
	 * When this route gives the Transit lane back (#521): the end of the launch
	 * or arrival it is queued for or flying, predicted by the same composition
	 * that flies it. Set on `launch-queued`, `departing`, `lane-queued` and
	 * `arriving`, and read by the player's wait estimate — never re-derived
	 * from traversal constants beside it.
	 */
	laneEndsAtS?: number;
	apertureBusyUntilS?: number;
	originBerthOccupied: boolean;
	workTicks: number;
	berthId: string | null;
	terminalStationId: string | null;
	/** Physical completion boundary for a stationary terminal phase. */
	completedAtS?: number;
	/** Identity of the physical visit retained across later schedule boundaries. */
	visitDepartureAtS?: number;
	visitLaunchReadyAtS?: number;
	visitAwayOrdinal?: number;
	visitHomeBerthId?: string;
	visitOutboundDepartureAtS?: number;
	visitOutboundArrivalAtS?: number;
	visitReturnDepartureAtS?: number;
	visitReturnArrivalAtS?: number;
	/** Committed lane starts retained after their traversal phase has ended. */
	departureStartedAtS?: number;
	arrivalStartedAtS?: number;
	/** A cache-warm call stopped at its fixed canonical tick budget. */
	warmIncomplete: boolean;
}

const systemAt = (record: SystemRecord, gameTime: number) =>
	makeSystem(record, gameTime);

const frameInSystem = (system: System, stationId: string, gameTime: number) => {
	const station = stationOf(system, stationId);
	const pose = stationPose(system, stationId, gameTime);
	return {
		system,
		station,
		pose,
		frame: apertureFrame(
			station.type,
			pose.axis,
			pose.phaseRad,
			pose.reference,
		),
	};
};

const frameAt = (record: SystemRecord, stationId: string, gameTime: number) =>
	frameInSystem(systemAt(record, gameTime), stationId, gameTime);

const massesAt = (record: SystemRecord, gameTime: number): Mass[] => {
	const system = systemAt(record, gameTime);
	return massesFromSystem(system, gameTime);
};

const massesFromSystem = (
	system: ReturnType<typeof makeSystem>,
	gameTime: number,
): Mass[] => {
	return system.bodies
		.filter((body) => body.kind === "star" || body.kind === "planet")
		.map((body) => ({
			id: body.id,
			kind: body.kind,
			pos: { ...body.pos },
			radiusKm: body.radiusKm,
			vel: bodyVelocity(system, body.id, gameTime),
			accelerationBoundKms2: bodyAccelerationBound(system, body.id),
		}));
};

const placedBody = (system: ReturnType<typeof makeSystem>, id: string) => {
	const body = system.byId.get(id);
	if (!body) throw new Error(`station ${id} has no placed body`);
	return body;
};

const withRoute = (
	actor: TrafficActor,
	phase: TrafficRoutePhase,
	projection: TrafficProjection & {
		pathKm?: number;
		displacementKm?: Vec3;
		startedAtS?: number;
	},
	extra: Partial<SystemTrafficProjection> = {},
): SystemTrafficProjection => ({
	key: actor.key,
	phase,
	pos: projection.pos,
	vel: projection.vel,
	...(projection.startedAtS === undefined
		? {}
		: {
				cruisePathKm: projection.pathKm ?? 0,
				cruiseDisplacementKm: projection.displacementKm ?? { x: 0, y: 0, z: 0 },
				cruiseStartedAtS: projection.startedAtS,
			}),
	...(projection.nose ? { nose: projection.nose } : {}),
	...(projection.up ? { up: projection.up } : {}),
	destinationStationId: null,
	chargeAu: HULL_SPECS[actor.hullId].chargeAu,
	pendingIntent: null,
	queueRequest: null,
	laneRequest: null,
	laneStartedAtS: null,
	originBerthOccupied: phase === "parked-home" || phase === "departing",
	workTicks: 0,
	berthId: null,
	terminalStationId: null,
	warmIncomplete: false,
	...extra,
});

/**
 * A truthful presentation while canonical route replay is still warming.
 *
 * The caller selects home-owned actors from the base schedule without replaying
 * a cruise leg. Showing exactly those actors gives the player visible occupancy
 * immediately; actors whose current intent is away leave their home berth free.
 * The authoritative projector later reuses the same CarrierKey, so presentation
 * identity survives the hand-off.
 */
export function projectParkedTrafficActor(input: {
	actor: TrafficActor;
	gameTime: number;
	projectionSystem: System;
}): SystemTrafficProjection {
	const home = frameInSystem(
		input.projectionSystem,
		input.actor.homeStationId,
		input.gameTime,
	);
	const interior = stationInterior(
		home.station.type,
		STATION_GEOMETRY[home.station.type].aperturePlaneKm,
		home.station.berthSeed,
	);
	const berth = interior.berths[input.actor.ordinal % interior.berths.length];
	if (!berth) throw new Error(`no cold berth at ${input.actor.homeStationId}`);
	return withRoute(
		input.actor,
		"parked-home",
		parkedTrafficProjection(
			home.system,
			input.actor.homeStationId,
			berth.id,
			input.actor,
			input.gameTime,
		),
		{
			berthId: berth.id,
			terminalStationId: input.actor.homeStationId,
		},
	);
}

const interpolate = (a: Vec3, b: Vec3, u: number): Vec3 => ({
	x: a.x + (b.x - a.x) * u,
	y: a.y + (b.y - a.y) * u,
	z: a.z + (b.z - a.z) * u,
});
const smooth = (u: number) => u * u * (3 - 2 * u);
const clamp01 = (u: number) => Math.max(0, Math.min(1, u));

/**
 * How far a hull of `hullId` stands off its lane point at the start of a jump
 * crossing, km (node #1006). Read from `HULL_SPECS.env`, the measured box the
 * sim owns — never `ship-mesh.ts`'s `HULL_REACH_KM`, which is what a renderer
 * draws and a route may not depend on (`hull.ts`'s own docblock keeps the same
 * split for a berth), and held against it by `tests/witchspace-crossing.test.ts`.
 */
const crossingLeadKm = (hullId: HullId): number =>
	crossingDistanceKm(HULL_SPECS[hullId].env, HULL_SPECS[hullId].envCentre);

const blockedUntil = (
	timeline: readonly TrafficArbitrationEvent[],
	stationId: string,
	kind: TrafficArbitrationEvent["kind"],
	readyAt: number,
	request?: {
		key: CarrierKey;
		movement: "arrival" | "launch";
		notBeforeS?: number;
		queuedAtS?: number;
	},
): number => {
	let end = Math.max(readyAt, request?.notBeforeS ?? readyAt);
	for (const event of [...timeline].sort(
		(a, b) => a.fromS - b.fromS || a.toS - b.toS,
	))
		if (
			event.stationId === stationId &&
			event.kind === kind &&
			event.fromS <= end &&
			event.toS > end
		) {
			if (
				kind === "lane" &&
				request &&
				event.participant.kind === "carrier" &&
				event.participant.key === request.key
			)
				continue;
			if (kind === "lane" && request && event.movement && !event.committed) {
				const winner = laneWinner([
					{
						participant: { kind: "carrier", key: request.key },
						// Waiting behind a committed traversal does not reset queue age.
						// Comparing at `end` made an older Carrier look newer after each
						// delay, so it yielded to the player while the player correctly
						// yielded to its original ready time: a permanent mutual wait.
						readyAt,
						kind: request.movement,
					},
					{
						participant: event.participant,
						readyAt: event.fromS,
						kind: event.movement,
					},
				]);
				if (
					winner?.participant.kind === "carrier" &&
					winner.participant.key === request.key
				)
					continue;
			}
			end = Math.max(end, event.toS);
		}
	const queuedAtS = request?.queuedAtS ?? Number.NEGATIVE_INFINITY;
	if (kind === "lane" && end <= queuedAtS)
		for (const event of timeline)
			if (
				event.priority &&
				event.stationId === stationId &&
				event.fromS <= queuedAtS
			)
				end = Math.max(end, event.toS);
	return end;
};

const queuedLaneAtS = (
	{ queuedLane }: Pick<SystemTrafficAuthorityInput, "queuedLane">,
	movement: "arrival" | "launch",
): number | undefined =>
	queuedLane?.movement === movement ? queuedLane.atS : undefined;

const TRAFFIC_TICK_HZ = 1 / CANONICAL_ROUTE_DT_S;
const YIELD_BRAKE_S = 6;
const YIELD_CLEAR_KM = 0.2;

interface Yield {
	fromS: number;
	brakeS: number;
	backS: number;
	endS: number;
	fromU: number;
	speedU: number;
	restU: number;
}

const beginYield = (
	approach: { startS: number; durationS: number; km: number },
	fromS: number,
): Yield => {
	const raw = clamp01((fromS - approach.startS) / approach.durationS);
	const fromU = smooth(raw);
	const speedU = (6 * raw * (1 - raw)) / approach.durationS;
	const brakeS = speedU > 0 ? Math.min(YIELD_BRAKE_S, (1 - fromU) / speedU) : 0;
	const restU = fromU + (speedU * brakeS) / 2;
	const backS = Math.max(
		CANONICAL_ROUTE_DT_S,
		(1.5 * restU * approach.km) / TRAFFIC_STATION_LOCAL_SPEED_KM_S,
	);
	const endS =
		Math.ceil((fromS + brakeS + backS) * TRAFFIC_TICK_HZ) / TRAFFIC_TICK_HZ;
	return { fromS, brakeS, backS, endS, fromU, speedU, restU };
};

const yieldAt = (y: Yield, atS: number): { u: number; perS: number } => {
	const t = Math.max(0, atS - y.fromS);
	if (t < y.brakeS)
		return {
			u: y.fromU + y.speedU * t * (1 - t / (2 * y.brakeS)),
			perS: y.speedU * (1 - t / y.brakeS),
		};
	const raw = clamp01((t - y.brakeS) / y.backS);
	return {
		u: y.restU * (1 - smooth(raw)),
		perS: (-6 * y.restU * raw * (1 - raw)) / y.backS,
	};
};

const yieldClearsAtS = (
	y: Yield,
	approachKm: number,
	atS: number,
): number | undefined => {
	const clearU = 1 - YIELD_CLEAR_KM / approachKm;
	if (y.restU <= clearU) return undefined;
	const raw = 0.5 - Math.sin(Math.asin((2 * clearU) / y.restU - 1) / 3);
	const clearsAtS = y.fromS + y.brakeS + raw * y.backS;
	return atS < clearsAtS ? clearsAtS : undefined;
};

/** Fixed, star-centric endpoint supplied by the cross-system owner. */
export interface TrafficLanePointEndpoint {
	pos: Vec3;
	nose: Vec3;
	atS: number;
	chargeAu: number;
}
export interface TrafficHaulerVoyage {
	awayOrdinal: number;
	departureAtS: number;
	parkedBoundaryS: number;
	stationId: string;
	home: boolean;
	departure: TrafficLanePointEndpoint;
	arrival: TrafficLanePointEndpoint;
}

interface TrafficLegInput {
	endLanePoint?: TrafficLanePointEndpoint;
	record: SystemRecord;
	actor: TrafficActor;
	gameTime: number;
	timeline: readonly TrafficArbitrationEvent[];
	occupiedByStation?: ReadonlyMap<string, ReadonlySet<string>>;
	cruiseCache?: TrafficCruiseCache;
	berthCache?: TrafficBerthCache;
	berthCacheTouched?: Set<string>;
	recordBerthAssignments?: boolean;
	projectionSystem?: System;
	originStationId: string;
	originBerthId: string;
	destinationStationId: string | null;
	readyAtS: number;
	awayOrdinal: number;
	finalPhase: "docked-away" | "parked-home";
	pendingIntent: SystemTrafficProjection["pendingIntent"];
	committedDepartureAtS?: number;
	committedArrivalAtS?: number;
	queuedLane?: SystemTrafficAuthorityInput["queuedLane"];
	/** Shared across every leg one actor projection may visit. */
	cruiseBudget?: { remainingTicks: number };
}

/** Project one non-preemptive station-to-station physical leg. */
function projectTrafficLeg(input: TrafficLegInput): SystemTrafficProjection {
	const {
		record,
		actor,
		gameTime,
		timeline,
		originStationId,
		originBerthId,
		readyAtS,
		awayOrdinal,
		pendingIntent,
	} = input;
	const originNow = input.projectionSystem
		? frameInSystem(input.projectionSystem, originStationId, gameTime)
		: frameAt(record, originStationId, gameTime);
	const originInterior = stationInterior(
		originNow.station.type,
		STATION_GEOMETRY[originNow.station.type].aperturePlaneKm,
		originNow.station.berthSeed,
	);
	const originBerth = originInterior.berths.find(
		(candidate) => candidate.id === originBerthId,
	);
	if (!originBerth)
		throw new Error(`no berth ${originBerthId} at ${originStationId}`);
	const departureAtS =
		input.committedDepartureAtS ??
		blockedUntil(timeline, originStationId, "lane", readyAtS, {
			key: actor.key,
			movement: "launch",
			queuedAtS: queuedLaneAtS(input, "launch"),
		});
	const departureCommit = { departureStartedAtS: departureAtS };
	const homeStart = frameAt(record, originStationId, departureAtS);
	const launch = beginLaunch(
		homeStart.frame,
		originInterior,
		originBerth,
		departureAtS,
		// Traffic releases where it always did (#408 moved only the player's).
		0,
	);
	const launchEndS = departureAtS + launch.durationS;
	if (gameTime < departureAtS)
		return withRoute(
			actor,
			"launch-queued",
			parkedTrafficProjection(
				originNow.system,
				originStationId,
				originBerth.id,
				actor,
				gameTime,
			),
			{
				berthId: originBerth.id,
				terminalStationId: originStationId,
				laneStartedAtS: departureAtS,
				laneEndsAtS: launchEndS,
				laneRequest: {
					participant: { kind: "carrier", key: actor.key },
					readyAt: readyAtS,
					kind: "launch",
				},
				pendingIntent,
				originBerthOccupied: originStationId === actor.homeStationId,
			},
		);

	if (gameTime < launchEndS) {
		const u = arrivalProgress(launch, gameTime);
		const current = frameAt(record, originStationId, gameTime);
		const body = placedBody(current.system, originStationId);
		const rel = arrivalRel(launch, u, current.pose.phaseRad);
		const spin = STATION_GEOMETRY[current.station.type].spins
			? (2 * Math.PI * current.station.spinRpm) / 60
			: 0;
		return withRoute(
			actor,
			"departing",
			{
				key: actor.key,
				pos: {
					x: body.pos.x + rel.x,
					y: body.pos.y + rel.y,
					z: body.pos.z + rel.z,
				},
				vel: add(
					bodyVelocity(current.system, originStationId, gameTime),
					arrivalRelVelocity(launch, u, current.pose.phaseRad, spin),
				),
				...arrivalAttitude(launch, u, current.pose.phaseRad),
			},
			{
				...departureCommit,
				berthId: originBerth.id,
				terminalStationId: originStationId,
				laneStartedAtS: departureAtS,
				laneEndsAtS: launchEndS,
				apertureBusyUntilS: launchEndS,
				laneRequest: {
					participant: { kind: "carrier", key: actor.key },
					readyAt: readyAtS,
					kind: "launch",
				},
				pendingIntent,
				originBerthOccupied: originStationId === actor.homeStationId,
			},
		);
	}

	const crossingFrame = frameAt(record, originStationId, launchEndS);
	const crossingBody = placedBody(crossingFrame.system, originStationId);
	const crossingRel = arrivalRel(launch, 1, crossingFrame.pose.phaseRad);
	const crossingPos = add(crossingBody.pos, crossingRel);
	const contents = crossingFrame.system.contents;
	// Traffic trades with its own side of #490's line (`STATION_LAWFUL`): a
	// lawful station's carriers never fly to the raider outpost, and its own to
	// no lawful berth, so placing one moved no existing schedule (node #491).
	// Only a leg that picks its own destination reads the side: a hauler's leg
	// to or from a Lane point runs in a system that need not hold its home.
	const freeChoice = !input.endLanePoint && !input.destinationStationId;
	const home = freeChoice
		? contents.stations.find((s) => s.id === actor.homeStationId)
		: undefined;
	if (freeChoice && !home)
		throw new Error(`no home station ${actor.homeStationId}`);
	const candidates = contents.stations
		.filter(
			(station) =>
				!home || STATION_LAWFUL[station.type] === STATION_LAWFUL[home.type],
		)
		.map((station) => {
			const interior = stationInterior(
				station.type,
				STATION_GEOMETRY[station.type].aperturePlaneKm,
				station.berthSeed,
			);
			return {
				id: station.id,
				fits: interior.berths.some((berth) =>
					berthFits(berth, HULL_SPECS[actor.hullId].env),
				),
				hold: trafficHoldProjection(
					crossingFrame.system,
					station.id,
					actor.key,
					launchEndS,
				).pos,
				parentId: station.parentId,
			};
		});
	const selectable = input.destinationStationId
		? candidates.filter(
				(candidate) => candidate.id === input.destinationStationId,
			)
		: candidates;
	const selected = input.endLanePoint
		? {
				id: "traffic-lane-point",
				fits: true,
				hold: input.endLanePoint.pos,
				parentId: null,
				chain: [crossingPos, input.endLanePoint.pos],
				plannedKm: length(sub(input.endLanePoint.pos, crossingPos)),
			}
		: selectTrafficDestination({
				actor,
				homeStationId: input.destinationStationId
					? originStationId
					: actor.homeStationId,
				from: crossingPos,
				candidates: selectable,
				masses: massesAt(record, launchEndS),
				capacityAu: HULL_SPECS[actor.hullId].chargeAu,
				awayOrdinal,
			});
	if (!selected)
		return withRoute(
			actor,
			"abstract-away",
			{
				key: actor.key,
				pos: crossingPos,
				vel: bodyVelocity(crossingFrame.system, originStationId, launchEndS),
			},
			{ ...departureCommit, originBerthOccupied: false, pendingIntent },
		);

	const releaseDirection = normal(crossingRel, crossingFrame.pose.axis);
	const releaseAttitude = arrivalAttitude(
		launch,
		1,
		crossingFrame.pose.phaseRad,
	);
	const releaseRangeKm = length(crossingRel);
	const localDepartureKm = Math.max(
		0,
		TRAFFIC_STATION_EXCLUSION_KM +
			TRAFFIC_STATION_RELEASE_MARGIN_KM -
			releaseRangeKm,
	);
	// A smoothstep peaks at 1.5 times its average speed. Price the duration on
	// that peak so the whole visible station-zone leg stays under the same speed
	// ceiling as a player crossing the aperture.
	const localDepartureS = Math.max(
		CANONICAL_ROUTE_DT_S,
		(1.5 * localDepartureKm) / TRAFFIC_STATION_LOCAL_SPEED_KM_S,
	);
	const spoolEndS =
		launchEndS + localDepartureS + (input.endLanePoint ? JUMP_CHARGE_S : 0);
	const departureRelAt = (elapsedS: number) => {
		const u = smooth(clamp01(elapsedS / localDepartureS));
		const rangeKm = releaseRangeKm + localDepartureKm * u;
		return scale(releaseDirection, rangeKm);
	};
	const departureRelVelocityAt = (elapsedS: number) => {
		const u = clamp01(elapsedS / localDepartureS);
		return scale(
			releaseDirection,
			(localDepartureKm * 6 * u * (1 - u)) / localDepartureS,
		);
	};
	if (gameTime < spoolEndS) {
		const dt = gameTime - launchEndS;
		const current = frameAt(record, originStationId, gameTime);
		const body = placedBody(current.system, originStationId);
		// Stay in the translating station frame until physically clear. Using the
		// launch-end world position as a fixed origin made an orbiting station move
		// tens of kilometres away from its own departing ship before cruise began.
		return withRoute(
			actor,
			"local-departure",
			{
				key: actor.key,
				pos: add(body.pos, departureRelAt(dt)),
				vel: add(
					bodyVelocity(current.system, originStationId, gameTime),
					departureRelVelocityAt(dt),
				),
				nose: releaseDirection,
				up: releaseAttitude.up,
			},
			{
				...departureCommit,
				destinationStationId: selected.id,
				originBerthOccupied: false,
				pendingIntent,
			},
		);
	}

	const cruiseStartFrame = frameAt(record, originStationId, spoolEndS);
	const cruiseStartBody = placedBody(cruiseStartFrame.system, originStationId);
	const cruiseStartPos = add(
		cruiseStartBody.pos,
		departureRelAt(localDepartureS),
	);
	const cruiseInitial = beginTrafficCruise(record, selected, {
		pos: cruiseStartPos,
		vel: add(
			bodyVelocity(cruiseStartFrame.system, originStationId, spoolEndS),
			departureRelVelocityAt(localDepartureS),
		),
		nose: releaseDirection,
		up: releaseAttitude.up,
		chargeAu: HULL_SPECS[actor.hullId].chargeAu,
		atS: spoolEndS,
	});
	return projectTrafficFlight(input, selected, cruiseInitial, departureCommit);
}

function beginTrafficCruise(
	record: SystemRecord,
	selected: RouteDestinationCandidate,
	from: Pick<
		TrafficCruiseState,
		"pos" | "vel" | "nose" | "up" | "chargeAu" | "atS"
	>,
): TrafficCruiseState {
	const { guidance, error } = beginCruiseGuidance({
		from: from.pos,
		target: { id: selected.id, pos: selected.hold },
		masses: massesAt(record, from.atS),
		// Stryker disable next-line LogicalOperator: 40 starts around a station's planet arrive at the same time without its parent
		targetParentId: selected.parentId ?? null,
	});
	// Stryker disable next-line StringLiteral: no measured start is blocked, and the cruise phase is asserted
	const phase = error ? "blocked" : "cruise";
	return {
		...from,
		phase,
		startedAtS: from.atS,
		workTicks: 0,
		guidance,
		initialPhase: phase,
		initialBlockedById: error?.blockerId,
		blockedById: error?.blockerId,
	};
}

/** A carrier that stopped on its cruise and flies on to its station, from rest. */
export function resumeTrafficFlight(input: {
	record: SystemRecord;
	actor: TrafficActor;
	stationId: string;
	from: Pick<TrafficCruiseState, "pos" | "nose" | "up" | "chargeAu" | "atS">;
	gameTime: number;
	cruiseCache: TrafficCruiseCache;
}): SystemTrafficProjection {
	const { record, actor, stationId, from } = input;
	const system = systemAt(record, from.atS);
	const selected = {
		id: stationId,
		// Stryker disable next-line BooleanLiteral: only the choice of a station reads it, and this one is chosen
		fits: true,
		hold: trafficHoldProjection(system, stationId, actor.key, from.atS).pos,
		// Stryker disable next-line EqualityOperator,ConditionalExpression: 40 starts around a station's planet arrive at the same time without its parent
		parentId: system.contents.stations.find((s) => s.id === stationId)!
			.parentId,
	};
	return projectTrafficFlight(
		{
			...input,
			// Stryker disable next-line ArrayDeclaration: an entry that is no event blocks no lane
			timeline: [],
			originStationId: actor.homeStationId,
			// Stryker disable next-line StringLiteral: only a departure reads the berth it left
			originBerthId: "",
			destinationStationId: stationId,
			readyAtS: from.atS,
			awayOrdinal: 0,
			finalPhase: "docked-away",
			pendingIntent: null,
		},
		selected,
		beginTrafficCruise(record, selected, { ...from, vel: v3() }),
		{},
	);
}

const movingTrafficSystem = (record: SystemRecord, atS: number) => {
	let movingSystem = systemAt(record, atS);
	let movingAtS = atS;
	const movingSystemAt = (t: number) => {
		if (t + 1e-9 < movingAtS) {
			movingSystem = systemAt(record, t);
			movingAtS = t;
		} else if (t !== movingAtS) {
			advanceSystem(movingSystem, t);
			movingAtS = t;
		}
		return movingSystem;
	};

	return movingSystemAt;
};

/** The existing cruise law with one retained, system-local endpoint. */
export function trafficCruiseEnvironment(
	input: {
		record: SystemRecord;
		actor: TrafficActor;
		atS: number;
		selected: RouteDestinationCandidate;
		endLanePoint?: TrafficLanePointEndpoint;
	},
	systemAtTime?: (atS: number) => System,
): TrafficCruiseEnvironment {
	const { record, actor, selected, atS } = input;
	const movingSystemAt = systemAtTime ?? movingTrafficSystem(record, atS);

	const holdAt = (t: number) =>
		input.endLanePoint
			? { pos: input.endLanePoint.pos, vel: { x: 0, y: 0, z: 0 } }
			: trafficHoldProjection(movingSystemAt(t), selected.id, actor.key, t);
	const cruiseMassesAt = (t: number) => massesFromSystem(movingSystemAt(t), t);
	return {
		params: DEFAULT_CRUISE,
		targetAt: (t) => {
			const hold = holdAt(t);
			return { id: selected.id, pos: hold.pos, vel: hold.vel, radiusKm: 0 };
		},
		massesAt: cruiseMassesAt,
		targetParentId: selected.parentId ?? null,
		capacityAu: HULL_SPECS[actor.hullId].chargeAu,
		guide: (state, _t, dt, target, masses) => {
			const restarted =
				state.phase === "blocked"
					? beginCruiseGuidance({
							from: state.pos,
							target: { id: target.id, pos: target.pos },
							masses,
							targetParentId: selected.parentId ?? null,
						})
					: { guidance: state.guidance ?? null, error: null };
			if (restarted.error)
				return {
					nose: state.nose,
					throttle: 0,
					guidance: null,
					error: restarted.error,
				};
			const guided = stepCruiseGuidance({
				guidance: restarted.guidance,
				pos: state.pos,
				nose: state.nose,
				target: { id: target.id, pos: target.pos },
				masses,
				targetParentId: selected.parentId ?? null,
				dt,
				speedKms: length(state.vel),
				steerDirect: true,
				turnRateRadS: 0.4,
			});
			return {
				nose: guided.nose,
				throttle: guided.throttle,
				guidance: guided.guidance,
				error: guided.error,
			};
		},
	};
}

/** Cruise and terminal composition shared by station and Lane point origins. */
function projectTrafficFlight(
	input: TrafficLegInput,
	selected: RouteDestinationCandidate,
	initial: TrafficCruiseState,
	departureCommit: Partial<SystemTrafficProjection>,
): SystemTrafficProjection {
	const {
		record,
		actor,
		gameTime,
		timeline,
		originStationId,
		readyAtS,
		awayOrdinal,
		finalPhase,
		pendingIntent,
	} = input;
	let cruiseInitial = initial;
	const spoolEndS = initial.startedAtS;
	const movingSystemAt = movingTrafficSystem(record, spoolEndS);
	const holdAt = (t: number): TrafficProjection =>
		input.endLanePoint
			? {
					key: actor.key,
					pos: input.endLanePoint.pos,
					vel: { x: 0, y: 0, z: 0 },
					nose: input.endLanePoint.nose,
					up: initial.up,
				}
			: trafficHoldProjection(movingSystemAt(t), selected.id, actor.key, t);
	const cruiseEnvironment = trafficCruiseEnvironment(
		{
			record,
			actor,
			atS: spoolEndS,
			selected,
			endLanePoint: input.endLanePoint,
		},
		movingSystemAt,
	);
	// A schedule query can project the previous and current visit in one call.
	// Their otherwise-identical route keys must not evict each other while an
	// incremental warm-up alternates between those visits.
	const cacheKey = `${record.index}|${actor.key}|${selected.id}|${finalPhase}|${spoolEndS}`;
	const canonicalTicks = Math.floor(
		(gameTime - spoolEndS + 1e-10) / CANONICAL_ROUTE_DT_S,
	);
	const requestedCanonicalAtS =
		spoolEndS + Math.max(0, canonicalTicks) * CANONICAL_ROUTE_DT_S;
	const cached = input.cruiseCache?.get(cacheKey);
	if (!cached) {
		// `advanceCruise` derives its powered velocity from position and nose, not
		// the stored `vel`. Seed a newly visible leg with one canonical step's
		// average so the first displayed cruise sample agrees with the distance it
		// covers on the next tick instead of reporting a stationary ship.
		const firstStep = advanceTrafficCruiseStep(
			cruiseInitial,
			CANONICAL_ROUTE_DT_S,
			cruiseEnvironment,
		);
		if (firstStep.phase === "cruise")
			cruiseInitial = {
				...cruiseInitial,
				vel: scale(
					sub(firstStep.pos, cruiseInitial.pos),
					1 / CANONICAL_ROUTE_DT_S,
				),
			};
	}
	const base =
		cached &&
		cached.startedAtS === spoolEndS &&
		cached.atS <= requestedCanonicalAtS + 1e-9
			? cached
			: cruiseInitial;
	const budgetTicks = Math.max(
		0,
		Math.floor(input.cruiseBudget?.remainingTicks ?? Infinity),
	);
	const canonicalAtS = Number.isFinite(budgetTicks)
		? Math.min(
				requestedCanonicalAtS,
				base.atS + budgetTicks * CANONICAL_ROUTE_DT_S,
			)
		: requestedCanonicalAtS;
	const canonical = evaluateTrafficCruise(
		base,
		canonicalAtS,
		cruiseEnvironment,
	);
	if (input.cruiseBudget)
		input.cruiseBudget.remainingTicks = Math.max(
			0,
			input.cruiseBudget.remainingTicks -
				Math.max(0, canonical.workTicks - base.workTicks),
		);
	if (!cached || canonical.atS >= cached.atS) {
		if (!cached && input.cruiseCache && input.cruiseCache.size >= 256) {
			const oldest = input.cruiseCache.keys().next().value;
			if (oldest !== undefined) input.cruiseCache.delete(oldest);
		}
		input.cruiseCache?.set(cacheKey, canonical);
	}
	if (
		canonicalAtS < requestedCanonicalAtS - 1e-9 &&
		(canonical.phase === "cruise" ||
			canonical.phase === "regenerating" ||
			canonical.phase === "blocked")
	)
		return withRoute(
			actor,
			canonical.phase === "blocked" ? "local-departure" : canonical.phase,
			{ ...canonical, key: actor.key },
			{
				...departureCommit,
				destinationStationId: selected.id,
				chargeAu: canonical.chargeAu,
				pendingIntent,
				originBerthOccupied: false,
				workTicks: canonical.workTicks,
				warmIncomplete: true,
			},
		);
	const cruise =
		gameTime > canonicalAtS + 1e-9
			? evaluateTrafficCruise(canonical, gameTime, cruiseEnvironment)
			: canonical;
	if (cruise.phase === "cruise" || cruise.phase === "regenerating")
		return withRoute(
			actor,
			cruise.phase,
			{ ...cruise, key: actor.key },
			{
				...departureCommit,
				destinationStationId: selected.id,
				chargeAu: cruise.chargeAu,
				pendingIntent,
				originBerthOccupied: false,
				workTicks: cruise.workTicks,
			},
		);
	if (cruise.phase === "blocked")
		return withRoute(
			actor,
			"local-departure",
			{ ...cruise, key: actor.key },
			{
				...departureCommit,
				destinationStationId: selected.id,
				chargeAu: cruise.chargeAu,
				pendingIntent,
				originBerthOccupied: false,
				workTicks: cruise.workTicks,
			},
		);

	const dropAtS = cruise.completedAtS ?? gameTime;
	const drop = cruise;
	if (input.endLanePoint) {
		const lanePoint = input.endLanePoint;
		const approachS = Math.max(1, length(sub(drop.pos, lanePoint.pos)) / 2);
		const reachedS = dropAtS + approachS;
		const jumpAtS = Math.max(lanePoint.atS, reachedS + JUMP_CHARGE_S);
		const nose = scale(lanePoint.nose, -1);
		if (gameTime < reachedS) {
			const raw = clamp01((gameTime - dropAtS) / approachS);
			const u = smooth(raw);
			return withRoute(
				actor,
				"local-approach",
				{
					key: actor.key,
					pos: interpolate(drop.pos, lanePoint.pos, u),
					vel: scale(
						sub(lanePoint.pos, drop.pos),
						(6 * raw * (1 - raw)) / approachS,
					),
					...slerpAttitude(
						{ nose: drop.nose, up: drop.up },
						{ nose, up: drop.up },
						u,
					),
				},
				{
					...departureCommit,
					originBerthOccupied: false,
					chargeAu: drop.chargeAu,
					pendingIntent,
					workTicks: drop.workTicks,
				},
			);
		}
		// After the instant the hull is absent, but its pose stays where the
		// crossing left it, through the plane: on the point, it stepped a whole
		// lead back at the instant and a lead forward again when its return came
		// through (`probe-traffic-continuity`).
		const lead = crossingLeadKm(actor.hullId);
		const ageS = Math.min(0, gameTime - jumpAtS);
		const flight = {
			pos: add(lanePoint.pos, emergenceOffset("departure", ageS, lead, nose)),
			vel: emergenceVelocity("departure", ageS, lead, nose),
		};
		return withRoute(
			actor,
			gameTime >= jumpAtS
				? "hyperspace-away"
				: gameTime >= jumpAtS - JUMP_CHARGE_S
					? "jump-windup"
					: "lane-point-hold",
			{
				key: actor.key,
				...flight,
				nose,
				up: drop.up,
			},
			{
				...departureCommit,
				originBerthOccupied: false,
				chargeAu: drop.chargeAu,
				pendingIntent,
				workTicks: drop.workTicks,
				completedAtS: jumpAtS,
				jump: { kind: "departure", atS: jumpAtS, pos: lanePoint.pos, nose },
			},
		);
	}
	const holdAtDrop = holdAt(dropAtS);
	const approachS = Math.max(1, length(sub(drop.pos, holdAtDrop.pos)) / 2);
	const holdReachedS = dropAtS + approachS;
	if (gameTime < holdReachedS) {
		const hold = holdAt(gameTime);
		const u = smooth(clamp01((gameTime - dropAtS) / approachS));
		// Arrive at the hold already aligned to the station. Previously the nose
		// stayed on the interplanetary leg until this phase ended, then changed by
		// as much as 93.7 degrees in one 10 Hz authority tick.
		const approachAttitude = slerpAttitude(
			{ nose: drop.nose, up: drop.up },
			{ nose: hold.nose ?? drop.nose, up: hold.up ?? drop.up },
			u,
		);
		return withRoute(
			actor,
			"local-approach",
			{
				key: actor.key,
				pos: interpolate(drop.pos, hold.pos, u),
				vel: interpolate(drop.vel, hold.vel, u),
				...approachAttitude,
			},
			{
				...departureCommit,
				destinationStationId: selected.id,
				chargeAu: drop.chargeAu,
				pendingIntent,
				originBerthOccupied: false,
				workTicks: drop.workTicks,
			},
		);
	}

	const destinationNow = input.projectionSystem
		? frameInSystem(input.projectionSystem, selected.id, gameTime)
		: frameAt(record, selected.id, gameTime);
	const destinationInterior = stationInterior(
		destinationNow.station.type,
		STATION_GEOMETRY[destinationNow.station.type].aperturePlaneKm,
		destinationNow.station.berthSeed,
	);
	const request: ClearanceQueueRequest = {
		participant: { kind: "carrier", key: actor.key },
		readyAt: holdReachedS,
		hull: HULL_SPECS[actor.hullId].env,
	};
	const compatibleClearanceTimeline = timeline.filter((event) => {
		if (event.kind !== "clearance") return true;
		const hull = event.hull;
		return Boolean(
			hull &&
				destinationInterior.berths.some((berth) => berthFits(berth, hull)),
		);
	});
	const clearanceAtS = blockedUntil(
		compatibleClearanceTimeline,
		selected.id,
		"clearance",
		holdReachedS,
	);
	const occupied =
		input.occupiedByStation?.get(selected.id) ?? new Set<string>();
	if (gameTime < clearanceAtS || !Number.isFinite(clearanceAtS))
		return withRoute(actor, "clearance-queued", holdAt(gameTime), {
			...departureCommit,
			destinationStationId: selected.id,
			chargeAu: drop.chargeAu,
			queueRequest: request,
			pendingIntent,
			originBerthOccupied: false,
			workTicks: drop.workTicks,
		});
	const berthAssignmentKey = [
		record.index,
		actor.key,
		originStationId,
		selected.id,
		awayOrdinal,
		finalPhase,
		readyAtS,
	].join("|");
	input.berthCacheTouched?.add(berthAssignmentKey);
	const assignedBerthId = input.berthCache?.get(berthAssignmentKey);
	const assignedBerth = assignedBerthId
		? destinationInterior.berths.find(
				(candidate) =>
					candidate.id === assignedBerthId &&
					berthFits(candidate, HULL_SPECS[actor.hullId].env),
			)
		: null;
	const promotion = assignedBerth
		? {
				participant: { kind: "carrier" as const, key: actor.key },
				berthId: assignedBerth.id,
			}
		: clearancePromotion(
				[request],
				destinationInterior,
				occupied,
				clearanceAtS,
			);
	const berth = promotion
		? destinationInterior.berths.find(
				(candidate) => candidate.id === promotion.berthId,
			)
		: null;
	if (
		!berth ||
		promotion?.participant.kind !== "carrier" ||
		promotion.participant.key !== actor.key
	)
		return withRoute(actor, "clearance-queued", holdAt(gameTime), {
			...departureCommit,
			destinationStationId: selected.id,
			chargeAu: drop.chargeAu,
			queueRequest: request,
			pendingIntent,
			originBerthOccupied: false,
			workTicks: drop.workTicks,
		});
	if (!assignedBerth && berth && input.recordBerthAssignments !== false)
		input.berthCache?.set(berthAssignmentKey, berth.id);
	const queuedAtS = queuedLaneAtS(input, "arrival");
	const laneFrom = (notBeforeS?: number) =>
		blockedUntil(timeline, selected.id, "lane", clearanceAtS, {
			key: actor.key,
			movement: "arrival",
			notBeforeS,
			queuedAtS,
		});
	const approachFrom = (startS: number) => {
		const { frame, system } = frameAt(record, selected.id, startS);
		const holdRel = sub(
			trafficHoldProjection(system, selected.id, actor.key, startS).pos,
			placedBody(system, selected.id).pos,
		);
		const km = length(sub(scale(frame.axis, frame.planeKm + 1e-6), holdRel));
		const durationS = Math.max(
			CANONICAL_ROUTE_DT_S,
			(1.5 * km) / TRAFFIC_STATION_LOCAL_SPEED_KM_S,
		);
		return { startS, durationS, km };
	};
	let approach = approachFrom(input.committedArrivalAtS ?? laneFrom());
	let gaveWay: { startS: number; km: number; course: Yield } | null = null;
	for (;;) {
		const { startS, durationS, km } = approach;
		const turnAtS = Math.min(
			...timeline
				.filter(
					(event) =>
						event.priority &&
						event.stationId === selected.id &&
						event.fromS > startS &&
						event.fromS < startS + durationS &&
						event.fromS <= gameTime,
				)
				.map((event) => event.fromS),
		);
		if (turnAtS === Number.POSITIVE_INFINITY) break;
		const course = beginYield(approach, turnAtS);
		gaveWay = { startS, km, course };
		approach = approachFrom(laneFrom(Math.max(course.endS, queuedAtS ?? 0)));
	}
	const laneAtS = approach.startS;
	const terminalApproachS = approach.durationS;
	const entryAtS = laneAtS + terminalApproachS;
	const entryFrame = frameAt(record, selected.id, entryAtS);
	const entryRel = scale(
		entryFrame.frame.axis,
		entryFrame.frame.planeKm + 1e-6,
	);
	const arrival = beginArrival(
		entryFrame.frame,
		destinationInterior,
		berth,
		entryRel,
		entryAtS,
		{
			nose: scale(entryFrame.frame.axis, -1),
			up: slotBasis(entryFrame.frame).up,
		},
	);
	const arrivalEndS = entryAtS + arrival.durationS;

	const onApproach = (u: number, perS: number): TrafficProjection => {
		const current = frameAt(record, selected.id, gameTime);
		const body = placedBody(current.system, selected.id);
		const entryRel = scale(current.frame.axis, current.frame.planeKm + 1e-6);
		const hold = holdAt(gameTime);
		const holdRel = sub(hold.pos, body.pos);
		const entryAttitude = {
			nose: scale(current.frame.axis, -1),
			up: slotBasis(current.frame).up,
		};
		return {
			key: actor.key,
			pos: add(body.pos, interpolate(holdRel, entryRel, u)),
			vel: add(
				bodyVelocity(current.system, selected.id, gameTime),
				scale(sub(entryRel, holdRel), perS),
			),
			...slerpAttitude(
				{
					nose: hold.nose ?? entryAttitude.nose,
					up: hold.up ?? entryAttitude.up,
				},
				entryAttitude,
				u,
			),
		};
	};
	if (gameTime < laneAtS) {
		const backing = gaveWay && gameTime < gaveWay.course.endS ? gaveWay : null;
		const at = backing && yieldAt(backing.course, gameTime);
		const pose = at ? onApproach(at.u, at.perS) : holdAt(gameTime);
		return withRoute(actor, backing ? "yielding" : "lane-queued", pose, {
			...departureCommit,
			...(gaveWay ? { arrivalStartedAtS: gaveWay.startS } : {}),
			...(backing
				? {
						laneStartedAtS: backing.startS,
						apertureBusyUntilS: yieldClearsAtS(
							backing.course,
							backing.km,
							gameTime,
						),
					}
				: {}),
			destinationStationId: selected.id,
			terminalStationId: selected.id,
			laneEndsAtS: arrivalEndS,
			chargeAu: drop.chargeAu,
			pendingIntent,
			queueRequest: request,
			laneRequest: {
				participant: { kind: "carrier", key: actor.key },
				readyAt: clearanceAtS,
				kind: "arrival",
			},
			originBerthOccupied: false,
			workTicks: drop.workTicks,
			berthId: berth.id,
		});
	}

	if (gameTime < entryAtS) {
		const rawU = clamp01((gameTime - laneAtS) / terminalApproachS);
		return withRoute(
			actor,
			"arriving",
			onApproach(smooth(rawU), (6 * rawU * (1 - rawU)) / terminalApproachS),
			{
				...departureCommit,
				arrivalStartedAtS: laneAtS,
				destinationStationId: selected.id,
				terminalStationId: selected.id,
				laneStartedAtS: laneAtS,
				laneEndsAtS: arrivalEndS,
				chargeAu: drop.chargeAu,
				pendingIntent,
				queueRequest: request,
				laneRequest: {
					participant: { kind: "carrier", key: actor.key },
					readyAt: clearanceAtS,
					kind: "arrival",
				},
				originBerthOccupied: false,
				workTicks: drop.workTicks,
				berthId: berth.id,
			},
		);
	}

	if (gameTime < arrivalEndS) {
		const current = frameAt(record, selected.id, gameTime);
		const body = placedBody(current.system, selected.id);
		const u = arrivalProgress(arrival, gameTime);
		const rel = arrivalRel(arrival, u, current.pose.phaseRad);
		const spin = STATION_GEOMETRY[current.station.type].spins
			? (2 * Math.PI * current.station.spinRpm) / 60
			: 0;
		return withRoute(
			actor,
			"arriving",
			{
				key: actor.key,
				pos: add(body.pos, rel),
				vel: add(
					bodyVelocity(current.system, selected.id, gameTime),
					arrivalRelVelocity(arrival, u, current.pose.phaseRad, spin),
				),
				...arrivalAttitude(arrival, u, current.pose.phaseRad),
			},
			{
				...departureCommit,
				apertureBusyUntilS: arrivalEndS,
				arrivalStartedAtS: laneAtS,
				destinationStationId: selected.id,
				terminalStationId: selected.id,
				laneStartedAtS: laneAtS,
				laneEndsAtS: arrivalEndS,
				chargeAu: drop.chargeAu,
				pendingIntent,
				queueRequest: request,
				laneRequest: {
					participant: { kind: "carrier", key: actor.key },
					readyAt: clearanceAtS,
					kind: "arrival",
				},
				originBerthOccupied: false,
				workTicks: drop.workTicks,
				berthId: berth.id,
			},
		);
	}

	return withRoute(
		actor,
		finalPhase,
		parkedTrafficProjection(
			destinationNow.system,
			selected.id,
			berth.id,
			actor,
			gameTime,
		),
		{
			...departureCommit,
			arrivalStartedAtS: laneAtS,
			destinationStationId: finalPhase === "docked-away" ? selected.id : null,
			terminalStationId: selected.id,
			chargeAu: HULL_SPECS[actor.hullId].chargeAu,
			pendingIntent,
			queueRequest: request,
			laneRequest: {
				participant: { kind: "carrier", key: actor.key },
				readyAt: clearanceAtS,
				kind: "arrival",
			},
			originBerthOccupied: false,
			workTicks: drop.workTicks,
			berthId: berth.id,
			completedAtS: arrivalEndS,
		},
	);
}

interface TrafficVisitInput {
	record: SystemRecord;
	actor: TrafficActor;
	gameTime: number;
	playerTimeline?: readonly TrafficArbitrationEvent[];
	occupiedByStation?: ReadonlyMap<string, ReadonlySet<string>>;
	cruiseCache?: TrafficCruiseCache;
	berthCache?: TrafficBerthCache;
	berthCacheTouched?: Set<string>;
	recordBerthAssignments?: boolean;
	projectionSystem?: System;
	departureAtS: number;
	launchReadyAtS: number;
	awayOrdinal: number;
	desired: "parked" | "away";
	desiredBoundaryS: number;
	/** A return may continue past this boundary, but may not begin after it. */
	returnStartBeforeS?: number;
	homeBerthId?: string;
	outboundDepartureAtS?: number;
	outboundArrivalAtS?: number;
	returnDepartureAtS?: number;
	returnArrivalAtS?: number;
	queuedLane?: SystemTrafficAuthorityInput["queuedLane"];
	cruiseBudget?: { remainingTicks: number };
}

function projectTrafficVisit(
	input: TrafficVisitInput,
): SystemTrafficProjection {
	const { record, actor, gameTime } = input;
	const timeline = input.playerTimeline ?? [];
	const departureAtS = input.departureAtS;
	const returnReadyAtS = departureAtS + actor.schedule.awayS;
	const homeNow = input.projectionSystem
		? frameInSystem(input.projectionSystem, actor.homeStationId, gameTime)
		: frameAt(record, actor.homeStationId, gameTime);
	const homeInterior = stationInterior(
		homeNow.station.type,
		STATION_GEOMETRY[homeNow.station.type].aperturePlaneKm,
		homeNow.station.berthSeed,
	);
	// One binding: the collection indexed and the length it is taken modulo must
	// be the same subset, and two calls do not say so.
	const homeTrafficBerths = trafficBerths(homeInterior);
	const homeBerth = input.homeBerthId
		? homeInterior.berths.find((berth) => berth.id === input.homeBerthId)
		: homeTrafficBerths[actor.ordinal % homeTrafficBerths.length];
	if (!homeBerth)
		throw new Error(
			`no home berth ${input.homeBerthId} at ${actor.homeStationId}`,
		);
	const markVisit = (
		projection: SystemTrafficProjection,
		commitments: Partial<SystemTrafficProjection> = {},
	): SystemTrafficProjection => ({
		...projection,
		visitDepartureAtS: input.departureAtS,
		visitLaunchReadyAtS: input.launchReadyAtS,
		visitAwayOrdinal: input.awayOrdinal,
		visitHomeBerthId: homeBerth.id,
		...commitments,
	});

	const returnIntent =
		input.desired === "parked" && gameTime >= input.desiredBoundaryS
			? { desired: "parked" as const, readyAt: input.desiredBoundaryS }
			: null;
	const outbound = projectTrafficLeg({
		record,
		actor,
		gameTime,
		timeline,
		occupiedByStation: input.occupiedByStation,
		cruiseCache: input.cruiseCache,
		berthCache: input.berthCache,
		berthCacheTouched: input.berthCacheTouched,
		recordBerthAssignments: input.recordBerthAssignments,
		projectionSystem: input.projectionSystem,
		originStationId: actor.homeStationId,
		originBerthId: homeBerth.id,
		destinationStationId: null,
		readyAtS: input.launchReadyAtS,
		awayOrdinal: input.awayOrdinal,
		finalPhase: "docked-away",
		pendingIntent: returnIntent,
		committedDepartureAtS: input.outboundDepartureAtS,
		committedArrivalAtS: input.outboundArrivalAtS,
		queuedLane: input.queuedLane,
		cruiseBudget: input.cruiseBudget,
	});
	const outboundCommitments = {
		visitOutboundDepartureAtS: outbound.departureStartedAtS,
		visitOutboundArrivalAtS: outbound.arrivalStartedAtS,
	};
	if (outbound.phase === "abstract-away" && gameTime >= returnReadyAtS)
		return markVisit(
			withRoute(
				actor,
				"parked-home",
				parkedTrafficProjection(
					homeNow.system,
					actor.homeStationId,
					homeBerth.id,
					actor,
					gameTime,
				),
				{
					berthId: homeBerth.id,
					terminalStationId: actor.homeStationId,
					completedAtS: returnReadyAtS,
				},
			),
			outboundCommitments,
		);
	const returnStartS =
		outbound.phase === "docked-away" && outbound.completedAtS !== undefined
			? Math.max(returnReadyAtS, outbound.completedAtS + TRAFFIC_MIN_DOCKED_S)
			: Number.POSITIVE_INFINITY;
	const returnWasCommitted =
		input.desired === "parked" ||
		(input.returnStartBeforeS !== undefined &&
			returnStartS < input.returnStartBeforeS);
	if (gameTime < returnStartS) return markVisit(outbound, outboundCommitments);
	if (
		outbound.phase !== "docked-away" ||
		!returnWasCommitted ||
		!outbound.destinationStationId ||
		!outbound.berthId ||
		outbound.completedAtS === undefined
	)
		return markVisit(outbound, outboundCommitments);

	const returned = projectTrafficLeg({
		record,
		actor,
		gameTime,
		timeline,
		occupiedByStation: input.occupiedByStation,
		cruiseCache: input.cruiseCache,
		berthCache: input.berthCache,
		berthCacheTouched: input.berthCacheTouched,
		recordBerthAssignments: input.recordBerthAssignments,
		projectionSystem: input.projectionSystem,
		originStationId: outbound.destinationStationId,
		originBerthId: outbound.berthId,
		destinationStationId: actor.homeStationId,
		readyAtS: returnStartS,
		awayOrdinal: input.awayOrdinal,
		finalPhase: "parked-home",
		pendingIntent:
			input.desired === "away"
				? { desired: "away", readyAt: input.desiredBoundaryS }
				: null,
		committedDepartureAtS: input.returnDepartureAtS,
		committedArrivalAtS: input.returnArrivalAtS,
		queuedLane: input.queuedLane,
		cruiseBudget: input.cruiseBudget,
	});
	return markVisit(returned, {
		...outboundCommitments,
		visitReturnDepartureAtS: returned.departureStartedAtS,
		visitReturnArrivalAtS: returned.arrivalStartedAtS,
	});
}

/**
 * Project one complete home-owned visit. The base schedule supplies intent;
 * active traversal never reverses or teleports when that intent changes.
 */
export interface SystemTrafficProjectionInput {
	record: SystemRecord;
	actor: TrafficActor;
	gameTime: number;
	playerTimeline?: readonly TrafficArbitrationEvent[];
	occupiedByStation?: ReadonlyMap<string, ReadonlySet<string>>;
	projectionSystem?: System;
	haulerVoyages?: readonly TrafficHaulerVoyage[];
}

export interface SystemTrafficAuthorityInput
	extends SystemTrafficProjectionInput {
	cruiseCache?: TrafficCruiseCache;
	lanePointArrivalCache?: TrafficLanePointArrivalCache;
	berthCache?: TrafficBerthCache;
	berthCacheTouched?: Set<string>;
	/** False for an arbitration preview which must not commit a berth. */
	recordBerthAssignments?: boolean;
	/** Fixed canonical replay budget used only by incremental cache warm-up. */
	cruiseTickBudget?: number;
	queuedLane?: { movement: "arrival" | "launch"; atS: number };
	/** Continue this already-authoritative visit instead of reselecting by intent. */
	activeVisit?: {
		departureAtS: number;
		launchReadyAtS: number;
		awayOrdinal: number;
		homeBerthId?: string;
		outboundDepartureAtS?: number;
		outboundArrivalAtS?: number;
		returnDepartureAtS?: number;
		returnArrivalAtS?: number;
	};
}

function projectSystemTrafficActorWithCaches(
	input: SystemTrafficAuthorityInput,
): SystemTrafficProjection {
	if (input.haulerVoyages) return projectHaulerInSystem(input);
	const cruiseBudget = budgetOf(input.cruiseTickBudget);
	const visitInput = { ...input, cruiseBudget };
	if (input.activeVisit)
		return projectTrafficVisit({
			...visitInput,
			departureAtS: input.activeVisit.departureAtS,
			launchReadyAtS: input.activeVisit.launchReadyAtS,
			awayOrdinal: input.activeVisit.awayOrdinal,
			homeBerthId: input.activeVisit.homeBerthId,
			outboundDepartureAtS: input.activeVisit.outboundDepartureAtS,
			outboundArrivalAtS: input.activeVisit.outboundArrivalAtS,
			returnDepartureAtS: input.activeVisit.returnDepartureAtS,
			returnArrivalAtS: input.activeVisit.returnArrivalAtS,
			desired:
				input.gameTime <
				input.activeVisit.departureAtS + input.actor.schedule.awayS
					? "away"
					: "parked",
			desiredBoundaryS:
				input.activeVisit.departureAtS + input.actor.schedule.awayS,
		});
	// The world begins with the authored home roster. Schedule arithmetic has a
	// mathematically valid negative cycle before the first departure, but it is
	// not a physical visit and must never replace that initial parked state.
	if (input.gameTime < input.actor.schedule.departureAtS)
		return projectParkedTrafficActor({
			actor: input.actor,
			gameTime: input.gameTime,
			projectionSystem:
				input.projectionSystem ?? systemAt(input.record, input.gameTime),
		});
	const schedule = trafficScheduleAt(input.actor, input.gameTime);
	const departureAtS =
		schedule.desired === "away"
			? schedule.boundaryS
			: schedule.boundaryS - input.actor.schedule.awayS;
	if (schedule.desired === "parked") {
		const priorDepartureAtS = departureAtS - input.actor.schedule.cycleS;
		const prior =
			priorDepartureAtS >= input.actor.schedule.departureAtS
				? projectTrafficVisit({
						...visitInput,
						departureAtS: priorDepartureAtS,
						launchReadyAtS: priorDepartureAtS,
						awayOrdinal: schedule.awayOrdinal - 1,
						desired: "parked",
						desiredBoundaryS: priorDepartureAtS + input.actor.schedule.awayS,
					})
				: null;
		if (prior && prior.phase !== "parked-home") return prior;
		return projectTrafficVisit({
			...visitInput,
			departureAtS,
			launchReadyAtS: Math.max(
				departureAtS,
				prior?.completedAtS !== undefined
					? prior.completedAtS + TRAFFIC_MIN_DOCKED_S
					: departureAtS,
			),
			awayOrdinal: schedule.awayOrdinal,
			desired: "parked",
			desiredBoundaryS: schedule.boundaryS,
			homeBerthId: prior?.berthId ?? undefined,
		});
	}

	const previousDepartureAtS = departureAtS - input.actor.schedule.cycleS;
	const previous =
		previousDepartureAtS >= input.actor.schedule.departureAtS
			? projectTrafficVisit({
					...visitInput,
					departureAtS: previousDepartureAtS,
					launchReadyAtS: previousDepartureAtS,
					awayOrdinal: schedule.awayOrdinal - 1,
					desired: "away",
					desiredBoundaryS: schedule.boundaryS,
					returnStartBeforeS: schedule.boundaryS,
				})
			: null;
	if (previous && previous.phase !== "parked-home") return previous;

	return projectTrafficVisit({
		...visitInput,
		departureAtS,
		launchReadyAtS: Math.max(
			departureAtS,
			previous?.completedAtS !== undefined
				? previous.completedAtS + TRAFFIC_MIN_DOCKED_S
				: departureAtS,
		),
		awayOrdinal: schedule.awayOrdinal,
		desired: "away",
		desiredBoundaryS: schedule.boundaryS,
		homeBerthId: previous?.berthId ?? undefined,
	});
}

/** Pure route projection: deterministic output with no authority/cache writes. */
export function projectSystemTrafficActor(
	input: SystemTrafficProjectionInput,
): SystemTrafficProjection {
	return projectSystemTrafficActorWithCaches(input);
}

/** Stateful authority wrapper which owns bounded replay and berth-decision caches. */
export function projectSystemTrafficAuthority(
	input: SystemTrafficAuthorityInput,
): SystemTrafficProjection {
	return projectSystemTrafficActorWithCaches(input);
}

/** A Lane point arrival's start: fixed for its voyage, so held per visit. */
interface LanePointArrivalStart {
	initial: TrafficCruiseState;
	hold: Vec3;
	parentId: RouteDestinationCandidate["parentId"];
}

/** Bounded to 256 arrivals by deterministic oldest-entry eviction. */
export type TrafficLanePointArrivalCache = Map<string, LanePointArrivalStart>;

function lanePointArrivalStart(
	input: SystemTrafficAuthorityInput,
	v: TrafficHaulerVoyage,
	lanePointUp: Vec3,
): LanePointArrivalStart {
	const lanePoint = v.arrival;
	const startAtS = lanePoint.atS + JUMP_CHARGE_S;
	const cache = input.lanePointArrivalCache;
	const cacheKey = `${input.record.index}|${input.actor.key}|${v.home}|${v.stationId}|${v.awayOrdinal}|${startAtS}`;
	const cached = cache?.get(cacheKey);
	if (cached) return cached;
	const system = systemAt(input.record, startAtS);
	const hold = trafficHoldProjection(
		system,
		v.stationId,
		input.actor.key,
		startAtS,
	);
	const station = stationOf(system, v.stationId);
	const guidance = beginCruiseGuidance({
		from: lanePoint.pos,
		target: { id: v.stationId, pos: hold.pos },
		masses: massesFromSystem(system, startAtS),
		targetParentId: station.parentId,
	});
	const start: LanePointArrivalStart = {
		initial: {
			phase: guidance.error ? "blocked" : "cruise",
			pos: lanePoint.pos,
			vel: { x: 0, y: 0, z: 0 },
			nose: lanePoint.nose,
			up: lanePointUp,
			chargeAu: lanePoint.chargeAu,
			startedAtS: startAtS,
			atS: startAtS,
			workTicks: 0,
			guidance: guidance.guidance,
			blockedById: guidance.error?.blockerId,
			initialPhase: guidance.error ? "blocked" : "cruise",
			initialBlockedById: guidance.error?.blockerId,
		},
		hold: hold.pos,
		parentId: station.parentId,
	};
	if (cache) {
		if (cache.size >= 256) {
			const oldest = cache.keys().next().value;
			if (oldest !== undefined) cache.delete(oldest);
		}
		cache.set(cacheKey, start);
	}
	return start;
}

/** A Lane point-origin leg enters the station-origin cruise/terminal law. */
function projectLanePointArrival(
	input: SystemTrafficAuthorityInput,
	v: TrafficHaulerVoyage,
): SystemTrafficProjection {
	const lanePoint = v.arrival;
	const lanePointUp = normal(
		{ x: lanePoint.nose.y, y: -lanePoint.nose.x, z: 0 },
		{ x: 0, y: 1, z: 0 },
	);
	const jump = {
		kind: "arrival" as const,
		atS: lanePoint.atS,
		pos: lanePoint.pos,
		nose: lanePoint.nose,
	};
	if (input.gameTime < lanePoint.atS + JUMP_CHARGE_S) {
		// #1006: the hull comes **through** the ring rather than being found
		// inside it. It starts aft of the point, eases across the plane, and is at
		// rest on the point at `atS + crossS` — well inside the hold — so the leg
		// that follows begins from the position and velocity it has always begun
		// from and no downstream time moves.
		const distance = crossingLeadKm(input.actor.hullId);
		const ageS = input.gameTime - lanePoint.atS;
		return withRoute(
			input.actor,
			"lane-point-hold",
			{
				key: input.actor.key,
				pos: add(
					lanePoint.pos,
					emergenceOffset("arrival", ageS, distance, lanePoint.nose),
				),
				vel: emergenceVelocity("arrival", ageS, distance, lanePoint.nose),
				nose: lanePoint.nose,
				up: lanePointUp,
			},
			{ chargeAu: lanePoint.chargeAu, originBerthOccupied: false, jump },
		);
	}
	const start = lanePointArrivalStart(input, v, lanePointUp);
	const result = projectTrafficFlight(
		{
			...input,
			timeline: input.playerTimeline ?? [],
			originStationId: "traffic-lane-point",
			originBerthId: "",
			destinationStationId: v.stationId,
			readyAtS: lanePoint.atS,
			awayOrdinal: v.awayOrdinal,
			finalPhase: v.home ? "parked-home" : "docked-away",
			pendingIntent:
				!v.home && input.gameTime >= v.parkedBoundaryS
					? { desired: "parked", readyAt: v.parkedBoundaryS }
					: null,
			committedArrivalAtS: v.home
				? input.activeVisit?.returnArrivalAtS
				: input.activeVisit?.outboundArrivalAtS,
			cruiseBudget: budgetOf(input.cruiseTickBudget),
		},
		{ id: v.stationId, fits: true, hold: start.hold, parentId: start.parentId },
		start.initial,
		{},
	);
	return { ...result, jump };
}

/**
 * The ring of an arrival that has not happened yet (#1006): the crossing's
 * build-up, published `CROSSING.openS` before the instant so a watcher sees
 * space open before anything comes through it. The hauler still has no place in
 * this system — `hyperspace-away`, and `present: false` where it is absent — so
 * no hull, contact or collision comes with the ring, which is drawn from a
 * `jump` alone.
 */
const imminentArrivalJump = (
	v: TrafficHaulerVoyage,
	gameTime: number,
): SystemTrafficProjection["jump"] => {
	const ageS = gameTime - v.arrival.atS;
	return ageS < 0 && ageS >= -CROSSING.openS
		? {
				kind: "arrival",
				atS: v.arrival.atS,
				pos: v.arrival.pos,
				nose: v.arrival.nose,
			}
		: undefined;
};

/** A hauler in another system: it has no place in this one. */
const absentHauler = (
	actor: TrafficActor,
	jump?: SystemTrafficProjection["jump"],
): SystemTrafficProjection =>
	withRoute(
		actor,
		"hyperspace-away",
		{ key: actor.key, pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 } },
		{
			originBerthOccupied: false,
			present: false,
			...(jump ? { jump } : {}),
		},
	);

/** Stamp a hauler projection with the identity of the visit it belongs to. */
function markVisit(
	r: SystemTrafficProjection,
	v: TrafficHaulerVoyage,
	activeVisit: SystemTrafficAuthorityInput["activeVisit"],
): SystemTrafficProjection {
	return {
		...r,
		visitDepartureAtS: v.departureAtS,
		visitLaunchReadyAtS: activeVisit?.launchReadyAtS ?? v.departureAtS,
		visitAwayOrdinal: v.awayOrdinal,
		visitHomeBerthId: activeVisit?.homeBerthId,
		visitOutboundDepartureAtS: v.home
			? (r.departureStartedAtS ?? activeVisit?.outboundDepartureAtS)
			: activeVisit?.outboundDepartureAtS,
		visitOutboundArrivalAtS: v.home
			? activeVisit?.outboundArrivalAtS
			: r.arrivalStartedAtS,
		visitReturnDepartureAtS: v.home
			? activeVisit?.returnDepartureAtS
			: r.departureStartedAtS,
		visitReturnArrivalAtS: v.home
			? r.arrivalStartedAtS
			: activeVisit?.returnArrivalAtS,
	};
}

/** What a finished home voyage hands the next one: its berth and earliest relaunch. */
interface HomeVoyageCarry {
	readyAtS: number;
	berthId?: string;
}

/** Out from the home berth to the Lane point, and back in from it. */
function projectHomeVoyage(
	input: SystemTrafficAuthorityInput,
	v: TrafficHaulerVoyage,
	carry: HomeVoyageCarry,
): { projection: SystemTrafficProjection } | { carry: HomeVoyageCarry } {
	const { actor, gameTime } = input;
	const sys = input.projectionSystem ?? systemAt(input.record, gameTime);
	const station = stationOf(sys, v.stationId);
	const berths = fittingTrafficBerths(
		stationInterior(
			station.type,
			STATION_GEOMETRY[station.type].aperturePlaneKm,
			station.berthSeed,
		),
		HULL_SPECS[actor.hullId].env,
	);
	const berth =
		input.activeVisit?.homeBerthId ??
		carry.berthId ??
		berths[actor.ordinal % berths.length].id;
	const outgoing = projectTrafficLeg({
		...input,
		timeline: input.playerTimeline ?? [],
		originStationId: v.stationId,
		originBerthId: berth,
		destinationStationId: null,
		readyAtS: Math.max(
			input.activeVisit?.launchReadyAtS ?? v.departureAtS,
			carry.readyAtS,
		),
		awayOrdinal: v.awayOrdinal,
		finalPhase: "docked-away",
		pendingIntent:
			gameTime >= v.parkedBoundaryS
				? { desired: "parked", readyAt: v.parkedBoundaryS }
				: null,
		endLanePoint: v.departure,
		committedDepartureAtS: input.activeVisit?.outboundDepartureAtS,
		cruiseBudget: budgetOf(input.cruiseTickBudget),
	});
	if (outgoing.phase !== "hyperspace-away" || gameTime < v.arrival.atS) {
		// The ring the departing hauler left has closed long before its return is
		// imminent; until it has, that one is what this system is shown, and the
		// return's opening must not cut it short.
		const jump = imminentArrivalJump(v, gameTime);
		const departureLive =
			outgoing.jump !== undefined &&
			gameTime - outgoing.jump.atS < CROSSING.windowEndS;
		const marked = markVisit(outgoing, v, input.activeVisit);
		return {
			projection: jump && !departureLive ? { ...marked, jump } : marked,
		};
	}
	const arrived = projectLanePointArrival(input, v);
	const nextDeparture = v.departureAtS + actor.schedule.cycleS;
	if (
		gameTime <
			Math.max(
				nextDeparture,
				(arrived.completedAtS ?? nextDeparture) + TRAFFIC_MIN_DOCKED_S,
			) ||
		arrived.phase !== "parked-home" ||
		input.activeVisit
	)
		return {
			projection: markVisit(
				{ ...arrived, visitHomeBerthId: arrived.berthId ?? berth },
				v,
				input.activeVisit,
			),
		};
	return {
		carry: {
			readyAtS: (arrived.completedAtS ?? 0) + TRAFFIC_MIN_DOCKED_S,
			berthId: arrived.berthId ?? undefined,
		},
	};
}

/**
 * In from the Lane point to the destination berth, and out again once the
 * parked boundary and the minimum dwell have both passed. Null hands the
 * query on to the next voyage: this one has not arrived yet, or it has
 * already left and is not the last.
 */
function projectAwayVoyage(
	input: SystemTrafficAuthorityInput,
	v: TrafficHaulerVoyage,
	isLast: boolean,
): SystemTrafficProjection | null {
	if (input.gameTime < v.arrival.atS) {
		// The ring opens ahead of the hauler; the hauler itself is still elsewhere.
		const jump = imminentArrivalJump(v, input.gameTime);
		return jump ? absentHauler(input.actor, jump) : null;
	}
	const arrived = projectLanePointArrival(input, v);
	if (
		arrived.phase !== "docked-away" ||
		arrived.completedAtS === undefined ||
		!arrived.berthId
	)
		return markVisit(arrived, v, input.activeVisit);
	const readyAtS = Math.max(
		v.parkedBoundaryS,
		arrived.completedAtS + TRAFFIC_MIN_DOCKED_S,
	);
	if (input.gameTime < readyAtS)
		return markVisit(arrived, v, input.activeVisit);
	const outgoing = projectTrafficLeg({
		...input,
		timeline: input.playerTimeline ?? [],
		originStationId: v.stationId,
		originBerthId: arrived.berthId,
		destinationStationId: null,
		readyAtS,
		awayOrdinal: v.awayOrdinal,
		finalPhase: "parked-home",
		pendingIntent: null,
		endLanePoint: v.departure,
		committedDepartureAtS: input.activeVisit?.returnDepartureAtS,
		cruiseBudget: budgetOf(input.cruiseTickBudget),
	});
	return outgoing.phase !== "hyperspace-away" || isLast
		? markVisit(outgoing, v, input.activeVisit)
		: null;
}

/** Current-system half only. Earlier unfinished visits remain non-preemptive. */
function projectHaulerInSystem(
	input: SystemTrafficAuthorityInput,
): SystemTrafficProjection {
	const { actor, gameTime } = input;
	const parked = () =>
		projectParkedTrafficActor({
			...input,
			projectionSystem:
				input.projectionSystem ?? systemAt(input.record, gameTime),
		});
	const voyages = input.haulerVoyages ?? [];
	if (!voyages.length && systemIndexOfKey(actor.key) === input.record.index)
		return parked();
	let carry: HomeVoyageCarry = { readyAtS: 0 };
	for (const v of voyages) {
		if (input.activeVisit && v.awayOrdinal !== input.activeVisit.awayOrdinal)
			continue;
		if (v.home) {
			if (gameTime < v.departureAtS) return parked();
			const step = projectHomeVoyage(input, v, carry);
			if ("projection" in step) return step.projection;
			carry = step.carry;
		} else {
			const projection = projectAwayVoyage(
				input,
				v,
				v === voyages[voyages.length - 1],
			);
			if (projection) return projection;
		}
	}
	if (voyages.some((v) => v.home) && gameTime < actor.schedule.departureAtS)
		return parked();
	return absentHauler(actor);
}
