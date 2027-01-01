/**
 * The docking model: the six checks, the failure model, clearance, and the
 * docking computer (`docs/specs/docking.md`).
 *
 * **No Three.js, and no import of `sim.ts`.** Everything here is stated in the
 * station's own frame as float64 kilometres, which is the repo's rule and also
 * `docking.md` §1's binding constraint: sim space is star-centred, a station on
 * a 1 AU orbit is carried at ~30 km/s, and a tolerance written in star-centred
 * velocity describes a different game. Callers convert once, at the boundary —
 * `sim.ts`'s `bodyVelocity` and `stationPose` are what they convert with — and
 * everything below reads the result.
 *
 * The arrow points one way on purpose: this module imports `station.ts` for the
 * geometry table and `vec3.ts` for the arithmetic, and nothing imports it back.
 * `sim.ts` importing this would close a cycle the moment the game wires docking
 * into the flight loop.
 */

import {
	STATION_GEOMETRY,
	type StationAperture,
	type StationType,
} from "./station";
import type { HullEnvelope } from "./hull";
import {
	type Berth,
	type StationInterior,
	berthFits,
	chooseBerth,
} from "./station-interior";
import { type Vec3, add, cross, dot, length, scale, sub, v3 } from "./vec3";

// ---------------------------------------------------------------------------
// Tolerances (§3), all of them data rather than literals repeated per call site
// ---------------------------------------------------------------------------

/**
 * §3's closing-speed gate, km/s — the one dimension 1984 never tested.
 *
 * Chosen, not derived (§3.1): it rhymes with #14's approach clamp
 * (`targetKm / approachLeadS` at 300 m) so a player who flies the final
 * approach under the law cruise used to deliver them passes without being told
 * the number. §11.4 records it as the figure in the spec most likely to move.
 */
export const V_GATE_KMS = 0.1;

/** §3's check 2, degrees. Both the station→ship vector and the nose, each
 *  against the docking axis — two angles at one shared tolerance, because a
 *  cone that constrains only position says nothing about where the ship points. */
export const AXIS_TOLERANCE_DEG = 35;

/** §3's check 4, degrees, against the slot's **short** axis-line and not an
 *  oriented vector: a ship rolled 180° is a geometrically identical entry.
 *
 *  Short, so the ship's *beam* lies along the long side — it read "long" from
 *  #9 until #158, and the number itself did not move with the correction,
 *  because a tolerance is an angle magnitude and only the line it is measured
 *  from changed. */
export const ROLL_TOLERANCE_DEG = 50;

/**
 * §2.1's damage floor, as a fraction of the gate-speed damage.
 *
 * Without it a 90°-mis-rolled entry at 0.01 km/s costs 1% of the gate-speed
 * damage, so a patient pilot fails the alignment checks indefinitely for free
 * and §2's claim that the tolerances carry the skill tax is false for anyone
 * who crawls.
 */
export const DAMAGE_FLOOR = 0.25;

/**
 * §6's clearance range, km — and deliberately **not** `HANDOFF_KM`.
 *
 * Numerically the same value today. `HANDOFF_KM` is the *render* handoff
 * distance; binding a gameplay range to it would mean retuning the layer split
 * for a visual reason silently retunes clearance too. Same value, two reasons,
 * two constants.
 */
export const VICINITY_KM = 1e4;

/**
 * §6's grant window, seconds.
 *
 * 600 because a shorter one expires before the approach can be flown: cruise
 * hands the player control at a pass inside ~600 km and normal flight is capped
 * at 2 km/s, so closing that gap is 300 s at best before any braking or missed
 * pass. The first figure written into the spec was 180 s, which would have
 * expired on every grant taken where the player is actually flying.
 */
export const GRANT_WINDOW_S = 600;

/**
 * §6's **interim** hostility cooldown, seconds — #8's to replace.
 *
 * The flip ships here; the decay that clears it is legal-status decay and #8 is
 * unbuilt. Without a cooldown a player who lets a window lapse and crosses the
 * plane anyway is locked out of that station permanently, on a map where a
 * system may have only one. #8 may make it longer, conditional or
 * bounty-bearing; what it may not do is remove it without supplying another
 * exit.
 */
export const HOSTILE_COOLDOWN_S = 600;

/**
 * How far outside the aperture plane §2.0's repel places the ship, km.
 *
 * Small and non-zero: the requirement is that the ship "is never left inside
 * the station", and a zero offset leaves it exactly on the plane where the next
 * frame's crossing test has no defined side.
 */
export const REPEL_OFFSET_KM = 0.01;

/**
 * **E3, as §13.3 re-fixed it**: a traversal is about six seconds to a near
 * berth and about nine to a deep one.
 *
 * The old figures — a 4–6 s band resolved to 5 — priced one straight run down a
 * throat. §13.3's route is three legs to a berth that is off the axis, and its
 * length is what the duration is interpolated on (`traversalSeconds`), so these
 * are the endpoints of a measurement rather than a lookup keyed on the band.
 *
 * Here rather than in `arrival.ts`, beside the tolerances the rest of the
 * docking interaction is stated in: `state-gallery.ts` reads them too, and one
 * tuning decision with two import paths is one a retune can miss.
 */
export const TRAVERSAL_SECONDS_NEAR = 6;
export const TRAVERSAL_SECONDS_DEEP = 9;

/**
 * The absolute damage scale (§10), denominated in `ship-condition.ts`'s pools
 * since #324 gave them real figures.
 *
 * §2.1's bound is what constrains it: at `V_GATE` a failed entry from full
 * health costs at most a quarter of the head-on pool (`headOnPool`). The
 * smallest hull's pool is a fore shield and its integrity, and
 * `tests/ship-condition.test.ts` asserts this exported figure against every
 * hull row, which is §10's obligation.
 */
export const DOCKING_DAMAGE_SCALE = 40;

const DEG = Math.PI / 180;
const AXIS_COS = Math.cos(AXIS_TOLERANCE_DEG * DEG);
const ROLL_COS = Math.cos(ROLL_TOLERANCE_DEG * DEG);

// ---------------------------------------------------------------------------
// Local vector helpers
// ---------------------------------------------------------------------------
//
// `cross` and `unit` stay here rather than going into `vec3.ts`. That module is
// a leaf whose whole job is to import nothing and stay small; widening it for
// one consumer trades that for convenience. If a second module wants them, that
// is the moment to move them.

/**
 * Some direction perpendicular to `a`, chosen deterministically.
 *
 * One spelling of "a direction not parallel to this axis", because there were
 * three: `slotBasis`, `slewToward`'s antiparallel case and the browser probe
 * each carried the same `< 0.9` seed test, and a threshold is not a thing to
 * keep in step across two languages and a page boundary.
 *
 * Which perpendicular is arbitrary and allowed to be — the only requirement is
 * that everything reading it reads *this* one, which is why the probe takes the
 * basis off the page rather than seeding its own.
 */
const anyPerpendicular = (a: Vec3): Vec3 => {
	const seed =
		Math.abs(a.x) < 0.9
			? v3(1, 0, 0)
			: Math.abs(a.y) < 0.9
				? v3(0, 1, 0)
				: v3(0, 0, 1);
	return unit(cross(a, seed));
};

const unit = (a: Vec3): Vec3 => {
	const len = length(a);
	return len === 0 ? v3(1, 0, 0) : scale(a, 1 / len);
};

/**
 * A cosine as an angle in degrees — a **diagnostic**, never a comparison.
 *
 * Clamped before `acos` because a dot product of two unit vectors reaches
 * 1.0000000000000002. Every check below compares cosines directly and reports
 * the degrees, rather than comparing the degrees: the round trip through
 * `acos`/`cos` costs precision exactly where §9.1.1's boundary rows sit.
 */
const cosToDeg = (c: number): number =>
	Math.acos(Math.min(1, Math.max(-1, c))) / DEG;

// ---------------------------------------------------------------------------
// The aperture frame
// ---------------------------------------------------------------------------

/**
 * Everything the checks need to know about the hole, in the station's frame.
 *
 * Built from `STATION_GEOMETRY` and the pose `sim.ts` computes, rather than
 * carrying its own copy of either: the aperture dimensions are read from the
 * geometry constant so a retune moves one table (`station.ts`'s docstring is
 * the other half of that claim), and the phase comes from `slotPhaseRad` in sim
 * and is never read back off an `Object3D` (§4.1).
 */
export interface ApertureFrame {
	/** Unit vector along the aperture axis, pointing **out** of the station —
	 *  the direction an approaching ship comes from. */
	axis: Vec3;
	/** The slot's roll about that axis, radians. Always 0 for a pad (§4). */
	phaseRad: number;
	aperture: StationAperture;
	/**
	 * The slot's phase-zero direction: where `across` points when `phaseRad` is
	 * zero, and the reference the renderer aims the drawn station with.
	 *
	 * **Supplied, not derived** (#126). Perpendicular to `axis` by construction
	 * and re-orthogonalised in `slotBasis` anyway; `sim.ts`'s `stationPose`
	 * builds it from the station's own orbital velocity, which is the one
	 * direction available here that turns smoothly as the axis swings.
	 */
	reference: Vec3;
	/**
	 * Axial distance from the station's centre to the aperture plane, km.
	 *
	 * Named for what it is here rather than reused as a radius, because what the
	 * checks do with it is decide where the plane is: a crossing is
	 * `dot(rel, axis)` passing down through this number, not through zero.
	 *
	 * **`STATION_GEOMETRY.aperturePlaneKm`, not `coreRadiusKm`** (#128). It was
	 * the core radius until a ship was watched crossing the plane 173 m before
	 * it reached the slot it could see; the geometry table now declares where
	 * the aperture is, and the form cuts it there.
	 */
	planeKm: number;
}

/**
 * The frame for one station type at one slot phase.
 *
 * `phaseRad` is passed in rather than computed, because the clock lives on the
 * world and this module holds no state. Callers get it from `sim.ts`'s
 * `stationPose`, which is where §4.1 puts it.
 */
export function apertureFrame(
	type: StationType,
	axis: Vec3,
	phaseRad: number,
	reference: Vec3,
): ApertureFrame {
	const geometry = STATION_GEOMETRY[type];
	return {
		axis: unit(axis),
		reference,
		// A pad does not rotate, so a caller that passed a phase for one is
		// describing something that cannot happen. Normalised here rather than
		// trusted, so check 4's "does not apply" is a property of the frame.
		phaseRad: geometry.spins ? phaseRad : 0,
		aperture: geometry.aperture,
		planeKm: geometry.aperturePlaneKm,
	};
}

/**
 * The same frame at a different slot phase.
 *
 * `CONTEXT.md` §Language says of the aperture frame: *"`src/docking.ts` is the
 * one place it is built."* A law that re-evaluates the basis every frame — the
 * arrival, which must run in the station's *rotating* frame — needs the frame
 * at the current phase on every call, and spelling that as `{ ...frame,
 * phaseRad }` at each site makes a second module a builder of the frame the
 * checks are stated in. One verb instead, so the rule stays a fact about
 * imports.
 *
 * The phase is normalised the way `apertureFrame` normalises it: a pad does not
 * rotate, so a caller passing a phase for one is describing something that
 * cannot happen.
 */
export function frameAtPhase(
	frame: ApertureFrame,
	phaseRad: number,
): ApertureFrame {
	return {
		...frame,
		phaseRad: frame.aperture.kind === "slot" ? phaseRad : 0,
	};
}

/**
 * An orthonormal pair spanning the aperture plane: `across` along the
 * rectangle's width at the current phase, `up` along its height.
 *
 * **The phase-zero reference comes in on the frame** (`reference`), and that is
 * the whole of #126. It used to be `anyPerpendicular(axis)` — "arbitrary, and it
 * has to be", with the only requirement that the renderer mirror it. The
 * renderer did not: it aimed a station by the shortest turn onto its axis, which
 * fixes the axis and leaves the roll wherever the arithmetic lands, and the
 * drawn slot sat **64.6° from this basis on the trade station and 78.2° on the
 * refinery**. A ship parked the way check 4 accepts was two thirds of a right
 * angle out of the slot it was in.
 *
 * Making the renderer read this one was built and withdrawn first, because
 * `anyPerpendicular` picks its seed on a `< 0.9` branch: the reference **jumps**
 * as a station's axis swings round its orbit, and the drawn hull snapped with
 * it. A reference the renderer can share has to be continuous, so it is no
 * longer derived from the axis at all — `sim.ts` supplies the station's own
 * along-track direction, which turns smoothly and is perpendicular to the axis
 * by construction on a circular orbit.
 */
export function slotBasis(frame: ApertureFrame): { across: Vec3; up: Vec3 } {
	const a = frame.axis;
	// Re-orthogonalised rather than trusted: the caller's reference is
	// perpendicular to the axis by construction, and "by construction" is a
	// claim about a circular orbit rather than about float64.
	const u = unit(sub(frame.reference, scale(a, dot(frame.reference, a))));
	const v = cross(a, u);
	const c = Math.cos(frame.phaseRad);
	const s = Math.sin(frame.phaseRad);
	return {
		across: add(scale(u, c), scale(v, s)),
		up: add(scale(u, -s), scale(v, c)),
	};
}

/** Below this, the up-vector's component in the slot plane is rounding error
 *  rather than a direction. Dimensionless: `pose.up` is a unit vector. */
export const ROLL_PROJECTION_FLOOR = 1e-9;

/**
 * The signed roll about the outward axis, folded to the same (−90, 90] the
 * unsigned check works in — so `Math.abs` of this is `evaluateEntry`'s
 * `rollAngleDeg` wherever the projection below is well conditioned, and `NaN`
 * where it is not.
 *
 * **Display only.** No check reads it: `hud-and-scanner.md` §3's roll ring
 * needs a direction to send the pilot in, and check 4 deliberately has none
 * because it compares against the axis *line*. It lives here rather than in the
 * HUD because aperture-frame trigonometry has one home (`CONTEXT.md`), and the
 * one place it had been re-spelled was the cue whose job is which way to roll.
 *
 * Folded rather than reported over the full turn, because a slot is
 * symmetric: a ship 170° out is 10° out the other way, and an instrument
 * telling it to roll 170° would be sending the pilot the long way round.
 */
export function signedRollDeg(frame: ApertureFrame, pose: EntryPose): number {
	const axis = frame.axis;
	const projected = sub(pose.up, scale(axis, dot(pose.up, axis)));
	const norm = length(projected);
	// **A relative guard, where `evaluateEntry`'s is an exact zero.** An
	// up-vector *set* to the docking axis does not project to exactly nothing:
	// `dot(up, axis)` is 1 to within a rounding error, so a residue of order
	// 1e-17 survives and any angle taken from it is float noise — the check and
	// this function each read a real angle off it, and they are tens of degrees
	// apart, because they are reading different rounding errors rather than
	// disagreeing. `tests/docking-director.test.ts` holds the pose. This returns
	// no angle
	// rather than one taken from rounding error, so the ring draws no tick;
	// `evaluateEntry` keeps its own exact-zero guard, because retuning a docking
	// check is #9's and it refuses the pose on check 2 anyway.
	if (norm <= ROLL_PROJECTION_FLOOR) return Number.NaN;
	const u = scale(projected, 1 / norm);
	// **The same reference check 4 compares against** (#158) — `basis.up`, the
	// slot's short axis.
	//
	// **This has no reader.** The roll ticks went with #94's corridor
	// (`hud-and-scanner.md` §3: "the pilot lines the cockpit up with it rather
	// than reading ticks"), and nothing outside this module and
	// `docking-director.ts` calls it. Moved with the check anyway, because left
	// on `across` it would report 90° for the pose the check calls perfect — a
	// number correct under a convention the repo no longer holds, waiting for
	// the next instrument to trust it. Same formula shape as before, so the
	// handedness is unchanged.
	const rollZero = slotBasis(frame).up;
	const perpendicular = cross(axis, rollZero);
	const deg =
		(Math.atan2(dot(u, perpendicular), dot(u, rollZero)) * 180) / Math.PI;
	if (deg > 90) return deg - 180;
	if (deg <= -90) return deg + 180;
	return deg;
}

// ---------------------------------------------------------------------------
// §3 — the six checks
// ---------------------------------------------------------------------------

/**
 * The ship, in the station's frame, at the instant it crosses the plane.
 *
 * `vRel` is the relative velocity **vector** (§3): `|vRel|` is what the gate and
 * the damage formula both read, and the axial component is what check 3 reads.
 * An entry at 0.05 km/s axial and 1 km/s lateral passes one reading and fails
 * the other, and takes 0.25× or 100× the damage depending on which an
 * implementer picks — which is why the two are named apart and tested apart.
 */
export interface EntryPose {
	/** Ship position minus station position, km. */
	rel: Vec3;
	/** Ship velocity minus station velocity, km/s. */
	vRel: Vec3;
	/** Unit vector along the ship's nose. */
	nose: Vec3;
	/** Unit vector along the ship's up. Check 4 reads this. */
	up: Vec3;
}

export interface EntryChecks {
	/** 1 — the station is not hostile. */
	notHostile: boolean;
	/** 2 — both the station→ship vector and the nose, each within 35°. */
	axisAlignment: boolean;
	/** 3 — the axial component of `vRel` points into the slot. */
	inbound: boolean;
	/** 4 — roll match. Always `true` for a pad, which is the whole of what makes
	 *  the refinery interaction genuinely easier rather than merely different. */
	rollMatch: boolean;
	/** 5 — the crossing point is inside the aperture rectangle. */
	containment: boolean;
	/** 6 — `|vRel|` is at or under the gate. */
	closingSpeed: boolean;
}

export interface EntryEvaluation {
	checks: EntryChecks;
	passed: boolean;
	/** `|vRel|`, the single scalar the gate and the damage formula both read. */
	speedKms: number;
	/** Diagnostics, so a red test and a probe both name the row that failed
	 *  rather than reporting a boolean. */
	positionAngleDeg: number;
	noseAngleDeg: number;
	/** `Number.NaN` for a pad: a square aperture has no distinguished axis, so
	 *  there is no roll to match. */
	rollAngleDeg: number;
	/** Where the crossing point sits in the rolled aperture frame, km. */
	offsetAcrossKm: number;
	offsetUpKm: number;
}

/**
 * §3's table, evaluated at the instant of crossing.
 *
 * All six rows are computed even once one has failed. A short-circuit would
 * make the diagnostics above depend on evaluation order, and §9.1's table-driven
 * rows assert on individual checks rather than only on the verdict.
 */
export function evaluateEntry(
	frame: ApertureFrame,
	pose: EntryPose,
	opts: { hostile: boolean },
): EntryEvaluation {
	const { axis, aperture } = frame;
	const speedKms = length(pose.vRel);

	// Check 2, both halves. The station→ship vector is compared against the
	// outward axis; the nose against the *inward* one, because a docking ship
	// points at the station rather than away from it.
	//
	// **The comparison is on the cosines, and the degrees are diagnostics.**
	// Taking `acos` and then `cos` of the result round-trips through a
	// transcendental pair for no gain, and near the tolerance it loses the last
	// bits of the very quantity the boundary rows in §9.1.1 assert on.
	const positionCos = dot(unit(pose.rel), axis);
	const noseCos = -dot(unit(pose.nose), axis);
	const positionAngleDeg = cosToDeg(positionCos);
	const noseAngleDeg = cosToDeg(noseCos);
	const axisAlignment =
		positionCos >= AXIS_COS - 1e-12 && noseCos >= AXIS_COS - 1e-12;

	// Check 3 reads a *velocity* sign, not a position sign: at the crossing
	// instant the axial position is on the plane by construction, so a
	// side-of-plane test has no defined answer there.
	const vAxial = dot(pose.vRel, axis);
	const inbound = vAxial < 0;

	// Check 5. The crossing point is the lateral part of `rel`, resolved in the
	// rolled aperture frame.
	const axial = dot(pose.rel, axis);
	const lateral = sub(pose.rel, scale(axis, axial));
	const basis = slotBasis(frame);
	const offsetAcrossKm = dot(lateral, basis.across);
	const offsetUpKm = dot(lateral, basis.up);
	const containment =
		Math.abs(offsetAcrossKm) <= aperture.widthKm / 2 + 1e-12 &&
		Math.abs(offsetUpKm) <= aperture.heightKm / 2 + 1e-12;

	// Check 4. Against the slot's **short** axis-line — the ship's up-vector
	// lies along it when the ship's *beam* lies along the long one, which is
	// the pose `tests/aperture-fit.test.ts` sizes the opening from (#157). It
	// read `basis.across` until #158, so a ship at a perfect roll flew the slot
	// on its side. The aperture's size cannot tell the two apart, which is why
	// nothing went red; `docking.md` §3 carries the measured margins, and this
	// comment deliberately does not repeat them.
	//
	// Against the axis-*line*, so the acute angle mod 180°: a ship rolled
	// exactly 180° is the identical entry it geometrically is.
	let rollAngleDeg = Number.NaN;
	let rollMatch = true;
	if (aperture.kind === "slot") {
		const projected = sub(pose.up, scale(axis, dot(pose.up, axis)));
		if (length(projected) === 0) {
			// The up-vector lies along the docking axis, so it has no projection in
			// the slot plane and there is no roll to compare. **The row reports a
			// failure**, and the angle stays `NaN` because there is genuinely no
			// angle to report — the two together say "this pose has no roll", which
			// a `true` would not. The verdict is unchanged either way: the ship is
			// pointing sideways down the slot, so check 2 has already refused it.
			rollAngleDeg = Number.NaN;
			rollMatch = false;
		} else {
			// The axis-*line*, so the acute angle mod 180°: the absolute cosine is
			// that comparison without the round trip through degrees.
			const rollCos = Math.abs(dot(unit(projected), basis.up));
			rollAngleDeg = cosToDeg(rollCos);
			rollMatch = rollCos >= ROLL_COS - 1e-12;
		}
	}

	const checks: EntryChecks = {
		notHostile: !opts.hostile,
		axisAlignment,
		inbound,
		rollMatch,
		containment,
		closingSpeed: speedKms <= V_GATE_KMS + 1e-12,
	};

	return {
		checks,
		passed: Object.values(checks).every(Boolean),
		speedKms,
		positionAngleDeg,
		noseAngleDeg,
		rollAngleDeg,
		offsetAcrossKm,
		offsetUpKm,
	};
}

/**
 * The pose at the moment the ship crosses the aperture plane, or `null`.
 *
 * Linear interpolation between two frames. The alternative — testing the checks
 * on whichever frame happens to land nearest the plane — makes every tolerance
 * a function of the frame rate, which is the class of error §4.1 already
 * refuses for the slot phase.
 *
 * **One aperture frame is used for both endpoints, and that is an
 * approximation.** The docking axis swings as the station orbits (§7's cone is
 * the same fact), so strictly the plane at the earlier endpoint is not the plane
 * at the later one. The error is bounded by how far the axis turns in one step:
 * a station on a 400–2,000 km orbit turns it by microradians over the 0.1 s
 * `MAX_DT` allows, against a slot 120 m across at a 600 m standoff. Interpolating
 * the axis as well would be a slerp inside a root-find for a correction three
 * orders of magnitude under the aperture. If the frame budget ever grows, this
 * is the line to revisit; today it is a rounding term, stated rather than
 * assumed.
 *
 * Only an inward crossing counts: a ship leaving through the plane has already
 * docked or been repelled.
 */
export function planeCrossing(
	frame: ApertureFrame,
	before: EntryPose,
	after: EntryPose,
): EntryPose | null {
	return planeCrossingAt(frame, before, after)?.pose ?? null;
}

/**
 * `planeCrossing`, with how far through the step it happened: `fraction` is
 * 0 at `before` and 1 at `after`. The collision sweep weighs that time
 * against an impact's (`collision.md` §4.2), so it is the same root the pose
 * is interpolated at rather than a second solve.
 */
export function planeCrossingAt(
	frame: ApertureFrame,
	before: EntryPose,
	after: EntryPose,
): { pose: EntryPose; fraction: number } | null {
	const a0 = dot(before.rel, frame.axis) - frame.planeKm;
	const a1 = dot(after.rel, frame.axis) - frame.planeKm;
	if (!(a0 > 0 && a1 <= 0)) return null;
	const t = a0 === a1 ? 0 : a0 / (a0 - a1);
	const lerp = (p: Vec3, q: Vec3) => add(p, scale(sub(q, p), t));
	const pose: EntryPose = {
		rel: lerp(before.rel, after.rel),
		vRel: lerp(before.vRel, after.vRel),
		// **Attitude is taken from the later frame rather than interpolated**, so
		// the pose below mixes an interpolated position and velocity with an
		// end-of-step attitude. A slerp between two unit vectors is not a lerp,
		// and the step is a frame long; the error is bounded by how far the ship
		// can turn in one — `MAX_DT × max(angularMax.roll)` over the roster, which
		// is **per hull** since #181. At the sharpest roll on it (the patrol's
		// 1.88 rad/s) that is 10.8°; at the baseline courier's
		// `REFERENCE_ANGULAR_MAX.roll` it is the 8.0° this comment used to state
		// as though it were the only one.
		// Against check 2's 35° and check 4's 50° even the sharpest moves a
		// verdict only for a pose already within a frame's turn of the boundary.
		// Slerping both by the same `t` is the exact answer if that ever matters.
		nose: after.nose,
		up: after.up,
	};
	return { pose, fraction: t };
}

/**
 * A crossing the station answers for: `planeCrossingAt`, inside the body.
 *
 * `planeCrossing` intentionally solves an infinite mathematical plane. It says
 * when a trajectory reaches the aperture depth, not whether the station
 * occupies that point. Without this physical-volume gate, an ordinary fly-by
 * 1.6 km off a 0.6 km station counted as barging through its entrance and
 * silently made the station hostile. The body's radius is the authored bound of
 * the dockable core; outside it there is neither hull nor aperture to enter.
 *
 * **Or the aperture's own corner, where that is further** (node #663). The
 * outpost's plane stands at 0.165 km on a 0.15 km core, so a centred crossing
 * lay outside the body and no crossing there was ever answered. The docking
 * harness found this for the unplaced outpost role; node #491 owns placing
 * outposts in the game. The refinery's pad corners stand 0.41 km out on a 0.4 km // glossary-ignore: pad
 * core, so a crossing there was a pass-through rather than an entry. The bound
 * is the larger of the two, so the 1.6 km fly-by above is still no crossing.
 *
 * **One predicate for two callers** (node #663): `stepWorld` decides with it
 * whether the plane or an impact owns the tick (`collision.md` §4.2), and the
 * game resolves the crossing `stepWorld` hands back, rather than finding its
 * own — two searches could disagree once a sweep has moved the ship's end.
 */
export function apertureCrossing(
	frame: ApertureFrame,
	before: EntryPose,
	after: EntryPose,
	bodyRadiusKm: number,
): { pose: EntryPose; fraction: number } | null {
	const crossing = planeCrossingAt(frame, before, after);
	const corner = Math.hypot(
		frame.planeKm,
		frame.aperture.widthKm / 2,
		frame.aperture.heightKm / 2,
	);
	const bound = Math.max(bodyRadiusKm, corner);
	if (!crossing || length(crossing.pose.rel) > bound) return null;
	return crossing;
}

// ---------------------------------------------------------------------------
// §2 — the failure model
// ---------------------------------------------------------------------------

/**
 * §2.1's damage shape. The scale is a parameter because it is #8's (§10).
 *
 * Quadratic above the floor, so recklessness still kills: the 2 km/s assist cap
 * is 20× the gate and therefore 400× the damage. Death returns as the outcome
 * of flying *at* a station rather than as the default outcome of a missed roll,
 * which is the distinction D1 was drawing.
 */
export function entryDamage(
	speedKms: number,
	damageScale: number = DOCKING_DAMAGE_SCALE,
): number {
	const ratio = speedKms / V_GATE_KMS;
	return damageScale * Math.max(DAMAGE_FLOOR, ratio * ratio);
}

/**
 * §2.0's repel: just outside the plane, with `v_axial` reversed and halved.
 *
 * In the station's frame, and the lateral components of both position and
 * velocity are untouched — a bounce, not a reset. The ship is never left inside
 * the station, which is the property the offset above exists for.
 */
export function repel(frame: ApertureFrame, pose: EntryPose): EntryPose {
	const { axis } = frame;
	const lateral = sub(pose.rel, scale(axis, dot(pose.rel, axis)));
	const vAxial = dot(pose.vRel, axis);
	const vLateral = sub(pose.vRel, scale(axis, vAxial));
	return {
		rel: add(lateral, scale(axis, frame.planeKm + REPEL_OFFSET_KM)),
		vRel: add(vLateral, scale(axis, -vAxial / 2)),
		nose: pose.nose,
		up: pose.up,
	};
}

// ---------------------------------------------------------------------------
// §6 — clearance
// ---------------------------------------------------------------------------

export type Clearance =
	| { kind: "none" }
	| { kind: "granted"; expiresAtS: number }
	| { kind: "queued"; position: number }
	| {
			kind: "denied";
			reason: "hostile" | "contraband" | "no berth that fits" | "closed";
	  };

export interface DockingState {
	clearance: Clearance;
	hostile: boolean;
	/** `gameTime` at which §6's interim cooldown clears the flip. `null` when
	 *  the station is not hostile. #8 replaces the timer, not the field. */
	hostileUntilS: number | null;
	/**
	 * The berth this ship holds (§13.2), or `null` when it holds none.
	 *
	 * **Separate from the grant rather than carried on it.** §13.2 makes the
	 * reservation survive a failed entry *while the grant remains live*, and
	 * makes it outlive the grant through arrival, docking and launch — so it is
	 * neither a field of `granted` nor a field of the dock session. It is
	 * released by `releaseBerth`, which the outward aperture crossing calls.
	 */
	berthId: string | null;
}

export const newDockingState = (): DockingState => ({
	clearance: { kind: "none" },
	hostile: false,
	hostileUntilS: null,
	berthId: null,
});

/**
 * Give the berth back (§13.2): on the outward crossing that ends a launch, and
 * on a grant that expired without being used.
 *
 * **Cancellation is in the contract and has no caller**, which is said here
 * rather than implied: §13.2 also releases a reservation the pilot cancels, and
 * nothing in the game cancels a grant today. #148's traffic is what will need it.
 *
 * A verb rather than a field write at each site, because the two sites are in
 * two modules and a reservation released in one of them is a station that
 * slowly fills up with ships that left.
 *
 * **It spends a live grant along with the berth, and that is a correctness
 * rule rather than a courtesy.** §13.2 makes the grant *be* the reservation, so
 * a grant that outlived its berth is a clearance no berth answers for — and
 * `attemptEntry` would dock on it and hand `enterArrival` a null berth. It was
 * caught exactly that way: a capture launched and then flew a second entry
 * inside the same 600 s window, and the crossing threw. Re-requesting is free
 * (§6), so what the player loses is a keystroke.
 */
export const releaseBerth = (state: DockingState): DockingState =>
	state.berthId === null && state.clearance.kind !== "granted"
		? state
		: {
				...state,
				berthId: null,
				clearance:
					state.clearance.kind === "granted"
						? { kind: "none" }
						: state.clearance,
			};

export interface ClearanceRequest {
	gameTime: number;
	rangeKm: number;
	/** The station's berth catalogue (§13.2) — what a grant reserves out of. */
	interior: StationInterior;
	/** The requesting ship's envelope. Fit is geometric, so the protocol needs
	 *  the box rather than a size class. */
	hull: HullEnvelope;
	/**
	 * Which berths other ships hold (§6.1, §13.2). Injected, and that is a build
	 * obligation rather than a placeholder: station traffic is #148's and unbuilt, so
	 * without an injected input the queued branch would be unexercised code from
	 * the day it was written.
	 */
	occupied: ReadonlySet<string>;
	/** #13 §5.1.1's shipyard contraband scan. The predicate behind it is #8's;
	 *  requesting clearance is the moment it lands (§6). */
	scanFails?: boolean;
	/**
	 * Whether the **law**, not this protocol, refuses the pilot at this station
	 * (`civilian-combat.md` H5's witness and H7's shipyard standing, which is
	 * `legal.ts`'s `dockingRefusedByLaw`).
	 *
	 * **Kept out of `state.hostile` on purpose, because the two have different
	 * exits.** That field is §6's flip: a timed state with `hostileUntilS`, which
	 * `tickDocking` ends. A legal refusal has no timer to end it — its exit is
	 * heat decaying below Wanted — so writing it into the flip would hand the
	 * pilot a 600 s lock-out they never earned, and would keep the station hostile
	 * for ten minutes after the reason for it had gone.
	 *
	 * **Checked before the scan, and not merely first among equals.** A station
	 * that will not admit this pilot conducts no scan of their hold, and the scan
	 * branch is the one that starts a cooldown.
	 *
	 * Optional as `scanFails` is, for the same reason: a caller testing the
	 * geometry has no law to apply. `main.ts` is the caller that does, and its
	 * wire is held by the #366 rows in `tests/world-state-wiring.test.ts` — the
	 * one file here that reads `main.ts`'s source, and it has to: the wire is
	 * three call sites, and a module test cannot see whether they pass it.
	 */
	refusedByLaw?: boolean;
	/**
	 * Whether this station's berths admit nobody at all
	 * (`station.ts`'s `STATION_BERTHS_OPEN`, node #491) — the raider outpost's,
	 * until it has a market to dock into.
	 *
	 * **Its own reason, and asked before the law.** It is not hostility: a clean
	 * pilot refused there has done nothing, and "You are hostile" would tell them
	 * they had. And it is not a timed state either, so it writes nothing into
	 * `state.hostile`; a pilot who flies in anyway has no grant and is turned
	 * back by the barge rule like anyone else.
	 */
	closed?: boolean;
	// https://github.com/jcfischer/seelite/issues/1371
	sessionHere: boolean;
}

/**
 * Whether the station treats this pilot as hostile at its mouth: the flip, or
 * the law's refusal **unless the berth is closed**. At a closed berth the
 * law's verdict is moot — the raider outpost's would mark every clean pilot
 * who flew near it hostile without their asking anything — while a pilot who
 * barged it earned `state.hostile` like anywhere else. One rule, read by
 * `attemptEntry` and by the director that presents it, so the two cannot
 * disagree about which of closure and law wins.
 */
export function hostileAtMouth(
	state: Pick<DockingState, "hostile">,
	input: { refusedByLaw?: boolean; closed?: boolean },
): boolean {
	return (
		state.hostile || (input.refusedByLaw === true && input.closed !== true)
	);
}

/**
 * §6's protocol: granted, queued, or denied.
 *
 * Out of range is not one of the three replies — it is not a reply at all. A
 * request from outside `VICINITY_KM` leaves the state untouched, so a caller
 * that spams the key at 50,000 km neither queues nor is denied.
 */
export function requestClearance(
	state: DockingState,
	req: ClearanceRequest,
): DockingState {
	const interior = req.interior;
	if (req.rangeKm > VICINITY_KM) return state;
	if (req.closed)
		return { ...state, clearance: { kind: "denied", reason: "closed" } };
	// Either reason answers the same way, and neither may write the other: the
	// flip is `state.hostile` with a cooldown, the law is `refusedByLaw` with
	// none. See `ClearanceRequest.refusedByLaw`.
	if (state.hostile || req.refusedByLaw)
		return { ...state, clearance: { kind: "denied", reason: "hostile" } };
	if (req.scanFails)
		return {
			...state,
			clearance: { kind: "denied", reason: "contraband" },
			// A failed scan is what makes the arrival hostile, and the interim
			// cooldown applies to it exactly as it does to a barge — otherwise a
			// scan failure is the permanent lock-out §6 refuses.
			hostile: true,
			hostileUntilS: req.gameTime + HOSTILE_COOLDOWN_S,
		};
	// **A live grant is already the answer (#520).** The caller's occupancy
	// holds this ship's own reservation, so re-dealing from it read that berth
	// as another ship's: with every other berth held, a second press of the
	// clearance key turned a live grant into `queued` at the full capacity, and
	// the ship waited on itself until an unrelated berth freed. After the
	// hostility and scan branches, because a station that has since turned on
	// the pilot still refuses them.
	if (req.sessionHere || grantLive(state, req.gameTime)) return state;
	// **The grant *is* the reservation** (§13.2). A protocol that granted first
	// and assigned a berth on arrival could grant to a ship nothing fits, which
	// is the one case §13.2 answers with a denial rather than a queue.
	//
	// **A queue and a refusal are different answers, and `chooseBerth` gives one
	// `null` for both.** A hull too big for every berth in the catalogue was
	// getting `queued` at position 0 — a reply `tickDocking` re-evaluates every
	// frame and can never promote, because no ship leaving frees a berth that
	// would fit. §13.2 says such a hull is refused by the fit predicate; this is
	// where that refusal is spoken.
	if (!interior.berths.some((berth) => berthFits(berth, req.hull)))
		return {
			...state,
			clearance: { kind: "denied", reason: "no berth that fits" },
		};
	const berth = berthFor(req);
	if (!berth)
		return {
			...state,
			// **`position` is the injected occupancy, not a queue depth**, and it
			// is that because there is no queue: §6.1 records that station traffic is
			// #148's and unbuilt, so the only thing that can make a station full is
			// the map a caller writes. At a uniform catalogue the reply is
			// therefore always the capacity, which is honest about what is known
			// and no more. #148 owns the real figure.
			clearance: { kind: "queued", position: req.occupied.size },
		};
	return {
		...state,
		clearance: { kind: "granted", expiresAtS: req.gameTime + GRANT_WINDOW_S },
		berthId: berth.id,
	};
}

/** The berth a request would be given, or `null` when none is free that fits.
 *  One spelling, read by the request and by the promotion in `tickDocking`. */
function berthFor(req: {
	interior: StationInterior;
	hull: HullEnvelope;
	occupied: ReadonlySet<string>;
	gameTime: number;
}): Berth | null {
	return chooseBerth(req.interior, req.hull, req.occupied, req.gameTime);
}

/** Whether a grant is live at `gameTime` — the first half of §6's entry
 *  condition, and the half that is read *before* `hostile`. */
export function grantLive(state: DockingState, gameTime: number): boolean {
	return (
		state.clearance.kind === "granted" && gameTime < state.clearance.expiresAtS
	);
}

/**
 * The clock's effect on the protocol: grants expire, hostility decays, and a
 * queued ship is promoted when the slot frees.
 *
 * Pure and idempotent per clock value, so a caller may run it every frame.
 */
export function tickDocking(
	state: DockingState,
	gameTime: number,
	traffic: {
		interior: StationInterior;
		hull: HullEnvelope;
		occupied: ReadonlySet<string>;
		/**
		 * Whether this ship's own dock session is at *this* station — arriving,
		 * docked or launching.
		 *
		 * **Because the expiry below would otherwise evict a parked ship.**
		 * §13.2 holds the reservation "through arrival, docking and launch", and
		 * a grant is only 600 s: a player who sat docked for eleven minutes lost
		 * the berth they were standing in. `tickDocking` has no view of the dock
		 * session, so the caller supplies the one bit it needs.
		 *
		 * **Required, not optional.** The default was `false`, which is the
		 * eviction path — so a caller that forgot it got the bug rather than a
		 * compile error.
		 */
		sessionHere: boolean;
	},
): DockingState {
	let next = state;
	if (
		next.hostile &&
		next.hostileUntilS !== null &&
		gameTime >= next.hostileUntilS
	)
		next = { ...next, hostile: false, hostileUntilS: null };
	if (
		next.clearance.kind === "granted" &&
		gameTime >= next.clearance.expiresAtS
	)
		// Expiry returns to `none` rather than to `denied`: re-request is free
		// (§6), and a denial the player did not earn would read as one they did.
		// **The reservation goes with it** (§13.2) — *unless the ship is in
		// it*: an unused grant that lapses must not leave a berth held by a ship
		// that never arrived, and a used one must not evict a ship that did.
		next = traffic.sessionHere
			? { ...next, clearance: { kind: "none" } }
			: releaseBerth({ ...next, clearance: { kind: "none" } });
	if (next.clearance.kind === "queued") {
		const berth = berthFor({ ...traffic, gameTime });
		if (berth)
			next = {
				...next,
				clearance: { kind: "granted", expiresAtS: gameTime + GRANT_WINDOW_S },
				berthId: berth.id,
			};
	}
	return next;
}

// ---------------------------------------------------------------------------
// The entry, composed
// ---------------------------------------------------------------------------

export interface EntryOutcome {
	docked: boolean;
	evaluation: EntryEvaluation;
	state: DockingState;
	/** Zero on a successful dock. */
	damage: number;
	/** Where the bounce leaves the ship, or `null` on a dock. */
	repelled: EntryPose | null;
	/** Whether this crossing was the missing-grant case — the only one that
	 *  turns the station hostile. */
	barged: boolean;
	/** Whether shared Traffic lane ownership, rather than piloting, refused it. */
	laneBlocked: boolean;
}

/**
 * One crossing of the aperture plane, start to finish.
 *
 * **Clearance is a precondition, evaluated before §3's checks — not check 1.**
 * The ordering has to be explicit because the flip and check 1 would otherwise
 * resolve at the same instant: an implementation that read `state.hostile`
 * before applying the flip lets barging dock cleanly, and clearance stops being
 * mandatory through a read ordering nobody chose. So the entry condition is
 * `grantLive && !hostile`, in that order, and the flip lands *before*
 * `evaluateEntry` sees the state.
 */
export function attemptEntry(input: {
	frame: ApertureFrame;
	pose: EntryPose;
	state: DockingState;
	gameTime: number;
	/** Shared station-lane arbitration. Omitted by pure docking callers. */
	laneAvailable?: boolean;
	damageScale?: number;
	/** The law's refusal, same input and same reason as on `ClearanceRequest`:
	 *  it belongs to the pilot and the station, not to this session's state, and
	 *  it must not be written into `state.hostile`. */
	refusedByLaw?: boolean;
	/** `ClearanceRequest.closed`: at a closed berth the law's refusal is moot and
	 *  is not reported as hostility. The entry fails anyway — nobody holds a
	 *  grant there, so it is a barge. */
	closed?: boolean;
}): EntryOutcome {
	const { frame, pose, gameTime } = input;
	const barged = !grantLive(input.state, gameTime);
	const laneBlocked = input.laneAvailable === false;
	const state: DockingState = barged
		? {
				...input.state,
				hostile: true,
				hostileUntilS: gameTime + HOSTILE_COOLDOWN_S,
			}
		: input.state;

	// **The law's refusal is a hostile check, not a barge.** A pilot cleared
	// before the offence has a live grant and did not arrive without one; what
	// changed is the station's reason for admitting them. So `barged` stays false
	// — and the flip, with its cooldown, is not started for them.
	const evaluation = evaluateEntry(frame, pose, {
		hostile: hostileAtMouth(state, input),
	});
	// A barge is a failed entry whatever the geometry says: the checks are
	// evaluated so the diagnostics are complete, and the verdict is not theirs.
	const docked = !barged && !laneBlocked && evaluation.passed;
	if (docked)
		return {
			docked: true,
			evaluation,
			state,
			damage: 0,
			repelled: null,
			barged,
			laneBlocked,
		};
	return {
		docked: false,
		evaluation,
		// §2.0: a failed entry keeps its clearance grant. Failing the geometry is
		// a piloting error, not a protocol violation, and making the player
		// re-request after every bounce would turn §6 into paperwork.
		state,
		// Losing an otherwise-valid shared-lane claim is traffic control, not a
		// piloting mistake. Repel safely without charging hull damage.
		damage:
			laneBlocked && evaluation.passed
				? 0
				: entryDamage(evaluation.speedKms, input.damageScale),
		repelled: repel(frame, pose),
		barged,
		laneBlocked,
	};
}

// ---------------------------------------------------------------------------
// §7 — the docking computer
// ---------------------------------------------------------------------------

/** The name the equipment table files it under (`economy-trade.md` §7, 1,000 Cr).
 *  A string rather than an import: `market.ts` owns the price and this module
 *  owns the behaviour, and neither should have to load the other. */
export const DOCKING_COMPUTER = "Docking Computer";

/** How far outside the aperture plane the computer lines up before running in,
 *  km. Far enough that the line-up turn happens off the axis rather than in the
 *  last few metres of it. */
export const COMPUTER_STANDOFF_KM = 3;

/**
 * How far the run-in aim point sits *inside* the aperture plane, km (node #32's
 * orbit floor exposed this: at the higher orbital speeds the approach converges
 * a little tighter, and an aim point exactly on the plane degenerates exactly
 * where the ship crosses it — the target and the position coincide, the
 * commanded nose swings sideways in the last seconds, and check 2's 35° nose
 * row fails a profile whose position is clean. Aiming a hair inside keeps
 * `toTarget` non-zero through the crossing, so the nose holds the axis instead
 * of being yanked off it. The ship never reaches the point — `resolveCrossing`
 * disengages the computer at the plane — so this is a direction reference, not a
 * course change. Small beside the 0.12 km slot, so it does not move the
 * approach; large compared with the ~2 m lateral error the run-in actually
 * carries, so the commanded direction stays stable in the gap between.
 */
export const COMPUTER_AIM_INSIDE_KM = 0.05;

/**
 * How far ahead of the ship the run-in aims, as a fraction of its distance to
 * the aim point (#315). Never shorter than `COMPUTER_AIM_INSIDE_KM`, so the
 * last few hundred metres fly the geometry #32 pinned.
 *
 * **Aiming at the slot holds the lateral error in proportion to the distance,
 * and the orbit adds to it.** A ship flying at a point stays on the line to
 * that point, so its angle off the axis never closes — and §5's axis swings as
 * the station orbits, so that angle grows for the whole run-in. At a 90 min
 * orbit it passes the cone's 3° inside a minute, the ship leaves the corridor,
 * and the line-up turns it back toward an entry point kilometres behind it.
 * Aiming at the axis a quarter of the remaining distance ahead makes an offset
 * the ship already has decay as the fourth power of the distance instead.
 *
 * **That is not a guarantee against the orbit.** The swing keeps adding a lag,
 * about ω × axial × lookahead / speed, and at the run-in's speed floor that
 * lag shrinks linearly, as the cone does. So the margin is measured:
 * `scripts/measure-computer-approach.ts` flies the sweep and prints it.
 */
export const COMPUTER_RUN_IN_LOOKAHEAD = 0.25;

/**
 * The corridor the computer runs in through: a **cone**, not a cylinder.
 *
 * `COMPUTER_CORRIDOR_KM` is its half-width at the aperture plane — a fifth of
 * the slot's half-height, so the run-in ends well inside check 5 — and
 * `COMPUTER_CONE_TAN` is how much it opens per kilometre of standoff.
 *
 * A cylinder was the first version and it did not fly. The docking axis points
 * at the parent body, so it **swings as the station goes round its orbit**, and
 * the corridor entry point swings with it; the ship chases that point with a
 * lag of a few metres and a fixed 7 m tolerance is never met. Measured in the
 * browser it held 12–33 m off-axis and dithered at the standoff for the whole
 * 600 s grant. A cone is met at range and tightens as the ship closes, which is
 * the shape the approach actually has — and the run-in aims at the axis ahead
 * of the ship (`COMPUTER_RUN_IN_LOOKAHEAD`), so the lateral error shrinks
 * faster than the cone does rather than needing to be flown out first.
 */
export const COMPUTER_CORRIDOR_KM = 0.007;
export const COMPUTER_CONE_TAN = Math.tan((3 * Math.PI) / 180);

/** The lead time the computer's speed law divides by, seconds — #14's
 *  `approachLeadS`, which is the law §3.1 says the gate rhymes with. */
export const COMPUTER_LEAD_S = 3;

/**
 * The floor under the run-in speed, km/s.
 *
 * `distance / lead` alone goes to zero as the slot is reached, so the ship
 * converges on the plane asymptotically and never crosses it — the approach
 * completes in the limit and never in a frame. A floor well under the gate is
 * what turns the arrival into an event. A floor on the *line-up* leg would be
 * the opposite mistake: it makes the ship orbit the point it is trying to reach,
 * which is what the first version of this function did.
 */
export const COMPUTER_RUN_IN_MIN_KMS = V_GATE_KMS * 0.2;

/** The run-in cap, km/s: under the gate rather than at it, so a crossing this
 *  function commands cannot fail check 6 on a rounding. */
export const COMPUTER_RUN_IN_MAX_KMS = V_GATE_KMS * 0.6;

export interface ComputerInput {
	frame: ApertureFrame;
	pose: EntryPose;
	state: DockingState;
	gameTime: number;
	/** #5's assist cap, passed in rather than imported: `sim.ts` owns the flight
	 *  model, and a copy of its cap here would be a second place to retune. */
	maxSpeedKms: number;
	/**
	 * The phase the previous step returned — `"idle"` on the first.
	 *
	 * **Required, and it is what makes the phase a decision rather than a
	 * reading (#315).** A ship held at zero run-in speed parks wherever it
	 * crossed the cone, which is on its surface, and the swinging axis carries
	 * the cone off it: the phase flipped to `line-up` for one step every ~20
	 * frames, turned the nose by yaw·dt and kicked the throttle. A default here
	 * would let a caller that forgot silently get the flicker back.
	 */
	previousPhase: ComputerPhase;
	lineUpLeg?: () => Leg | null;
}

/**
 * One leg of the line-up (node #1753), which `ComputerInput.lineUpLeg` is asked
 * for only on a step that lines up. `null` there means no way to the corridor
 * is clear; with no `lineUpLeg` at all the line-up aims straight at the corridor
 * entry, which is the law read without a station round it.
 *
 * `aim` is the point it aims at. `pathKm` is the distance its speed is read
 * off: the whole way to the corridor, so a corner is not a stop, and zero while
 * the ship has to turn before it may thrust. `up` is which way up when it is
 * not the slot's: a ship waiting among the solids keeps its own.
 */
export interface Leg {
	aim: Vec3;
	pathKm: number;
	up?: Vec3;
	brake?: true;
}

/** Which leg of §7 the computer is flying. One declaration, read everywhere. */
export type ComputerPhase = "line-up" | "run-in" | "idle";

export interface ComputerCommand {
	engaged: boolean;
	brake?: true;
	/** Why it will not fly, or `null`. It never bypasses a check (§7), so every
	 *  refusal here is a condition a pilot would also have failed. */
	refused: "no-clearance" | "hostile" | "out-of-range" | "no-route" | null;
	/** Where to point, and which way up. Meaningless when not engaged. */
	nose: Vec3;
	up: Vec3;
	/** Commanded speed in the station's frame, km/s. */
	speedKms: number;
	phase: ComputerPhase;
}

/**
 * One frame of §7's autopilot: roughly the profile a competent pilot flies.
 *
 * **It is not given any authority §3 does not give a pilot**, which is a weaker
 * and truer statement than "it never bypasses a check". Two halves, and they
 * are enforced in different places:
 *
 * - **Clearance and hostility it enforces itself**, here, by refusing to fly.
 *   That half is a property of this function and nothing downstream can undo it.
 * - **The gate it can only ever *ask* for.** This returns a commanded speed;
 *   `main.ts` turns it into a throttle and #5's assist integrates it, so what
 *   crosses the plane is the assist's tracking of the command, not the command.
 *   A run commanded at exactly `V_GATE` arrives at about 1.005× it once the
 *   lateral remainder is counted — which is why the run-in cap is well *under*
 *   the gate rather than at it, and why the checks still run on the crossing
 *   this produces like any other. The computer is not trusted; it is aimed.
 *
 * A computer that could dock where a pilot could not would make §3 decoration,
 * and the reason it cannot is that it goes through the same `attemptEntry`.
 *
 * Two phases, and the split is what keeps check 5 satisfiable: lining up aims
 * at a point on the axis well outside the plane, so the turn happens in open
 * space; the run-in aims at the slot centre from inside the corridor. Flying
 * straight at the slot from wherever the ship happens to be is the hull-face
 * approach §9.2.4 exists to catch.
 */
/**
 * Is the ship lined up enough to run in? §7's corridor, as its own predicate.
 *
 * A **cone**: `COMPUTER_CORRIDOR_KM` at the aperture plane, opening by
 * `COMPUTER_CONE_TAN` per kilometre of standoff. Extracted from the step
 * function because it is the piece of §7 most likely to be retuned and the one
 * a test can pin without flying anything — the first version was a cylinder and
 * the autopilot never met it.
 */
export function insideCorridor(
	frame: ApertureFrame,
	pose: EntryPose,
	widthFactor = 1,
): boolean {
	const axial = dot(pose.rel, frame.axis);
	if (axial < frame.planeKm) return false;
	return (
		offAxisKm(frame, pose.rel) <=
		widthFactor * corridorHalfWidthKm(frame, axial)
	);
}

/** A station-frame position's distance from the docking axis, km. */
export function offAxisKm(frame: ApertureFrame, rel: Vec3): number {
	return length(sub(rel, scale(frame.axis, dot(rel, frame.axis))));
}

/** The corridor's half-width at an axial distance, km — the cone's one law. */
export function corridorHalfWidthKm(
	frame: ApertureFrame,
	axialKm: number,
): number {
	return COMPUTER_CORRIDOR_KM + COMPUTER_CONE_TAN * (axialKm - frame.planeKm);
}

/**
 * The fraction of the corridor a ship must be inside to **start** the run-in;
 * it keeps running in until it leaves the whole corridor (#315).
 *
 * Hysteresis, with the tight side on entry: a ship that starts its run-in on
 * the cone's surface is one swing of the axis from leaving it, so a held run-in
 * parked there flipped to `line-up` for a frame at a time. Entering at half the
 * width parks it with half the corridor between it and the edge.
 */
export const COMPUTER_ENTRY_WIDTH_FACTOR = 0.5;

/**
 * How far the nose may be off the direction the computer aims it and still
 * thrust at all.
 *
 * **Turn, then burn (#315).** The assist drives the ship along the nose it has,
 * not the nose it is being turned toward, and a slew is a second or more. A
 * ship parked on the axis whose correction is lateral therefore thrust *down
 * the axis* for every frame the nose took to come round: held at the corridor
 * it walked toward the station, and once inside the entry point — with the
 * target now behind it — ran away toward it. **Beyond** this angle the speed is
 * zero; inside it the speed ramps to full as the cosine of the error goes from
 * cos(20°) to 1.
 */
export const COMPUTER_THRUST_CONE_RAD = (20 * Math.PI) / 180;

/** The fraction of its speed the computer may fly on the nose it has (#315). */
export function thrustAlignment(nose: Vec3, aimed: Vec3): number {
	const floor = Math.cos(COMPUTER_THRUST_CONE_RAD);
	return Math.min(1, Math.max(0, (dot(nose, aimed) - floor) / (1 - floor)));
}

/**
 * §7's speed law: #14's `distance / lead` on both legs, clamped differently.
 *
 * The line-up has **no floor**, so it converges on the corridor entry instead of
 * orbiting it; the run-in has one, so the crossing happens in a frame rather
 * than in the limit. Getting that pair the wrong way round is what produced the
 * 600 s dither §7 records, so the two clamps are named here rather than inlined.
 */
export function approachSpeed(
	distKm: number,
	lined: boolean,
	maxSpeedKms: number,
): number {
	return lined
		? Math.min(
				COMPUTER_RUN_IN_MAX_KMS,
				Math.max(COMPUTER_RUN_IN_MIN_KMS, distKm / COMPUTER_LEAD_S),
			)
		: Math.min(maxSpeedKms, distKm / COMPUTER_LEAD_S);
}

type Aim = Pick<Leg, "aim" | "up" | "brake"> & { pathKm?: number };

const lineUp = ({ lineUpLeg }: ComputerInput, entry: Vec3): Aim | null =>
	lineUpLeg ? lineUpLeg() : { aim: entry };

export function dockingComputerStep(input: ComputerInput): ComputerCommand {
	const { frame, pose, state, gameTime } = input;
	const idle = (refused: ComputerCommand["refused"]): ComputerCommand => ({
		engaged: false,
		refused,
		nose: pose.nose,
		up: pose.up,
		speedKms: 0,
		phase: "idle",
	});

	// Same order as §6's entry condition, for the same reason.
	if (!grantLive(state, gameTime)) return idle("no-clearance");
	if (state.hostile) return idle("hostile");
	if (length(pose.rel) > VICINITY_KM) return idle("out-of-range");

	const axial = dot(pose.rel, frame.axis);
	const corridorAxial = frame.planeKm + COMPUTER_STANDOFF_KM;

	// **The line-up target is a fixed point, not the axis abeam the ship.**
	// Aiming at `axis · currentAxial` gives a target that retreats as the ship
	// moves, and with a floor under the speed the result is a limit cycle: the
	// ship circles a few metres off the axis, closes nothing, and the grant
	// expires under it. Measured at 2 rpm it held 17 m of offset for the whole
	// 600 s window. The corridor entry is a place, so the leg to it terminates.
	const lined = insideCorridor(
		frame,
		pose,
		input.previousPhase === "run-in" ? 1 : COMPUTER_ENTRY_WIDTH_FACTOR,
	);
	// The run-in aim sits a hair *inside* the plane (COMPUTER_AIM_INSIDE_KM):
	// an aim exactly on the plane degenerates as the ship closes — target and
	// position coincide at the crossing, the commanded nose swings, and the
	// nose row of check 2 fails a clean position. The slot is a volume, so the
	// aim is still "the slot", and the lateral error still closes in proportion
	// to the distance.
	// The aim never crosses to the far side of the plane, however thin the
	// aperture is: clamped to stay inside (never below half the plane).
	const aimKm = Math.max(
		frame.planeKm - COMPUTER_AIM_INSIDE_KM,
		frame.planeKm / 2,
	);
	// The run-in aims at the axis ahead of the ship, not at the aim point
	// itself: see `COMPUTER_RUN_IN_LOOKAHEAD` for why a point aim is left
	// behind by the orbit.
	const aheadKm = Math.max(
		COMPUTER_AIM_INSIDE_KM,
		COMPUTER_RUN_IN_LOOKAHEAD * (axial - aimKm),
	);
	const leg: Aim | null = lined
		? { aim: scale(frame.axis, Math.max(aimKm, axial - aheadKm)) }
		: lineUp(input, scale(frame.axis, corridorAxial));
	if (!leg) return idle("no-route");

	const toTarget = sub(leg.aim, pose.rel);
	const aimDistKm = length(toTarget);
	const distKm = leg.pathKm ?? aimDistKm;
	// The run-in's speed still reads the distance to the aim point. The
	// lookahead point is a direction, and a speed law read off it would crawl.
	const speedKms = approachSpeed(
		lined ? Math.max(distKm, axial - aimKm) : distKm,
		lined,
		input.maxSpeedKms,
	);
	const nose = aimDistKm === 0 ? pose.nose : unit(toTarget);

	return {
		engaged: true,
		brake: leg.brake,
		refused: null,
		nose,
		// Track the slot's roll throughout, not only on the run-in: §4's spin
		// makes the roll match a tracking problem, and starting to track only at
		// the corridor leaves the fastest spinner a turn to make in the last
		// three kilometres.
		// `up`, not `across`: check 4's reference (#158), and the computer has to
		// fly at the pose the check accepts or the autopilot is the defect —
		// #157 was reported as a ship entering the slot at 90°.
		up:
			leg.up ??
			(frame.aperture.kind === "slot" ? slotBasis(frame).up : pose.up),
		speedKms: speedKms * thrustAlignment(pose.nose, nose),
		phase: lined ? "run-in" : "line-up",
	};
}

/**
 * An attitude from two independently slewed directions.
 *
 * `up` is re-orthogonalised against `nose`, because two directions turned
 * separately stop being perpendicular after the first step and are then not an
 * attitude at all. Returns the nose unchanged and a corrected up; `null` when
 * the two are parallel and there is no attitude to build.
 *
 * Here rather than in each caller because there were two partial copies — the
 * renderer's `setAttitude` and `tests/docking.test.ts`'s flight harness — and
 * the tier that verifies the autopilot should not carry its own version of the
 * law the autopilot is flown by.
 */
export function orthonormalise(
	nose: Vec3,
	up: Vec3,
): { nose: Vec3; up: Vec3 } | null {
	const f = unit(nose);
	const corrected = sub(up, scale(f, dot(up, f)));
	if (length(corrected) < 1e-12) return null;
	return { nose: f, up: unit(corrected) };
}

/**
 * Rotate `from` toward `to` by at most `maxRad`, staying on the unit sphere.
 *
 * Here rather than in the caller because both the computer's harness and the
 * renderer need the same law, and two spellings of a slerp step is how the
 * autopilot and the drawn ship come to disagree about where the nose is.
 */
export function slewToward(from: Vec3, to: Vec3, maxRad: number): Vec3 {
	const a = unit(from);
	const b = unit(to);
	const c = Math.min(1, Math.max(-1, dot(a, b)));
	const angle = Math.acos(c);
	if (angle <= maxRad || angle === 0) return b;
	// The component of `b` perpendicular to `a`, normalised: the direction to
	// turn in. Antiparallel is the one case with no such direction, and any
	// perpendicular will do — the caller is turning through 180° either way.
	// **A tolerance, not `=== 0`.** For a nearly-antiparallel pair the
	// perpendicular component is tiny but non-zero, and normalising it amplifies
	// float noise into an essentially random turn direction — the case the
	// fallback exists for, taken by the branch that assumes a good one.
	const perp = sub(b, scale(a, c));
	const dir = length(perp) < 1e-9 ? anyPerpendicular(a) : unit(perp);
	return add(scale(a, Math.cos(maxRad)), scale(dir, Math.sin(maxRad)));
}
