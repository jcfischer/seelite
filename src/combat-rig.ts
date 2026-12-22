/**
 * THROWAWAY #48's combat prototype, as one removable thing.
 *
 * ## Why it is a file rather than eight guarded branches
 *
 * The rig used to live inside `Game`: ten fields, two meshes built in the
 * constructor, two keys in the command switch, a step branch, a render branch,
 * a resize hook, and the whole fitted-overlay block on the glass. Every one of
 * those sites sat in a production path behind an `if (combatPrototypeEnabled)`,
 * so removing the prototype — which is the *point* of a prototype — meant
 * surgery across code that has nothing to do with combat. #61 is that bill
 * coming due before #8's production combat lands and doubles it.
 *
 * The rig therefore owns everything the prototype touches: its scene objects,
 * its input mapping, its simulation step, its glass, and the hooks the browser
 * probe drives it with. `Game` reaches it through one nullable field.
 *
 * **What removal costs is a grep, not a number in a comment.** Two earlier
 * drafts of this paragraph put a figure here and both were wrong — the first
 * said "a file and a field" and undercounted by an order of magnitude, the
 * second gave a precise reference count that was off by two and omitted four
 * files. A frozen inventory in prose is a claim that rots on the next commit,
 * which is the failure this file is otherwise about. So:
 *
 * ```
 * rg -l 'combat' src tests scripts     # every file the prototype reaches
 * rg -c 'combatRig' src/main.ts scripts/probe-live-cockpit.mjs
 * ```
 *
 * That spans this file, `combat-prototype.ts` and its test, the boundary test,
 * the absence block in `probe-boot.mjs`, and the rig's references in
 * `probe-live-cockpit.mjs`. It is a lot more than a file and a field.
 *
 * **The claim worth making is about shape rather than size.** Every site in
 * `Game` is now a `?.` call on one nullable field, which the compiler finds and
 * a source scan can hold at zero (`tests/combat-rig-boundary.test.ts`). Before,
 * it was ten fields and eight guarded branches threaded through the
 * constructor, the command switch, the step, the render and two draw paths —
 * and nothing could hold that line, because there was no line to hold.
 *
 * ## What it is not
 *
 * It is not production combat and it couples to no world entity (#48). The
 * target is a renderer-only silhouette on a scripted bearing, never one of
 * #35's traffic actors, and the duel schedule is a function of elapsed time
 * rather than of aim — this rig measures *pacing*, and a claim that aim decides
 * hits would be false of it.
 *
 * ## Existence is the flag
 *
 * There is no `enabled` field. `Game` constructs a rig only for `?combat=1`, so
 * a normal flight holds `null` and every branch that used to test a boolean is
 * now a branch that does not exist. That is what makes the first acceptance
 * line — no allocation, no input interception, no chrome — checkable rather
 * than merely intended.
 */
import * as THREE from "three";
import { type BeamStroke, tracerStrokes } from "./beam-glass";
import {
	type CombatEnemyState,
	ENEMY_COLLISION_RADIUS_KM,
	ENEMY_VISUAL_SCALE,
	STRIKER_HULL_ID,
	createCombatEnemy,
	stepCombatEnemy,
} from "./combat-enemy";
import {
	type CombatPrototypeState,
	createCombatPrototype,
	stepCombatPrototype,
} from "./combat-prototype";
import { HULL_SPECS } from "./hull";
import { mix, seedFor } from "./rng";
import { buildShipMesh } from "./ship-mesh";
import type { CommandId, Layout, Trigger } from "./commands";
import { anyOf, boundNames, onKeyboard, triggerLabel } from "./key-names";
import type { Ship } from "./sim";
import type { DisplayContact } from "./display-contact";
import { NpcPlumes } from "./npc-plumes";
import { PROMPT_FILL, PROMPT_FONT, TextRaster } from "./text-raster";
import { type Vec3, add, cross, length, scale, sub, v3 } from "./vec3";

/**
 * The rig's mouse: held, it fires the **beam** here.
 *
 * **Not a binding, and the registry says otherwise on purpose.** In normal
 * play the held mouse button is `fight.firePulse`'s, and that is the row the
 * `Controls` tab prints. This rig reads the pointer itself — `mouseFiring` in
 * `step` — and has since before the registry existed, so the two disagree
 * about one button in `?combat=1` alone. The principal ruled that the rig
 * says so itself rather than moving either side (#381 S5): the legend prints
 * this through `triggerLabel`, so the word is the registry's and the reading
 * is the rig's, and the disagreement is recorded here rather than resolved.
 */
export const RIG_MOUSE: Trigger = { kind: "mouse-button", action: "hold" };

// Layout freezes through its rows; rebind returns a new identity. Weak keys
// let retired layouts go without an invalidation hook (node #500).
const rigLegends = new WeakMap<Layout, string>();

/**
 * The legend, read off the layout in force (#381 S5).
 *
 * It was one authored string naming `SPACE`, `LMB`, `X`, `/` and `Q` — five
 * keys the dispatch slice made rebindable and the legend could not follow.
 * The verbs are the rig's; every name is `boundNames`', on the keyboard,
 * which is the device this line has always spoken to.
 *
 * **It lost its `COMBAT PROTOTYPE —` title to do it.** Spelled in
 * `triggerLabel`'s words the line is longer than the authored one was — `hold
 * left mouse button` where it said `LMB` — and at 390 px it measured 432 px
 * against 374 px of room at the fitter's 8 px floor, which
 * `probe-live-cockpit.mjs`'s narrow row refuses. Without the title it is 71
 * characters and fits; the keys are what the line is for, and the page it is
 * drawn on is `?combat=1`, which says what it is.
 */
export function rigLegend(layout: Layout): string {
	const held = rigLegends.get(layout);
	if (held !== undefined) return held;
	const keys = (id: CommandId) => boundNames(layout, id, onKeyboard);
	const beam = anyOf([...keys("fight.fireBeam"), triggerLabel(RIG_MOUSE)]);
	// The mouse-flight layout gives the pulse laser's key to the vertical
	// strafe (#639), and the rig's mouse is the beam's, so the pulse has no
	// trigger here at all. A segment with no key says so in the tab's word
	// rather than printing a blank — every segment, so the next one to lose
	// its key does too (sage round 2).
	const named = (id: CommandId) => {
		const found = keys(id);
		return found.length > 0 ? anyOf(found) : "unbound";
	};
	const legend = `${named("fight.firePulse")} pulse · ${beam} beam · ${named("fight.rigIncoming")} warning · ${named("fight.rigEcm")} ECM`;
	rigLegends.set(layout, legend);
	return legend;
}

/** The font a line was fitted at, and the width its widest text takes there. */
export interface Fit {
	readonly font: string;
	readonly worstWidth: number;
}
export type FitCache = Map<string, Fit>;

/**
 * The font one status line fits in, and the width its worst case occupies.
 *
 * **Fitted against the widest text the line can ever hold, not against the
 * live digits**, so a reading that grows by a character does not resize the
 * line under the player. That makes the answer a property of the line and
 * the glass width alone, which is what lets it be cached: the rig measures
 * once per role per width, not once per frame.
 *
 * **Keyed on the widest text too** (#381 S5). The legend's widest text *is*
 * the legend, and it is read off the layout now, so a rebind changes it;
 * keyed on the role and the width alone, the first legend's fit would be
 * answered for every legend after it, at a size solved for a shorter line.
 * Out of the class so the unit tier can hold that, with a context that only
 * measures.
 *
 * **Re-solving is not fitting, and the floor is why.** The loop stops at
 * 8 px whatever the width, so a line longer than the glass holds at 8 px
 * overruns it — as any line here always could. The legend is the one line a
 * player can lengthen: a held key moved onto one with a long printed name
 * (`backspace`, `contextmenu` — a captured key prints as typed) adds its
 * length, and the shipped 71 characters is what the narrow viewport was
 * measured at, not a bound (sage round 2 on #498).
 */
export function fitLine(
	ctx: Pick<CanvasRenderingContext2D, "font" | "measureText">,
	cache: FitCache,
	line: {
		/** The line's role, which with the width and the text keys the cache. */
		readonly key: string;
		/** The widest text the line can hold, which the size is solved for. */
		readonly widest: string;
		readonly startSize: number;
		/** The glass width, in canvas pixels. */
		readonly width: number;
	},
): Fit {
	// One object rather than four positionals (sage round 2 on #498): two
	// strings and two numbers side by side, where a swap still type-checks.
	const { key, widest, startSize, width: w } = line;
	const cacheKey = `${key}|${w}|${widest}`;
	const held = cache.get(cacheKey);
	if (held) return held;
	let size = startSize;
	ctx.font = `${size}px Menlo, monospace`;
	while (size > 8 && ctx.measureText(widest).width > w - 16) {
		size -= 1;
		ctx.font = `${size}px Menlo, monospace`;
	}
	const fitted = {
		font: ctx.font,
		worstWidth: ctx.measureText(widest).width,
	};
	cache.set(cacheKey, fitted);
	return fitted;
}

/**
 * Incoming fire, as bolts that travel.
 *
 * **A line drawn to the camera is invisible, and that is geometry rather than a
 * bug in the colour.** The first version ran a `THREE.Line` from the striker's
 * hull to the origin of the near scene — where the camera is — so both ends
 * projected to the same screen point and the tracer had no length to see.
 * Measured on a live fight: the striker fires on 247 frames of 704, the line
 * was `visible` on every one of them, and its far endpoint projected to `NaN`
 * because a point at the eye has no projection at all.
 *
 * So the shot is drawn as short segments moving through the world instead, and
 * they are aimed to pass *beside* the canopy rather than into it — a bolt that
 * arrived exactly at the eye would collapse to a point again on the last frame
 * of its flight, which is the same failure at the other end.
 *
 * **They are a rendering of the firing bit, not the damage.** `stepCombatPrototype`
 * takes shields and hull off per frame while `enemyFiring` is set, with no
 * flight time — it is a damage-per-second model, and #48 says so. A bolt that
 * leaves the striker now and passes the canopy a third of a second later is
 * therefore *late* against the damage it depicts, and nothing should be built
 * on the two agreeing. What the player is owed is the two facts the model does
 * have: that the striker is shooting, and that something is coming off.
 */
const BOLT_POOL = 32;
const BOLT_SPEED_KMS = 6;
const BOLT_LENGTH_KM = 0.16;
const BOLT_INTERVAL_S = 0.13;
/** How wide of the canopy a bolt is aimed, in kilometres. */
const BOLT_MISS_KM = 0.11;
/** A bolt is retired once it is this far past the point it was aimed at. */
const BOLT_OVERSHOOT_KM = 1.2;
/**
 * The head of a bolt, drawn at a floor in screen space.
 *
 * **The segment alone is not enough, and measuring said so.** A bolt on its way
 * to the canopy is pointed almost straight at the camera, so its length
 * foreshortens to nothing: over a 30 s fight, on-screen bolts measured 0.3
 * pixels long on approach and only reached 1709 as one whipped past. The streak
 * is the pass; the head is the approach, and without it the volley is invisible
 * for the whole of its flight and then briefly enormous.
 *
 * Same trick as the hulls' nav lights, and for the same reason: a point drawn
 * at a floor in screen space survives a range at which a physical size does not.
 */
const BOLT_HEAD_NEAR_PX = 10;
const BOLT_HEAD_MIN_PX = 3;
/**
 * Small, and it was 26.
 *
 * The scene runs through `UnrealBloomPass`, so a bright point does not stay the
 * size it is drawn: at 26 pixels and an intensity of 2.8 a single head bloomed
 * into a blob roughly two hundred pixels across, which hid the striker it was
 * being fired by. The bolt has to read as a bolt, not as a light source.
 */
const BOLT_HEAD_MAX_PX = 12;
const BOLT_HEAD_REF_KM = 0.6;
/** How long the canopy flashes after the model takes something off the player. */
const HIT_FLASH_S = 0.22;
/** How long a scored hit leaves a spark on the striker. */
const HIT_SPARK_S = 0.16;
/** The striker's intent rides on the target line: the status line has no room
 *  for it at the narrow viewport's fitter floor, and putting it there once
 *  displaced the MISSILE and INTD fields two probe assertions wait on. */
const WIDEST_TARGET =
	"TARGET  SHIELDS F 999  A 999  HULL 999 · AI ACQUIRE · HOSTILE PULSE";
const WIDEST_PLAYER = "PLAYER  SHIELDS F 999  A 999  HULL 999";
const WIDEST_STATUS =
	"FIRE LOCKED · H 100 E 100 · LOCK READY · MISSILE WARNING · INTD ACTIVE";

/**
 * The frame loop, as much of it as the rig is allowed to touch.
 *
 * **It stops the world, so only the rig may hold one.** `Game` builds it as an
 * inline literal at the rig's construction and keeps neither a field nor a
 * method — both are reachable through `window.__seelite`, because `private` is
 * erased at runtime and the instance is published whole. Two attempts got this
 * wrong in turn, a field and then a prototype method, before the closure.
 * `probe-boot.mjs` fails a default boot that exposes a loop control or any of
 * the names that have carried one; its docstring records the shape it still
 * cannot see.
 *
 * `probe-live-cockpit.mjs` uses it to compare tracer pixels against a fixed
 * simulation state. The mechanism is `Game`'s — it owns the
 * `requestAnimationFrame` handle — and the gate is the rig's existence.
 */
export interface LoopControl {
	freeze(): void;
	resume(): void;
}

export type CombatView = "cockpit" | "chase";

/**
 * The status line's text: a terminal verdict, or the live readout.
 *
 * Out of the draw because it is the one part of the overlay that is a decision
 * rather than a placement, and `probe-live-cockpit.mjs` asserts on the strings
 * it produces (`FIRE LOCKED`, `MISSILE WARNING`, `DUEL WON`) rather than on
 * pixels. `WIDEST_STATUS` is the bound every branch of it must fit inside.
 */
function statusText(s: CombatPrototypeState): string {
	if (s.playerHull <= 0) return "DUEL LOST";
	if (s.targetHull <= 0) return "DUEL WON";
	const fire = s.heatLocked ? "LOCKED" : (s.firing?.toUpperCase() ?? "SAFE");
	return `FIRE ${fire} · H ${s.heat.toFixed(0)} E ${s.energy.toFixed(0)} · LOCK ${s.missileLock ? "READY" : "ACQ"} · MISSILE ${s.incomingMissile ? "WARNING" : "CLEAR"} · INTD ${s.interdiction ? "ACTIVE" : "CLEAR"}`;
}

/**
 * An additive point drawn at a floor in screen space.
 *
 * Two things in this rig need it and for the same reason the hulls' nav lights
 * do: a physical size disappears at the range a fight is fought at. A bolt on
 * approach and a spark on a hull two kilometres away are both a few metres
 * across, which is under a pixel; a floor in *screen* space is what keeps them
 * on the canopy. Written once because the second one was about to be a copy.
 */
function glowMaterial(options: {
	color: [number, number, number];
	nearPx: number;
	minPx: number;
	maxPx: number;
	refKm: number;
	/** How hard the core burns. The scene runs through `UnrealBloomPass`, so
	 *  this is a bloom radius as much as a brightness. */
	core: number;
}): THREE.ShaderMaterial {
	const material = new THREE.ShaderMaterial({
		uniforms: {
			uPixelRatio: { value: 1 },
			uNearPx: { value: options.nearPx },
			uMinPx: { value: options.minPx },
			uMaxPx: { value: options.maxPx },
			uRefKm: { value: options.refKm },
			uCore: { value: options.core },
			uTint: { value: new THREE.Vector3(...options.color) },
			uOpacity: { value: 1 },
		},
		vertexShader: `
			uniform float uPixelRatio;
			uniform float uNearPx;
			uniform float uMinPx;
			uniform float uMaxPx;
			uniform float uRefKm;
			varying float vLive;
			void main() {
				// A retired bolt is collapsed onto the camera; drawn, it would be a
				// permanent blob in the middle of the canopy.
				vLive = dot(position, position) > 0.0 ? 1.0 : 0.0;
				vec4 mv = modelViewMatrix * vec4(position, 1.0);
				float dist = max(-mv.z, 1e-5);
				gl_PointSize =
					clamp(uNearPx * (uRefKm / dist), uMinPx, uMaxPx) * uPixelRatio;
				gl_Position = projectionMatrix * mv;
			}
		`,
		fragmentShader: `
			uniform vec3 uTint;
			uniform float uCore;
			uniform float uOpacity;
			varying float vLive;
			void main() {
				if (vLive < 0.5 || uOpacity <= 0.0) discard;
				float r = min(length(gl_PointCoord - 0.5) * 2.0, 1.0);
				float core = 1.0 - r;
				float hot = pow(core, 3.0);
				vec3 lit = mix(uTint, vec3(1.0), hot * 0.7);
				gl_FragColor =
					vec4(lit * (core * 0.25 + hot * uCore) * uOpacity, 1.0);
			}
		`,
		transparent: true,
		blending: THREE.AdditiveBlending,
		depthWrite: false,
	});
	return material;
}

/** A direction, or the fallback when there is no direction to be had. */
const unit = (v: Vec3): Vec3 => {
	const magnitude = length(v);
	return magnitude === 0 ? v3(0, 0, -1) : scale(v, 1 / magnitude);
};

/** Scratch for the striker's attitude and impact point; reused every frame. */
const RIG_NOSE = new THREE.Vector3();
const RIG_UP = new THREE.Vector3();
const RIG_ORIGIN = new THREE.Vector3();
const RIG_ATTITUDE = new THREE.Matrix4();

/** The rig's tracer: its two fixed ports to the sightline above centre. */
const RIG_TRACER = {
	ports: [
		{ x: 0.24, y: 0.64 },
		{ x: 0.76, y: 0.64 },
	],
	aim: { x: 0.5, y: 0.46 },
};
const NO_STROKES: readonly BeamStroke[] = [];

export class CombatPrototypeRig {
	/** Throwaway #48 balance state: it is not world or persistent combat state. */
	state: CombatPrototypeState = createCombatPrototype();
	/** Prototype-only glass status, exposed for the browser probe. */
	readonly overlayStatus = new TextRaster();
	/** The overlay lines drawn last frame, at the font each was fitted to. */
	overlayLines: { text: string; font: string; width: number }[] = [];
	/** The fitted width of the widest status text at the current glass width. */
	statusWorstWidth = 0;
	/** Probe-only laser visibility override; the renderer honours it. */
	forceLaserHidden = false;

	/**
	 * #53's flown striker.
	 *
	 * It replaces the scripted bearing this rig used to place the target on.
	 * That bearing was two sines and a fixed -12 km, and `duelTargetInCone` was
	 * a third sine standing in for aim — which made the rig a *pacing* rig and
	 * nothing else. The striker flies through the Hull step, the player's own
	 * (#646), and the cone is now a real ray against its hull, so what the
	 * duel measures is aim as well as pacing.
	 */
	enemy: CombatEnemyState;
	/** One producer-owned identity for targeting, Navigation and scanner. */
	readonly contact: DisplayContact;

	/** #53's striker, drawn: the raider hull from the roster, not a cone. */
	private readonly targetMesh: THREE.Group;
	/** Bright, camera-local tracer shown only while the throwaway weapon is held. */
	private readonly laser: THREE.Line;
	/** The striker's pulse in flight: a fixed pool of segments, live ones first. */
	private readonly bolts: THREE.LineSegments;
	/** The lit head of each live bolt; see `BOLT_HEAD_NEAR_PX`. */
	private readonly boltHeads: THREE.Points;
	private readonly boltState: {
		pos: Vec3;
		vel: Vec3;
		/** Kilometres left before the bolt is past the canopy and retired. */
		range: number;
	}[] = [];
	private boltCooldown = 0;
	private boltDraws = 0;
	private readonly boltSeed: number;
	/** The striker's muzzle, lit while it is shooting. */
	private readonly muzzle: THREE.Mesh;
	private readonly muzzleMaterial: THREE.MeshBasicMaterial;
	/** How much of the player's shields and hull the model took last frame, and
	 *  how long the canopy has left to say so. */
	private playerPool = 0;
	private struckFor = 0;
	/** Local sparks at the point the player's beam met the hull. */
	private readonly impactSparks: THREE.Points;
	private readonly impactMaterial: THREE.ShaderMaterial;
	private impactPoint?: Vec3;
	private hitFlash = 0;
	/** Node #637: the striker's firing vents, from its own flight's table. */
	private readonly plumes = new NpcPlumes();
	/** The rig's own clock for the plumes' particles: it has no world clock. */
	private plumeClockS = 0;
	private wasHit = false;
	private incoming = false;
	private ecm = false;
	/** Fitted overlay font cache; see `fitLine` for what it is keyed on. */
	private readonly statusFit: FitCache = new Map();

	constructor(
		scene: THREE.Scene,
		private readonly loop: LoopControl,
		player: Ship,
		playerNose: Vec3,
		worldSeed: number,
	) {
		// **The nose matters, and it has to be the settled one.** `createCombatEnemy`
		// places the striker on the player's forward axis; built before the boot
		// facing, `nose()` reads the identity orientation and the striker spawns
		// tens of degrees off the boresight, closes down a line nobody is looking
		// along, and is off the top of the frame for the whole approach. `Game`
		// builds this rig after `faceTheStar`.
		// The duel draws from the world's *combat* stream, so `?seed=` picks the
		// opponent as well as the galaxy and a probe can replay one. Derived here
		// rather than by the caller: `main.ts` is held to two mentions of the
		// word combat (`tests/combat-rig-boundary.test.ts`), and a stream name
		// passed in from there would be a third — and a place `Game` had learned
		// something about the prototype.
		this.enemy = createCombatEnemy(
			player,
			playerNose,
			mix(seedFor(worldSeed, "combat"), 53),
		);
		this.contact = {
			id: "combat-prototype-enemy",
			name: "ENEMY STRIKER",
			kind: "ship",
			shipType: STRIKER_HULL_ID,
			pos: this.enemy.ship.pos,
			velocity: this.enemy.ship.vel,
			standing: null,
			scannerClass: "unknown",
			// The hit sphere, not a blip size. This is what `timeToBody` reads as
			// the cruise drop radius, and 0.75 km told the panel a ship eight
			// times its own hull was a thing you could stop at.
			radiusKm: ENEMY_COLLISION_RADIUS_KM,
			color: 0x9d2f35,
		};
		this.targetMesh = buildShipMesh(
			STRIKER_HULL_ID,
			HULL_SPECS[STRIKER_HULL_ID].variant,
		).root;
		this.targetMesh.name = "combat-prototype-target";
		// The built hull's own box in the mesh's **local** frame — taken before
		// the scale, and measured rather than read off `HULL_SPECS.env`. The
		// roster's envelope is a *size*, rounded up to 0.1 m, and what the
		// muzzle below needs is a *position*: nothing says the mesh is centred
		// on its own nose, and a half-length would only be the nose if it were.
		const hullBox = new THREE.Box3().setFromObject(this.targetMesh);
		this.targetMesh.scale.setScalar(ENEMY_VISUAL_SCALE);
		scene.add(this.targetMesh);
		// **A mark on the metal, and it has to be seen from two kilometres.** It
		// was a 0.06 sphere in the hull's own frame — kilometres, on a hull
		// `HULL_SPECS.raider.env.lengthKm` = 0.0635 long, bigger than the ship.
		// Shrinking it to 0.005 made it right and invisible: fifteen metres drawn
		// at three kilometres is under a pixel, so a scored hit left no mark at
		// all. Physical size is the wrong lever; this is the same screen-space
		// floor the bolts and the nav lights use.
		this.impactMaterial = glowMaterial({
			color: [0.75, 0.92, 1],
			nearPx: 26,
			minPx: 5,
			maxPx: 34,
			refKm: 1.2,
			core: 1.5,
		});
		const sparkGeometry = new THREE.BufferGeometry();
		sparkGeometry.setAttribute(
			"position",
			new THREE.BufferAttribute(new Float32Array(3), 3),
		);
		this.impactSparks = new THREE.Points(sparkGeometry, this.impactMaterial);
		this.impactSparks.name = "combat-prototype-impact";
		this.impactSparks.frustumCulled = false;
		this.impactSparks.visible = false;
		// In the scene rather than on the hull: it is placed camera-relative like
		// everything else here, and a child of a mesh scaled by
		// `ENEMY_VISUAL_SCALE` would have its point size unaffected but its
		// position divided — two frames to keep in step for no gain.
		scene.add(this.impactSparks);
		this.impactSparks.onBeforeRender = (renderer) => {
			this.impactMaterial.uniforms.uPixelRatio.value = renderer.getPixelRatio();
		};
		this.boltSeed = mix(seedFor(worldSeed, "combat"), 168);
		const boltPositions = new Float32Array(BOLT_POOL * 6);
		const boltGeometry = new THREE.BufferGeometry();
		boltGeometry.setAttribute(
			"position",
			new THREE.BufferAttribute(boltPositions, 3),
		);
		this.bolts = new THREE.LineSegments(
			boltGeometry,
			new THREE.LineBasicMaterial({
				color: 0xffb08a,
				transparent: true,
				opacity: 0.95,
				blending: THREE.AdditiveBlending,
				depthWrite: false,
			}),
		);
		this.bolts.name = "combat-prototype-enemy-laser";
		// Every live bolt is inside the canopy's field or on its way there, and a
		// pool whose retired bolts sit at the origin has a bounding sphere that
		// says nothing useful — culling it would drop the whole volley.
		this.bolts.frustumCulled = false;
		scene.add(this.bolts);
		const headGeometry = new THREE.BufferGeometry();
		headGeometry.setAttribute(
			"position",
			new THREE.BufferAttribute(new Float32Array(BOLT_POOL * 3), 3),
		);
		const heads = glowMaterial({
			color: [1, 0.55, 0.32],
			nearPx: BOLT_HEAD_NEAR_PX,
			minPx: BOLT_HEAD_MIN_PX,
			maxPx: BOLT_HEAD_MAX_PX,
			refKm: BOLT_HEAD_REF_KM,
			core: 1.1,
		});
		this.boltHeads = new THREE.Points(headGeometry, heads);
		this.boltHeads.name = "combat-prototype-enemy-bolts";
		this.boltHeads.frustumCulled = false;
		this.boltHeads.onBeforeRender = (renderer) => {
			heads.uniforms.uPixelRatio.value = renderer.getPixelRatio();
		};
		scene.add(this.boltHeads);
		this.muzzleMaterial = new THREE.MeshBasicMaterial({
			color: 0xffd2a8,
			transparent: true,
			opacity: 0,
			depthWrite: false,
		});
		this.muzzle = new THREE.Mesh(
			new THREE.SphereGeometry(0.004, 8, 6),
			this.muzzleMaterial,
		);
		this.muzzle.name = "combat-prototype-muzzle";
		// On the hull's own nose, in the mesh's local frame — kilometres, read as
		// `hullBox.min.z` = **-0.0345**. Written as ship-lengths this sat a
		// kilometre and a half ahead of the striker and drew a blob across a
		// third of the canopy, growing as the range closed. Written as a literal
		// it was half the *declared* length, -0.033, and that was wrong twice
		// over: #181 moved the length to 0.0635, and `raider/a` is not centred
		// on its own box — it runs -0.0345 to +0.0290. A half-length is short of
		// the nose either way, and by *how much* is exactly what depends on the
		// length: 1.5 m against the old declared figure, **2.75 m** against the
		// measured one. Reading `hullBox.min.z` is what makes the question stop
		// being asked.
		this.muzzle.position.set(0, 0, hullBox.min.z);
		this.muzzle.visible = false;
		this.targetMesh.add(this.muzzle);
		this.laser = new THREE.Line(
			new THREE.BufferGeometry().setFromPoints([
				new THREE.Vector3(0, 0, -0.6),
				new THREE.Vector3(0, 0, -12),
			]),
			new THREE.LineBasicMaterial({
				color: 0x74eaff,
				transparent: true,
				opacity: 0.95,
			}),
		);
		this.laser.name = "combat-prototype-laser";
		scene.add(this.laser);
	}

	/**
	 * One discrete key, or a refusal.
	 *
	 * **`command` is deliberate, and `CONTEXT.md` says so.** Its scope note on
	 * the `Command` alias (added by #71) bans the word as a name for *a player
	 * act on a carrier* — "not as an English word" — and names
	 * `Game.command(key)` dispatching a keypress as the sanctioned case. This is
	 * that method's delegate. Renaming it to `Intervention` would make the
	 * canonical consequence-model term mean two things, which is the outcome the
	 * scope note exists to prevent.
	 *
	 * Returns whether the rig consumed it, so `Game`'s switch asks rather than
	 * knows: the two keys the prototype borrows (`/` and `q`) both have other
	 * meanings, and the branch that decides which one applies used to be spelled
	 * twice inside that switch.
	 */
	command(id: CommandId): boolean {
		if (id === "fight.rigIncoming") {
			this.incoming = true;
			return true;
		}
		if (id === "fight.rigEcm") {
			this.ecm = true;
			return true;
		}
		return false;
	}

	/**
	 * One simulation frame: fly the striker, then settle the numbers.
	 *
	 * **The schedule is gone.** `duelInputs` decided the cone, the shield bank
	 * and the enemy's firing window from `elapsed`, which made every reading a
	 * function of the clock rather than of the fight — and pacing was all a
	 * scripted target could ever measure. It survives for
	 * `tests/combat-prototype.test.ts`, which still paces the two weapon arms
	 * against each other and needs a schedule that is identical between them.
	 * What reaches the balance model here is the flown geometry.
	 */
	step(
		dt: number,
		held: (id: CommandId) => boolean,
		inCruise: boolean,
		pilot: {
			ship: Ship;
			nose: Vec3;
			/** The trigger, however it is held — the mouse is not a key. */
			mouseFiring: boolean;
			/** The cockpit sightline, which is not the ship's attitude: the
			 *  player can look off the nose, and the beam follows the reticle. */
			aimOrigin: Vec3;
			aimNose: Vec3;
		},
	): void {
		this.hitFlash = Math.max(0, this.hitFlash - dt);
		const beam = pilot.mouseFiring || held("fight.fireBeam");
		// **The shot the model accepted, not the trigger the player held.**
		//
		// `stepCombatPrototype` nulls `firing` when the weapon is heat-locked or
		// out of energy, so a held trigger and a shot in the air are different
		// things. Fed the trigger, the striker broke off for a pilot whose gun
		// was locked out — free suppression once every `HIT_EVADE_COOLDOWN_S`,
		// at no energy and no heat, which is the opposite of the ruling that
		// being hit is what earns a reaction.
		//
		// Last frame's, because it has to be: `stepCombatEnemy` runs before
		// `stepCombatPrototype` below, so this frame's acceptance does not exist
		// yet. One frame of lag on a 3.5 s lockout, against a gate that was
		// wrong by whole seconds.
		const landing = this.state.firing !== null;
		const flown = stepCombatEnemy(
			this.enemy,
			pilot.ship,
			pilot.nose,
			this.state,
			landing,
			dt,
			pilot.aimOrigin,
			pilot.aimNose,
		);
		this.enemy = flown.state;
		this.plumeClockS += Math.max(0, dt);
		this.contact.pos = flown.state.ship.pos;
		this.contact.velocity = flown.state.ship.vel;

		// The spark is placed on the frame the beam first connects, so it does not
		// walk along the hull while a held trigger keeps scoring.
		// The same distinction: a spark on the hull says a shot scored, and a
		// heat-locked trigger scores nothing.
		const connecting = landing && flown.targetInCone;
		if (connecting && !this.wasHit) {
			this.hitFlash = HIT_SPARK_S;
			this.impactPoint = add(
				pilot.aimOrigin,
				scale(pilot.aimNose, flown.laserEndpointKm),
			);
		}
		this.wasHit = connecting;

		this.state = stepCombatPrototype(this.state, {
			dt,
			firing: beam ? "beam" : held("fight.firePulse") ? "pulse" : null,
			targetInCone: flown.targetInCone,
			incomingMissile: this.incoming,
			ecm: this.ecm,
			// Interdiction only charges in cruise (it is a cruise mechanic);
			// the probe therefore never observes ACTIVE in normal flight.
			interdicting: inCruise,
			breakAngle: held("fly.rollPort") || held("fly.rollStarboard"),
			enemyFiring: flown.enemyFiring,
			enemyHitAft: flown.enemyHitAft,
		});
		// One-shot inputs, cleared after the step that read them.
		this.incoming = false;
		this.ecm = false;

		this.stepBolts(dt, pilot.ship.pos);
		// Read off the model rather than off the bolts: the canopy flash says
		// "something came off", and the only thing that knows that is the pool
		// `stepCombatPrototype` just decremented.
		const pool =
			this.state.foreShield + this.state.aftShield + this.state.playerHull;
		if (pool < this.playerPool - 1e-9) this.struckFor = HIT_FLASH_S;
		else this.struckFor = Math.max(0, this.struckFor - dt);
		this.playerPool = pool;
	}

	/**
	 * Advance the volley, and add to it while the striker is shooting.
	 *
	 * Bolts are aimed at the canopy with a drawn lateral offset, so they pass
	 * beside it: see `BOLT_POOL`'s note on why a shot aimed at the eye cannot be
	 * seen. The offset is a draw from the fight's own stream rather than a
	 * wobble on a clock, for the same reason the flight path is.
	 */
	private stepBolts(dt: number, playerPos: Vec3): void {
		for (let i = this.boltState.length - 1; i >= 0; i--) {
			const bolt = this.boltState[i];
			bolt.pos = add(bolt.pos, scale(bolt.vel, dt));
			bolt.range -= BOLT_SPEED_KMS * dt;
			if (bolt.range <= 0) this.boltState.splice(i, 1);
		}
		this.boltCooldown -= dt;
		if (this.state.enemyFiring === null || this.boltCooldown > 0) return;
		this.boltCooldown = BOLT_INTERVAL_S;
		if (this.boltState.length >= BOLT_POOL) return;
		const nose = this.enemy.nose;
		const muzzle = add(this.enemy.ship.pos, scale(nose, BOLT_LENGTH_KM));
		const toPlayer = sub(playerPos, muzzle);
		const range = Math.max(
			1e-4,
			Math.hypot(toPlayer.x, toPlayer.y, toPlayer.z),
		);
		const straight = scale(toPlayer, 1 / range);
		// Any two directions perpendicular to the shot, so the miss is drawn over
		// a full circle and the volley does not all pass on one side.
		const reference = Math.abs(straight.y) < 0.85 ? v3(0, 1, 0) : v3(1, 0, 0);
		const across = unit(cross(straight, reference));
		const up = cross(straight, across);
		const angle =
			(mix(this.boltSeed, this.boltDraws++) / 0x1_0000_0000) * Math.PI * 2;
		const aim = unit(
			add(
				straight,
				scale(
					add(scale(across, Math.cos(angle)), scale(up, Math.sin(angle))),
					BOLT_MISS_KM / range,
				),
			),
		);
		this.boltState.push({
			pos: muzzle,
			vel: scale(aim, BOLT_SPEED_KMS),
			range: range + BOLT_OVERSHOOT_KM,
		});
	}

	/**
	 * The scene objects, placed for this frame.
	 *
	 * The striker is mirrored here from its sim-space ship; the renderer takes
	 * no part in its path, its acquisition or its damage. Attitude comes from
	 * the controller's own nose *and roll reference*: a fixed world up would fly
	 * it flat through every turn and go degenerate the moment the nose reached
	 * vertical, which this controller does routinely.
	 */
	render(view: CombatView, viewRotation: THREE.Quaternion, camPos: Vec3): void {
		const ship = this.enemy.ship.pos;
		this.targetMesh.position.set(
			ship.x - camPos.x,
			ship.y - camPos.y,
			ship.z - camPos.z,
		);
		RIG_NOSE.set(this.enemy.nose.x, this.enemy.nose.y, this.enemy.nose.z);
		RIG_UP.set(this.enemy.up.x, this.enemy.up.y, this.enemy.up.z);
		RIG_ATTITUDE.lookAt(RIG_ORIGIN, RIG_NOSE, RIG_UP);
		this.targetMesh.quaternion.setFromRotationMatrix(RIG_ATTITUDE);
		this.targetMesh.visible = view === "cockpit";
		this.plumes.draw(
			this.targetMesh,
			STRIKER_HULL_ID,
			this.enemy.firing,
			this.plumeClockS,
		);
		this.plumes.endFrame();

		const flash = this.hitFlash / HIT_SPARK_S;
		if (this.impactPoint) {
			const at = this.impactSparks.geometry.getAttribute(
				"position",
			) as THREE.BufferAttribute;
			at.setXYZ(
				0,
				this.impactPoint.x - camPos.x,
				this.impactPoint.y - camPos.y,
				this.impactPoint.z - camPos.z,
			);
			at.needsUpdate = true;
		}
		this.impactMaterial.uniforms.uOpacity.value = flash;
		this.impactSparks.visible =
			view === "cockpit" && flash > 0 && this.impactPoint !== undefined;

		this.laser.quaternion.copy(viewRotation);
		this.laser.visible = this.beamShown(view);

		const firing = this.state.enemyFiring !== null;
		this.muzzle.visible = view === "cockpit" && firing;
		this.muzzleMaterial.opacity = firing ? 0.9 : 0;

		// Camera-relative, like the hull: the bolts are sim-space kilometres and
		// the near scene is drawn around the camera at its origin.
		const segments = this.bolts.geometry.getAttribute(
			"position",
		) as THREE.BufferAttribute;
		const headPoints = this.boltHeads.geometry.getAttribute(
			"position",
		) as THREE.BufferAttribute;
		// Every buffer in this method holds **camera-relative** kilometres, which
		// is what keeps a bolt's float precision in the metres the eye is judging
		// it in rather than in the star's frame.
		const setRel = (attr: THREE.BufferAttribute, i: number, v: Vec3) =>
			attr.setXYZ(i, v.x - camPos.x, v.y - camPos.y, v.z - camPos.z);
		for (let i = 0; i < BOLT_POOL; i++) {
			const bolt = this.boltState[i];
			if (!bolt) {
				// Collapsed onto the camera, where a zero-length segment draws
				// nothing and the head shader gates itself off. Leaving a retired
				// bolt at its last position would leave a streak hanging in the sky.
				headPoints.setXYZ(i, 0, 0, 0);
				segments.setXYZ(i * 2, 0, 0, 0);
				segments.setXYZ(i * 2 + 1, 0, 0, 0);
				continue;
			}
			setRel(headPoints, i, bolt.pos);
			const tail = sub(
				bolt.pos,
				scale(bolt.vel, BOLT_LENGTH_KM / BOLT_SPEED_KMS),
			);
			setRel(segments, i * 2, bolt.pos);
			setRel(segments, i * 2 + 1, tail);
		}
		segments.needsUpdate = true;
		headPoints.needsUpdate = true;
		this.bolts.visible = view === "cockpit";
		this.boltHeads.visible = view === "cockpit";
	}

	/**
	 * The readable weapon feedback, as strokes the game draws into the frame
	 * behind the cabin (node #806), as it draws its own gun's.
	 *
	 * The Three line `render` places is spatial reference; this is what makes a
	 * shot legible at every viewport, and it shares the cockpit-view gate of the
	 * 3D beam it represents. It was stroked on the overlay, clipped at the old
	 * glass line, which the authored cabin's dash reaches above; in the frame,
	 * the cabin's own fittings hide it.
	 */
	tracerStrokes(view: CombatView, t: number): readonly BeamStroke[] {
		return this.beamShown(view)
			? tracerStrokes(RIG_TRACER.ports, RIG_TRACER.aim, t)
			: NO_STROKES;
	}

	/**
	 * The canopy, when the player is being hit.
	 *
	 * Separate from `drawTracer` and *not* gated on the beam: this is incoming
	 * fire, and it has to show while the player is not shooting back. It reads
	 * the pool `stepCombatPrototype` decremented rather than the bolts, so it is
	 * the damage the model actually applied and not a picture of it — the bolts
	 * carry flight time the model does not have.
	 */
	drawStruck(
		ctx: CanvasRenderingContext2D,
		w: number,
		h: number,
		view: CombatView,
		glassBottom: number,
	): void {
		if (view !== "cockpit" || this.struckFor <= 0) return;
		const strength = this.struckFor / HIT_FLASH_S;
		ctx.save();
		ctx.beginPath();
		ctx.rect(0, 0, w, h * glassBottom);
		ctx.clip();
		// A rim, not a wash. The first cut ran the gradient from the centre at
		// half opacity and tinted the whole canopy red — it told the player they
		// were hit by taking the view away, which on a target this small is the
		// one thing that cannot be spared.
		const reach = Math.hypot(w, h * glassBottom) * 0.6;
		const glow = ctx.createRadialGradient(
			w / 2,
			h * glassBottom * 0.5,
			reach * 0.55,
			w / 2,
			h * glassBottom * 0.5,
			reach,
		);
		glow.addColorStop(0, "rgba(255, 90, 70, 0)");
		glow.addColorStop(1, `rgba(255, 90, 70, ${(0.34 * strength).toFixed(3)})`);
		ctx.fillStyle = glow;
		ctx.fillRect(0, 0, w, h * glassBottom);
		ctx.restore();
	}

	/** Whether the weapon is showing at all. One predicate, because the 3D beam
	 *  and the glass tracer are two renderings of one thing: spelled twice, a
	 *  new suppression term would silently reach only one of them. */
	private beamShown(view: CombatView): boolean {
		return (
			view === "cockpit" && this.state.firing !== null && !this.forceLaserHidden
		);
	}

	/** The glass, when there is none to draw: a focused console or a docked ship
	 *  has replaced it, and a stale record would let a probe assert a line that
	 *  is not on screen. */
	clearOverlay(): void {
		this.overlayStatus.reset();
		this.overlayLines = [];
		// The third record, and it was missed: `probe-live-cockpit.mjs` asserts
		// `statusWorstWidth > 0`, so leaving it set is exactly the stale reading
		// this method's own docstring says it exists to prevent.
		this.statusWorstWidth = 0;
	}

	/** The status block, fitted to the glass width. */
	drawOverlay(
		ctx: CanvasRenderingContext2D,
		w: number,
		h: number,
		view: CombatView,
		/** The layout in force, which the legend names its keys from. */
		layout: Layout,
		readout?: (text: string, fill: string) => void,
	): void {
		if (view !== "cockpit") {
			this.clearOverlay();
			return;
		}
		ctx.save();
		ctx.textAlign = "center";
		const drawnLines: { text: string; font: string; width: number }[] = [];
		const drawFitted = (
			text: string,
			y: number,
			fill: string,
			startSize: number,
			key: string,
			widest: string,
		) => {
			const fit = fitLine(ctx, this.statusFit, {
				key,
				widest,
				startSize,
				width: w,
			});
			ctx.font = fit.font;
			const width = ctx.measureText(text).width;
			drawnLines.push({ text, font: fit.font, width });
			ctx.fillStyle = fill;
			if (readout) readout(text, fill);
			else ctx.fillText(text, w / 2, y);
			return fit;
		};
		const s = this.state;
		const legend = rigLegend(layout);
		drawFitted(
			legend,
			h * 0.72,
			"rgba(255, 214, 120, 0.9)",
			12,
			"legend",
			legend,
		);
		drawFitted(
			`TARGET  SHIELDS F ${s.targetForeShield.toFixed(0)}  A ${s.targetAftShield.toFixed(0)}  HULL ${s.targetHull.toFixed(0)} · AI ${this.enemy.phase.toUpperCase()} · HOSTILE ${s.enemyFiring?.toUpperCase() ?? "SAFE"}`,
			h * 0.76,
			"rgba(255, 115, 130, 0.95)",
			12,
			"target",
			WIDEST_TARGET,
		);
		drawFitted(
			`PLAYER  SHIELDS F ${s.foreShield.toFixed(0)}  A ${s.aftShield.toFixed(0)}  HULL ${s.playerHull.toFixed(0)}`,
			h * 0.8,
			"rgba(116, 234, 255, 0.95)",
			12,
			"player",
			WIDEST_PLAYER,
		);
		const status = statusText(s);
		// The status line goes through the same fitter, keyed on its widest text
		// so any live state fits whatever the first frame displayed. Its fit
		// comes back from the draw rather than being solved a second time or
		// fetched out of the cache, so the width the probe asserts on and the
		// width the line was drawn at are the same value.
		const statusFit = drawFitted(
			status,
			h * 0.84,
			PROMPT_FILL,
			Number.parseInt(PROMPT_FONT, 10),
			"status",
			WIDEST_STATUS,
		);
		this.statusWorstWidth = statusFit.worstWidth;
		const statusWidth = drawnLines.at(-1)?.width ?? 0;
		this.overlayStatus.setCenteredPrompt(
			status,
			w / 2,
			h * 0.84,
			statusWidth,
			statusFit.font,
		);
		this.overlayLines = drawnLines;
		ctx.restore();
	}

	/** A resize invalidates every fit, which was solved against the old width. */
	onResize(): void {
		this.statusFit.clear();
	}

	/** Freeze the frame loop; the caller renders manually with a fixed sim state. */
	freezeLoop(): void {
		this.loop.freeze();
	}

	/** Resume the frame loop. */
	resumeLoop(): void {
		this.loop.resume();
	}

	// **No `dispose`.** One was written and removed before this landed: nothing
	// tears a `Game` down, so it had no caller, no test, and a doc comment
	// claiming it was "the half of removable that runs" — a claim about code
	// that never ran. The removability #61 asks for is the *diff*: this file
	// plus one field. A teardown belongs here the day something calls it.
}
