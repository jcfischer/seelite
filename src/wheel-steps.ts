/** A pause this long ends one turn of the wheel, ms. */
export const WHEEL_PAUSE_MS = 160;
/** How far the wheel turns for each further row, px. */
export const WHEEL_STEP_PX = 100;

/** One turn of the wheel so far: when it last moved, which way, and how far since its last row. */
export interface WheelTurn {
	readonly atMs: number;
	readonly way: -1 | 0 | 1;
	readonly px: number;
}

export const WHEEL_AT_REST: WheelTurn = { atMs: 0, way: 0, px: 0 };

/**
 * Turns wheel events into rows. The first event of a turn is a row, because a
 * slow notch reports a few pixels on some systems, and after it every
 * `WHEEL_STEP_PX` is one more.
 */
export function wheelStep(
	before: WheelTurn,
	deltaPx: number,
	atMs: number,
): { readonly turn: WheelTurn; readonly step: -1 | 0 | 1 } {
	const way = Math.sign(deltaPx) as WheelTurn["way"];
	if (way === 0) return { turn: before, step: 0 };
	if (way !== before.way || atMs - before.atMs > WHEEL_PAUSE_MS)
		return { turn: { atMs, way, px: 0 }, step: way };
	const px = before.px + Math.abs(deltaPx);
	return px >= WHEEL_STEP_PX
		? { turn: { atMs, way, px: px - WHEEL_STEP_PX }, step: way }
		: { turn: { atMs, way, px }, step: 0 };
}
