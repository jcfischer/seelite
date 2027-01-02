export const MERIDIAN_RADIUS_KM = 3;
export const MERIDIAN_LENGTH_KM = 30;
export const MERIDIAN_OFFSET_KM = 5;
export const MERIDIAN_CENTER_Z = -16.4;
export const MERIDIAN_HUB_RADIUS_KM = 0.52;
export const MERIDIAN_HUB_Z = MERIDIAN_LENGTH_KM / 2 + 0.58;
export const MERIDIAN_BRIDGE_Z = MERIDIAN_HUB_Z + 0.01;
export type MeridianSide = -1 | 1;
export function meridianPhase(side: MeridianSide, time: number) {
	return -side * time * Math.sqrt(9.80665 / (1000 * MERIDIAN_RADIUS_KM));
}
