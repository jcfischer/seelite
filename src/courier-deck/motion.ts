import { Euler, Matrix4, Quaternion, Vector3 } from "three";
export type Look = "left" | "right" | "controls" | "radar" | null;
export function deckPose(look: Look, fov: number, aspect: number) {
	const eye = new Vector3(),
		rotation = new Quaternion();
	if (!look) return { eye, rotation, fov, look };
	if (look === "radar") {
		eye.set(0, -0.12, 0);
		rotation.setFromEuler(new Euler(-0.296, 0, 0));
		return {
			eye,
			rotation,
			fov: Math.max(23, (360 / Math.PI) * Math.atan(0.25 / aspect)),
			look,
		};
	}
	if (look === "controls") {
		eye.set(0, 0.025, 0.14);
		rotation.setFromEuler(new Euler(-1.01, 0, 0));
		return { eye, rotation, fov: 70, look };
	}
	const sign = look === "left" ? -1 : 1;
	rotation.setFromEuler(
		new Euler((-17 * Math.PI) / 180, (-sign * 19 * Math.PI) / 180, 0, "YXZ"),
	);
	eye.set(sign * 0.25, -0.135, -0.056);
	return {
		eye,
		rotation,
		fov: Math.max(23, (360 / Math.PI) * Math.atan(0.24 / aspect)),
		look,
	};
}
type Pose = ReturnType<typeof deckPose>;
export function pan(start: Pose, end: Pose, progress: number): Pose {
	if (progress <= 0) return start;
	if (progress >= 1) return end;
	const t = progress * progress * (3 - 2 * progress);
	const across = start.eye.x * end.eye.x < 0;
	return {
		eye: start.eye.clone().lerp(end.eye, t),
		rotation: start.rotation.clone().slerp(end.rotation, t),
		fov:
			start.fov +
			(end.fov - start.fov) * t +
			(across ? 18 * Math.sin(t * Math.PI) : 0),
		look: end.look,
	};
}
export function screenMatrix(
	corners: number[],
	projection: Matrix4,
	width: number,
	height: number,
) {
	const tl = new Vector3().fromArray(corners);
	const u = new Vector3().fromArray(corners, 3).sub(tl);
	const v = new Vector3().fromArray(corners, 6).sub(tl);
	const basis = new Matrix4()
		.makeBasis(u, v, new Vector3(0, 0, 1))
		.setPosition(tl);
	return new Matrix4()
		.set(
			width / 2,
			0,
			0,
			width / 2,
			0,
			-height / 2,
			0,
			height / 2,
			0,
			0,
			1,
			0,
			0,
			0,
			0,
			1,
		)
		.multiply(projection)
		.multiply(basis);
}
export class DeckMotion {
	private lastStep?: Pose;
	get needsProjection() {
		return this.lastStep !== this.to;
	}
	private from?: Pose;
	private current?: Pose;
	private to?: Pose;
	private started = 0;
	private duration = 0;
	aim(target: Pose, instant: boolean) {
		this.from = this.current;
		this.to = target;
		this.duration =
			this.current && this.current.eye.x * target.eye.x < 0 ? 460 : 330;
		if (
			!this.current ||
			instant ||
			matchMedia("(prefers-reduced-motion: reduce)").matches
		) {
			this.current = target;
			this.from = undefined;
		}
		this.started = performance.now();
	}
	step() {
		if (this.from && this.to) {
			const t = (performance.now() - this.started) / this.duration;
			this.current = pan(this.from, this.to, t);
			if (t >= 1) this.from = undefined;
		}
		this.lastStep = this.current;
		return this.current!;
	}
}
