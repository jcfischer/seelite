import { expect, test } from "bun:test";
import { freighterManifest } from "../src/freighter-voyages";
import { makeSystem } from "../src/sim";
import { TRAFFIC_STATION_EXCLUSION_KM } from "../src/station-traffic";
import { length, sub } from "../src/vec3";

import { generateGalaxy } from "../src/galaxy";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import {
	missingShipmentCargo,
	replayMissingShipment,
	selectMissingShipment,
} from "../src/missing-shipment";
import { generateContents } from "../src/system";

const galaxy = generateGalaxy(47, 0);
const record = galaxy.systems[2];
const get = (index: number) => generateContents(galaxy.systems[index]);
const roster = buildHaulerPlans(galaxy, record.index, get)
	.filter((p) => p.vocation === "local")
	.map((p) => ({ actor: p.actor, instance: 0 }));
const input = { galaxy: 0, record, roster, searchStartAtS: 0 };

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
	expect(pose.phase).toBe("local-approach");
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
	const duringApproach = selectMissingShipment({
		...input,
		searchStartAtS: result.lossAtS + 1,
	})!;
	expect(duringApproach).toMatchObject({
		key: result.key,
		voyage: result.voyage,
	});
	expect(duringApproach.lossAtS).toBeGreaterThan(result.lossAtS + 1);
});
