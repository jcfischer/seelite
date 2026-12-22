import { forwardDeck, type pages } from "./layout";
export function deckPose(
	width: number,
	height: number,
	fov: number,
	side: keyof typeof pages | null,
) {
	if (side)
		return {
			x: side === "left" ? 368 : 1304,
			y: 737,
			sx: (width / 1672) * 3.12,
			sy: (height / 941) * 3.12,
			angle: side === "left" ? 2 : -2,
		};
	const f = forwardDeck(width, height, fov);
	return { x: 836, y: (height / 2 - f.y) / f.sy, sx: f.sx, sy: f.sy, angle: 0 };
}
type Pose = ReturnType<typeof deckPose>;
export function pan(start: Pose, end: Pose, progress: number) {
	if (progress <= 0) return start;
	if (progress >= 1) return end;
	const t = progress * progress * (3 - 2 * progress);
	const mix = (a: number, b: number) => a + (b - a) * t;
	const span = Math.abs(end.x - start.x);
	const pullback =
		1 - 0.44 * Math.max(0, (span - 468) / 468) * Math.sin(t * Math.PI);
	return {
		x: mix(start.x, end.x),
		y: mix(start.y, end.y),
		sx: mix(start.sx, end.sx) * pullback,
		sy: mix(start.sy, end.sy) * pullback,
		angle: mix(start.angle, end.angle),
	};
}
function transform(p: Pose) {
	return new DOMMatrix()
		.translate(innerWidth / 2, innerHeight / 2)
		.scale(p.sx, p.sy)
		.rotate(p.angle)
		.translate(-p.x, -p.y);
}
export class DeckMotion {
	private from?: Pose;
	private to?: Pose;
	private current?: Pose;
	private started = 0;
	private duration = 0;
	matrix = new DOMMatrix();
	private inverse = new DOMMatrix();
	constructor(private deck: HTMLElement) {}
	aim(target: Pose, instant: boolean) {
		const previous = this.current ?? target;
		this.from = previous;
		this.to = target;
		this.inverse = transform(target).inverse();
		this.started = performance.now();
		this.duration = Math.abs(previous.x - target.x) > 468 ? 460 : 330;
		if (
			instant ||
			!this.current ||
			matchMedia("(prefers-reduced-motion: reduce)").matches
		)
			this.duration = 0;
		this.step();
	}
	step() {
		if (!this.from || !this.to) return;
		const t = this.duration
			? (performance.now() - this.started) / this.duration
			: 1;
		this.current = pan(this.from, this.to, t);
		this.matrix = transform(this.current);
		this.deck.style.transform = this.matrix.toString();
		if (t >= 1) {
			this.from = undefined;
			document.body.style.removeProperty("--deck-page");
		} else {
			document.body.style.setProperty(
				"--deck-page",
				this.matrix.multiply(this.inverse).toString(),
			);
		}
	}
}
