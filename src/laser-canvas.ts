import { LASER_LOOK, laserLight, laserPhase, laserShare } from "./laser-look";

/** A combat laser's canvas colours, as `r, g, b`, and its core width at the near end, px. */
export interface LaserInk {
	readonly glow: string;
	readonly beam: string;
	readonly core: string;
	readonly widthPx: number;
}
/** The player's cyan. */
export const PLAYER_LASER_INK: LaserInk = {
	glow: "30, 160, 255",
	beam: "116, 234, 255",
	core: "225, 250, 255",
	widthPx: 5,
};

const LASER_STOPS = 32;

/** One combat laser on the canvas, its near end at `near`, as the cockpit's shader draws it. */
export function drawLaser(
	ctx: CanvasRenderingContext2D,
	near: { readonly x: number; readonly y: number },
	far: { readonly x: number; readonly y: number },
	ink: LaserInk,
	phase: number,
): void {
	const dx = far.x - near.x;
	const dy = far.y - near.y;
	const len = Math.hypot(dx, dy);
	if (!(len > 0)) return;
	const paint = (rgb: string, widthPx: number, alpha: number) => {
		const fill = ctx.createLinearGradient(near.x, near.y, far.x, far.y);
		for (let i = 0; i <= LASER_STOPS; i++) {
			const s = laserShare(i / LASER_STOPS);
			fill.addColorStop(
				s,
				`rgba(${rgb}, ${(alpha * laserLight(s, phase)).toFixed(3)})`,
			);
		}
		const nx = ((-dy / len) * widthPx) / 2;
		const ny = ((dx / len) * widthPx) / 2;
		const k = LASER_LOOK.taper;
		ctx.fillStyle = fill;
		ctx.beginPath();
		ctx.moveTo(near.x + nx, near.y + ny);
		ctx.lineTo(far.x + nx * k, far.y + ny * k);
		ctx.lineTo(far.x - nx * k, far.y - ny * k);
		ctx.lineTo(near.x - nx, near.y - ny);
		ctx.closePath();
		ctx.fill();
	};
	ctx.save();
	for (const share of [1, 0.75, 0.5])
		paint(
			ink.glow,
			ink.widthPx * LASER_LOOK.glow * share,
			LASER_LOOK.glowAlpha / 3,
		);
	paint(ink.beam, ink.widthPx, 0.95);
	paint(ink.core, ink.widthPx * LASER_LOOK.core, 0.9);
	ctx.restore();
}

/** The smallest flare that shows around the target's own marker, px. */
export const IMPACT_MIN_PX = 12;

/** The flare where the player's laser lands, of radius `r` px or the smallest that shows. */
export function drawLaserImpact(
	ctx: CanvasRenderingContext2D,
	at: { readonly x: number; readonly y: number },
	r: number,
	phase: number,
): void {
	const radius =
		Math.max(IMPACT_MIN_PX, r) * (0.8 + 0.2 * Math.sin(2 * Math.PI * phase));
	const flare = ctx.createRadialGradient(at.x, at.y, 0, at.x, at.y, radius);
	flare.addColorStop(0, "rgba(255, 255, 255, 1)");
	flare.addColorStop(0.25, "rgba(170, 235, 255, 0.85)");
	flare.addColorStop(1, "rgba(40, 150, 255, 0)");
	ctx.save();
	ctx.globalCompositeOperation = "lighter";
	ctx.fillStyle = flare;
	ctx.beginPath();
	ctx.arc(at.x, at.y, radius, 0, Math.PI * 2);
	ctx.fill();
	ctx.restore();
}

/** One beam on the canvas, in pixels. */
export interface TracerSegment {
	readonly from: { readonly x: number; readonly y: number };
	readonly to: { readonly x: number; readonly y: number };
}

/** Draw tracer segments in canvas pixels: the chase view's beams, one from
 *  each muzzle (#607 D3), over the whole frame, since chase has no cabin. In
 *  the tracer's own colour and weight, so a chase shot reads as the same gun.
 *  The cockpit's are drawn into the frame behind the cabin (`beam-glass.ts`,
 *  node #806), so nothing on the overlay clips a beam any more. */
export function drawTracerSegments(
	ctx: CanvasRenderingContext2D,
	segments: readonly TracerSegment[],
	t: number,
): void {
	for (const { from, to } of segments)
		drawLaser(ctx, from, to, PLAYER_LASER_INK, laserPhase(t));
}

/** The raider's beam, warm against the player's cyan. */
export const RAIDER_LASER_INK: LaserInk = {
	glow: "255, 80, 30",
	beam: "255, 140, 90",
	core: "255, 226, 205",
	widthPx: 5,
};

/**
 * The raider's shot, while it fires (#324, found missing in the second
 * playtest: "his lasers aren't showing up"). A line from the raider's point on
 * the frame to `to`, the hull. Chase only: in the cockpit the beam is drawn
 * into the frame behind the cabin (`beam-glass.ts`, node #806). Unclipped:
 * chase has no cabin for it to cross.
 */
export function drawEnemyBeam(
	ctx: CanvasRenderingContext2D,
	from: { readonly x: number; readonly y: number },
	to: { readonly x: number; readonly y: number },
	t: number,
): void {
	drawLaser(ctx, to, from, RAIDER_LASER_INK, -laserPhase(t));
}
