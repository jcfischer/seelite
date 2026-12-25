/**
 * The unit scheme, and the distances the three render layers are cut at.
 *
 * A leaf: it imports nothing, and that is its job. Both the headless simulation
 * and the renderer read these, and neither should have to import the other to
 * find out how big a kilometre is.
 *
 * The scheme comes from the scale research
 * (`docs/research/space-scale-rendering.md`, node #3) and is not a free choice
 * to make locally:
 *
 * - **Sim space is kilometres in float64**, plain JS numbers, outside Three.js.
 *   1 AU ≈ 1.5·10⁸ km sits well inside float64's 53-bit mantissa — sub-
 *   millimetre precision at that distance — so nothing in the simulation needs
 *   a split-double trick.
 * - **Render space is float32**, so everything the GPU sees must stay within
 *   ~10⁴ units of the origin. Past ~10⁵ the quantisation is visible as jitter;
 *   past ~10⁶ it is obvious.
 *
 * Those two facts are why there is a `FAR_SCALE` at all: no single float
 * coordinate space spans a solar system, so distant bodies are drawn shrunk and
 * pulled in by the same factor, which preserves their angular size while
 * bringing their coordinates back into budget.
 */

/** One astronomical unit, in kilometres. The IAU's exact definition. */
export const AU_KM = 1.495978707e8;

/**
 * The speed of light, km/s.
 *
 * Here because it is a *unit*, and because three files were spelling it out
 * independently — the renderer's HUD, a probe, and the pacing sweep. #10 argues
 * the cruise regime in multiples of c (§0, §2.3) and #14 tuned it in them, so
 * the conversion is load-bearing prose as well as arithmetic: a probe with its
 * own copy is a probe that can disagree with the page about how fast 20 c is.
 */
export const C_KMS = 299792.458;

/**
 * The largest frame delta the simulation will accept, in seconds.
 *
 * A backgrounded tab returns with a delta of whole seconds, and integrating that
 * in one step puts the ship somewhere absurd. It lives in the unit scheme rather
 * than in the renderer that enforces it because the probes step the world
 * themselves and have to know what a worst-case frame *is* — the cruise probe
 * flies its leg at exactly this delta, on purpose.
 */
export const MAX_DT = 0.1;

/**
 * How far out the near layer reaches, in kilometres.
 *
 * Ships, stations, cargo, weapons fire — anything drawn at 1:1 — lives inside
 * this radius, so the largest coordinate the GPU sees from the near layer is
 * 2·10⁴. That is an order of magnitude below where jitter starts, which leaves
 * room for the layer to grow without a precision review.
 */
export const NEAR_FAR_KM = 2e4;

/**
 * The near camera's near plane, in kilometres — 10 metres.
 *
 * With a far plane of `NEAR_FAR_KM` this is a near:far ratio of 2·10⁶, which a
 * 24-bit depth buffer carries without z-fighting. That ratio is the whole
 * reason the layering exists, and it is why `logarithmicDepthBuffer` is *not*
 * enabled: log-depth writes `gl_FragDepth`, which disables early-Z and costs
 * several milliseconds a frame, to solve a problem this scheme does not have.
 */
export const NEAR_NEAR_KM = 0.01;

/**
 * The far layer's scale factor — "scaled space", the KSP trick.
 *
 * A body's position *and* radius are both multiplied by this, so its angular
 * size is unchanged and it looks exactly as big as it should. A star at 1 AU
 * lands at 1,495 units; a planet 5 AU out lands at ~7,500. Both comfortably
 * inside the f32 budget, which is what the factor was chosen for.
 */
export const FAR_SCALE = 1e-5;

/** The intermediate scale for close stars, planets, and moons. It keeps their
 * centres and radii small enough for float32 while leaving local gameplay at
 * the 1:1 near scale. */
export const APPROACH_SCALE = 1e-3;

/** Camera planes in approach-scale units. Five physical kilometres fit before
 * the near clip, while the 400,000:1 ratio stays below the near layer's budget. */
export const APPROACH_NEAR_UNITS = 0.005;
export const APPROACH_FAR_UNITS = 2e3;

/**
 * Where an approaching body changes layers, in kilometres.
 *
 * Deliberately below `NEAR_FAR_KM`: the handoff has to happen while the object
 * is still inside the near layer's reach, or it would vanish for the span
 * between leaving one layer and being admitted to the other.
 *
 * **Now load-bearing.** While the world was a scaffold this was a name with no
 * call site: bodies were far and the station was near, by kind, forever. Real
 * content ends that — a system's stations sit on planetary orbits an AU or more
 * from the arrival point, and a station drawn at 1:1 an AU away is past the near
 * camera's far plane, which on screen is indistinguishable from the game having
 * generated nothing. So the layer a body draws in is now its *distance* from
 * the camera against this number, for every body regardless of kind. "Bodies
 * far, stations near" is what that rule produces when you are parked at a
 * station, which is the only situation the scaffold ever had.
 *
 * The handoff is measured centre-to-camera. For a gas giant, whose radius can
 * exceed this distance, that means the swap happens when the camera is already
 * inside the sphere — a body's *surface* would be the honest test. Nothing can
 * approach a planet yet (#10's cruise regime is unbuilt) and there is no
 * collision, so the two rules are indistinguishable in play; the surface form
 * needs a near layer that reaches past `NEAR_FAR_KM`, which is a real decision
 * and not one to settle in a renderer.
 */
export const HANDOFF_KM = 1e4;

/**
 * The hysteresis on that handoff: a body admitted to the near layer is not
 * returned to the far one until it is this much further out.
 *
 * Not about apparent size, which is identical either side by construction. It is
 * about *ordering* — the near pass clears depth, so a body oscillating across
 * the threshold would swap in front of and behind its neighbours on alternate
 * frames. One band is cheaper than reasoning about when that matters.
 *
 * Here rather than in the renderer that applies it, because it widens the reach
 * the near layer must actually have: the constraint is
 * `HANDOFF_KM × HANDOFF_HYSTERESIS < NEAR_FAR_KM`, and a constant living in
 * `main.ts` could only be checked with a browser open. `tests/headless.test.ts`
 * asserts it as the arithmetic it is.
 */
export const HANDOFF_HYSTERESIS = 1.05;

/**
 * The far layer's camera planes, in *far-layer units* (kilometres × FAR_SCALE).
 *
 * The near plane must admit a body that has *not* yet crossed the handoff, or
 * there is a band between `FAR_NEAR_UNITS / FAR_SCALE` and `HANDOFF_KM` where a
 * body is in the far layer and clipped out of it. At `HANDOFF_KM` a body sits
 * at 0.1 units, so this is half that.
 *
 * The far plane is bounded by the *content*, which is what makes it affordable.
 * Bodies orbit inside `MAX_ORBIT_AU` (6 AU) of the star, and the arrival point
 * is pushed out only far enough to clear the outermost of them, so the ship
 * stays inside `MAX_ORBIT_AU + ARRIVAL_CLEARANCE_AU`. Worst case is a body
 * diametrically opposite: `2·6 + 0.25 = 12.25 AU`, or 1.8·10⁴ far-units.
 * `sim.test.ts` asserts it over 50 systems of one galaxy, where the largest
 * actually seen is 9.8·10³ far-units at 6.54 AU — so the derived bound has real
 * headroom over the observed one, which is the direction a bound should be
 * wrong in.
 *
 * Note what that means for the "~10⁴ units" figure at the top of this file: it
 * is a comfort target, not a limit. A far-layer coordinate can reach 1.8·10⁴ in
 * a wide system, still an order of magnitude below the 10⁵ where quantisation
 * becomes visible. A test asserting a flat 10⁴ passes or fails on which sample
 * it was given — an exploratory sweep during review found 2 world seeds in 400
 * whose *start* system exceeded it, which is how the first version of that test
 * came to pass by luck. That sweep was a measurement, not a committed artefact;
 * what the suite checks is the derived bound above.
 *
 * 4·10⁴ units is 26 AU — headroom on the derived bound — and a near:far ratio
 * of 8·10⁵, *tighter* than the 10⁶ the scaffold ran at with a 1-unit near plane.
 * Dropping the near plane to make room for the handoff costs nothing in depth
 * precision because the far plane came down further.
 */
export const FAR_NEAR_UNITS = 0.05;
export const FAR_FAR_UNITS = 4e4;

/**
 * The radius the background star sphere is drawn at, in *background-layer*
 * units — which are not kilometres and are not meant to be.
 *
 * The background layer has no depth of its own: it is drawn first, with depth
 * writes off, and re-centred on the camera every frame so it never parallaxes.
 * The radius is therefore arbitrary and only has to sit between that layer's
 * near and far planes.
 */
export const BACKDROP_RADIUS = 5;

/**
 * Which layer a body belongs in, given how far away it is and where it is drawn
 * now.
 *
 * A pure function, and here rather than in the renderer because everything it
 * depends on is here: it is the decision `HANDOFF_KM` and `HANDOFF_HYSTERESIS`
 * exist to make, and leaving it in `Game` meant the two constants were asserted
 * headlessly while the rule reading them needed a browser. The renderer keeps
 * the state — which body is in which layer — and asks this what to do with it.
 *
 * `current` is what makes the band directional: a body already drawn near is
 * held there until it is `HANDOFF_HYSTERESIS` past the threshold, so a body
 * sitting on the line does not swap every frame. Pass `undefined` for a body
 * that has not been placed yet, which is the far case — nothing starts inside
 * the handoff.
 */
export function layerFor(
	current: "near" | "far" | undefined,
	distanceKm: number,
): "near" | "far" {
	const threshold =
		current === "near" ? HANDOFF_KM * HANDOFF_HYSTERESIS : HANDOFF_KM;
	return distanceKm <= threshold ? "near" : "far";
}

/** The generated body kinds that use surface-relative scaled-space approach. */
export function isMassive(kind: string): boolean {
	return kind === "star" || kind === "planet" || kind === "moon";
}

/**
 * The scaled-space layer for a massive body's close approach. Unlike local
 * objects, its seam is measured from the surface: a gas giant's centre may sit
 * well past the 1:1 near camera while the pilot is only 10,000 km from its
 * surface. The outward hysteresis is the same state machine as `layerFor`. The
 * renderer dispatches massive kinds only through this function, so they never
 * consume the local 1:1 depth budget.
 */
export function massiveLayerFor(
	current: "approach" | "far" | undefined,
	surfaceDistanceKm: number,
	ringDistanceKm = Infinity,
): "approach" | "far" {
	const threshold =
		current === "approach" ? HANDOFF_KM * HANDOFF_HYSTERESIS : HANDOFF_KM;
	return Math.min(surfaceDistanceKm, ringDistanceKm) <= threshold
		? "approach"
		: "far";
}

/** The one scale factor used when a mesh occupies each render layer. */
export function scaleFor(layer: "near" | "approach" | "far"): number {
	return layer === "near"
		? 1
		: layer === "approach"
			? APPROACH_SCALE
			: FAR_SCALE;
}

/**
 * Where float32 quantisation starts showing as jitter, in render units.
 *
 * The figure the top of this file quotes, named so it can be asserted rather
 * than restated. It is a property of the *coordinate space* — how big a number
 * a float32 still resolves smoothly — so it is independent of `FAR_SCALE` and of
 * whatever the generator's orbit envelope happens to be. That independence is
 * the point: a probe checking a far-layer coordinate against this cannot go
 * falsely red when the generator widens or `FAR_SCALE` is retuned, and it still
 * catches a `FAR_SCALE` that has stopped doing its job.
 *
 * The tighter, content-derived bound — `2·MAX_ORBIT_AU + ARRIVAL_CLEARANCE_AU`
 * scaled — belongs to the headless tests, which can import the generator's
 * constants instead of copying them. `~10⁴ units` in the header is that comfort
 * target; this is the actual ceiling.
 */
export const F32_JITTER_UNITS = 1e5;

/**
 * A distance in the unit that makes it readable: kilometres up close, AU once
 * the kilometre figure has stopped meaning anything to a human.
 *
 * The switch is at 0.01 AU with three decimals on each side, which is a
 * continuous readout: 1.5·10⁶ km reads as "0.010 AU", and one AU-step is
 * 1.5·10⁵ km against a last km-step of 0.1 km. An earlier version switched at
 * 1e5 km — 0.00067 AU — where three AU decimals cannot resolve anything: every
 * distance from 10⁵ to 2.2·10⁵ km displayed as the same "0.001 AU".
 */
const RANGE_AU_SWITCH_KM = 0.01 * AU_KM;

/**
 * Here rather than in `main.ts`, because the Navigation list prints the same
 * quantity. Two ladders drift the moment one is tuned, and this file is the
 * leaf both tiers can already import.
 */
export function range(km: number): string {
	return km < RANGE_AU_SWITCH_KM
		? `${km.toFixed(1)} km`
		: `${(km / AU_KM).toFixed(3)} AU`;
}
