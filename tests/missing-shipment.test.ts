import { expect, test } from "bun:test";
import { freighterManifest } from "../src/freighter-voyages";
import { makeSystem } from "../src/sim";
import { TRAFFIC_STATION_EXCLUSION_KM } from "../src/station-traffic";
import { length, sub } from "../src/vec3";

import { generateGalaxy } from "../src/galaxy";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import { flyFreighter, UnfinishedVisitError } from "../src/freighter-voyages";
import {
	clearOfBodies,
	lossPoint,
	MISSING_SHIPMENT_ROUND_TRIPS,
	missingShipmentCargo,
	poseMatchesBinding,
	replayMissingShipment,
	selectMissingShipment,
} from "../src/missing-shipment";
import { CANONICAL_ROUTE_DT_S } from "../src/station-route";
import { generateContents } from "../src/system";

const galaxy = generateGalaxy(47, 0);
const record = galaxy.systems[2];
const get = (index: number) => generateContents(galaxy.systems[index]);
const roster = buildHaulerPlans(galaxy, record.index, get)
	.filter((p) => p.vocation === "local")
	.map((p) => ({ actor: p.actor, instance: 0 }));
const input = { galaxy: 0, record, roster, searchStartAtS: 0 };

test("only the bound voyage, departure, destination and approach match", () => {
	const binding = selectMissingShipment(input)!;
	const actor = roster.find((p) => p.actor.key === binding.key)!.actor;
	const pose = replayMissingShipment(record, actor, binding, binding.lossAtS);
	expect(poseMatchesBinding(pose, binding)).toBe(true);
	for (const changed of [
		{ visitAwayOrdinal: binding.voyage + 1 },
		{ visitDepartureAtS: binding.scheduledDepartureAtS + 1 },
		{ destinationStationId: "station-trade" },
		{ phase: "parked-home" as const },
	])
		expect(poseMatchesBinding({ ...pose, ...changed }, binding)).toBe(false);
});

test("binds a real generated Machinery voyage and repeats without mutation", () => {
	const before = JSON.stringify(input);
	const result = selectMissingShipment(input);
	expect(result).not.toBeNull();
	expect(result).toMatchObject({
		galaxy: 0,
		system: 2,
		good: "Machinery",
		direction: "outbound",
		instance: 0,
	});
	expect(result!.lossAtS).toBeGreaterThan(input.searchStartAtS);
	expect(result!.lossAtS).toBeLessThan(result!.arrivalAtS);
	expect(selectMissingShipment(input)).toEqual(result);
	expect(JSON.stringify(input)).toBe(before);
});

test("missing input and empty schedules have no candidate", () => {
	expect(selectMissingShipment()).toBeNull();
	expect(selectMissingShipment({ ...input, roster: [] })).toBeNull();
	expect(selectMissingShipment({ ...input, searchStartAtS: NaN })).toBeNull();
});

test("a replacement binds its own instance and manifest", () => {
	const replacement = selectMissingShipment({
		...input,
		roster: roster.map((p) => ({ ...p, instance: 1 })),
	});
	expect(replacement).not.toBeNull();
	expect(replacement!.instance).toBe(1);
	expect(replacement).toMatchObject({
		key: "2:station-trade/traffic-00",
		voyage: 0,
		good: "Machinery",
		tonnes: 22,
	});
	const actor = roster.find((p) => p.actor.key === replacement!.key)!.actor;
	const cargo = { good: replacement!.good, tonnes: replacement!.tonnes };
	expect(
		freighterManifest(record, actor, 1, replacement!.voyage),
	).toContainEqual(cargo);
	expect(
		freighterManifest(record, actor, 0, replacement!.voyage),
	).not.toContainEqual(cargo);
});

test("a refinery home binds a return rather than its outbound leg", () => {
	const home = galaxy.systems[0];
	const actor = buildHaulerPlans(galaxy, home.index, get).find(
		(p) => p.actor.key === "0:station-refinery/traffic-02",
	)!.actor;
	const result = selectMissingShipment({
		...input,
		record: home,
		roster: [{ actor, instance: 0 }],
	});
	expect(result).toMatchObject({ direction: "return", to: "station-refinery" });
});

test("destinations without a refinery cannot bind cargo", () => {
	const single = galaxy.systems.find(
		(r) => !generateContents(r).stations.some((s) => s.type === "refinery"),
	)!;
	const local = buildHaulerPlans(galaxy, single.index, get)
		.filter((p) => p.vocation === "local")
		.map((p) => ({ actor: p.actor, instance: 0 }));
	expect(
		selectMissingShipment({ ...input, record: single, roster: local }),
	).toBeNull();
});

test("cargo fallback is the first lawful tonne line already aboard", () => {
	const lines = [
		{ good: "Narcotics", tonnes: 12 },
		{ good: "Gold", tonnes: 5 },
		{ good: "Food", tonnes: 3 },
		{ good: "Machinery", tonnes: 2 },
	];
	expect(missingShipmentCargo(lines)).toBe(lines[3]);
	expect(missingShipmentCargo(lines.slice(0, 3))).toBe(lines[2]);
	for (const manifest of [
		[],
		lines.slice(0, 2),
		[{ good: "Unknown", tonnes: 4 }],
		[{ good: "Machinery", tonnes: 0 }],
		[{ good: "Machinery", tonnes: NaN }],
	])
		expect(missingShipmentCargo(manifest)).toBeNull();
});

test("replays loss pose and manifest on a future visit from local entry", () => {
	const start = 10000;
	const result = selectMissingShipment({ ...input, searchStartAtS: start })!;
	expect(result).not.toBeNull();
	const actor = roster.find((p) => p.actor.key === result.key)!.actor;
	const pose = replayMissingShipment(record, actor, result, result.lossAtS);
	expect(pose.phase).toBe("cruise");
	expect(pose.pos).toEqual(result.lossPos);
	expect(pose.visitAwayOrdinal).toBe(result.voyage);
	expect(result.lossAtS).toBeGreaterThan(start);
	expect(
		freighterManifest(record, actor, result.instance, result.voyage),
	).toContainEqual({ good: result.good, tonnes: result.tonnes });
	for (const body of makeSystem(record, result.lossAtS).bodies)
		expect(length(sub(result.lossPos, body.pos))).toBeGreaterThan(
			body.radiusKm +
				(body.kind === "station" ? TRAFFIC_STATION_EXCLUSION_KM : 0),
		);
	const entered = selectMissingShipment({
		...input,
		searchStartAtS: result.lossAtS - 1,
	});
	expect(entered).toMatchObject({
		key: result.key,
		instance: result.instance,
		voyage: result.voyage,
		scheduledDepartureAtS: result.scheduledDepartureAtS,
	});
});

test("roster enumeration order does not choose the shipment", () => {
	const result = selectMissingShipment(input)!;
	expect(
		selectMissingShipment({ ...input, roster: [...roster].reverse() }),
	).toEqual(result);
	expect(result.voyage).toBeGreaterThanOrEqual(0);
	expect(result.voyage).toBeLessThan(8);
	const from = (searchStartAtS: number) =>
		selectMissingShipment({ ...input, searchStartAtS })!;
	expect(from(result.lossAtS - 1)).toEqual(result);
	const next = from(result.lossAtS);
	expect([next.key, next.voyage]).not.toEqual([result.key, result.voyage]);
	expect(next.lossAtS).toBeGreaterThan(result.lossAtS);
});

const approach = () => {
	const actor = roster.find(
		(p) => p.actor.key === "2:station-trade/traffic-00",
	)!.actor;
	const leg = flyFreighter(record, actor, 1).legs[0];
	const loss = lossPoint(record, actor, leg, 0)!;
	return { actor, leg, loss, boundary: loss.lossAtS - CANONICAL_ROUTE_DT_S };
};

test("a loss point is the first tick of local approach after a flown cruise", () => {
	const { actor, leg, loss } = approach();
	expect(loss.lossAtS).toBeGreaterThan(leg.departureAtS);
	expect(loss.lossAtS).toBeLessThan(leg.arrivalAtS);
	expect(replayMissingShipment(record, actor, leg, loss.lossAtS).phase).toBe(
		"local-approach",
	);
	expect(
		replayMissingShipment(record, actor, leg, loss.lossAtS - 0.5).phase,
	).toBe("cruise");
});

test("a loss point needs the cruise before it and the approach after it", () => {
	const { actor, leg, boundary } = approach();
	const span = 5 * CANONICAL_ROUTE_DT_S;
	expect(
		lossPoint(record, actor, { ...leg, departureAtS: boundary + span }, 0),
	).toBeNull();
	expect(
		lossPoint(record, actor, { ...leg, arrivalAtS: boundary - span }, 0),
	).toBeNull();
	expect(lossPoint(record, actor, leg, leg.arrivalAtS + 10)).toBeNull();
	expect(lossPoint(record, actor, { ...leg, to: "nowhere" }, 0)).toBeNull();
});

test("a loss point is later than a search that starts inside the approach", () => {
	const { actor, leg, boundary } = approach();
	const start = boundary + 5;
	const loss = lossPoint(record, actor, leg, start)!;
	expect(loss.lossAtS).toBe(start + CANONICAL_ROUTE_DT_S);
});

test("a position is clear only outside every body's keep-out", () => {
	const at = (x: number) => ({ x, y: 0, z: 0 });
	const origin = at(0);
	const bodies = [
		{ kind: "station", radiusKm: 1, pos: origin },
		{ kind: "planet", radiusKm: 100, pos: at(1000) },
	];
	expect(clearOfBodies(at(7), bodies)).toBe(true);
	expect(clearOfBodies(at(6), bodies)).toBe(false);
	expect(clearOfBodies(at(5.5), bodies)).toBe(false);
	expect(clearOfBodies(at(1), bodies)).toBe(false);
	expect(clearOfBodies(at(0.5), bodies)).toBe(false);
	expect(clearOfBodies(at(1000 - 99.5), bodies)).toBe(false);
	expect(clearOfBodies(at(1000 - 100.5), bodies)).toBe(true);
	expect(clearOfBodies(at(1000 - 103), bodies)).toBe(true);
	expect(clearOfBodies(at(500), [])).toBe(true);
});

const refineryHome = galaxy.systems[0];
const refineryActor = buildHaulerPlans(galaxy, 0, get).find(
	(p) => p.actor.key === "0:station-refinery/traffic-02",
)!.actor;
const single = (over: object, extra: object = {}) =>
	selectMissingShipment({
		...input,
		record: refineryHome,
		roster: [{ actor: { ...refineryActor, ...over } as never, instance: 0 }],
		...extra,
	});

test("a roster actor that is not a local freighter of this system is skipped", () => {
	expect(single({})).not.toBeNull();
	expect(single({ vocation: "inter-system" })).toBeNull();
	expect(single({ hullId: "courier" })).toBeNull();
	expect(single({ key: "3:station-refinery/traffic-02" })).toBeNull();
	for (const cycleS of [0, -5, NaN, Infinity])
		expect(
			single({ schedule: { ...refineryActor.schedule, cycleS } }),
		).toBeNull();
	expect(
		single({ schedule: { ...refineryActor.schedule, departureAtS: NaN } }),
	).toBeNull();
});

test("an instance or galaxy that is not a whole non-negative number binds nothing", () => {
	const run = (instance: number) =>
		selectMissingShipment({
			...input,
			record: refineryHome,
			roster: [{ actor: refineryActor, instance }],
		});
	expect(run(0)).not.toBeNull();
	expect(run(-1)).toBeNull();
	expect(run(0.5)).toBeNull();
	for (const bad of [-1, 0.5, NaN])
		expect(single({}, { galaxy: bad })).toBeNull();
	expect(single({}, { searchStartAtS: -1 })).toBeNull();
	expect(single({}, { searchStartAtS: Infinity })).toBeNull();
	expect(single({}, { record: undefined })).toBeNull();
	expect(single({}, { roster: undefined })).toBeNull();
});

test("Machinery wins over an earlier lawful cargo", () => {
	const home = galaxy.systems[19];
	const plans = buildHaulerPlans(galaxy, 19, get).filter(
		(p) => p.vocation === "local",
	);
	const pick = (keys: string[]) =>
		selectMissingShipment({
			galaxy: 0,
			record: home,
			roster: plans
				.filter((p) => keys.includes(p.actor.key))
				.map((p) => ({ actor: p.actor, instance: 0 })),
			searchStartAtS: 0,
		})!;
	expect(pick(["19:station-trade/traffic-00"]).good).toBe("Radioactives");
	const both = pick([
		"19:station-trade/traffic-00",
		"19:station-refinery/traffic-02",
	]);
	expect(both).toMatchObject({
		good: "Machinery",
		key: "19:station-refinery/traffic-02",
	});
});

test("the earliest arrival wins whatever the key order", () => {
	const base = roster.find(
		(p) => p.actor.key === "2:station-trade/traffic-00",
	)!.actor;
	const clone = (key: string) => ({
		actor: { ...base, key: key as typeof base.key },
		instance: 0,
	});
	const late = clone("2:station-trade/traffic-01");
	const early = clone("2:station-trade/traffic-10");
	for (const order of [
		[late, early],
		[early, late],
	]) {
		const result = selectMissingShipment({ ...input, roster: order })!;
		expect(result.key).toBe(early.actor.key);
	}
});

test("a loss pose inside a station's keep-out volume is no loss point", () => {
	const home = galaxy.systems[35];
	const carrier = buildHaulerPlans(galaxy, 35, get).find(
		(p) => p.actor.key === "35:station-trade/traffic-01",
	)!.actor;
	const leg = flyFreighter(home, carrier, 1).legs[0];
	expect(lossPoint(home, carrier, leg, 0)).not.toBeNull();
	expect(lossPoint(home, carrier, leg, leg.arrivalAtS - 5)).not.toBeNull();
	const late = leg.arrivalAtS - 0.9;
	expect(replayMissingShipment(home, carrier, leg, late + 0.1).phase).toBe(
		"local-approach",
	);
	expect(lossPoint(home, carrier, leg, late)).toBeNull();
});

test("a carrier whose visit never returns home is passed over, not thrown", () => {
	const home = galaxy.systems[66];
	const local = buildHaulerPlans(galaxy, home.index, get)
		.filter((p) => p.vocation === "local")
		.map((p) => ({ actor: p.actor, instance: 0 }));
	const stuck = local.find(
		(p) => p.actor.key === "66:station-trade/traffic-00",
	)!;
	expect(() =>
		flyFreighter(home, stuck.actor, MISSING_SHIPMENT_ROUND_TRIPS),
	).toThrow(UnfinishedVisitError);
	const selected = selectMissingShipment({
		galaxy: 0,
		record: home,
		roster: local,
		searchStartAtS: 0,
	});
	const others = selectMissingShipment({
		galaxy: 0,
		record: home,
		roster: local.filter((p) => p !== stuck),
		searchStartAtS: 0,
	});
	expect(selected).toEqual(others);
});

test("any other refusal while flying a carrier still throws", () => {
	const actor = roster.find((p) => p.actor.hullId === "freighter")!.actor;
	const broken = {
		...actor,
		homeStationId: "station-nowhere",
	};
	expect(() =>
		selectMissingShipment({
			...input,
			roster: [{ actor: broken, instance: 0 }],
		}),
	).toThrow(/station station-nowhere is not in the contents/);
});
