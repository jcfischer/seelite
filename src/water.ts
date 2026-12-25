/** The one commodity ring ice is carried and sold as. */
export const WATER = "Water";

const ICE_PARTS = 5;
const WATER_PARTS = 4;

/** Tonnes of water recovered per tonne of ice: four from five. */
export const WATER_PER_ICE = WATER_PARTS / ICE_PARTS;

/** Water a stock of ice holds, in whole tonnes, rounded down. */
export const waterYieldT = (iceT: number): number =>
	Math.floor((iceT * WATER_PARTS) / ICE_PARTS);

/** Ice still in a fragment after `waterT` of water has left it, whole tonnes. */
export const iceLeftT = (iceT: number, waterT: number): number =>
	Math.max(0, iceT - Math.ceil((waterT * ICE_PARTS) / WATER_PARTS));

/** A ring fragment whose ore family is silicate is ice the Mining Laser melts for water. */
export const isIceDeposit = (
	kind: string | undefined,
	family: string,
): boolean => kind === "ring-ice" && family === "silicate";
