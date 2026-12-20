import { explosionCloudKm } from "./kill-explosion";
import { type Vec3, add, sub, scale, length, normalizeOr, dot } from "./vec3";

/** Wall-clock durations in seconds, independent of the held simulation. */
export const DEATH_TIMING = Object.freeze({
	powerLossS: 0.7,
	outsideS: 3,
	ejectOutsideS: 2.5,
	fadeS: 0.5,
	hullS: 0.15,
});

const CAUSE_PROFILE = Object.freeze({
	destroyed: Object.freeze({
		outsideS: DEATH_TIMING.outsideS,
		explodes: true,
		flash: 1,
		hullThroughFade: false,
	}),
	eject: Object.freeze({
		outsideS: DEATH_TIMING.ejectOutsideS,
		explodes: false,
		flash: 0,
		hullThroughFade: true,
	}),
});

/** Geometry captured before the death restore changes anything. */
export interface DeathScene {
	pos: Vec3;
	reachKm: number;
	right: Vec3;
	up: Vec3;
	back: Vec3;
	struckPos?: Vec3;
}
/** An outside eye; a pod also names where its path starts. */
export interface DeathCamera {
	pos: Vec3;
	startPos?: Vec3;
	forward: Vec3;
	up: Vec3;
}

/** Try the side away from the blow, then ship axes in a repeatable order. */
export function deathCamera(
	scene: DeathScene,
	clear?: (pos: Vec3) => boolean,
): DeathCamera | null {
	const distance = 2 * explosionCloudKm(scene.reachKm);
	const candidates = [
		scene.back,
		scene.right,
		scale(scene.right, -1),
		scene.up,
		scale(scene.up, -1),
		scale(scene.back, -1),
	];
	let away: Vec3 | null = null;
	if (scene.struckPos && length(sub(scene.pos, scene.struckPos)) > 0) {
		away = normalizeOr(sub(scene.pos, scene.struckPos), scene.back);
		candidates.unshift(away);
	}
	for (const direction of candidates) {
		if (away && dot(direction, away) < 0) continue;
		const pos = add(scene.pos, scale(direction, distance));
		if (clear && !clear(pos)) continue;
		const forward = scale(direction, -1);
		let up = scene.up;
		// Stryker disable next-line EqualityOperator: a view exactly 0.95 along up is a float tie no scene produces, and either up vector gives a valid frame
		if (Math.abs(dot(forward, up)) > 0.95) up = scene.back;
		return { pos, forward, up };
	}
	return null;
}

/** The pod tries up first; every point along its path must clear the solids. */
export function ejectCamera(
	scene: DeathScene,
	clear?: (pos: Vec3, start: Vec3) => boolean,
): DeathCamera | null {
	const distance = 2 * explosionCloudKm(scene.reachKm);
	for (const direction of [
		scene.up,
		scene.right,
		scale(scene.right, -1),
		scale(scene.up, -1),
		scene.back,
		scale(scene.back, -1),
	]) {
		const startPos = add(scene.pos, scale(direction, scene.reachKm * 1.2));
		const pos = add(scene.pos, scale(direction, distance));
		if (clear && !clear(pos, scene.pos)) continue;
		const forward = scale(direction, -1);
		const up = Math.abs(dot(forward, scene.up)) > 0.95 ? scene.back : scene.up;
		return { pos, startPos, forward, up };
	}
	return null;
}

/** The lost ship's presentation clock. Input is fresh press edges only. */
export class DeathSequence {
	beat: "power-loss" | "outside" | "fade" | "dark" = "power-loss";
	elapsedS = 0;
	outsideS = 0;
	private fadeS = 0;
	constructor(
		private readonly endCamera: DeathCamera | null,
		readonly cause: keyof typeof CAUSE_PROFILE = "destroyed",
	) {}
	private get profile() {
		return CAUSE_PROFILE[this.cause];
	}
	get camera(): DeathCamera | null {
		const camera = this.endCamera;
		if (!camera?.startPos) return camera;
		const fraction = Math.min(1, this.outsideS / this.outsideDurationS);
		return {
			...camera,
			pos: add(
				camera.startPos,
				scale(sub(camera.pos, camera.startPos), fraction),
			),
		};
	}
	get outsideDurationS(): number {
		return this.profile.outsideS;
	}
	get exploding(): boolean {
		return (
			this.profile.explodes &&
			this.beat !== "dark" &&
			this.outsideS >= DEATH_TIMING.hullS
		);
	}
	get hullVisible(): boolean {
		return (
			(this.beat === "outside" ||
				(this.profile.hullThroughFade && this.beat === "fade")) &&
			!this.exploding
		);
	}
	get explosionAgeS(): number {
		return Math.max(0, this.outsideS + this.fadeS - DEATH_TIMING.hullS);
	}
	get fade(): number {
		return this.beat === "dark" ? 1 : this.fadeS / DEATH_TIMING.fadeS;
	}
	get flash(): number {
		return this.profile.flash * Math.max(0, 1 - this.elapsedS / 0.12);
	}
	frame(dt: number, writeSettled: boolean, press: boolean): void {
		if (this.beat === "dark") return;
		if (press && this.elapsedS >= DEATH_TIMING.powerLossS) {
			this.beat = "dark";
			return;
		}
		const step = Math.max(0, dt);
		this.elapsedS += step;
		if (this.beat === "power-loss") {
			if (this.elapsedS >= DEATH_TIMING.powerLossS && writeSettled)
				this.beat = this.camera ? "outside" : "fade";
			return;
		}
		if (this.beat === "outside") {
			this.outsideS = Math.min(this.outsideDurationS, this.outsideS + step);
			if (this.outsideS >= this.outsideDurationS) this.beat = "fade";
			return;
		}
		this.fadeS = Math.min(DEATH_TIMING.fadeS, this.fadeS + step);
		if (this.fadeS >= DEATH_TIMING.fadeS) this.beat = "dark";
	}
}
