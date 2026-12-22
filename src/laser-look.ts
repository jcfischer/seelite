/** The combat laser's look, shared by the cockpit's shader and the chase view's canvas: `glow` is the glow's width over the core's, `taper` the core's far width over its near one, `depth` the far end's depth over the near end's, and `fade` the light lost by the far end. */
export const LASER_LOOK = {
	glow: 4,
	glowAlpha: 0.5,
	taper: 0.22,
	depth: 14,
	pulsesPerLogDepth: 2.1,
	pulseHz: 4.5,
	pulseFloor: 0.5,
	fade: 0.3,
} as const;

/** The light at `s` of the way from the near end to the far one, 0..1. A growing `phase` runs the pulses away from the near end. */
export function laserLight(s: number, phase: number): number {
	const logDepth = -Math.log(1 - s * (1 - 1 / LASER_LOOK.depth));
	const wave =
		0.5 +
		0.5 *
			Math.sin(2 * Math.PI * (logDepth * LASER_LOOK.pulsesPerLogDepth - phase));
	return (
		(LASER_LOOK.pulseFloor + (1 - LASER_LOOK.pulseFloor) * wave * wave) *
		(1 - LASER_LOOK.fade * s)
	);
}

/** The pulses' phase at `t` seconds, kept in 0..1 so a long game clock keeps its precision on the GPU. */
export const laserPhase = (t: number): number => (t * LASER_LOOK.pulseHz) % 1;
