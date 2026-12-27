import { selectMissingShipment } from "../../src/missing-shipment";
import {
	armMissingShipment,
	newWorld,
	shipmentSearch,
	type WorldState,
} from "../../src/world-state";
import { galaxy, onset, rosters, SYSTEM } from "./attack-steps";

const NOW = onset + 60;

/** A pilot who arrives while the attack of `attack-steps` runs, or `afterS`
 *  later. This voyage draws a false call where one is allowed.
 *  https://github.com/jcfischer/seelite/issues/1452 */
export function arrival(
	lure: boolean,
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
	const search = shipmentSearch(
		world,
		galaxy.systems[system],
		rosters[system],
	)!;
	return armMissingShipment(world, search, selectMissingShipment(search), lure);
}
