import { expect, test } from "bun:test";
import { generateGalaxy } from "../src/galaxy";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import { selectMissingShipment } from "../src/missing-shipment";
import { generateContents } from "../src/system";
import {
	advanceTo,
	newWorld,
	parseWorld,
	serializeWorld,
} from "../src/world-state";

const galaxy = generateGalaxy(47, 0);
const roster = buildHaulerPlans(galaxy, 2, (i) =>
	generateContents(galaxy.systems[i]),
)
	.filter((p) => p.vocation === "local")
	.map((p) => ({ actor: p.actor, instance: 0 }));
const { lossPos: _pos, ...binding } = selectMissingShipment({
	galaxy: 0,
	record: galaxy.systems[2],
	roster,
	searchStartAtS: 0,
})!;

const bound = () => {
	const world = newWorld(47);
	world.galaxies[0].missingShipment = {
		binding,
		boundAtS: 0,
		phase: "scheduled",
		observations: [],
		items: {
			pod: { name: "Mara", sealed: true, state: "wreck" },
			cargo: { tonnes: 1, state: "wreck" },
			recorder: { partial: true, state: "wreck" },
		},
	};
	return world;
};

test("advancing the clock updates the incident and adds none", () => {
	const later = advanceTo(bound(), binding.lossAtS);
	expect(later.galaxies[0].missingShipment).toMatchObject({
		...bound().galaxies[0].missingShipment!,
		phase: "lost",
	});
	expect("missingShipment" in later.galaxies[1]).toBe(false);
});

test("the world round trips an incident and leaves an absent one absent", () => {
	const world = bound();
	const read = parseWorld(JSON.parse(JSON.stringify(serializeWorld(world))));
	expect(read.galaxies[0].missingShipment).toEqual(
		world.galaxies[0].missingShipment,
	);
	expect("missingShipment" in read.galaxies[1]).toBe(false);
});

import "./missing-shipment-loss.test";
