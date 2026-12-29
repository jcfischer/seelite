import type { TrapMode } from "../../src/false-beacon";
import { chooseShipment } from "../../src/late-departure";
import {
	armMissingShipment,
	newWorld,
	shipmentSearch,
	type WorldState,
} from "../../src/world-state";
import { galaxy, onset, rosters, SYSTEM } from "./attack-steps";

const NOW = onset + 60;

/** A pilot who arrives while the attack of `attack-steps` runs, or `afterS`
 *  later. This voyage draws a false call, and it left late if its attack would
 *  be over. With `null` nothing is chosen yet.
 *  https://github.com/jcfischer/seelite/issues/1452 */
export function arrival(
	mode: TrapMode | null,
	{
		afterS = 0,
		system = SYSTEM as 2 | 18,
		edit = (world: WorldState) => world,
	} = {},
): WorldState {
	const fresh = newWorld(47);
	const world = edit({
		...fresh,
		gameTime: NOW + afterS,
		galaxies: fresh.galaxies.map((env, i) =>
			i ? env : { ...env, shipmentCadence: { heard: 1, jumpsLeft: 0 } },
		),
	});
	if (mode === null) return world;
	const search = shipmentSearch(
		world,
		galaxy.systems[system],
		rosters[system],
	)!;
	return armMissingShipment(world, search, chooseShipment(search), mode);
}
