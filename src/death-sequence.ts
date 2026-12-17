import { explosionCloudKm } from "./kill-explosion";
import { type Vec3, add, sub, scale, length, normalizeOr, dot } from "./vec3";

/** Wall-clock durations in seconds, independent of the held simulation. */
export const DEATH_TIMING = Object.freeze({
	powerLossS: 0.7,
	outsideS: 3,
	fadeS: 0.5,
	hullS: 0.15,
});

/** A frozen solid's conservative envelope. */
export interface DeathSolid {
	pos: Vec3;
	radiusKm: number;
}
/** Geometry captured before the death restore changes anything. */
export interface DeathScene {
	pos: Vec3;
	reachKm: number;
	right: Vec3;
	up: Vec3;
	back: Vec3;
	struckPos?: Vec3;
	solids?: readonly DeathSolid[];
}
/** A fixed eye looking at the lost hull. */
export interface DeathCamera {
	pos: Vec3;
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
		if (
			(scene.solids ?? []).some(
				(s) => length(sub(pos, s.pos)) <= s.radiusKm + 0.01,
			)
		)
			continue;
		if (clear && !clear(pos)) continue;
		const forward = scale(direction, -1);
		let up = scene.up;
		if (Math.abs(forward.x * up.x + forward.y * up.y + forward.z * up.z) > 0.95)
			up = scene.back;
		return { pos, forward, up };
	}
	return null;
}

/** The lost ship's presentation clock. Input is fresh press edges only. */
export class DeathSequence {
	beat: "power-loss" | "outside" | "fade" | "dark" = "power-loss";
	elapsedS = 0;
	outsideS = 0;
	private fadeS = 0;
	constructor(readonly camera: DeathCamera | null) {}
	get exploding(): boolean {
		return (
			this.camera !== null &&
			this.beat !== "power-loss" &&
			this.beat !== "dark" &&
			this.outsideS >= DEATH_TIMING.hullS
		);
	}
	get hullVisible(): boolean {
		return this.beat === "outside" && !this.exploding;
	}
	get explosionAgeS(): number {
		return Math.max(0, this.outsideS + this.fadeS - DEATH_TIMING.hullS);
	}
	get fade(): number {
		return this.beat === "dark" ? 1 : this.fadeS / DEATH_TIMING.fadeS;
	}
	get flash(): number {
		return Math.max(0, 1 - this.elapsedS / 0.12);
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
			this.outsideS = Math.min(DEATH_TIMING.outsideS, this.outsideS + step);
			if (this.outsideS >= DEATH_TIMING.outsideS) this.beat = "fade";
			return;
		}
		this.fadeS = Math.min(DEATH_TIMING.fadeS, this.fadeS + step);
		if (this.fadeS >= DEATH_TIMING.fadeS) this.beat = "dark";
	}
}
