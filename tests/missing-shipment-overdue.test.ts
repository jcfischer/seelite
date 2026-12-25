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
import { selectMissingShipment } from "../src/missing-shipment";
import { generateContents } from "../src/system";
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
test("arrival selects an overdue voyage, settles the real loss and shortage, and replays its save", () => {
	const w = due();
	const search = shipmentSearch(w, record, actors)!;
	const selected = selectMissingShipment(search)!;
	expect(selected.lossAtS).toBeLessThan(now);
	expect(selected.arrivalAtS).toBeLessThan(now);
	const armed = armMissingShipment(w, search, selected);
	const row = armed.galaxies[0].missingShipments[0];
	expect(row.phase).toBe("lost");
	expect(row.boundAtS).toBe(now);
	expect(row.binding.searchStartAtS).toBe(search.searchStartAtS);
	expect(row.marketAppliedAtS).toBe(selected.arrivalAtS);
	const loaded = parseWorld(JSON.parse(JSON.stringify(serializeWorld(armed))));
	expect(advanceTo(loaded, now)).toEqual(armed);
});
test("first incident and a pilot present since before the loss stay future", () => {
	const w = advanceTo(newWorld(47), now);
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
	const selected = selectMissingShipment(search)!;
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

test("strict replay refuses a search outside the eight-hour binding window", () => {
	const w = due();
	const search = shipmentSearch(w, record, actors)!;
	const armed = armMissingShipment(w, search, selectMissingShipment(search));
	const row = armed.galaxies[0].missingShipments[0];
	for (const start of [row.boundAtS + 1, row.boundAtS - 8 * 3600 - 1, NaN]) {
		const bad = structuredClone(row);
		bad.binding.searchStartAtS = start;
		expect(() => parseMissingShipment(bad, 47, 0, now)).toThrow();
	}
});

test("overdue settlement stays single across fine and coarse clocks and revisit", () => {
	const w = due();
	const search = shipmentSearch(w, record, actors)!;
	const armed = armMissingShipment(w, search, selectMissingShipment(search));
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

test("legacy visited systems wait eight hours and departure memory stays bounded and saved", () => {
	const w = due();
	w.galaxies[0].visited.push(record.index);
	const loaded = parseWorld(serializeWorld(w));
	expect(shipmentSearch(loaded, record, actors)!.searchStartAtS).toBe(now);
	const midway = advanceTo(loaded, now + DERELICT_SALVAGER_S / 2);
	expect(shipmentSearch(midway, record, actors)!.bindingAtS).toBeUndefined();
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

test("late selection refuses a carrier with a new event or a later sighting", () => {
	const w = due();
	const search = shipmentSearch(w, record, actors)!;
	const selected = selectMissingShipment(search)!;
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
});

test("a past shortage decays from its scheduled arrival before joining a newer market row", () => {
	const w = due();
	const search = shipmentSearch(w, record, actors)!;
	const selected = selectMissingShipment(search)!;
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
	const selected = selectMissingShipment(arrival.inputs[0])!;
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
