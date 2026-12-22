import { expect, test } from "bun:test";
import { generateGalaxy } from "../src/galaxy";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import { selectMissingShipment } from "../src/missing-shipment";
import { MISSING_SHIPMENT_OBSERVATION_LIMIT } from "../src/missing-shipment-state";
import { generateContents } from "../src/system";
import {
	advanceTo,
	identifyMissingShipment,
	newWorld,
	parseWorld,
	reserveMissingShipment,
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

test("only a lost incident takes a flown identification, and only once", () => {
	const at = binding.lossAtS + 5;
	const absent = advanceTo(newWorld(47), at);
	expect(identifyMissingShipment(absent, 0, at, "visual")).toEqual(absent);
	const scheduled = bound();
	expect(identifyMissingShipment(scheduled, 0, 0, "visual")).toEqual(scheduled);
	const lost = advanceTo(bound(), at);
	const found = identifyMissingShipment(lost, 0, at, "visual");
	expect(found.galaxies[0].missingShipment).toEqual({
		...lost.galaxies[0].missingShipment!,
		identifiedAtS: at,
		observations: [{ source: "visual", atS: at }],
	});
	expect(identifyMissingShipment(found, 0, at, "scanner")).toEqual(found);
});

test("an identification keeps the newest observations within the limit", () => {
	const at = binding.lossAtS + 5;
	const lost = advanceTo(bound(), at);
	lost.galaxies[0].missingShipment!.observations = Array.from(
		{ length: MISSING_SHIPMENT_OBSERVATION_LIMIT },
		(_, i) => ({ source: `lead ${i}`, atS: i }),
	);
	const kept = identifyMissingShipment(lost, 0, at, "visual").galaxies[0]
		.missingShipment!.observations;
	expect(kept).toHaveLength(MISSING_SHIPMENT_OBSERVATION_LIMIT);
	expect(kept[0].source).toBe("lead 1");
	expect(kept.at(-1)).toEqual({ source: "visual", atS: at });
});

import "./missing-shipment-loss.test";
import "./missing-shipment-market.test";

test("a loss on a visit that left from another berth saves and loads", () => {
	const record = galaxy.systems[1];
	const actors = buildHaulerPlans(galaxy, record.index, (i) =>
		generateContents(galaxy.systems[i]),
	).map((p) => p.actor);
	const reserved = reserveMissingShipment(newWorld(47), record, actors);
	const row = reserved.galaxies[0].missingShipment!;
	expect(row.binding.homeBerthId).toBe("deck-deep");
	const lost = advanceTo(reserved, row.binding.lossAtS + 10);
	expect(lost.galaxies[0].missingShipment!.phase).toBe("lost");
	const read = parseWorld(JSON.parse(JSON.stringify(serializeWorld(lost))));
	expect(read.galaxies[0].missingShipment).toEqual(
		lost.galaxies[0].missingShipment,
	);
});
