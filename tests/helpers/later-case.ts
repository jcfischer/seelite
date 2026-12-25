import { generateGalaxy } from "../../src/galaxy";
import { offerIncidentAid } from "../../src/incident-aid";
import { buildHaulerPlans } from "../../src/inter-system-traffic";
import {
	identifyShipmentWreck,
	missingShipmentWreck,
} from "../../src/missing-shipment-wreck";
import { STOCK_SCOOP } from "../../src/raider-wreck";
import { makeSystem } from "../../src/sim";
import { generateContents } from "../../src/system";
import {
	advanceTo,
	newWorld,
	reserveMissingShipment,
	type WorldState,
} from "../../src/world-state";

/** A later case of seed 47 in a system of the first galaxy, found by the pilot
 *  20 s after the loss. System 18 has a failure and system 24 an accident. */
export function laterCase(system: 18 | 24) {
	const galaxy = generateGalaxy(47, 0);
	const record = galaxy.systems[system];
	const fresh = newWorld(47);
	const armed = reserveMissingShipment(
		{
			...fresh,
			galaxies: fresh.galaxies.map((env, i) =>
				i ? env : { ...env, shipmentCadence: { heard: 1, jumpsLeft: 0 } },
			),
		},
		record,
		buildHaulerPlans(galaxy, system, (i) =>
			generateContents(galaxy.systems[i]),
		).map((p) => p.actor),
	);
	const rowOf = (world: WorldState) => world.galaxies[0].missingShipments[0]!;
	const { binding } = rowOf(armed);
	const at = binding.lossAtS + 20;
	const lost = advanceTo(armed, at);
	const place = makeSystem(record, at);
	const { pos, vel } = missingShipmentWreck(lost, place, at)!.pose;
	const ship = { pos: { ...pos, x: pos.x + 0.06 }, vel };
	const found = identifyShipmentWreck(lost, place, ship.pos, [], at);
	return {
		record,
		binding,
		armed,
		lost,
		found,
		rowOf,
		aided: () => offerIncidentAid(found, place, ship, STOCK_SCOOP, at).world,
	};
}
