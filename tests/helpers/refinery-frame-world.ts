import { carrierKey } from "../../src/carrier-key";
import { dispatchFreight, LIVE_INDUSTRY } from "../../src/load-freight";
import { scheduleRefining } from "../../src/refinery-output";
import { generateContents } from "../../src/system";
import { unloadFreight } from "../../src/unload-freight";
import { advanceTo } from "../../src/world-state";
import { freightVoyage } from "./freight-voyage";

/** One month of production at the requested number of active refineries. */
export function refineryFrameWorld(refineries: number) {
	const f = freightVoyage(1);
	const world = unloadFreight(
		advanceTo(
			dispatchFreight(f.before, f.galaxy, LIVE_INDUSTRY, [f.voyage]).world,
			f.leg.completedAtS,
		),
		f.record,
		[{ route: f.route, instance: 0 }],
	);
	const freight = world.galaxies[0].freight!;
	const count = () =>
		Object.values(freight.stations).filter((s) => s.refining).length;
	for (const record of f.galaxy.systems) {
		if (count() === refineries) break;
		const port = generateContents(record).stations.find(
			(s) => s.type === "refinery",
		);
		if (port)
			scheduleRefining(
				freight,
				carrierKey(record.index, port.localCarrierId),
				world.gameTime,
			);
	}
	if (count() !== refineries) throw Error("missing refinery");
	return { world, record: f.record, target: world.gameTime + 30 * 86400 };
}
