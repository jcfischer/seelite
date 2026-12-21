import {
	PLANET_APPROACH_RADIUS,
	planetApproachEntryTime,
} from "./planet-approach-boundary";
import { ASSIST_CAP_KMS } from "./sim";
import { AU_KM } from "./units";
import { type Vec3, add, dot, length, lengthSq, scale, sub } from "./vec3";

/**
 * The tunable half of the spec — §2's speed law and §3's arrival.
 *
 * An object rather than module constants because the renderer hands the player
 * live dials over it. A module constant would make retuning a rebuild, and a
 * comparison ("is 23 c better than 20?") something you do from memory across
 * two sessions rather than by pressing a key twice.
 */
export interface CruiseParams {
	vMaxKms: number;
	exponent: number;
	dRefKm: number;
	vMinKms: number;
	dropRadiusKm: number;
	dropSpeedKms: number;
	vicinityKm: number;
	approachLeadS: number;
}

/**
 * The figures **as flown**, which is what #14 was for.
 *
 * #10 §10 said in as many words that every number in it was derived rather than
 * felt, and named the exponent and the 68-second leg as the two most likely to
 * be wrong. Four sessions with the principal settled both:
 *
 * - **`exponent: 0.60`**, from "not sure where it should be, 0.6 or 0.75, but
 *   definitely not higher". The spec derived 0.75. It matters less than it did,
 *   because the approach clamp now governs everything inside `vicinityKm` —
 *   the exponent shapes the mid-flight stretch, not the arrival.
 * - **`vMaxKms: 23 c`**, from "nudge it so that time is slightly less than
 *   60 s", measured against §2.3's own 1.3 AU typical leg:
 *   `scripts/measure-cruise-pacing.ts` puts that pair at 59.0 s with the clamp
 *   in force. The spec predicted 23 c for a 60-second leg and then rounded to
 *   20 c on the grounds that the figure would be tuned by flying; it was, and
 *   the prediction was right.
 *
 * §2.3's table is still checkable as *the spec's* claim — `tests/cruise.test.ts`
 * keeps its parameters as a fixture and asserts the table against them, so
 * retuning the defaults cannot quietly restate what #10 argued.
 */
export const DEFAULT_CRUISE: CruiseParams = {
	vMaxKms: 23 * 299792.458,
	exponent: 0.6,
	dRefKm: 0.5 * AU_KM,
	vMinKms: 100,
	dropRadiusKm: 50,
	dropSpeedKms: 200,
	vicinityKm: 1e4,
	approachLeadS: 3,
};

/** §7: passive regeneration, ~1 AU/min, in AU per second. The anti-stranding
 *  rule, and not optional. */
export const CHARGE_REGEN_AU_PER_S = 1 / 60;
/** §7: one unit of charge per AU travelled in cruise — distance, not time. */
export const CHARGE_PER_AU = 1;

/**
 * §8.1's rule: sub-step whenever a step would cover more than this fraction of
 * the distance to the nearest thing that matters.
 *
 * "Nearest thing that matters" is the smaller of the nearest mass and the
 * selected target, which is a refinement on the spec: §8.1 writes `0.1·d`
 * against the speed law's `d`, which is the mass distance. Using only that
 * steps clean past a *station* — the drop-out's own threshold — because a
 * station sits beside its planet and the planet's distance says the step is
 * fine. The failure is the one §9.4 is written to catch, so the fix belongs
 * here rather than in the test.
 */
export const SUBSTEP_FRACTION = 0.1;

/**
 * How many sub-steps one frame may take before the loop gives up on the rest
 * of that frame.
 *
 * The cap exists because the sub-step rule is a *fraction* of the remaining
 * distance, so flying straight into a mass converges geometrically and never
 * terminates on its own: the ship gets closer forever and each frame needs more
 * sub-steps than the last. 96 is far above what any real approach uses — a
 * 6 AU leg at 0.1 s frames peaks in single digits — so hitting it means the
 * player is pointed at a planet with the throttle open, where the honest
 * behaviour is to stop rather than to spend the frame budget arriving nowhere.
 */
export const MAX_SUBSTEPS = 96;

/**
 * How close to a body's surface cruise is allowed, as a multiple of its radius.
 *
 * Crossing it drops the ship into normal flight where it is, rather than
 * letting it continue. This is not in #10 — it is what flying the prototype
 * turned up: the speed law slows an approach asymptotically and there is no
 * collision, so a ship pointed at a planet crawls *inside* it, and the
 * principal found that the fastest way to shed speed near a station was to fly
 * through its planet a few times. A body has to be an obstacle for the
 * nearest-mass law to read as gravity rather than as an exploit.
 *
 * 1.05 rather than 1.0 so the drop happens just clear of the surface: the far
 * layer hands a body over at `HANDOFF_KM`, and dropping *at* the surface would
 * leave the ship inside a sphere it is being drawn the inside of.
 *
 * **#30: the body a selected target orbits is exempt from this, and guards at
 * an absolute standoff above its true surface instead — `HOST_CLEARANCE_KM`.**
 * The margin scales the clearance to the *obstacle*, and `system.ts` puts a
 * station 400–2,000 km above its planet.
 * What decides whether a distant ship can reach one in a straight line is the
 * station's offset **across** the line of sight — an inbound leg at 1 AU is
 * effectively parallel — and between `radius` and `1.05 × radius` that offset
 * is clear space this shell nonetheless claims. Flown over 200 systems, that
 * band cost **36 of the 249 legs whose station was clear of its host**: the
 * sweep fired against the planet thousands of kilometres short, at thousands
 * of km/s.
 *
 * The host is still an obstacle — a station genuinely behind its planet is
 * still stopped, which is 26% of legs — and the exemption is scoped to that one
 * body. Every other mass keeps the margin, or selecting a station would turn
 * the whole system permeable.
 *
 * "Keeps the margin" is about a ship approaching from outside it. What the
 * guard promises a ship already inside is narrower — §12.2.
 *
 * The host is not dropped *at* its true surface, though: the paragraph above
 * is the reason for 1.05 rather than 1.0, and it does not stop being true for
 * the body a station orbits — a ship left exactly on a sphere it is being drawn the inside
 * of is the failure that margin exists to avoid. It gets `HOST_CLEARANCE_KM`
 * instead, which is absolute rather than proportional and therefore cannot grow
 * into the altitude a station is placed at.
 *
 * Rejected alongside it, with the numbers in `in-system-travel.md` §12.1: an
 * absolute `radius + 300 km` clearance (96% of clear legs against 98%, and a
 * second constant to size); exempting the host entirely (100% arrival, by
 * flying up to 6,900 km inside the planet on 22% of legs); and letting the drop
 * sphere win where it lies nearer along the ray (measured a no-op — an
 * unreachable station is never nearer, it is *behind*).
 */
export const SURFACE_MARGIN = 1.05;

/**
 * How far clear of the **host's** surface cruise stops, km.
 *
 * The same job `SURFACE_MARGIN` does for scenery — keep the ship off a sphere
 * it is being drawn the inside of — sized absolutely so it cannot scale into
 * the 400–2,000 km a station orbits at.
 *
 * 5 km is 500× `NEAR_NEAR_KM`, the near camera's 10 m near plane, which is what
 * the clearance has to beat for the surface not to be drawn through the
 * cockpit. Sweeping it against the corpus, 5 and 20 km cost nothing and 50 km
 * costs two of 249 clear legs, so it is set at the small end of the range that
 * does the job rather than at the largest that seemed harmless.
 *
 * An absolute clearance for *every* body was #30's candidate 1 and lost: sized
 * for the whole corpus it has to clear a station's altitude everywhere, and at
 * 300 km it still left 4% of clear legs stopping against their host. Scoped to
 * the one body that is exempt from the shell, it has only to be small.
 */
export const HOST_CLEARANCE_KM = 5;

/** Anything the speed law keys off: §2 counts stars and planets, and
 *  deliberately not moons, stations or belts (§2.1). */
export interface Mass {
	id: string;
	kind?: string;
	pos: Vec3;
	radiusKm: number;
	vel?: Vec3;
	accelerationBoundKms2?: number;
}

/** The live cruise guard radius for a body, before sweep allowance. */
export const liveGuardRadiusKm = (
	mass: Mass,
	targetParentId: string | null | undefined,
): number =>
	mass.kind === "planet"
		? mass.radiusKm * PLANET_APPROACH_RADIUS
		: mass.id === targetParentId
			? mass.radiusKm + HOST_CLEARANCE_KM
			: mass.radiusKm * SURFACE_MARGIN;
/**
 * The nearest of them, and how far it is — surface-agnostic, centre to centre.
 *
 * Returns `null` for an empty list rather than an infinity, so the caller has
 * to say what "nothing is near" means for it. For the speed law that is the
 * cap; for the HUD it is a blank field.
 */
export function nearestMass(
	pos: Vec3,
	masses: readonly Mass[],
): { id: string; km: number } | null {
	let bestId: string | null = null;
	let bestSq = Number.POSITIVE_INFINITY;
	for (const m of masses) {
		const dx = pos.x - m.pos.x;
		const dy = pos.y - m.pos.y;
		const dz = pos.z - m.pos.z;
		const sq = dx * dx + dy * dy + dz * dz;
		if (sq < bestSq) {
			bestSq = sq;
			bestId = m.id;
		}
	}
	return bestId === null ? null : { id: bestId, km: Math.sqrt(bestSq) };
}

function nearestMovingMass(
	pos: Vec3,
	masses: readonly Mass[],
	elapsed: number,
): { id: string; km: number } | null {
	let bestId: string | null = null;
	let bestSq = Number.POSITIVE_INFINITY;
	for (const mass of masses) {
		const vx = mass.vel?.x ?? 0;
		const vy = mass.vel?.y ?? 0;
		const vz = mass.vel?.z ?? 0;
		const dx = pos.x - (mass.pos.x + vx * elapsed);
		const dy = pos.y - (mass.pos.y + vy * elapsed);
		const dz = pos.z - (mass.pos.z + vz * elapsed);
		const sq = dx * dx + dy * dy + dz * dz;
		if (sq < bestSq) {
			bestSq = sq;
			bestId = mass.id;
		}
	}
	return bestId === null ? null : { id: bestId, km: Math.sqrt(bestSq) };
}

/**
 * §2's law: `v(d) = clamp(v_max · (d/d_ref)^exponent, v_min, v_max)`.
 *
 * `d` is **a** distance and this function does not know whose: §2.1 argues at
 * length that a target-keyed law flies through worlds between ticks, and
 * its conclusion survives — but as `speedFor`'s `min(massKm, targetKm)` rather
 * than as "mass only", which is what this docstring used to claim while its one
 * caller passed the minimum. The mass distance is what bounds the curve; the
 * target distance only ever makes it slower.
 */
export function cruiseSpeed(distanceKm: number, p: CruiseParams): number {
	if (!(distanceKm > 0)) return p.vMinKms;
	const v = p.vMaxKms * (distanceKm / p.dRefKm) ** p.exponent;
	return Math.min(p.vMaxKms, Math.max(p.vMinKms, v));
}

/**
 * §1's exit: velocity clamped to the assist cap **in the target's frame**.
 *
 * Not "along the nose", which is what this said for two rounds and what §1
 * itself says: beside a station carried around its star at 30 km/s the exit
 * velocity points along that orbit, and the nose contributes at most the 2 km/s
 * cap on top. The nose form is what you get when `targetVel` is zero, which is
 * every case except the one the player actually flies.
 *
 * A clamp rather than an assignment — a ship that dropped out below the cap is
 * not accelerated to it by the act of dropping out, which would be the regime
 * giving away speed on the way out of itself.
 */
export function exitVelocity(
	nose: Vec3,
	speedKms: number,
	targetVel: Vec3 = { x: 0, y: 0, z: 0 },
): Vec3 {
	const relative = sub(scale(nose, speedKms), targetVel);
	const speed = length(relative);
	if (speed <= ASSIST_CAP_KMS) return add(targetVel, relative);
	return add(targetVel, scale(relative, ASSIST_CAP_KMS / speed));
}

/**
 * The speed the drop-out is judged at: the ship's, in the target's frame.
 *
 * Same argument as `exitVelocity`. Against an absolute threshold, a station's
 * orbital motion alone exceeds any threshold worth having, so the drop-out
 * would fire on proximity or never.
 */
export function closingSpeed(
	nose: Vec3,
	speedKms: number,
	targetVel: Vec3 = { x: 0, y: 0, z: 0 },
): number {
	return length(sub(scale(nose, speedKms), targetVel));
}

/** §7's regeneration, saturating at the flying hull's `chargeAu`.
 *
 * **The capacity is required** (#554, #185 D6): the player passes the flown
 * hull's and Traffic the actor hull's, so neither a 16 AU explorer nor a 10 AU
 * interceptor silently becomes a courier. The rate is one constant for every
 * hull — the anti-stranding rule is the same rule whatever the ship. */
export function chargeAfterRegen(
	chargeAu: number,
	dt: number,
	capacityAu: number,
): number {
	return Math.min(capacityAu, chargeAu + CHARGE_REGEN_AU_PER_S * dt);
}

/** §7's consumption: one unit per AU travelled in cruise, never below zero. */
export function chargeAfterTravel(chargeAu: number, km: number): number {
	return Math.max(0, chargeAu - (CHARGE_PER_AU * km) / AU_KM);
}

/**
 * Where along a straight step the ship first comes within `radiusKm` of
 * `centre`, or `null` if it never does — §8.1's "swept, not point-sampled",
 * written out.
 *
 * The arithmetic is a ray–sphere intersection, and the reason it is worth
 * having rather than testing the endpoints is the table in §8.1: at 50 km out
 * the per-tick displacement is 28% of the remaining distance, and in deep space
 * at 20 c a single tick covers 600,000 km against a 50 km target. Endpoint tests
 * miss the sphere entirely at both ends of that range; the sweep is exact at
 * any step size, which is what lets the sub-step rule be sized for the *speed
 * law's* accuracy instead of for the drop-out's.
 *
 * Returns 0 when the step starts inside the sphere. `nose` must be a unit
 * vector, which is the caller's invariant everywhere else in this module.
 */
export function sphereEntry(
	from: Vec3,
	nose: Vec3,
	stepKm: number,
	centre: Vec3,
	radiusKm: number,
): number | null {
	const toCentre = sub(centre, from);
	const closestAt = dot(toCentre, nose);
	const startKm = length(toCentre);
	if (startKm <= radiusKm) return 0;
	if (closestAt < 0) return null;
	const missSq = startKm * startKm - closestAt * closestAt;
	const halfChordSq = radiusKm * radiusKm - missSq;
	if (halfChordSq < 0) return null;
	const entry = closestAt - Math.sqrt(halfChordSq);
	return entry <= stepKm ? Math.max(0, entry) : null;
}

/** How a frame of cruise ended, or `null` if it did not. */
export type CruiseExit = "arrival" | "proximity" | null;

/**
 * The speed the regime flies at, given where the ship is — **the** law, in one
 * place.
 *
 * Extracted because there were briefly two: `advanceCruise` flew
 * `min(mass, target)` with the approach clamp on top, while the HUD's
 * time-to-target integrator sampled `cruiseSpeed(massKm)` alone. For a station
 * 60,000 km from its planet that estimate was ~30× too fast over the final
 * approach and omitted the clamp's 16 s outright — the panel's headline number
 * wrong exactly where §5.1 says the player reads it. A law with two
 * implementations has one that is wrong; which one is a matter of time.
 *
 * `carriedKms` is the target's own speed (a station is carried around its
 * star at ~30 km/s), because the clamp is stated over the target's motion —
 * see `vicinityKm`.
 */
export function speedFor(
	massKm: number,
	targetKm: number,
	p: CruiseParams,
	carriedKms = 0,
	throttle = 1,
): number {
	const keyedKm = Math.min(massKm, targetKm);
	let v = cruiseSpeed(keyedKm, p) * Math.min(1, Math.max(0, throttle));
	if (targetKm <= p.vicinityKm) {
		v = Math.min(v, carriedKms + targetKm / p.approachLeadS);
	}
	return v;
}

/**
 * How long the rest of a leg takes, seconds — the same law, integrated.
 *
 * §5.1 makes time-to-target the cruise panel's headline, because the question
 * it answers is *when do I cut the throttle*. It cannot be `distance / speed`:
 * the law is position-dependent and the last tenth of the distance takes most
 * of the time, so that figure reads "4 seconds" for most of an approach and is
 * wrong by an order of magnitude at the moment it matters.
 *
 * Lives here rather than in the renderer so that it cannot drift from what the
 * ship actually flies — it calls `speedFor`, which is what `advanceCruise`
 * calls.
 *
 * Sampled **geometrically in distance**, not evenly along the leg: the approach
 * clamp governs the last `vicinityKm` of every arrival and costs about 16 s,
 * which on a 1.3 AU leg is 5·10⁻⁵ of the distance and a quarter of the time. An
 * evenly-spaced sweep puts one or two samples in that stretch and lands ~9%
 * fast — measured, by the test that compares this against a flown leg. Halving
 * the distance each step spends samples where the time is.
 */
export function legSeconds(
	from: Vec3,
	target: { pos: Vec3; radiusKm: number; vel?: Vec3 },
	masses: readonly Mass[],
	p: CruiseParams,
	throttle = 1,
	samples = 64,
): number {
	const toTarget = sub(target.pos, from);
	const remaining = length(toTarget);
	if (remaining <= p.dropRadiusKm) return 0;
	if (throttle <= 0) return Number.POSITIVE_INFINITY;
	const dir = scale(toTarget, 1 / remaining);
	const carried = target.vel ? length(target.vel) : 0;
	const ratio = (p.dropRadiusKm / remaining) ** (1 / samples);
	let seconds = 0;
	let outer = remaining;
	for (let i = 0; i < samples; i++) {
		const inner = outer * ratio;
		const midKm = (outer + inner) / 2;
		const mid = add(from, scale(dir, remaining - midKm));
		const near = nearestMass(mid, masses);
		const v = speedFor(
			near ? near.km : Number.POSITIVE_INFINITY,
			midKm,
			p,
			carried,
			throttle,
		);
		seconds += (outer - inner) / v;
		outer = inner;
	}
	return seconds;
}

export interface CruiseInput {
	pos: Vec3;
	nose: Vec3;
	throttle: number;
	dt: number;
	masses: readonly Mass[];
	target: {
		pos: Vec3;
		radiusKm: number;
		vel?: Vec3;
		accelerationBoundKms2?: number;
	} | null;
	params: CruiseParams;
	chargeAu?: number;
	targetParentId: string | null;
	onSegment?: (segment: {
		from: Vec3;
		velocity: Vec3;
		elapsed: number;
		duration: number;
		powered: boolean;
	}) => void;
}

export interface CruiseStep {
	pos: Vec3;
	travelledKm: number;
	dropped: boolean;
	exit: CruiseExit;
	exitBodyId?: string;
	speedKms: number;
	closingKms: number;
	substeps: number;
	starved: boolean;
}

/**
 * How near a straight run of `lenKm` from `from` along `nose` comes to
 * `centre`, in kilometres.
 *
 * Exported because two places outside this module ask it: the measurement
 * sweep's penetration column, and `probe-arrival.mjs` through the `Game`
 * handle. Hand-rolled copies of a clamped projection are chances to disagree.
 *
 * Pass `Infinity` for an unbounded forward ray.
 */
export function closestApproachKm(
	from: Vec3,
	nose: Vec3,
	lenKm: number,
	centre: Vec3,
): number {
	const toCentre = sub(centre, from);
	const along = Math.min(Math.max(dot(toCentre, nose), 0), lenKm);
	return length(sub(centre, add(from, scale(nose, along))));
}

function rayGoesDeeper(
	from: Vec3,
	nose: Vec3,
	centre: Vec3,
	radiusKm: number,
): boolean {
	const toCentre = sub(centre, from);
	const ahead = dot(toCentre, nose);
	if (ahead <= 0) return false;
	return lengthSq(toCentre) - ahead * ahead < radiusKm * radiusKm;
}

/**
 * First contact time between a linearly moving point and sphere, seconds.
 *
 * Both states are expressed at the same physical instant.  Subtracting the
 * sphere velocity makes the existing ray/sphere arithmetic a relative-motion
 * sweep.  `releaseRadiusKm` is the true-surface floor used when the point
 * starts inside a wider guard shell: outward and safe grazing motion is free,
 * while motion that goes deeper is stopped in place.
 */
export function relativeSphereEntryTime(
	from: Vec3,
	velocity: Vec3,
	duration: number,
	centre: Vec3,
	centreVelocity: Vec3,
	radiusKm: number,
	releaseRadiusKm = radiusKm,
): number | null {
	const relativeVelocity = sub(velocity, centreVelocity);
	const relativeSpeed = length(relativeVelocity);
	const startsInside = lengthSq(sub(centre, from)) <= radiusKm * radiusKm;
	const startsInsideRelease =
		lengthSq(sub(centre, from)) <= releaseRadiusKm * releaseRadiusKm;
	if (duration < 0) return null;
	if (relativeSpeed === 0) return startsInsideRelease ? 0 : null;
	const relativeNose = scale(relativeVelocity, 1 / relativeSpeed);
	if (startsInside) {
		return rayGoesDeeper(from, relativeNose, centre, releaseRadiusKm)
			? 0
			: null;
	}
	const entryKm = sphereEntry(
		from,
		relativeNose,
		relativeSpeed * duration,
		centre,
		radiusKm,
	);
	return entryKm === null ? null : entryKm / relativeSpeed;
}

/** Minimum centre distance over one finite relative linear segment. */
export function relativeClosestApproachKm(
	from: Vec3,
	velocity: Vec3,
	duration: number,
	centre: Vec3,
	centreVelocity: Vec3,
): number {
	const relativePos = sub(from, centre);
	const relativeVelocity = sub(velocity, centreVelocity);
	const speedSq = lengthSq(relativeVelocity);
	const at =
		speedSq === 0
			? 0
			: Math.min(
					duration,
					Math.max(0, -dot(relativePos, relativeVelocity) / speedSq),
				);
	return length(add(relativePos, scale(relativeVelocity, at)));
}

function numericalSweepAllowanceKm(
	from: Vec3,
	centre: Vec3,
	relativeTravelKm: number,
	radiusKm: number,
): number {
	const coordinateScale = Math.max(
		1,
		Math.abs(from.x),
		Math.abs(from.y),
		Math.abs(from.z),
		Math.abs(centre.x),
		Math.abs(centre.y),
		Math.abs(centre.z),
		Math.abs(relativeTravelKm),
		Math.abs(radiusKm),
	);
	return Math.max(1e-9, 32 * Number.EPSILON * coordinateScale);
}

function motionPosition(
	body: { pos: Vec3; vel?: Vec3 },
	elapsed: number,
): Vec3 {
	return body.vel ? add(body.pos, scale(body.vel, elapsed)) : body.pos;
}

function motionAllowanceKm(
	from: Vec3,
	velocity: Vec3,
	body: {
		pos: Vec3;
		vel?: Vec3;
		radiusKm: number;
		accelerationBoundKms2?: number;
	},
	centre: Vec3,
	frameDt: number,
): number {
	const bodyVelocity = body.vel ?? { x: 0, y: 0, z: 0 };
	const curvature = 0.5 * (body.accelerationBoundKms2 ?? 0) * frameDt * frameDt;
	const relativeTravel = length(sub(velocity, bodyVelocity)) * frameDt;
	return (
		curvature +
		numericalSweepAllowanceKm(from, centre, relativeTravel, body.radiusKm)
	);
}

function guardStopTime(
	from: Vec3,
	velocity: Vec3,
	duration: number,
	elapsed: number,
	frameDt: number,
	m: Mass,
	targetParentId: string | null | undefined,
	surfaceOnly = false,
): number | null {
	const guardKm = surfaceOnly
		? m.radiusKm
		: liveGuardRadiusKm(m, targetParentId);
	const centre = motionPosition(m, elapsed);
	const allowance = motionAllowanceKm(from, velocity, m, centre, frameDt);
	if (!surfaceOnly && m.kind === "planet")
		return planetApproachEntryTime({
			from,
			velocity,
			duration,
			centre,
			centreVelocity: m.vel ?? { x: 0, y: 0, z: 0 },
			radiusKm: m.radiusKm,
			allowanceKm: allowance,
		});
	return relativeSphereEntryTime(
		from,
		velocity,
		duration,
		centre,
		m.vel ?? { x: 0, y: 0, z: 0 },
		guardKm + allowance,
		m.radiusKm + allowance,
	);
}

/**
 * One frame of cruise, sub-stepped.
 *
 * Pure in its input: no clock is read, no state is kept between calls. Every
 * frame recomputes the speed from where the ship *is*, which is what makes the
 * law position-dependent rather than an integration with momentum to get wrong
 * — and what lets a test replay a leg at three frame rates and demand the same
 * duration.
 *
 * The sub-step size comes from the distance to the nearest **of the mass and
 * the target**, per `SUBSTEP_FRACTION`'s docstring: the mass alone is what §8.1
 * writes and it is not enough to keep a station's drop radius from being
 * stepped over.
 */
export function advanceCruise(input: CruiseInput): CruiseStep {
	const p = input.params;
	let pos = input.pos;
	let remaining = Math.max(0, input.dt);
	let travelledKm = 0;
	let substeps = 0;
	let dropped = false;
	let exit: CruiseExit = null;
	let exitBodyId: string | undefined;
	let speedKms = 0;
	let closingKms = 0;
	let charge = input.chargeAu;
	let starved = charge !== undefined && charge <= 0;
	const halt = (over: Partial<CruiseStep> = {}): CruiseStep => ({
		pos,
		travelledKm,
		dropped,
		speedKms,
		closingKms,
		substeps,
		starved,
		exit,
		...(exitBodyId !== undefined ? { exitBodyId } : {}),
		...over,
	});
	const earliestGuardStop = (
		velocity: Vec3,
		activeBodyId?: string,
		settled = new Set<string>(),
		duration = remaining,
	): { time: number; body: Mass } | null => {
		const elapsed = input.dt - remaining;
		let earliest: { time: number; body: Mass } | null = null;
		for (const mass of input.masses) {
			if (mass.id === activeBodyId) continue;
			const time = guardStopTime(
				pos,
				velocity,
				duration,
				elapsed,
				input.dt,
				mass,
				input.targetParentId,
				settled.has(mass.id),
			);
			if (time === null || (earliest && time > earliest.time)) continue;
			earliest = { time, body: mass };
		}
		return earliest;
	};
	const finishProximity = (initialBlocker: Mass) => {
		dropped = true;
		exit = "proximity";
		const settled = new Set<string>();
		let blocker = initialBlocker;
		exitBodyId = blocker.id;
		while (remaining > 0) {
			settled.add(blocker.id);
			const carry = blocker.vel ?? { x: 0, y: 0, z: 0 };
			const next = earliestGuardStop(carry, blocker.id, settled);
			const duration = next?.time ?? remaining;
			if (next && duration <= 1e-12 && settled.has(next.body.id)) {
				remaining = 0;
				break;
			}
			input.onSegment?.({
				from: pos,
				velocity: carry,
				elapsed: input.dt - remaining,
				duration,
				powered: false,
			});
			pos = add(pos, scale(carry, duration));
			remaining = Math.max(0, remaining - duration);
			if (!next) break;
			blocker = next.body;
			exitBodyId = blocker.id;
		}
	};
	const finishArrival = (carry: Vec3) => {
		const elapsed = input.dt - remaining;
		const blocker = earliestGuardStop(carry);
		const targetCarryTime = blocker?.time ?? remaining;
		input.onSegment?.({
			from: pos,
			velocity: carry,
			elapsed,
			duration: targetCarryTime,
			powered: false,
		});
		pos = add(pos, scale(carry, targetCarryTime));
		remaining = Math.max(0, remaining - targetCarryTime);
		dropped = true;
		if (blocker) {
			finishProximity(blocker.body);
		} else {
			exit = "arrival";
			remaining = 0;
		}
	};
	while (remaining > 0 && !dropped && (substeps < MAX_SUBSTEPS || starved)) {
		const elapsed = input.dt - remaining;
		const mass = nearestMovingMass(pos, input.masses, elapsed);
		const massKm = mass ? mass.km : Number.POSITIVE_INFINITY;
		const targetPos = input.target
			? motionPosition(input.target, elapsed)
			: null;
		const targetKm = input.target
			? length(sub(pos, targetPos!))
			: Number.POSITIVE_INFINITY;
		const keyedKm = Math.min(massKm, targetKm);
		const powered = input.throttle > 0 && !starved;
		speedKms = powered
			? speedFor(
					massKm,
					targetKm,
					p,
					input.target?.vel ? length(input.target.vel) : 0,
					input.throttle,
				)
			: 0;
		const velocity = scale(input.nose, speedKms);
		const closing = input.target
			? length(sub(velocity, input.target.vel ?? { x: 0, y: 0, z: 0 }))
			: speedKms;
		closingKms = closing;
		const cap =
			speedKms > 0 && Number.isFinite(keyedKm)
				? (SUBSTEP_FRACTION * keyedKm) / speedKms
				: remaining;
		let dt = Math.min(remaining, Math.max(cap, 1e-9));
		if (substeps === MAX_SUBSTEPS - 1) dt = remaining;
		if (charge !== undefined && speedKms > 0) {
			const chargeKm = (charge * AU_KM) / CHARGE_PER_AU;
			dt = Math.min(dt, chargeKm / speedKms);
		}
		type Event = {
			time: number;
			exit: Exclude<CruiseExit, null>;
			body?: Mass;
		};
		let event: Event | null = null;
		if (input.target && closing <= p.dropSpeedKms) {
			const targetVelocity = input.target.vel ?? { x: 0, y: 0, z: 0 };
			const allowance = motionAllowanceKm(
				pos,
				velocity,
				input.target,
				targetPos!,
				input.dt,
			);
			const arrivalRadius = Math.max(0, p.dropRadiusKm - allowance);
			const arrivalTime =
				targetKm <= arrivalRadius
					? 0
					: relativeSphereEntryTime(
							pos,
							velocity,
							dt,
							targetPos!,
							targetVelocity,
							arrivalRadius,
						);
			if (arrivalTime !== null) event = { time: arrivalTime, exit: "arrival" };
		}
		const blocker = earliestGuardStop(velocity, undefined, undefined, dt);
		if (blocker && (event === null || blocker.time <= event.time))
			event = {
				time: blocker.time,
				exit: "proximity",
				body: blocker.body,
			};
		const used = event?.time ?? dt;
		const poweredKm = speedKms * used;
		input.onSegment?.({
			from: pos,
			velocity,
			elapsed,
			duration: used,
			powered: speedKms > 0,
		});
		pos = add(pos, scale(velocity, used));
		travelledKm += poweredKm;
		remaining = Math.max(0, remaining - used);
		substeps++;
		if (charge !== undefined && poweredKm > 0) {
			charge = chargeAfterTravel(charge, poweredKm);
			if (charge <= 0) starved = true;
		}
		if (event?.exit === "proximity") {
			finishProximity(event.body!);
			break;
		}
		if (event?.exit === "arrival") {
			const carry = input.target?.vel ?? { x: 0, y: 0, z: 0 };
			finishArrival(carry);
			break;
		}
		if (
			!dropped &&
			poweredKm > 0 &&
			input.target &&
			closing <= p.dropSpeedKms
		) {
			const nowTarget = motionPosition(input.target, input.dt - remaining);
			const now = length(sub(pos, nowTarget));
			if (now <= p.vicinityKm && now > targetKm) {
				const carry = input.target.vel ?? { x: 0, y: 0, z: 0 };
				finishArrival(carry);
			}
		}
	}
	return halt({ starved: starved && !dropped });
}
