import { rockPose } from "./asteroid-field";
import type { DepositRow } from "./deposit-state";
import type { HullCutter } from "./hull";
import { PLAYER_LASER_RANGE_KM } from "./laser";
import type { Grade } from "./module-catalog";
import { fineFigures } from "./miner-faces";
import { oreCargoName } from "./ore-goods";
import type { ScoopGear } from "./raider-wreck";
import {
	ANCHOR,
	anchorAllowed,
	beginDrillCut,
	beginSurfaceCut,
	debitDeep,
	DRILL,
	type DrillBlock,
	type DrillContact,
	drillContact,
	drillFaceKm,
	type DrillStop,
	FINE,
	fineReadout,
	footing,
	longwallFrame,
	seatBlend,
	seatPose,
	shipFrameM,
	shipPointKm,
	stepDrillCut,
	stepDrillSurface,
	stepFeed,
	stepSpin,
	strutReach,
} from "./rock-drill";
import {
	type Anchor,
	type BeamHit,
	type BeamTarget,
	beamHit,
	beginCut,
	type Cut,
	debitSurface,
	debitWater,
	firstHitExtraction,
	type Fragment,
	FRAGMENT_REFUSAL_NOTICE,
	oreShare,
	pullFragment,
	releaseFragment,
	stepCut,
	stepFragments,
} from "./rock-extraction";
import type { RockHeightfields } from "./rock-heightfields";
import {
	reserveLeftT,
	rockBeamTargets,
	rockInReach,
	type RockSite,
	siteContents,
	siteDepositRow,
} from "./rock-site";
import {
	nearRocks,
	rockDirectionNow,
	rockLocalVector,
	type RockRef,
} from "./rock-target";
import { CANISTER_SCOOP_CHARGE_E } from "./scoop-window";
import { add, length, normalizeOr, scale, sub, type Vec3 } from "./vec3";
import { isIceDeposit, WATER, WATER_PER_ICE } from "./water";

const SPARK_RATE_PER_S = 70;
const SPARK_KMS = 0.12;
export const SPARK_LIFE_S = 0.6;
const NOTICE_S = 3;

interface Placed {
	now: number;
	ship: Anchor;
	site: RockSite;
}

interface Hold {
	usedT: number;
	capacityT: number;
}

/** One Mining Laser that fired this frame, from its own muzzle. */
export interface FiredRay {
	muzzleIndex: number;
	origin: Vec3;
	aim: Vec3;
	grade: Grade;
	extractionTPerS: number;
}

export interface LaserFacts extends Placed {
	fired: readonly FiredRay[];
	hold: Hold;
	waterHold?: Hold;
	gear: ScoopGear;
	energyE: number;
}

export interface DrillFacts extends Placed {
	cutter: HullCutter;
	nose: Vec3;
	up: Vec3;
	armed: boolean;
	flying: boolean;
	cruising: boolean;
}

export interface DrillStepFacts extends DrillFacts {
	hold: Hold;
	triggerHeld: boolean;
	heatLocked: boolean;
}

/** A rock's deposit row as this frame's mining leaves it. */
export interface DepositWrite {
	rock: RockRef;
	row: DepositRow;
}

export interface LaserEffects {
	deposit: DepositWrite | null;
	scoopedNames: string[];
}

export interface DrillEffects {
	deposit: DepositWrite | null;
	ore: { name: string; tonnes: number } | null;
	sound: { spin: number; cut: number };
}

export interface HeldPose {
	pos: Vec3;
	vel: Vec3;
	nose: Vec3;
	up: Vec3;
}

export interface FineFrame {
	frameId: string;
	label: string;
	velocityAt: (gameTime: number) => Vec3;
	rangeKm: number | null;
}

interface RockPoint {
	rockId: string;
	offset: Vec3;
}

export interface MiningBeam {
	hit: RockPoint | null;
	distKm: number;
	rays: { muzzleIndex: number; hit: RockPoint | null }[];
}

export interface Spark extends RockPoint {
	vel: Vec3;
	bornAt: number;
}

interface Foot {
	onRock: boolean;
	rockId: string | null;
	rockM: number | null;
	reachM: number;
	target: [number, number, number];
}

type LocalPose = Omit<HeldPose, "vel">;

const stowedDrill = () => ({
	extension: 0,
	spin: 0,
	rotorRad: 0,
	powered: false,
	cut: beginDrillCut(),
	surfaceCut: beginSurfaceCut(),
	contact: null as DrillContact | null,
	rockId: null as string | null,
	stop: null as DrillStop | null,
	delivered: 0,
	face: null as Vec3 | null,
	contactPoint: null as Vec3 | null,
	feet: [] as Foot[],
	anchorWhy: "DEPLOYING" as ReturnType<typeof anchorAllowed>,
	holdRockId: null as string | null,
	grip: false,
	held: null as {
		rockId: string;
		from: LocalPose;
		to: LocalPose;
		at: number;
	} | null,
	fine: null as ReturnType<typeof fineReadout> | null,
});

const emptyLog = () => ({
	cutRockId: null as string | null,
	released: 0,
	waste: 0,
	taken: 0,
	lost: 0,
	refused: 0,
});

function surfaceVelocityAt(ref: RockRef, local: Vec3, t: number): Vec3 {
	const h = 0.05;
	return add(
		rockPose(ref.plan, ref.rock, t).vel,
		scale(
			sub(
				rockDirectionNow(ref, local, t + h),
				rockDirectionNow(ref, local, t - h),
			),
			1 / (2 * h),
		),
	);
}

const rockUnder = (near: readonly RockRef[], hit: BeamHit): RockRef =>
	near.find((r) => r.id === hit.id)!;

const metres = (km: number | null): string => ((km ?? 0) * 1000).toFixed(1);

function blockText(block: DrillBlock, c: DrillContact): string {
	switch (block) {
		case "OUT OF REACH":
			return `OUT OF REACH ${metres(c.gapKm)} M`;
		case "ALIGN":
			return `ALIGN ${Math.round(c.alignDeg ?? 0)}°`;
		case "CLOSING":
			return `CLOSING ${metres(c.closingKms)} M/S`;
		case "SLIDING":
			return `SLIDING ${metres(c.slideKms)} M/S`;
		default:
			return block;
	}
}

/** The Mining Laser's cut and the Longwall drill, with the fragments, sparks, heat marks and notice they share. Each step takes the frame's facts and returns what the ship gains. Apply the pose from `holdPose` before calling `stepDrill`, which reads the ship as it then stands. */
export class MiningRig {
	readonly drill = stowedDrill();
	readonly log = emptyLog();
	beam: MiningBeam | null = null;
	sparks: Spark[] = [];
	heatSpots = new Map<string, { offset: Vec3; at: number }>();
	fragments: Fragment[] = [];
	notice = { text: "", left: 0 };
	private cut: Cut = beginCut();
	private sparkDebt = 0;
	private fragmentSeq = 0;
	private nearCache: {
		t: number;
		pos: Vec3;
		rocks: readonly RockRef[];
	} | null = null;
	private fineCache: { t: number; value: FineFrame | null } | null = null;

	constructor(private readonly shapes: () => RockHeightfields) {}

	reset(): void {
		Object.assign(this.drill, stowedDrill());
		Object.assign(this.log, emptyLog());
		this.beam = null;
		this.sparks = [];
		this.heatSpots.clear();
		this.fragments = [];
		this.notice = { text: "", left: 0 };
		this.cut = beginCut();
		this.sparkDebt = 0;
		this.fragmentSeq = 0;
		this.nearCache = null;
		this.fineCache = null;
	}

	stepLaser(dt: number, f: LaserFacts): LaserEffects {
		this.notice.left = Math.max(0, this.notice.left - dt);
		this.log.cutRockId = null;
		this.beam = null;
		this.sparks = this.sparks.filter((k) => f.now - k.bornAt < SPARK_LIFE_S);
		return {
			deposit: f.fired.length > 0 ? this.cutRock(dt, f) : null,
			scoopedNames: this.scoop(dt, f),
		};
	}

	private cutRock(dt: number, f: LaserFacts): DepositWrite | null {
		const { now, site } = f;
		const near = nearRocks(site.fields, f.ship.pos, now, PLAYER_LASER_RANGE_KM);
		const targets = this.targets(near, now);
		const rays = f.fired.map((ray) => ({
			...ray,
			met: beamHit(ray.origin, ray.aim, targets, PLAYER_LASER_RANGE_KM),
		}));
		const { hit, cutting } = firstHitExtraction(rays);
		const pointOn = (met: BeamHit): RockPoint => ({
			rockId: met.id,
			offset: sub(met.point, rockUnder(near, met).pos),
		});
		this.beam = {
			hit: hit && pointOn(hit),
			distKm: hit?.distKm ?? PLAYER_LASER_RANGE_KM,
			rays: rays.map((r) => ({
				muzzleIndex: r.muzzleIndex,
				hit: r.met && pointOn(r.met),
			})),
		};
		if (!hit) return null;
		const ref = rockUnder(near, hit);
		this.log.cutRockId = ref.id;
		this.spray(pointOn(hit), hit.normal, now, {
			count: SPARK_RATE_PER_S * dt,
			scatter: 0.8,
			speedKms: SPARK_KMS,
			drift: null,
		});
		const contents = siteContents(site, ref);
		const ice = isIceDeposit(ref.plan.kind, contents.family);
		const step = stepCut(
			this.cut,
			ref.id,
			cutting.rate,
			oreShare(cutting.grade) * (ice ? WATER_PER_ICE : 1),
			dt,
			reserveLeftT(site, ref, ice ? "water" : "surface", now),
		);
		this.cut = step.cut;
		if (step.depleted)
			this.say(
				ice ? "ICE EXHAUSTED · WASTE ONLY" : "ROCK DEPLETED · WASTE ONLY",
			);
		const ore = ice
			? "water"
			: { family: contents.family, grade: contents.grade };
		this.release(step.ore, ore, hit, ref.pos, now);
		this.release(step.waste, null, hit, ref.pos, now);
		this.log.released += step.ore;
		this.log.waste += step.waste;
		return step.ore > 0
			? {
					rock: ref,
					row: (ice ? debitWater : debitSurface)(
						siteDepositRow(site, ref),
						now,
						step.ore,
					),
				}
			: null;
	}

	private scoop(dt: number, f: LaserFacts): string[] {
		const { now, ship } = f;
		const rockOf = ({ rockId }: Fragment) =>
			rockInReach(f.site, rockId, ship.pos, now);
		this.fragments = this.fragments.map((fragment) => {
			const rock = rockOf(fragment);
			return rock ? pullFragment(fragment, rock, ship, now, dt) : fragment;
		});
		const names: string[] = [];
		let energyE = f.energyE;
		const step = stepFragments(
			this.fragments,
			ship,
			now,
			rockOf,
			f.gear,
			() => energyE,
			({ ore }) => {
				const name =
					ore === "water" ? WATER : oreCargoName(ore!.family, ore!.grade);
				const own = f.waterHold;
				const hold = own && name === WATER ? own : f.hold;
				const taken = own
					? names.filter((n) => (n === WATER) === (name === WATER)).length
					: names.length;
				if (hold.usedT + taken + 1 > hold.capacityT) return "hold-full";
				energyE = Math.max(0, energyE - CANISTER_SCOOP_CHARGE_E);
				names.push(name);
				return "taken";
			},
		);
		this.fragments = step.kept;
		this.log.taken += step.taken.length;
		this.log.lost += step.lost.length;
		this.log.refused += step.refused.length;
		for (const name of names)
			this.say(
				`SCOOPED 1 T ${name.toUpperCase()} · -${CANISTER_SCOOP_CHARGE_E} E`,
			);
		for (const { verdict } of step.refused)
			this.say(FRAGMENT_REFUSAL_NOTICE[verdict]);
		if (step.lost.length)
			this.say(`${step.lost.length} T LOST · FRAGMENT EXPIRED`);
		return names;
	}

	fineFrame(f: DrillFacts): FineFrame | null {
		if (this.fineCache?.t !== f.now)
			this.fineCache = { t: f.now, value: this.computeFineFrame(f) };
		return this.fineCache.value;
	}

	private computeFineFrame(f: DrillFacts): FineFrame | null {
		if (!f.armed || f.cruising || this.drill.held) return null;
		const { now, nose } = f;
		const near = this.nearRocks(f);
		if (near.length === 0) return null;
		const face = this.faceAt(f, this.drill.extension);
		const hit = beamHit(face, nose, this.targets(near, now), FINE.rangeKm);
		const ref = hit ? rockUnder(near, hit) : near[0];
		const local = hit
			? rockLocalVector(ref, sub(hit.point, ref.pos), now)
			: null;
		return {
			frameId: ref.id,
			label: local ? "ROCK SURFACE FRAME" : "ROCK FRAME",
			velocityAt: local
				? (t) => surfaceVelocityAt(ref, local, t)
				: (t) => rockPose(ref.plan, ref.rock, t).vel,
			rangeKm: hit?.distKm ?? null,
		};
	}

	triggered(f: Pick<DrillStepFacts, "armed" | "triggerHeld">): boolean {
		return f.armed && this.drill.extension >= 1 && f.triggerHeld;
	}

	toggleHold(f: DrillFacts): void {
		const { drill } = this;
		if (drill.held) {
			this.letGo();
			return;
		}
		const { now, ship } = f;
		const ref = drill.holdRockId
			? rockInReach(f.site, drill.holdRockId, ship.pos, now)
			: null;
		if (drill.anchorWhy !== "OK" || !ref) {
			this.say(`STRUTS CANNOT ANCHOR · ${drill.anchorWhy}`);
			return;
		}
		const local = (p: LocalPose): LocalPose => ({
			pos: rockLocalVector(ref, sub(p.pos, ref.pos), now),
			nose: rockLocalVector(ref, p.nose, now),
			up: rockLocalVector(ref, p.up, now),
		});
		const from = local({ pos: ship.pos, nose: f.nose, up: f.up });
		const seat = this.seatOn(ref, f);
		drill.held = {
			rockId: ref.id,
			from,
			to: seat ? local(seat) : from,
			at: now,
		};
		this.say(
			seat ? "STRUTS ANCHORING · DRAWING IN" : "STRUTS ANCHORED · HOLDING",
		);
	}

	private seatOn(ref: RockRef, f: DrillFacts): LocalPose | null {
		const face = this.faceAt(f, 1);
		const target = this.targets([ref], f.now);
		const inward = sub(ref.pos, face);
		const hit =
			beamHit(face, f.nose, target, ANCHOR.reachKm * 2) ??
			beamHit(face, normalizeOr(inward, f.nose), target, length(inward));
		return hit ? seatPose(hit.point, hit.normal, f.up, f.cutter) : null;
	}

	private letGo(): void {
		this.drill.held = null;
		this.say("STRUTS RELEASED");
	}

	holdPose(f: DrillFacts): HeldPose | null {
		const { held } = this.drill;
		if (!held) return null;
		const { now } = f;
		const ref = rockInReach(f.site, held.rockId, f.ship.pos, now);
		if (!ref || !f.flying || !f.armed) {
			this.letGo();
			return null;
		}
		const s = seatBlend((now - held.at) / ANCHOR.seatS);
		const mix = (a: Vec3, b: Vec3) => add(scale(a, 1 - s), scale(b, s));
		const pos = mix(held.from.pos, held.to.pos);
		return {
			pos: add(ref.pos, rockDirectionNow(ref, pos, now)),
			vel: surfaceVelocityAt(ref, pos, now),
			nose: rockDirectionNow(ref, mix(held.from.nose, held.to.nose), now),
			up: rockDirectionNow(ref, mix(held.from.up, held.to.up), now),
		};
	}

	stepDrill(dt: number, f: DrillStepFacts): DrillEffects {
		const { drill } = this;
		const { now, ship, nose, cutter } = f;
		const idle = !f.armed && drill.extension <= 0 && drill.spin <= 0;
		if (idle && !drill.held)
			return { deposit: null, ore: null, sound: { spin: 0, cut: 0 } };
		const near = this.nearRocks(f);
		const targets = this.targets(near, now);
		const room = beamHit(
			this.faceAt(f, 0),
			nose,
			targets,
			cutter.feedTravelKm + 0.01,
		);
		drill.extension = stepFeed(
			drill.extension,
			f.flying && f.armed,
			dt,
			room?.distKm ?? Number.POSITIVE_INFINITY,
			cutter,
		);
		drill.spin = stepSpin(drill.spin, drill.powered, dt);
		drill.rotorRad =
			(drill.rotorRad + DRILL.rotorRadPerS * drill.spin * dt) % (2 * Math.PI);
		const face = this.faceAt(f, drill.extension);
		drill.face = face;
		const hit = drill.extension > 0 ? beamHit(face, nose, targets, 0.05) : null;
		const ref = hit && rockUnder(near, hit);
		const surfaceVel = ref
			? surfaceVelocityAt(
					ref,
					rockLocalVector(ref, sub(hit.point, ref.pos), now),
					now,
				)
			: ship.vel;
		const deepDir = ref && siteContents(f.site, ref).deepDir;
		const cut = ref && { rock: ref, surfaceVel, gapKm: hit.distKm };
		this.stepStruts(f, near, targets, cut);
		const fine = this.fineFrame(f);
		drill.fine = fine
			? fineReadout(nose, ship.vel, fine.velocityAt(now), fine.rangeKm)
			: null;
		const contact = drillContact({
			extension: drill.extension,
			nose,
			faceVel: drill.held ? surfaceVel : ship.vel,
			hit,
			surfaceVel,
			rockCentre: ref?.pos ?? ship.pos,
			deepMouth: deepDir && rockDirectionNow(ref, deepDir, now),
		});
		drill.contact = contact;
		drill.rockId = ref?.id ?? null;
		drill.contactPoint = hit?.point ?? null;
		drill.stop = null;
		if (contact.block !== null || !ref) {
			drill.cut = beginDrillCut();
			drill.surfaceCut = beginSurfaceCut();
			return {
				deposit: null,
				ore: null,
				sound: { spin: drill.spin, cut: 0 },
			};
		}
		return this.bore(dt, f, contact, { ref, hit, surfaceVel });
	}

	private bore(
		dt: number,
		f: DrillStepFacts,
		contact: DrillContact,
		{ ref, hit, surfaceVel }: { ref: RockRef; hit: BeamHit; surfaceVel: Vec3 },
	): DrillEffects {
		const { drill } = this;
		const { family, grade } = siteContents(f.site, ref);
		const name = oreCargoName(family, grade);
		const deep = contact.deposit === "deep";
		const { tonnes, waste, stop, deposit } = this.extract(dt, f, ref, deep);
		drill.stop = this.triggered(f) ? stop : null;
		if (tonnes > 0) {
			drill.delivered += tonnes;
			this.say(
				`DRILLED ${tonnes} T ${name.toUpperCase()} · ${deep ? "DEEP" : "SURFACE"}`,
			);
		}
		this.release(waste, null, hit, ref.pos, f.now);
		if (drill.stop === "HOLD FULL") this.say("HOLD FULL · DRILL STOPPED");
		else if (drill.stop === "DEPLETED")
			this.say(
				deep
					? "DEEP DEPOSIT EXHAUSTED · DRILL STOPPED"
					: "SURFACE ORE EXHAUSTED · WASTE ONLY",
			);
		else if (drill.stop === "NO POWER")
			this.say(f.heatLocked ? "DRILL HEAT LOCKED" : "DRILL · NO ENERGY");
		const cutting = drill.powered && drill.spin > 0 && stop !== "HOLD FULL";
		if (cutting)
			this.spray(
				{ rockId: ref.id, offset: sub(hit.point, ref.pos) },
				hit.normal,
				f.now,
				{
					count: SPARK_RATE_PER_S * drill.spin * dt,
					scatter: 1.2,
					speedKms: SPARK_KMS * 0.3,
					drift: sub(surfaceVel, ref.vel),
				},
			);
		return {
			deposit,
			ore: tonnes > 0 ? { name, tonnes } : null,
			sound: { spin: drill.spin, cut: cutting ? drill.spin : 0 },
		};
	}

	extract(
		dt: number,
		f: Pick<DrillStepFacts, "now" | "site" | "hold">,
		rock: RockRef,
		deep: boolean,
	): {
		tonnes: number;
		waste: number;
		stop: DrillStop | null;
		deposit: DepositWrite | null;
	} {
		const { drill } = this;
		const { now, site, hold } = f;
		const row = siteDepositRow(site, rock);
		const bite = {
			key: rock.id,
			powered: drill.powered,
			spin: drill.spin,
			rateTPerS: DRILL.rateTPerS,
			dt,
			holdFreeT: hold.capacityT - hold.usedT,
			reserveLeftT: reserveLeftT(site, rock, deep ? "deep" : "surface", now),
		};
		if (deep) {
			drill.surfaceCut = beginSurfaceCut();
			const { cut, tonnes, stop } = stepDrillCut(drill.cut, bite);
			drill.cut = cut;
			return {
				tonnes,
				waste: 0,
				stop,
				deposit: tonnes > 0 ? { rock, row: debitDeep(row, now, tonnes) } : null,
			};
		}
		drill.cut = beginDrillCut();
		const { cut, ore, waste, stop } = stepDrillSurface(drill.surfaceCut, bite);
		drill.surfaceCut = cut;
		return {
			tonnes: ore,
			waste,
			stop,
			deposit: ore > 0 ? { rock, row: debitSurface(row, now, ore) } : null,
		};
	}

	private stepStruts(
		f: DrillFacts,
		near: readonly RockRef[],
		targets: readonly BeamTarget[],
		cut: { rock: RockRef; surfaceVel: Vec3; gapKm: number } | null,
	): void {
		const { drill } = this;
		const { now, ship } = f;
		const nearest = cut?.rock ?? near[0];
		const grip =
			nearest && nearest.rock.radiusKm <= ANCHOR.gripRadiusKm ? nearest : null;
		drill.grip = grip !== null;
		drill.feet = [0, 1, 2, 3].map((i) =>
			this.probeFoot(i, f, grip, grip ? this.targets([grip], now) : targets),
		);
		const stand = footing(drill.feet, cut?.rock.id ?? null);
		const rock = near.find((r) => r.id === stand.rockId) ?? null;
		drill.holdRockId = stand.rockId;
		const surfaceVel = () =>
			cut?.surfaceVel ??
			(rock
				? surfaceVelocityAt(
						rock,
						rockLocalVector(rock, sub(ship.pos, rock.pos), now),
						now,
					)
				: ship.vel);
		drill.anchorWhy = drill.held
			? "OK"
			: anchorAllowed({
					extension: drill.extension,
					faceGapKm: cut && cut.gapKm,
					feetOnRock: stand.feet,
					relKms: length(sub(ship.vel, surfaceVel())),
				});
	}

	private probeFoot(
		i: number,
		f: DrillFacts,
		grip: RockRef | null,
		targets: readonly BeamTarget[],
	): Foot {
		const { drill } = this;
		const { ship, nose, up } = f;
		const frame = longwallFrame(f.cutter);
		const reach = strutReach(i);
		const base = shipPointKm(ship.pos, nose, up, frame.toShip(reach.base));
		const study = shipPointKm(ship.pos, nose, up, frame.toShip(reach.foot));
		const column = shipPointKm(
			ship.pos,
			nose,
			up,
			frame.toShip([reach.foot[0], reach.foot[1], reach.base[2]]),
		);
		const toGrip = grip && sub(grip.pos, study);
		const meet = () =>
			toGrip
				? beamHit(study, normalizeOr(toGrip, nose), targets, length(toGrip))
				: beamHit(column, nose, targets, (reach.reachM * 2) / 1000);
		const seen = drill.extension > 0 ? meet() : null;
		const seenM = seen && length(sub(seen.point, base)) * 1000;
		// Stryker disable next-line EqualityOperator: a surface found by bisection never sits at the reach to the last bit
		const met = Number(seenM) <= reach.reachM ? seen : null;
		return {
			onRock: met !== null && drill.extension >= 1,
			rockId: met?.id ?? null,
			rockM: seenM,
			reachM: reach.reachM,
			target: met
				? frame.toExport(shipFrameM(ship.pos, nose, up, met.point))
				: reach.foot,
		};
	}

	line(
		f: DrillFacts,
		showFine: boolean,
	): { line: string; readout: string | null; ok: boolean } {
		const d = this.drill;
		const c = d.contact;
		const readout =
			[
				showFine ? this.fineText() : null,
				c && c.gapKm !== null
					? `GAP ${metres(c.gapKm)} M · ${Math.round(c.alignDeg ?? 0)}°${c.mouthDeg === null ? "" : ` · MOUTH ${Math.round(c.mouthDeg)}°`}`
					: null,
				this.strutText(f.now),
			]
				.filter(Boolean)
				.join(" · ") || null;
		if (d.extension <= 0)
			return {
				line: f.armed
					? "DRILL STOWED · NO ROOM AHEAD"
					: "DRILL STOWED · ARM BUILT-IN DRILL",
				readout,
				ok: false,
			};
		if (d.extension < 1)
			return {
				line: `DRILL DEPLOYING ${Math.round(d.extension * 100)}%`,
				readout,
				ok: false,
			};
		if (!c || c.block !== null) {
			return {
				line: `DRILL DEPLOYED · ${c?.block ? blockText(c.block, c) : "NO ROCK"}`,
				readout,
				ok: false,
			};
		}
		const ref = d.rockId
			? rockInReach(f.site, d.rockId, f.ship.pos, f.now)
			: null;
		const deep = c.deposit === "deep";
		const left = ref
			? reserveLeftT(f.site, ref, deep ? "deep" : "surface", f.now)
			: 0;
		const state =
			d.stop ??
			(d.powered
				? `CUTTING ${(DRILL.rateTPerS * d.spin).toFixed(2)} T/S`
				: "HOLD TRIGGER");
		return {
			line: `DRILL CONTACT ${deep ? "DEEP" : "SURFACE"} · ${state} · ${left} T LEFT · ${d.delivered} T DRILLED`,
			readout,
			ok: true,
		};
	}

	private fineText(): string | null {
		if (!this.drill.fine) return null;
		const { range, close, slide } = fineFigures(this.drill.fine);
		return `FINE${range === null ? "" : ` · RANGE ${range} M`} · CLOSE ${close} · SLIDE ${slide} M/S`;
	}

	private strutText(now: number): string | null {
		const { held, extension, grip, feet, anchorWhy } = this.drill;
		if (held) {
			const s = (now - held.at) / ANCHOR.seatS;
			return held.from !== held.to && s < 1
				? `STRUTS DRAWING IN ${Math.round(s * 100)}%`
				: "ANCHORED · PRESS 4 TO RELEASE";
		}
		if (extension < 1) return null;
		const met = feet.filter((foot) => foot.onRock).length;
		return `${grip ? "GRIP" : "FEET"} ${met}/4 · ${anchorWhy === "OK" ? "PRESS 4 TO ANCHOR" : anchorWhy}`;
	}

	private nearRocks({ now: t, ship: { pos }, site }: Placed) {
		const cache = this.nearCache;
		if (
			cache?.t === t &&
			cache.pos.x === pos.x &&
			cache.pos.y === pos.y &&
			cache.pos.z === pos.z
		)
			return cache.rocks;
		const rocks = nearRocks(site.fields, pos, t, FINE.rangeKm);
		this.nearCache = { t, pos: { ...pos }, rocks };
		return rocks;
	}

	private targets(refs: readonly RockRef[], now: number): BeamTarget[] {
		return refs.length ? rockBeamTargets(refs, now, this.shapes()) : [];
	}

	private faceAt(f: DrillFacts, extension: number): Vec3 {
		return drillFaceKm(f.ship.pos, f.nose, f.up, f.cutter, extension);
	}

	private say(text: string): void {
		this.notice = { text, left: NOTICE_S };
	}

	private release(
		tonnes: number,
		ore: Fragment["ore"],
		hit: BeamHit,
		rockPos: Vec3,
		now: number,
	): void {
		for (let i = 0; i < tonnes; i++) {
			const n = this.fragmentSeq++;
			this.fragments.push(
				releaseFragment(`frag:${n}`, n, ore, hit, rockPos, now),
			);
		}
	}

	private spray(
		at: RockPoint,
		n: Vec3,
		now: number,
		{
			count,
			scatter,
			speedKms,
			drift,
		}: {
			count: number;
			scatter: number;
			speedKms: number;
			drift: Vec3 | null;
		},
	): void {
		this.heatSpots.set(at.rockId, { offset: at.offset, at: now });
		this.sparkDebt += count;
		const r = () => Math.random() * 2 - 1;
		for (; this.sparkDebt >= 1; this.sparkDebt--) {
			const dir = normalizeOr(
				{
					x: n.x + r() * scatter,
					y: n.y + r() * scatter,
					z: n.z + r() * scatter,
				},
				n,
			);
			const vel = scale(dir, speedKms * (0.4 + Math.random() * 0.6));
			this.sparks.push({
				...at,
				vel: drift ? add(drift, vel) : vel,
				bornAt: now,
			});
		}
	}
}
