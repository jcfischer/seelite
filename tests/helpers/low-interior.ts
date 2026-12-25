import type { StationInterior } from "../../src/station-interior";

/** The interior with every berth too low for the explorer but `tall`. */
export function lowInterior(
	interior: StationInterior,
	tall: string,
): StationInterior {
	return {
		...interior,
		berths: interior.berths.map((berth) =>
			berth.id === tall ? berth : { ...berth, clearHeightKm: 0.012 },
		),
	};
}
