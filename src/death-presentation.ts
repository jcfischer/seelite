import type * as THREE from "three";
import type { Cue } from "./audio-cue";
import {
	type Primitive,
	type Solid,
	type SolidMotion,
	hullBox,
	pairSeparation,
	shipPose,
	solidReach,
} from "./collision";
import type { DeathCause, DestructionCause } from "./death-cost";
import { deathFrameView } from "./death-frame-view";
import {
	type DeathCamera,
	DeathSequence,
	deathCamera,
	ejectCamera,
} from "./death-sequence";
import { explosionCloudKm } from "./kill-explosion";
import { buildKillExplosions } from "./kill-explosion-mesh";
import { type System, worldSolids, worldStarts } from "./sim";
import {
	type Vec3,
	add,
	cross,
	length,
	normalizeOr,
	scale,
	sub,
	v3,
} from "./vec3";

/** What the outside camera is searched against, read off the game when the ship is lost. */
export interface LostShip {
	system: System;
	gameTime: number;
	pos: Vec3;
	reachKm: number;
	nose: Vec3;
	up: Vec3;
	derelicts: readonly { id: string; motion: Solid }[];
	fleet: readonly { id: string; motion: SolidMotion }[];
	impactBodyId?: string;
}

function pathClear(
	solids: readonly Solid[],
	eye: Vec3,
	start: Vec3 = eye,
): boolean {
	const delta = sub(eye, start);
	const direction = normalizeOr(delta, v3(0, 0, -1));
	const reference = Math.abs(direction.y) > 0.95 ? v3(1, 0, 0) : v3(0, 1, 0);
	const right = normalizeOr(cross(direction, reference), v3(1, 0, 0));
	const up = cross(right, direction);
	const path = hullBox(
		{ beamKm: 0.004, heightKm: 0.004, lengthKm: length(delta) + 0.004 },
		{ rightKm: 0, upKm: 0, foreKm: 0 },
	);
	const pose = shipPose(add(start, scale(delta, 0.5)), direction, up);
	return solids.every((solid) => {
		const primitives: readonly Primitive[] =
			"pieces" in solid
				? [
						{
							kind: "sphere",
							centre: v3(0, 0, 0),
							radiusKm: solidReach(solid) + 0.01,
						},
					]
				: solid.primitives;
		return primitives.every(
			(primitive) => !pairSeparation(path, pose, primitive, solid.end).overlap,
		);
	});
}

/** The outside eye on a lost ship: a spot, and for a pod the path to it, clear of every solid. */
export function lostShipCamera(
	ship: LostShip,
	destruction?: DestructionCause,
	cause: DeathCause = "destroyed",
): DeathCamera | null {
	const { system, pos, fleet } = ship;
	const at = ship.gameTime;
	const reach = ship.reachKm;
	const clock = { fromTime: at, toTime: at };
	const solids = worldSolids(
		system,
		{ start: pos, end: pos, reachKm: 2 * explosionCloudKm(reach) + 0.02 },
		worldStarts(system, at, [...ship.derelicts, ...fleet]),
		clock,
		{ rocks: true },
	).motions;
	const impact = ship.impactBodyId;
	const struck =
		(destruction?.kind === "body-collision" ||
			destruction?.kind === "ship-collision") &&
		impact !== undefined
			? (system.byId.get(impact)?.pos ??
				fleet.find((other) => other.id === impact)?.motion.end.origin)
			: undefined;
	const cameraFor = cause === "eject" ? ejectCamera : deathCamera;
	return cameraFor(
		{
			pos,
			reachKm: reach,
			right: cross(ship.nose, ship.up),
			up: ship.up,
			back: scale(ship.nose, -1),
			struckPos: struck,
		},
		(eye: Vec3, start: Vec3 = eye) => pathClear(solids, eye, start),
	);
}

/** What the presentation asks of the game it plays over. */
export interface DeathStage {
	attach(object: THREE.Object3D): void;
	blackOutCabin(): void;
	play(cue: Cue): void;
	reconcilePointerLock(): void;
	showOutside(): void;
	ship(): { pos: Vec3; reachKm: number };
	goDark(): void;
}

/** The lost ship's presentation run: the veil, the explosion and the wall clock, until the dark. */
export class DeathPresentation {
	sequence: DeathSequence | null = null;
	writeSettled = false;
	readonly explosions = buildKillExplosions();
	private finish: (() => void) | null = null;
	private veil: HTMLDivElement | null = null;
	private exploded = false;
	private lastTime = 0;

	constructor(private readonly stage: DeathStage) {}

	begin(camera: DeathCamera | null, cause: DeathCause): Promise<void> {
		this.sequence = new DeathSequence(camera, cause);
		if (cause === "eject") this.stage.play({ kind: "cruiseDrop" });
		this.stage.blackOutCabin();
		this.stage.attach(this.explosions.object);
		const veil = document.createElement("div");
		veil.dataset.deathSequence = "power-loss";
		veil.style.cssText =
			"position:fixed;inset:0;z-index:9999;pointer-events:none;background:white;opacity:1";
		veil.style.opacity = String(this.sequence.flash);
		document.body.append(veil);
		this.veil = veil;
		deathFrameView.sequenceInput(() => this.tick(true));
		this.stage.reconcilePointerLock();
		this.lastTime = performance.now();
		return new Promise((resolve) => {
			this.finish = resolve;
		});
	}

	tick(press = false): void {
		if (!this.finish) return;
		const now = performance.now();
		const dt = Math.max(0, (now - this.lastTime) / 1000);
		this.lastTime = now;
		this.step(dt);
		if (press) this.step(0, true);
	}

	private step(dt: number, press = false): void {
		const run = this.sequence;
		if (!run || !this.finish) return;
		run.frame(dt, this.writeSettled, press);
		if (run.beat === "outside") this.stage.showOutside();
		if (run.exploding && !this.exploded) {
			this.exploded = true;
			const ship = this.stage.ship();
			this.explosions.start({
				key: "lost-player",
				at: 0,
				pos: { ...ship.pos },
				vel: v3(0, 0, 0),
				reachKm: ship.reachKm,
			});
			this.stage.play({ kind: "explosion" });
		}
		if (this.veil) {
			this.veil.dataset.deathSequence = run.beat;
			this.veil.style.background =
				run.beat === "power-loss" ? "white" : "black";
			this.veil.style.opacity = String(
				run.beat === "power-loss" ? run.flash : run.fade,
			);
		}
		if (run.beat !== "dark") return;
		this.stage.goDark();
		this.explosions.clear();
		this.explosions.object.removeFromParent();
		this.veil?.remove();
		this.veil = null;
		deathFrameView.sequenceInput(null);
		const finish = this.finish;
		this.finish = null;
		finish();
	}
}
