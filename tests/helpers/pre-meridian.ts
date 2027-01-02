import type { GeneratedCarrier } from "../../src/world-state";
export const preMeridian = (c: GeneratedCarrier) =>
	!c.localCarrierId.startsWith("station-meridian-");
