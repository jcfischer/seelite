import { makeWorldAtSystem, jumpWorldTo, advanceWorldClock } from "../src/sim";
import { expect, test } from "bun:test";
import { generateGalaxy } from "../src/galaxy";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import { generateContents } from "../src/system";
import { trafficPresence } from "../src/traffic-engagement";
import {
	advanceTo,
	applyTransition,
	effectiveCarrier,
	newWorld,
	parseWorld,
	reserveMissingShipment,
	serializeWorld,
} from "../src/world-state";

const galaxy = generateGalaxy(47, 0);
const record = galaxy.systems[2];
const roster = buildHaulerPlans(galaxy, 2, (i) =>
	generateContents(galaxy.systems[i]),
).map((p) => p.actor);
const start = () => reserveMissingShipment(newWorld(47), record, roster);
const roundTrip = (w: ReturnType<typeof newWorld>) =>
	parseWorld(JSON.parse(JSON.stringify(serializeWorld(w))));

test("local entry reserves once and clock destroys only the selected instance", () => {
	const world = start();
	const row = world.galaxies[0].missingShipment!;
	expect(row.phase).toBe("scheduled");
	expect(reserveMissingShipment(world, record, roster)).toBe(world);
	const lost = advanceTo(roundTrip(world), row.binding.lossAtS);
	const incident = lost.galaxies[0].missingShipment!;
	expect(incident.phase).toBe("lost");
	expect(incident.loss?.damage).toBe("pirate");
	expect(incident.loss?.observation).toEqual({
		complete: false,
		attacker: "unidentified",
	});
	expect(
		trafficPresence(
			effectiveCarrier(lost.galaxies[0], row.binding.key, lost.gameTime, lost),
		),
	).toBe("absent");
	expect(lost.galaxies[0].knowledge[row.binding.key]).toBeUndefined();
	expect(roundTrip(lost)).toEqual(lost);
	const control = roster.find((a) => a.key !== row.binding.key)!;
	expect(
		effectiveCarrier(lost.galaxies[0], control.key, lost.gameTime, lost)
			.condition,
	).toBe("operational");
});

test("large catch-up equals short ticks, including replacement and saved resolution", () => {
	const world = start();
	const row = world.galaxies[0].missingShipment!;
	const end = row.binding.lossAtS + 2000;
	let short = world;
	for (let t = 1; t < end; t += 10) short = advanceTo(short, t);
	short = advanceTo(short, end);
	const large = advanceTo(world, end);
	expect(large).toEqual(short);
	expect(advanceTo(roundTrip(large), end)).toEqual(large);
	expect(large.galaxies[0].missingShipment!.binding.instance).toBe(0);
	expect(
		effectiveCarrier(large.galaxies[0], row.binding.key, end, large)
			.instanceOrdinal,
	).toBe(1);
});

test("visible or engaged voyages cancel and can be selected on later entry", () => {
	const world = start();
	const row = world.galaxies[0].missingShipment!;
	const cancelled = advanceTo(
		world,
		row.binding.lossAtS,
		undefined,
		() => false,
	);
	expect(cancelled.galaxies[0].missingShipment).toBeUndefined();
	expect(cancelled.galaxies[0].objective[row.binding.key]).toBeUndefined();
	expect(
		reserveMissingShipment(cancelled, record, roster).galaxies[0]
			.missingShipment?.binding.lossAtS,
	).toBeGreaterThan(cancelled.gameTime);
});

test("a destroyed, diverted or replaced carrier cancels without another transition", () => {
	for (const kind of ["destroy", "disable", "replacement"] as const) {
		let world = start();
		const row = world.galaxies[0].missingShipment!;
		const cause = {
			causeKind: "control",
			actorId: "other",
			playerRole: "none" as const,
		};
		world = applyTransition(world, 0, row.binding.key, {
			kind: kind === "disable" ? "disable" : "destroy",
			occurredAt: 1,
			cause,
		});
		if (kind === "replacement")
			world = applyTransition(world, 0, row.binding.key, {
				kind: "replacement-start",
				occurredAt: 2,
				completesAt: 3,
				consequenceArea: "control",
				cause,
			});
		const expected = advanceTo(
			{
				...world,
				galaxies: world.galaxies.map((env) => {
					const { missingShipment: _row, ...rest } = env;
					return rest;
				}),
			},
			row.binding.lossAtS,
		);
		expect(advanceTo(world, row.binding.lossAtS)).toEqual(expected);
	}
});

test("jumping away across the game clock deadline and returning keeps one loss", () => {
	const flight = makeWorldAtSystem(47, record.index);
	let world = start();
	const row = world.galaxies[0].missingShipment!;
	jumpWorldTo(flight, flight.galaxy.systems[0]);
	advanceWorldClock(flight, row.binding.lossAtS + 1);
	world = roundTrip(advanceTo(world, flight.gameTime));
	jumpWorldTo(flight, flight.galaxy.systems[record.index]);
	expect(reserveMissingShipment(world, record, roster)).toBe(world);
	expect(world.galaxies[0].missingShipment!.loss).toBeDefined();
	world.galaxies[0].missingShipment!.resolvedAtS = world.gameTime;
	for (const item of Object.values(world.galaxies[0].missingShipment!.items))
		item.state = "handed-over";
	world.galaxies[0].missingShipment!.identifiedAtS = world.gameTime;
	world.galaxies[0].missingShipment!.observations = [
		{ source: "scan", atS: world.gameTime },
	];
	expect(
		reserveMissingShipment(roundTrip(world), record, roster).galaxies[0]
			.missingShipment!.resolvedAtS,
	).toBe(world.gameTime);
});
