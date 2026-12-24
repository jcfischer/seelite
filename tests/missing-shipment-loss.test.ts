import { makeWorldAtSystem, jumpWorldTo, advanceWorldClock } from "../src/sim";
import { expect, test } from "bun:test";
import { generateGalaxy } from "../src/galaxy";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import { generateContents } from "../src/system";
import { trafficPresence } from "../src/traffic-engagement";
import { trafficDestruction } from "../src/traffic-engagement";
import { selectMissingShipment } from "../src/missing-shipment";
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
const reserved = reserveMissingShipment(newWorld(47), record, roster);
const start = () => structuredClone(reserved);
const roundTrip = (w: ReturnType<typeof newWorld>) =>
	parseWorld(JSON.parse(JSON.stringify(serializeWorld(w))));

test("entry reserves a future voyage from operational traffic with complete initial custody", () => {
	const empty = newWorld(47);
	const snapshot = structuredClone(empty);
	expect(reserveMissingShipment(empty, record, [])).toBe(empty);
	const selected = selectMissingShipment({
		galaxy: 0,
		record,
		roster: roster.map((actor) => ({ actor, instance: 0 })),
		searchStartAtS: 0,
	})!;
	const { lossPos: _pos, ...binding } = selected;
	expect(start().galaxies[0].missingShipments[0]).toEqual({
		binding,
		boundAtS: 0,
		phase: "scheduled",
		timeline: {},
		observations: [],
		items: {
			pod: { name: "Freighter survivor", sealed: true, state: "wreck" },
			cargo: { tonnes: 1, state: "wreck" },
			recorder: { partial: true, state: "wreck" },
		},
	});
	reserveMissingShipment(empty, record, roster);
	expect(empty).toEqual(snapshot);
	const actor = roster.find((a) => a.key === binding.key)!;
	const disabled = applyTransition(empty, 0, actor.key, {
		kind: "disable",
		occurredAt: 0,
		cause: { causeKind: "control", actorId: "other", playerRole: "none" },
	});
	expect(reserveMissingShipment(disabled, record, [actor])).toBe(disabled);
});

test("the loss uses the ordinary non-player destruction and replacement contract", () => {
	const world = start();
	const snapshot = structuredClone(world);
	const row = world.galaxies[0].missingShipments[0]!;
	const actor = roster.find((a) => a.key === row.binding.key)!;
	const without = newWorld(47);
	const expected = applyTransition(
		advanceTo(without, row.binding.lossAtS),
		0,
		actor.key,
		trafficDestruction(record.index, actor.homeStationId, row.binding.lossAtS, {
			causeKind: "pirate-weapons",
			actorId: "unidentified",
			playerRole: "none",
		}),
	);
	const actual = advanceTo(world, row.binding.lossAtS);
	expect(world).toEqual(snapshot);
	expect({
		...actual.galaxies[0],
		missingShipments: expected.galaxies[0].missingShipments,
	}).toEqual(expected.galaxies[0]);
	expect(advanceTo(actual, actual.gameTime)).toEqual(actual);
});

test("an unavailable actor or changed projected voyage cancels the reservation", () => {
	for (const change of [
		{ key: "2:station-trade/traffic-99" as const },
		{ to: "station-trade" },
	]) {
		const world = start();
		const incident = world.galaxies[0].missingShipments[0]!;
		Object.assign(incident.binding, change);
		const actual = advanceTo(world, incident.binding.lossAtS);
		expect(actual.galaxies[0].missingShipments[0]).toBeUndefined();
		expect(actual.galaxies[0].objective).toEqual({});
	}
});

test("clock settlement visits only boundaries inside the requested interval", () => {
	const world = start();
	const lossAtS = world.galaxies[0].missingShipments[0]!.binding.lossAtS;
	const times: number[] = [];
	const settle = (w: typeof world, at: number) => {
		times.push(at);
		return w;
	};
	advanceTo(world, 0, settle);
	expect(times.splice(0)).toEqual([0]);
	advanceTo(world, lossAtS - 1, settle);
	expect(times.splice(0)).toEqual([lossAtS - 1]);
	advanceTo(world, lossAtS, settle);
	expect(times.splice(0)).toEqual([lossAtS]);
	advanceTo(world, lossAtS + 1, settle);
	expect(times.splice(0)).toEqual([lossAtS, lossAtS + 1]);
	advanceTo(
		{ ...world, gameTime: lossAtS + 1 },
		lossAtS + 2,
		settle,
		() => false,
	);
	expect(times).toEqual([lossAtS + 2]);
});

test("local entry reserves once and clock destroys only the selected instance", () => {
	const world = start();
	const row = world.galaxies[0].missingShipments[0]!;
	expect(row.phase).toBe("scheduled");
	expect(reserveMissingShipment(world, record, roster)).toBe(world);
	const lost = advanceTo(roundTrip(world), row.binding.lossAtS);
	const incident = lost.galaxies[0].missingShipments[0]!;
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
	const row = world.galaxies[0].missingShipments[0]!;
	const end = row.binding.lossAtS + 2000;
	let short = world;
	for (let t = 1; t < end; t += 10) short = advanceTo(short, t);
	short = advanceTo(short, end);
	const large = advanceTo(world, end);
	expect(large).toEqual(short);
	expect(advanceTo(roundTrip(large), end)).toEqual(large);
	expect(large.galaxies[0].missingShipments[0]!.binding.instance).toBe(0);
	expect(
		effectiveCarrier(large.galaxies[0], row.binding.key, end, large)
			.instanceOrdinal,
	).toBe(1);
});

test("a refusing loss guard cancels and permits selection on later entry", () => {
	const world = start();
	const row = world.galaxies[0].missingShipments[0]!;
	const cancelled = advanceTo(
		world,
		row.binding.lossAtS,
		undefined,
		() => false,
	);
	expect(cancelled.galaxies[0].missingShipments[0]).toBeUndefined();
	expect(cancelled.galaxies[0].objective[row.binding.key]).toBeUndefined();
	expect(
		reserveMissingShipment(cancelled, record, roster).galaxies[0]
			.missingShipments[0]?.binding.lossAtS,
	).toBeGreaterThan(cancelled.gameTime);
});

test("a destroyed, diverted or replaced carrier cancels without another transition", () => {
	for (const kind of ["destroy", "disable", "replacement"] as const) {
		let world = start();
		const row = world.galaxies[0].missingShipments[0]!;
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
				galaxies: world.galaxies.map((env) => ({
					...env,
					missingShipments: [],
				})),
			},
			row.binding.lossAtS,
		);
		expect(advanceTo(world, row.binding.lossAtS)).toEqual(expected);
	}
});

test("jumping away across the game clock deadline and returning keeps one loss", () => {
	const flight = makeWorldAtSystem(47, record.index);
	let world = start();
	const row = world.galaxies[0].missingShipments[0]!;
	jumpWorldTo(flight, flight.galaxy.systems[0]);
	advanceWorldClock(flight, row.binding.lossAtS + 1);
	world = roundTrip(advanceTo(world, flight.gameTime));
	jumpWorldTo(flight, flight.galaxy.systems[record.index]);
	expect(reserveMissingShipment(world, record, roster)).toBe(world);
	expect(world.galaxies[0].missingShipments[0]!.loss).toBeDefined();
	world.galaxies[0].missingShipments[0]!.resolvedAtS = world.gameTime;
	for (const item of Object.values(
		world.galaxies[0].missingShipments[0]!.items,
	))
		item.state = "handed-over";
	world.galaxies[0].missingShipments[0]!.identifiedAtS = world.gameTime;
	world.galaxies[0].missingShipments[0]!.observations = [
		{ source: "scan", atS: world.gameTime },
	];
	expect(
		reserveMissingShipment(roundTrip(world), record, roster).galaxies[0]
			.missingShipments[0]!.resolvedAtS,
	).toBe(world.gameTime);
});
