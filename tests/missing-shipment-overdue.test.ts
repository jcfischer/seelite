import { flyFreighter } from "../src/freighter-voyages";
import { fnv1a } from "../src/rng";
import { holdingsAfterDeath } from "../src/holdings";
import { newCommanderRecord } from "../src/save-envelope";
import { gameMethods } from "./lib/game-methods";
import { DERELICT_SALVAGER_S } from "../src/derelict-slots";
import { carrierKey } from "../src/carrier-key";
import { decayDeficit } from "../src/market";
import { expect, test } from "bun:test";
import { generateGalaxy } from "../src/galaxy";
import { parseMissingShipment } from "../src/missing-shipment-state";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import {
	selectMissingShipment,
	MISSING_SHIPMENT_ROUND_TRIPS,
	missingShipmentCargo,
	routeLossPoint,
} from "../src/missing-shipment";
import { generateContents } from "../src/system";
import { INCIDENT_ATTACK_S, latestLossAtS } from "../src/incident-attack";
import { raiderSlots } from "../src/raider-slots";
import { raiderDestruction } from "../src/raider-wreck";
import {
	advanceTo,
	recordShipmentDeparture,
	departShipmentSystem,
	applyTransition,
	armMissingShipment,
	newWorld,
	parseWorld,
	serializeWorld,
	shipmentSearch,
	reserveMissingShipment,
	visit,
	effectiveCarrier,
} from "../src/world-state";

const record = generateGalaxy(47, 0).systems[2];
const actors = buildHaulerPlans(generateGalaxy(47, 0), 2, (i) =>
	generateContents(generateGalaxy(47, 0).systems[i]),
).map((p) => p.actor);
const future = selectMissingShipment({
	galaxy: 0,
	record,
	roster: actors.map((actor) => ({ actor, instance: 0 })),
	searchStartAtS: 0,
})!;
const now = future.arrivalAtS + 60;
function due() {
	const w = advanceTo(newWorld(47), now);
	w.galaxies[0].shipmentCadence = { heard: 1, jumpsLeft: 0 };
	return w;
}
const overdue = selectMissingShipment(shipmentSearch(due(), record, actors)!)!;
const actor = actors.find((a) => a.key === overdue.key)!;
const query = (searchStartAtS = 0, bindingAtS = now) => ({
	galaxy: 0,
	record,
	roster: [{ actor, instance: overdue.instance }],
	searchStartAtS,
	bindingAtS,
});

function corruptHistory(change: (env: Record<string, unknown>) => void) {
	const raw = serializeWorld(due()) as {
		galaxies: Record<string, unknown>[];
		integrity: number;
	};
	change(raw.galaxies[0] as Record<string, unknown>);
	const body: Record<string, unknown> = { ...raw };
	delete body.integrity;
	return { ...body, integrity: fnv1a(JSON.stringify(body)) };
}

test("arrival selects an overdue voyage, settles the real loss and shortage, and replays its save", () => {
	const w = due();
	const search = shipmentSearch(w, record, actors)!;
	const selected = overdue;
	expect(search.searchStartAtS).toBe(0);
	expect(selected.lossAtS).toBeLessThan(now);
	expect(selected.arrivalAtS).toBeLessThan(now);
	const armed = armMissingShipment(w, search, selected);
	const row = armed.galaxies[0].missingShipments[0];
	expect(row.phase).toBe("attacked");
	expect(row.boundAtS).toBe(now);
	expect(row.binding.searchStartAtS).toBe(search.searchStartAtS);
	expect(row.marketAppliedAtS).toBe(selected.arrivalAtS);
	const loaded = parseWorld(JSON.parse(JSON.stringify(serializeWorld(armed))));
	expect(advanceTo(loaded, now)).toEqual(armed);
});

test("a pilot who arrives during an overdue attack finds it still running", () => {
	const w = due();
	const armed = armMissingShipment(
		w,
		shipmentSearch(w, record, actors)!,
		overdue,
	);
	const endsAtS = latestLossAtS({ binding: overdue, attack: {} });
	expect(now).toBeLessThan(endsAtS);
	const row = armed.galaxies[0].missingShipments[0];
	expect(row).toMatchObject({
		phase: "attacked",
		clock: { sinceS: overdue.lossAtS, leftS: INCIDENT_ATTACK_S },
	});
	expect(armed.gameTime).toBe(now);
	expect(armed.galaxies[0].episodes[overdue.key].initiating.occurredAt).toBe(
		overdue.lossAtS,
	);
	expect(
		advanceTo(armed, endsAtS - 1).galaxies[0].missingShipments[0].phase,
	).toBe("attacked");
	expect(
		advanceTo(armed, endsAtS).galaxies[0].missingShipments[0],
	).toMatchObject({
		phase: "lost",
		attack: { endedAtS: endsAtS },
	});
});

test("a pilot who arrives after an overdue attack finds what it left", () => {
	const endsAtS = latestLossAtS({ binding: overdue, attack: {} });
	const w = advanceTo(newWorld(47), endsAtS + 100);
	w.galaxies[0].shipmentCadence = { heard: 1, jumpsLeft: 0 };
	const armed = armMissingShipment(
		w,
		shipmentSearch(w, record, actors)!,
		overdue,
	);
	const env = armed.galaxies[0];
	const [row] = env.missingShipments;
	expect(armed.gameTime).toBe(endsAtS + 100);
	expect(row).toMatchObject({ phase: "lost", attack: { endedAtS: endsAtS } });
	expect(row.clock).toBeUndefined();
	expect(row.marketAppliedAtS).toBe(overdue.arrivalAtS);
	expect(env.objective[overdue.key].condition).toBe("destroyed");
	expect(env.episodes[overdue.key].latest.occurredAt).toBe(endsAtS);
	expect(env.capabilityTime).toEqual(w.galaxies[0].capabilityTime);
	const loaded = parseWorld(JSON.parse(JSON.stringify(serializeWorld(armed))));
	expect(advanceTo(loaded, armed.gameTime)).toEqual(armed);
});

test("no overdue attack is invented where every raider is gone", () => {
	const w = raiderSlots(record.index, record.government).reduce(
		(world, { key }) =>
			applyTransition(world, 0, key, raiderDestruction(record.index, now)),
		due(),
	);
	const armed = armMissingShipment(
		w,
		shipmentSearch(w, record, actors)!,
		overdue,
	);
	expect(armed.galaxies[0].missingShipments).toEqual([]);
	expect(armed.galaxies[0].objective[overdue.key]).toBeUndefined();
});

test("strict replay refuses a search outside the eight-hour binding window", () => {
	const w = due();
	const search = shipmentSearch(w, record, actors)!;
	const armed = armMissingShipment(w, search, overdue);
	const row = armed.galaxies[0].missingShipments[0];
	for (const start of [
		-1,
		row.boundAtS + 1,
		row.boundAtS - DERELICT_SALVAGER_S - 1,
		NaN,
	]) {
		const bad = structuredClone(row);
		bad.binding.searchStartAtS = start;
		expect(() => parseMissingShipment(bad, 47, 0, now)).toThrow("search start");
	}
});

test("departure history checks canonical system keys and finite clock bounds", () => {
	for (const history of [
		null,
		[],
		1,
		false,
		"x",
		{ "-1": 0 },
		{ "256": 0 },
		{ "00": 0 },
		{ "01": 0 },
		{ "1x": 0 },
		{ x1: 0 },
		{ "1.5": 0 },
		{ "": 0 },
		{ "2": -1 },
		{ "2": now + 1 },
		{ "2": NaN },
		{ "2": Infinity },
		{ "2": "0" },
		{ "2": null },
	]) {
		const raw = corruptHistory((env) => {
			env.shipmentDepartures = history;
		});
		expect(() => parseWorld(raw)).toThrow("shipment departure");
	}
	for (const since of [null, [], {}, "0", false, NaN, Infinity, -1, now + 1]) {
		const raw = corruptHistory((env) => {
			env.shipmentDeparturesSinceS = since;
		});
		expect(() => parseWorld(raw)).toThrow("shipment departures start");
	}
	const w = due();
	w.galaxies[0].shipmentDepartures = { 0: 0, 255: now };
	w.galaxies[0].shipmentDeparturesSinceS = 0;
	expect(parseWorld(serializeWorld(w))).toEqual(w);
	const untouched = serializeWorld(newWorld(47)) as {
		galaxies: Record<string, unknown>[];
	};
	for (const env of untouched.galaxies) {
		expect(Object.hasOwn(env, "shipmentDepartures")).toBe(false);
		expect(Object.hasOwn(env, "shipmentDeparturesSinceS")).toBe(false);
	}
});

test("departure retention keeps its exact look-back boundary and leaves other galaxies unchanged", () => {
	const start = recordShipmentDeparture(visit(newWorld(47), 0, 2), 0, 2);
	const edge = recordShipmentDeparture(
		visit(advanceTo(start, DERELICT_SALVAGER_S), 0, 3),
		0,
		3,
	);
	expect(edge.galaxies[0].shipmentDepartures).toEqual({
		2: 0,
		3: DERELICT_SALVAGER_S,
	});
	expect(edge.galaxies.slice(1)).toEqual(start.galaxies.slice(1));
	const after = recordShipmentDeparture(
		advanceTo(edge, DERELICT_SALVAGER_S + 1),
		0,
		4,
	);
	expect(after.galaxies[0].shipmentDepartures).toEqual({
		3: DERELICT_SALVAGER_S,
		4: DERELICT_SALVAGER_S + 1,
	});
});

test("multiple system departure times serialize in numeric order", () => {
	let w = due();
	for (const system of [168, 3, 24]) w = recordShipmentDeparture(w, 0, system);
	const parsed = parseWorld(serializeWorld(w));
	expect(parsed.galaxies[0].shipmentDepartures).toEqual({
		3: now,
		24: now,
		168: now,
	});
});

test("legacy visited systems wait eight hours and departure memory stays bounded and saved", () => {
	const w = due();
	w.galaxies[0].visited.push(record.index);
	const loaded = parseWorld(serializeWorld(w));
	expect(shipmentSearch(loaded, record, actors)!.searchStartAtS).toBe(now);
	const midway = advanceTo(loaded, now + DERELICT_SALVAGER_S / 2);
	expect(shipmentSearch(midway, record, actors)!.bindingAtS).toBeUndefined();
	const reloadedMidway = parseWorld(serializeWorld(midway));
	expect(
		shipmentSearch(reloadedMidway, record, actors)!.bindingAtS,
	).toBeUndefined();
	const boundary = advanceTo(loaded, now + DERELICT_SALVAGER_S);
	expect(shipmentSearch(boundary, record, actors)!.bindingAtS).toBe(
		boundary.gameTime,
	);
	const later = advanceTo(loaded, now + DERELICT_SALVAGER_S + 1);
	expect(shipmentSearch(later, record, actors)!.searchStartAtS).toBeCloseTo(
		now + 1,
		8,
	);
	const departed = recordShipmentDeparture(later, 0, record.index);
	expect(departed.galaxies[0].shipmentDepartures).toEqual({
		[record.index]: later.gameTime,
	});
	expect(
		parseWorld(serializeWorld(departed)).galaxies[0].shipmentDepartures,
	).toEqual(departed.galaxies[0].shipmentDepartures);
	const expired = recordShipmentDeparture(
		advanceTo(departed, later.gameTime + DERELICT_SALVAGER_S + 1),
		0,
		3,
	);
	expect(expired.galaxies[0].shipmentDepartures).toEqual({
		3: expired.gameTime,
	});
});

test("a first arrival with tracked history can find an overdue loss after visit is recorded", () => {
	const w = visit(due(), 0, record.index);
	expect(w.galaxies[0].shipmentDepartures).toEqual({});
	expect(parseWorld(serializeWorld(w))).toEqual(w);
	const search = shipmentSearch(w, record, [actor])!;
	expect(search.bindingAtS).toBe(now);
	expect(selectMissingShipment(search)!.lossAtS).toBe(overdue.lossAtS);
});

test("arming rechecks the incident clock, a closed cadence, and operational departure", () => {
	const w = due();
	const search = shipmentSearch(w, record, [actor])!;
	expect(armMissingShipment(w, search, null)).toBe(w);
	const cooling = structuredClone(w);
	cooling.galaxies[0].shipmentCadence!.jumpsLeft = 1;
	expect(armMissingShipment(cooling, search, overdue)).toBe(cooling);
	const departed = recordShipmentDeparture(w, 0, record.index);
	expect(armMissingShipment(departed, search, overdue)).toBe(departed);
	const onLoss = structuredClone(w);
	onLoss.galaxies[0].shipmentDepartures = { [record.index]: overdue.lossAtS };
	expect(armMissingShipment(onLoss, search, overdue)).toBe(onLoss);
	expect(armMissingShipment(w, query(0, overdue.lossAtS + 1), overdue)).toBe(w);
	const firstSearch = shipmentSearch(newWorld(47), record, [actor])!;
	const atLoss = advanceTo(newWorld(47), future.lossAtS);
	expect(armMissingShipment(atLoss, firstSearch, future)).toBe(atLoss);
	expect(
		armMissingShipment(advanceTo(newWorld(47), now), firstSearch, future)
			.galaxies[0].missingShipments,
	).toHaveLength(0);
	const repaired = repairedAt(overdue.scheduledDepartureAtS + 1);
	expect(effectiveCarrier(repaired.galaxies[0], actor.key, now).condition).toBe(
		"operational",
	);
	expect(
		repaired.galaxies[0].episodes[actor.key].latest.occurredAt,
	).toBeLessThan(overdue.lossAtS);
	expect(armMissingShipment(repaired, search, overdue)).toBe(repaired);
});

test("late selection refuses a carrier with a new event or a later sighting", () => {
	const w = due();
	const search = shipmentSearch(w, record, actors)!;
	const selected = overdue;
	const seen = structuredClone(w);
	seen.galaxies[0].knowledge[selected.key] = {
		observedCondition: "operational",
		observedAt: now,
		observedInstanceOrdinal: selected.instance,
		source: "own sensors",
	};
	expect(armMissingShipment(seen, search, selected)).toBe(seen);
	const disabled = applyTransition(w, 0, selected.key, {
		kind: "disable",
		occurredAt: now,
		cause: { causeKind: "control", actorId: "other", playerRole: "none" },
	});
	const restored = applyTransition(disabled, 0, selected.key, {
		kind: "restore",
		occurredAt: now,
		cause: { causeKind: "control", actorId: "other", playerRole: "none" },
	});
	expect(armMissingShipment(restored, search, selected)).toBe(restored);
	expect(
		selectMissingShipment(shipmentSearch(restored, record, [actor])!)!.lossAtS,
	).toBeGreaterThan(now);
});

test("a recorded sighting excludes a past loss in the query as well as at arming", () => {
	const w = due();
	w.galaxies[0].knowledge[overdue.key] = {
		observedAt: now,
		observedCondition: "operational",
		observedInstanceOrdinal: overdue.instance,
		source: "own sensors",
	};
	expect(
		selectMissingShipment(shipmentSearch(w, record, [actor])!)!.lossAtS,
	).toBeGreaterThan(now);
	w.galaxies[0].knowledge[overdue.key].observedAt = overdue.lossAtS - 1;
	expect(
		selectMissingShipment(shipmentSearch(w, record, [actor])!)!.lossAtS,
	).toBe(overdue.lossAtS);
});

test("a known departure before the loss permits a revisit; legacy quarantine covers only unknown visits", () => {
	const w = visit(due(), 0, record.index);
	w.galaxies[0].shipmentDepartures = { [record.index]: overdue.lossAtS - 1 };
	expect(
		selectMissingShipment(shipmentSearch(w, record, [actor])!)!.lossAtS,
	).toBe(overdue.lossAtS);
	const old = due();
	old.galaxies[0].visited = [1];
	const loaded = parseWorld(serializeWorld(old));
	const arrived = visit(advanceTo(loaded, now + 1), 0, record.index);
	expect(
		selectMissingShipment(shipmentSearch(arrived, record, [actor])!)!.lossAtS,
	).toBe(overdue.lossAtS);
});

test("latest loss wins between two overdue carriers regardless of roster order", () => {
	const w = advanceTo(newWorld(47), actor.schedule.cycleS * 4);
	w.galaxies[0].shipmentCadence = { heard: 1, jumpsLeft: 0 };
	const search = shipmentSearch(w, record, actors)!;
	const candidates = search.roster
		.map((entry) => selectMissingShipment({ ...search, roster: [entry] }))
		.filter((binding) => binding && binding.lossAtS < w.gameTime);
	expect(
		new Set(candidates.map((binding) => binding!.lossAtS)).size,
	).toBeGreaterThan(1);
	const latest = Math.max(...candidates.map((binding) => binding!.lossAtS));
	expect(selectMissingShipment(search)!.lossAtS).toBe(latest);
	expect(
		selectMissingShipment({ ...search, roster: [...search.roster].reverse() })!
			.lossAtS,
	).toBe(latest);
});

test("a full look-back finds the latest real voyage beyond the first eight round trips", () => {
	const at = 1e9;
	const w = advanceTo(newWorld(47), at);
	w.galaxies[0].shipmentCadence = { heard: 1, jumpsLeft: 0 };
	const search = shipmentSearch(w, record, [actor])!;
	expect(search.searchStartAtS).toBe(at - DERELICT_SALVAGER_S);
	const selected = selectMissingShipment(search)!;
	const firstBatch = flyFreighter(record, actor, MISSING_SHIPMENT_ROUND_TRIPS, {
		searchStartAtS: search.searchStartAtS,
	});
	expect(selected.voyage).toBeGreaterThan(
		Math.max(...firstBatch.legs.map((leg) => leg.voyage)),
	);
	expect(at - selected.lossAtS).toBeLessThan(actor.schedule.cycleS);
	expect(selected.arrivalAtS).toBeLessThanOrEqual(at);
	const armed = armMissingShipment(w, search, selected);
	expect(armed.galaxies[0].missingShipments[0].phase).toBe("lost");
	expect(parseWorld(serializeWorld(armed))).toEqual(armed);
});

test("the optional stored search start is numeric, including on a future binding", () => {
	const w = reserveMissingShipment(newWorld(47), record, [actor]);
	const row = w.galaxies[0].missingShipments[0];
	for (const start of [null, "0", false]) {
		const bad = { ...row, binding: { ...row.binding, searchStartAtS: start } };
		expect(() => parseMissingShipment(bad, 47, 0, w.gameTime)).toThrow(
			"search start",
		);
	}
});

test("only an en-route loss after the search start is inside the window", () => {
	expect(
		selectMissingShipment(query(overdue.lossAtS))!.lossAtS,
	).toBeGreaterThan(now);
	const near = query(overdue.lossAtS - 1);
	const selected = selectMissingShipment(near)!;
	expect(selected.lossAtS).toBe(overdue.lossAtS);
	expect(selected.enRoute).toBe(true);
	const w = armMissingShipment(due(), near, selected);
	expect(parseWorld(serializeWorld(w))).toEqual(w);
	const row = w.galaxies[0].missingShipments[0];
	const onTheLoss = structuredClone(row);
	onTheLoss.binding.searchStartAtS = overdue.lossAtS;
	expect(() => parseMissingShipment(onTheLoss, 47, 0, now)).toThrow();
	const onApproach = structuredClone(row);
	delete onApproach.binding.enRoute;
	expect(() => parseMissingShipment(onApproach, 47, 0, now)).toThrow();
});

test("arrival and recovery boundaries are inclusive and unarrived shipments stay future", () => {
	const armed = armMissingShipment(due(), query(), overdue);
	const beforeDue = structuredClone(armed.galaxies[0].missingShipments[0]);
	beforeDue.boundAtS = overdue.lossAtS + 1;
	expect(() => parseMissingShipment(beforeDue, 47, 0, now)).toThrow();
	expect(selectMissingShipment(query(0, overdue.arrivalAtS))!.lossAtS).toBe(
		overdue.lossAtS,
	);
	const beforeArrival = overdue.lossAtS + 1;
	const atArrival = armMissingShipment(
		due(),
		query(0, overdue.arrivalAtS),
		overdue,
	);
	expect(atArrival.galaxies[0].missingShipments[0].phase).toBe("lost");
	expect(parseWorld(serializeWorld(atArrival))).toEqual(atArrival);
	const waiting = advanceTo(newWorld(47), beforeArrival);
	waiting.galaxies[0].shipmentCadence = { heard: 1, jumpsLeft: 0 };
	const fallback = reserveMissingShipment(waiting, record, [actor]);
	const { binding } = fallback.galaxies[0].missingShipments[0];
	const fallbackLoss = binding.lossAtS;
	expect(fallbackLoss).toBeGreaterThan(beforeArrival);
	expect(Object.hasOwn(binding, "searchStartAtS")).toBe(false);
	expect(parseWorld(serializeWorld(fallback))).toEqual(fallback);
	const owed = departShipmentSystem(advanceTo(fallback, fallbackLoss), 0, 3);
	expect(owed.galaxies[0].freedShortages).toHaveLength(1);
	expect(parseWorld(serializeWorld(owed))).toEqual(owed);
	expect(
		selectMissingShipment(query(0, beforeArrival))!.lossAtS,
	).toBeGreaterThan(beforeArrival);
	expect(selectMissingShipment(query(now, now))!.lossAtS).toBeGreaterThan(now);
	expect(selectMissingShipment(query(now, now - 1))).toBeNull();
	const base = query();
	expect(
		selectMissingShipment({
			...base,
			roster: [
				{
					actor,
					instance: overdue.instance,
					departureNotBeforeAtS: overdue.scheduledDepartureAtS,
				},
			],
		})!.lossAtS,
	).toBe(overdue.lossAtS);
	expect(
		selectMissingShipment({
			...base,
			roster: [
				{
					actor,
					instance: overdue.instance,
					departureNotBeforeAtS: overdue.scheduledDepartureAtS + 1,
				},
			],
		})!.lossAtS,
	).toBeGreaterThan(now);
});

test("an older future binding still replays a bounded query at a late game clock", () => {
	const w = reserveMissingShipment(advanceTo(newWorld(47), 1e9), record, [
		actor,
	]);
	const row = w.galaxies[0].missingShipments[0];
	expect(row.phase).toBe("scheduled");
	const wrongSearch = structuredClone(row);
	wrongSearch.binding.searchStartAtS = row.boundAtS - 1;
	expect(() => parseMissingShipment(wrongSearch, 47, 0, w.gameTime)).toThrow();
	delete row.binding.searchStartAtS;
	expect(parseWorld(serializeWorld(w))).toEqual(w);
});

test("first incident and a pilot present since before the loss stay future", () => {
	const w = advanceTo(newWorld(47), now);
	expect(shipmentSearch(w, record, actors)!.bindingAtS).toBeUndefined();
	expect(
		selectMissingShipment(shipmentSearch(w, record, actors)!)!.lossAtS,
	).toBeGreaterThan(now);
	const d = due();
	d.galaxies[0].visited.push(record.index);
	expect(
		selectMissingShipment(shipmentSearch(d, record, actors)!)!.lossAtS,
	).toBeGreaterThan(now);
});

test("selector takes the latest eligible loss and respects departure and live sightings", () => {
	const w = due();
	const search = shipmentSearch(w, record, actors)!;
	const each = search.roster
		.map((r) => selectMissingShipment({ ...search, roster: [r] }))
		.filter((r) => r && r.lossAtS < now);
	const selected = overdue;
	expect(selected.lossAtS).toBe(Math.max(...each.map((r) => r!.lossAtS)));
	const only = actors.find((a) => a.key === selected.key)!;
	for (const blocked of [selected.lossAtS, now]) {
		const seen = selectMissingShipment({
			...search,
			roster: [
				{ actor: only, instance: selected.instance, notBeforeAtS: blocked },
			],
		})!;
		expect(seen.lossAtS).toBeGreaterThan(now);
	}
	w.galaxies[0].shipmentDepartures = { [record.index]: selected.lossAtS };
	const afterDeparture = selectMissingShipment(
		shipmentSearch(w, record, [only])!,
	)!;
	expect(afterDeparture.lossAtS).toBeGreaterThan(selected.lossAtS);
});

test("overdue settlement stays single across fine and coarse clocks and revisit", () => {
	const w = due();
	const search = shipmentSearch(w, record, actors)!;
	const armed = armMissingShipment(w, search, overdue);
	const end = now + 1000;
	let fine = armed;
	for (let at = now + 1; at < end; at += 10) fine = advanceTo(fine, at);
	expect(advanceTo(fine, end)).toEqual(advanceTo(armed, end));
	expect(reserveMissingShipment(armed, record, actors)).toBe(armed);
	const env = armed.galaxies[0];
	const row = env.missingShipments[0];
	expect(env.episodes[row.binding.key].initiating.occurredAt).toBe(
		row.binding.lossAtS,
	);
});

test("a past shortage decays from its scheduled arrival before joining a newer market row", () => {
	const w = due();
	const search = shipmentSearch(w, record, actors)!;
	const selected = overdue;
	const key = carrierKey(record.index, selected.to);
	w.galaxies[0].deficits[key] = { goods: {}, updatedAt: now / 60 };
	const armed = armMissingShipment(w, search, selected);
	expect(armed.galaxies[0].deficits[key].goods[selected.good]).toBeCloseTo(
		decayDeficit(selected.tonnes, (now - selected.arrivalAtS) / 60),
		10,
	);
});

test("the selector refuses invalid and overlong look-back windows", () => {
	const search = shipmentSearch(due(), record, actors)!;
	for (const bindingAtS of [
		Infinity,
		NaN,
		-1,
		search.searchStartAtS + DERELICT_SALVAGER_S + 1,
	]) {
		expect(selectMissingShipment({ ...search, bindingAtS })).toBeNull();
	}
});

test("resuming a flown visit searches forward; a sighting during selection excludes that past candidate", async () => {
	function fixture(resume: boolean) {
		const inputs: Parameters<typeof selectMissingShipment>[0][] = [];
		const answers: ((
			value: ReturnType<typeof selectMissingShipment>,
		) => void)[] = [];
		const subject = Object.assign(
			Object.create(
				gameMethods(["arriveShipmentSystem"], {
					departShipmentSystem,
					shipmentSearch,
					armMissingShipment,
					missingShipmentThread: (
						input: Parameters<typeof selectMissingShipment>[0],
					) => {
						inputs.push(input);
						return {
							found: new Promise((resolve) => answers.push(resolve)),
							close() {},
						};
					},
				}),
			),
			{
				world: { system: { record }, gameTime: now },
				commerceWorld: due(),
				trafficActors: actors,
				shipmentSelection: null,
				shipmentSeenAlive: new Set(),
				trafficContacts: new Map(),
				trafficEngagements: new Map(),
				shipmentArrivalAllowsPast: !resume,
				worldAtClock() {
					return this.commerceWorld;
				},
				adoptWorld(world: ReturnType<typeof due>) {
					this.commerceWorld = world;
				},
			},
		);
		subject.arriveShipmentSystem();
		return { subject, inputs, answers };
	}
	const resumed = fixture(true);
	expect(resumed.inputs[0]!.searchStartAtS).toBe(now);
	expect(resumed.inputs[0]!.bindingAtS).toBeUndefined();
	const arrival = fixture(false);
	const selected = overdue;
	arrival.subject.shipmentSeenAlive.add(selected.key);
	arrival.answers[0](selected);
	await Promise.resolve();
	expect(arrival.inputs).toHaveLength(2);
	expect(arrival.inputs[1]!.bindingAtS).toBe(now);
	expect(
		arrival.inputs[1]!.roster.find((r) => r.actor.key === selected.key)!
			.notBeforeAtS,
	).toBe(now);
	expect(
		arrival.subject.commerceWorld.galaxies[0].missingShipments,
	).toHaveLength(0);
});

test("death records leaving the flown system before restoring an earlier dock", () => {
	const w = due();
	w.galaxies[0].shipmentDepartures = { [record.index]: 0 };
	const checkpoint = newCommanderRecord("courier", { systemIndex: 0 });
	checkpoint.dockedAt = carrierKey(0, "station-trade");
	const dying = newCommanderRecord("courier", { systemIndex: record.index });
	dying.flight.pos = [1e8, 2e8, 3e8];
	for (const cause of ["destroyed", "eject"] as const) {
		const restored = holdingsAfterDeath(
			checkpoint,
			{ world: w, commander: dying },
			cause,
		);
		expect(restored.commander.systemIndex).toBe(0);
		expect(restored.world.galaxies[0].shipmentDepartures?.[record.index]).toBe(
			now,
		);
		const loaded = parseWorld(serializeWorld(restored.world));
		const search = shipmentSearch(loaded, record, actors)!;
		expect(search.searchStartAtS).toBe(now);
		expect(selectMissingShipment(search)!.lossAtS).toBeGreaterThan(now);
	}
	expect(w.galaxies[0].shipmentDepartures[record.index]).toBe(0);
});

const bystander = {
	causeKind: "control",
	actorId: "other",
	playerRole: "none",
} as const;

function repairedAt(completesAt: number) {
	let w = applyTransition(newWorld(47), 0, actor.key, {
		kind: "disable",
		occurredAt: 1,
		cause: bystander,
	});
	w = applyTransition(w, 0, actor.key, {
		kind: "repair-start",
		occurredAt: 2,
		completesAt,
		consequenceArea: "yard",
		cause: bystander,
	});
	w = advanceTo(w, now);
	w.galaxies[0].shipmentCadence = { heard: 1, jumpsLeft: 0 };
	return w;
}

test("arming reads the chosen carrier's own return to service, inclusive of its departure", () => {
	const search = shipmentSearch(due(), record, actors)!;
	const other = search.roster.find((r) => r.actor.key !== actor.key)!;
	const chosenLast = {
		...search,
		roster: [other, search.roster.find((r) => r.actor.key === actor.key)!],
	};
	const late = repairedAt(overdue.scheduledDepartureAtS + 1);
	expect(armMissingShipment(late, chosenLast, overdue)).toBe(late);
	const onTime = repairedAt(overdue.scheduledDepartureAtS);
	expect(
		armMissingShipment(onTime, chosenLast, overdue).galaxies[0]
			.missingShipments,
	).toHaveLength(1);
});

test("an event or a sighting at the loss time itself excludes the past loss", () => {
	const search = shipmentSearch(due(), record, actors)!;
	let w = advanceTo(newWorld(47), overdue.lossAtS);
	for (const kind of ["disable", "restore"] as const)
		w = applyTransition(w, 0, actor.key, {
			kind,
			occurredAt: overdue.lossAtS,
			cause: bystander,
		});
	w = advanceTo(w, now);
	w.galaxies[0].shipmentCadence = { heard: 1, jumpsLeft: 0 };
	expect(armMissingShipment(w, search, overdue)).toBe(w);
	const seen = due();
	seen.galaxies[0].knowledge[actor.key] = {
		observedCondition: "operational",
		observedAt: overdue.lossAtS,
		observedInstanceOrdinal: overdue.instance,
		source: "own sensors",
	};
	expect(armMissingShipment(seen, search, overdue)).toBe(seen);
});

test("a loss on the arrival tick settles as lost at once", () => {
	const w = advanceTo(newWorld(47), overdue.lossAtS);
	w.galaxies[0].shipmentCadence = { heard: 1, jumpsLeft: 0 };
	const onTick = {
		...overdue,
		arrivalAtS: overdue.lossAtS,
	};
	const armed = armMissingShipment(w, query(0, overdue.lossAtS), onTick);
	expect(armed.galaxies[0].missingShipments[0].phase).toBe("lost");
});

test("arming a future loss leaves the other galaxies untouched", () => {
	const w = newWorld(47);
	const search = shipmentSearch(w, record, [actor])!;
	const armed = armMissingShipment(w, search, future);
	expect(armed.galaxies[0].missingShipments[0].phase).toBe("scheduled");
	expect(armed.galaxies[1]).toBe(w.galaxies[1]);
});

test("a past loss keeps the carrier's earlier history and every other carrier's", () => {
	const other = actors.find((a) => a.key !== actor.key)!;
	let w = newWorld(47);
	for (const key of [actor.key, other.key])
		for (const kind of ["disable", "restore"] as const)
			w = applyTransition(w, 0, key, { kind, occurredAt: 1, cause: bystander });
	w = advanceTo(w, now);
	w.galaxies[0].shipmentCadence = { heard: 1, jumpsLeft: 0 };
	w.galaxies[0].objective[actor.key] = {
		instanceOrdinal: 1,
		condition: "operational",
	};
	const search = shipmentSearch(w, record, [actor])!;
	const selected = selectMissingShipment(search)!;
	expect(selected.lossAtS).toBeLessThan(now);
	const armed = advanceTo(
		armMissingShipment(w, search, selected),
		latestLossAtS({ binding: selected, attack: {} }),
	);
	expect(armed.galaxies).toHaveLength(w.galaxies.length);
	const [before, after] = [w.galaxies[0], armed.galaxies[0]];
	expect(after.objective[actor.key]).toMatchObject({
		instanceOrdinal: 1,
		condition: "destroyed",
	});
	const stopAndKill = 2;
	expect(after.episodes[actor.key].ordinal).toBe(
		before.episodes[actor.key].ordinal + stopAndKill,
	);
	expect(after.objective[other.key]).toEqual(before.objective[other.key]);
	expect(after.episodes[other.key]).toEqual(before.episodes[other.key]);
});

test("a save with no unknown visit history gains no history start", () => {
	const loaded = parseWorld(serializeWorld(newWorld(47)));
	expect(Object.hasOwn(loaded.galaxies[0], "shipmentDeparturesSinceS")).toBe(
		false,
	);
});

test("arming a future loss settles nothing else that is due", () => {
	const first = reserveMissingShipment(newWorld(47), record, [actor]);
	const elsewhere = structuredClone(first.galaxies[0].missingShipments[0]);
	elsewhere.binding.system = record.index + 1;
	const w = advanceTo(newWorld(47), now);
	w.galaxies[0].missingShipments = [elsewhere];
	const search = shipmentSearch(w, record, [actor])!;
	const selected = selectMissingShipment(search)!;
	expect(selected.lossAtS).toBeGreaterThan(now);
	const rows = armMissingShipment(w, search, selected).galaxies[0]
		.missingShipments;
	expect(rows).toHaveLength(2);
	expect(rows[0]).toEqual(elsewhere);
});

test("a history start on the saved clock itself loads", () => {
	const w = due();
	w.galaxies[0].shipmentDeparturesSinceS = now;
	expect(
		parseWorld(serializeWorld(w)).galaxies[0].shipmentDeparturesSinceS,
	).toBe(now);
});

test("a future loss skips a voyage that left before its carrier's repair", () => {
	const search = shipmentSearch(newWorld(47), record, [actor])!;
	const first = selectMissingShipment(search)!;
	const late = {
		...search,
		roster: [
			{
				...search.roster[0]!,
				departureNotBeforeAtS: first.scheduledDepartureAtS + 1,
			},
		],
	};
	expect(selectMissingShipment(late)!.scheduledDepartureAtS).toBeGreaterThan(
		first.scheduledDepartureAtS,
	);
	let w = applyTransition(newWorld(47), 0, actor.key, {
		kind: "disable",
		occurredAt: 0,
		cause: bystander,
	});
	w = applyTransition(w, 0, actor.key, {
		kind: "repair-start",
		occurredAt: 0,
		completesAt: first.scheduledDepartureAtS + 1,
		consequenceArea: "yard",
		cause: bystander,
	});
	w = advanceTo(w, first.scheduledDepartureAtS + 1);
	const repaired = shipmentSearch(w, record, [actor])!;
	expect(repaired.roster[0]!.departureNotBeforeAtS).toBeGreaterThan(
		first.scheduledDepartureAtS,
	);
	expect(armMissingShipment(w, repaired, first)).toBe(w);
});

test.each([
	["failure", 0, "repairing"],
	["accident", 4, "destroyed"],
] as const)(
	"an overdue %s settles at its real loss time and replays its save",
	(cause, system, condition) => {
		const galaxy = generateGalaxy(47, 0);
		const roster = buildHaulerPlans(galaxy, system, (i) =>
			generateContents(galaxy.systems[i]),
		).map((p) => p.actor);
		const w = advanceTo(newWorld(47), 3000);
		w.galaxies[0].shipmentCadence = { heard: 1, jumpsLeft: 0 };
		const armed = reserveMissingShipment(w, galaxy.systems[system]!, roster);
		const row = armed.galaxies[0].missingShipments[0]!;
		expect(row.phase).toBe("lost");
		expect(row.cause).toBe(cause);
		expect(row.binding.lossAtS).toBeLessThan(armed.gameTime);
		const { key, lossAtS } = row.binding;
		expect(armed.galaxies[0].episodes[key]!.initiating.occurredAt).toBe(
			lossAtS,
		);
		expect(
			effectiveCarrier(armed.galaxies[0], key, armed.gameTime).condition,
		).toBe(condition);
		expect(parseWorld(serializeWorld(armed))).toEqual(armed);
	},
);

test("the look-back takes the latest loss that trying every voyage finds", () => {
	const galaxy = generateGalaxy(47, 0);
	const overlapping = galaxy.systems[20]!;
	const roster = buildHaulerPlans(galaxy, 20, (i) =>
		generateContents(galaxy.systems[i]),
	)
		.filter((p) => p.vocation === "local" && p.actor.hullId === "freighter")
		.map((p) => ({ actor: p.actor, instance: 0 }));
	const voyages = roster.flatMap(({ actor: each }) =>
		flyFreighter(overlapping, each, 8).legs.flatMap((leg) => {
			if (leg.destinationType !== "refinery") return [];
			if (!missingShipmentCargo(leg.manifest)) return [];
			const loss = routeLossPoint(overlapping, each, leg);
			return loss ? [{ arrivalAtS: leg.arrivalAtS, ...loss }] : [];
		}),
	);
	for (const bindingAtS of [1320, 2260, 3120]) {
		const passed = voyages.filter((v) => v.arrivalAtS <= bindingAtS);
		const want = Math.max(...passed.map((v) => v.lossAtS));
		for (const order of [roster, [...roster].reverse()]) {
			const got = selectMissingShipment({
				galaxy: 0,
				record: overlapping,
				roster: order,
				searchStartAtS: 0,
				bindingAtS,
			});
			expect(got!.lossAtS).toBe(want);
		}
	}
});
