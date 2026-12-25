import "./missing-shipment-overdue.test";
import { incident, incidentIdOf } from "./helpers/shipment-incident";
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
	recordShipmentClue,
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
	world.galaxies[0].missingShipments = [
		{
			binding,
			boundAtS: 0,
			phase: "scheduled",
			observations: [],
			items: {
				pod: { name: "Mara", sealed: true, state: "wreck" },
				cargo: { tonnes: 1, state: "wreck" },
				recorder: { partial: true, state: "wreck" },
			},
		},
	];
	return world;
};

test("advancing the clock updates the incident and adds none", () => {
	const later = advanceTo(bound(), binding.lossAtS);
	expect(later.galaxies[0].missingShipments[0]).toMatchObject({
		...bound().galaxies[0].missingShipments[0]!,
		phase: "lost",
	});
	expect(later.galaxies[1].missingShipments).toEqual([]);
});

test("the world round trips an incident and leaves an absent one absent", () => {
	const world = bound();
	const read = parseWorld(JSON.parse(JSON.stringify(serializeWorld(world))));
	expect(read.galaxies[0].missingShipments[0]).toEqual(
		world.galaxies[0].missingShipments[0],
	);
	expect(read.galaxies[1].missingShipments).toEqual([]);
});

test("only a lost incident takes a flown identification, and only once", () => {
	const at = binding.lossAtS + 5;
	const absent = advanceTo(newWorld(47), at);
	expect(
		identifyMissingShipment(absent, 0, incidentIdOf(absent, 0), at, "visual"),
	).toEqual(absent);
	const scheduled = bound();
	expect(
		identifyMissingShipment(
			scheduled,
			0,
			incidentIdOf(scheduled, 0),
			0,
			"visual",
		),
	).toEqual(scheduled);
	const lost = advanceTo(bound(), at);
	const found = identifyMissingShipment(
		lost,
		0,
		incidentIdOf(lost, 0),
		at,
		"visual",
	);
	expect(found.galaxies[0].missingShipments[0]).toEqual({
		...lost.galaxies[0].missingShipments[0]!,
		identifiedAtS: at,
		observations: [{ source: "visual", atS: at }],
	});
	expect(
		identifyMissingShipment(found, 0, incidentIdOf(found, 0), at, "scanner"),
	).toEqual(found);
});

test("an identification keeps the newest observations within the limit", () => {
	const at = binding.lossAtS + 5;
	const lost = advanceTo(bound(), at);
	lost.galaxies[0].missingShipments[0]!.observations = Array.from(
		{ length: MISSING_SHIPMENT_OBSERVATION_LIMIT },
		(_, i) => ({ source: `lead ${i}`, atS: i }),
	);
	const kept = identifyMissingShipment(
		lost,
		0,
		incidentIdOf(lost, 0),
		at,
		"visual",
	).galaxies[0].missingShipments[0]!.observations;
	expect(kept).toHaveLength(MISSING_SHIPMENT_OBSERVATION_LIMIT);
	expect(kept[0].source).toBe("lead 1");
	expect(kept.at(-1)).toEqual({ source: "visual", atS: at });
});

import "./missing-shipment-loss.test";
import "./missing-shipment-market.test";
import "./missing-shipment-cadence.test";

const lostWorld = () => advanceTo(bound(), binding.completedAtS + 10);
const clue = (
	channel: "report" | "relay" | "sweep",
	atS: number,
	source = channel,
) => ({ channel, source, atS, heardAtS: atS });
const heard = (world: ReturnType<typeof lostWorld>) =>
	world.galaxies[0].missingShipments[0]!.observations;

test("a clue is written once per channel and moves the clock to it", () => {
	const lost = lostWorld();
	const at = lost.gameTime + 5;
	const first = recordShipmentClue(
		lost,
		0,
		incidentIdOf(lost, 0),
		clue("report", at),
		at,
	);
	expect(first.gameTime).toBe(at);
	expect(heard(first)).toEqual([clue("report", at)]);
	const second = recordShipmentClue(
		first,
		0,
		incidentIdOf(first, 0),
		clue("relay", at),
		at,
	);
	expect(heard(second)).toEqual([clue("report", at), clue("relay", at)]);
	for (const channel of ["report", "relay"] as const)
		expect(
			recordShipmentClue(
				second,
				0,
				incidentIdOf(second, 0),
				clue(channel, at + 9),
				at + 9,
			),
		).toBe(second);
});

test("only a newer sweep replaces the sweep before it", () => {
	const lost = lostWorld();
	const at = lost.gameTime + 20;
	const swept = recordShipmentClue(
		lost,
		0,
		incidentIdOf(lost, 0),
		clue("sweep", at),
		at,
	);
	for (const atS of [at, at - 1])
		expect(
			recordShipmentClue(
				swept,
				0,
				incidentIdOf(swept, 0),
				clue("sweep", atS),
				at,
			),
		).toBe(swept);
	const both = recordShipmentClue(
		swept,
		0,
		incidentIdOf(swept, 0),
		clue("relay", at),
		at,
	);
	const again = recordShipmentClue(
		both,
		0,
		incidentIdOf(both, 0),
		clue("sweep", at + 1),
		at + 1,
	);
	expect(heard(again)).toEqual([clue("relay", at), clue("sweep", at + 1)]);
});

test("a clue list stays inside its limit, newest last", () => {
	const lost = lostWorld();
	const at = lost.gameTime;
	lost.galaxies[0].missingShipments[0]!.observations = Array.from(
		{ length: MISSING_SHIPMENT_OBSERVATION_LIMIT },
		(_, i) => ({ source: `old ${i}`, atS: at }),
	);
	const next = recordShipmentClue(
		lost,
		0,
		incidentIdOf(lost, 0),
		clue("sweep", at),
		at,
	);
	expect(heard(next)).toHaveLength(MISSING_SHIPMENT_OBSERVATION_LIMIT);
	expect(heard(next)[0].source).toBe("old 1");
	expect(heard(next).at(-1)).toEqual(clue("sweep", at));
});

test("no clue before the loss, without an incident, or after identification", () => {
	const scheduled = bound();
	const none = newWorld(47);
	const found = identifyMissingShipment(
		lostWorld(),
		0,
		incidentIdOf(lostWorld(), 0),
		lostWorld().gameTime,
		"scan",
	);
	for (const world of [scheduled, none, found])
		expect(
			recordShipmentClue(
				world,
				0,
				incidentIdOf(world, 0),
				clue("sweep", world.gameTime),
				1e6,
			),
		).toBe(world);
});

test("a loss on a visit that left from another berth saves and loads", () => {
	const record = galaxy.systems[1];
	const actors = buildHaulerPlans(galaxy, record.index, (i) =>
		generateContents(galaxy.systems[i]),
	).map((p) => p.actor);
	const reserved = reserveMissingShipment(newWorld(47), record, actors);
	const row = reserved.galaxies[0].missingShipments[0]!;
	expect(row.binding.homeBerthId).toBe("deck-deep");
	const lost = advanceTo(reserved, row.binding.lossAtS + 10);
	expect(lost.galaxies[0].missingShipments[0]!.phase).toBe("lost");
	const read = parseWorld(JSON.parse(JSON.stringify(serializeWorld(lost))));
	expect(read.galaxies[0].missingShipments[0]).toEqual(
		lost.galaxies[0].missingShipments[0],
	);
});

test("only a tonne already handed over is left out of the shortage", () => {
	const row = bound().galaxies[0].missingShipments[0]!.binding;
	const due = Math.max(row.arrivalAtS, row.lossAtS);
	const shortAfter = (state: "wreck" | "held" | "handed-over") => {
		const world = structuredClone(advanceTo(bound(), row.lossAtS));
		world.galaxies[0].missingShipments[0]!.items.cargo.state = state;
		return Object.values(advanceTo(world, due).galaxies[0].deficits)[0]?.goods[
			row.good
		];
	};
	const all = shortAfter("wreck")!;
	expect(all).toBeGreaterThan(1);
	expect(shortAfter("held")).toBe(all);
	expect(shortAfter("handed-over")).toBeCloseTo(
		(all * (row.tonnes - 1)) / row.tonnes,
		6,
	);
});

test("identifying, hearing and cancelling leave a second incident alone", () => {
	const other = structuredClone(
		incident(47, 4).reserved.galaxies[0].missingShipments[0]!,
	);
	const two = bound();
	two.galaxies[0].missingShipments.push(other);
	const late = Math.max(binding.lossAtS, other.binding.lossAtS) + 60;
	const lost = advanceTo(two, late);
	const [first, second] = lost.galaxies[0].missingShipments;
	const id = incidentIdOf(lost);
	const found = identifyMissingShipment(lost, 0, id, late, "visual");
	expect(found.galaxies[0].missingShipments[0]!.identifiedAtS).toBe(late);
	expect(found.galaxies[0].missingShipments[1]).toEqual(second);
	const heard = recordShipmentClue(
		lost,
		0,
		id,
		{ channel: "sweep", source: "own sensors", atS: late, heardAtS: late },
		late,
	);
	expect(heard.galaxies[0].missingShipments[0]).not.toEqual(first);
	expect(heard.galaxies[0].missingShipments[1]).toEqual(second);
	const cancelled = advanceTo(
		two,
		late,
		undefined,
		(b) => b.system !== binding.system,
	);
	expect(cancelled.galaxies[0].missingShipments).toEqual([second]);
});

test("a settled incident takes no clue or identification and frees the slot", () => {
	const record = galaxy.systems[2];
	const actors = buildHaulerPlans(galaxy, 2, (i) =>
		generateContents(galaxy.systems[i]),
	).map((p) => p.actor);
	const reserved = reserveMissingShipment(newWorld(47), record, actors);
	const at = reserved.galaxies[0].missingShipments[0]!.binding.lossAtS + 600;
	const lost = advanceTo(reserved, at);
	expect(lost.galaxies[0].missingShipments[0]!.timeline).toEqual({
		intervention: "none",
		outcome: "lost",
	});
	expect(reserveMissingShipment(lost, record, actors)).toBe(lost);
	const id = incidentIdOf(lost, 0);
	lost.galaxies[0].missingShipments[0]!.resolvedAtS = at;
	const clue = { channel: "sweep" as const, source: "s", atS: at };
	expect(
		recordShipmentClue(lost, 0, id, { ...clue, heardAtS: at }, at),
	).toEqual(lost);
	expect(identifyMissingShipment(lost, 0, id, at, "visual")).toEqual(lost);
	expect(
		reserveMissingShipment(lost, record, actors).galaxies[0].missingShipments,
	).toHaveLength(2);
});
