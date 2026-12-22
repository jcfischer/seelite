import { expect, test } from "bun:test";
import { emptyLadderRecord, threshold, type Ladder } from "../src/ladder";
import {
	shipmentReport,
	investigateShipment,
} from "../src/missing-shipment-careers";
import {
	recordBeaconSweep,
	recordDestinationReport,
} from "../src/missing-shipment-clues";
import { anchorFor } from "../src/missing-shipment-wreck";
import { makeSystem } from "../src/sim";
import { length } from "../src/vec3";
import { incident } from "./helpers/shipment-incident";

const it = incident(47, 2);
const world = recordBeaconSweep(
	recordDestinationReport(
		it.lost,
		{ galaxy: 0, system: 2, stationId: it.binding.to },
		it.lost.gameTime,
	),
	0,
	2,
	it.lost.gameTime,
);
const record = (...careers: Ladder[]) => {
	const r = emptyLadderRecord();
	for (const c of careers) r.banked[c] = threshold(c, 1);
	return r;
};
const input = (ladders = record()) => ({
	world,
	galaxy: 0,
	system: 2,
	stationId: null,
	ladders,
	quotes: [],
	selected: [] as Ladder[],
});
for (const careers of [
	[],
	["trade"],
	["exploration"],
	["combat"],
	["trade", "exploration", "combat"],
] as Ladder[][]) {
	test(`banked careers: ${careers.join(",") || "none"}`, () => {
		const i = input(record(...careers));
		const report = shipmentReport(i)!;
		for (const c of ["trade", "exploration", "combat"] as const) {
			expect(report.actions!.find((a) => a.career === c)!.enabled).toBe(
				careers.includes(c) && c !== "combat",
			);
			const result = investigateShipment(i, c, report.incidentId!);
			expect(result !== null).toBe(careers.includes(c) && c !== "combat");
		}
	});
}
test("pending credit cannot open actions; a stale incident cannot act", () => {
	const i = { ...input(), pending: { combat: 100, exploration: 100 } };
	expect(shipmentReport(i)!.actions!.every((a) => !a.enabled)).toBe(true);
	expect(
		investigateShipment(input(record("trade")), "trade", "stale"),
	).toBeNull();
});
test("trade falls back to the report origin, never live stock", () => {
	const i = input(record("trade"));
	expect(
		investigateShipment(i, "trade", shipmentReport(i)!.incidentId!)!.text,
	).toContain(it.stationName(it.binding.from));
	expect(
		investigateShipment(i, "trade", shipmentReport(i)!.incidentId!)!.text,
	).toContain("No visited market quote");
});
test("trade compares the most recent visited supplier with source and age", () => {
	const i = {
		...input(record("trade")),
		quotes: [
			{
				galaxy: 0,
				system: 2,
				stationId: it.binding.from,
				source: "own docked market",
				atS: world.gameTime - 60,
				good: it.binding.good,
				stock: 7,
				buyCr: 42,
			},
		],
	};
	const text = investigateShipment(
		i,
		"trade",
		shipmentReport(i)!.incidentId!,
	)!.text;
	expect(text).toContain("7 t");
	expect(text).toContain("42 Cr");
	expect(text).toContain("own docked market");
	expect(text).toContain("60s old");
	expect(text).toContain("Last known");
});
test("exploration halves uncertainty, contains the wreck and grants no target", () => {
	const i = input(record("exploration"));
	const base = shipmentReport(i)!.band!;
	const selected = { ...i, selected: ["exploration"] as Ladder[] };
	const got = shipmentReport(selected)!;
	expect(got.band!.hiKm - got.band!.loKm).toBe((base.hiKm - base.loKm) / 2);
	const sys = makeSystem(it.record, it.binding.lossAtS);
	const km = length(
		anchorFor(
			sys.bodies,
			world.galaxies[0].missingShipment!.loss!.pos,
			sys.contents.star.id,
		).offset,
	);
	expect(km).toBeGreaterThanOrEqual(got.band!.loKm);
	expect(km).toBeLessThan(got.band!.hiKm);
	expect(world.galaxies[0].missingShipment!.identifiedAtS).toBeUndefined();
	expect(got).not.toHaveProperty("targetId");
});
test("combat after flown identification is inconclusive without recorded bearings", () => {
	const row = world.galaxies[0].missingShipment!;
	const approached = {
		...world,
		galaxies: world.galaxies.map((g, n) =>
			n
				? g
				: { ...g, missingShipment: { ...row, identifiedAtS: world.gameTime } },
		),
	};
	const i = { ...input(record("combat")), world: approached };
	const result = investigateShipment(
		i,
		"combat",
		shipmentReport(i)!.incidentId!,
	)!;
	expect(result.text).toContain("Inconclusive");
	expect(result.text).toContain("unidentified");
});

test("interpretations stay optional and do not alter the incident, rewards or ladder record", () => {
	const i = {
		...input(record("trade", "exploration", "combat")),
		selected: ["trade", "exploration", "combat"] as Ladder[],
	};
	const before = structuredClone(i);
	const report = shipmentReport(i)!;
	expect(report.actions!.filter((a) => a.text).map((a) => a.career)).toEqual([
		"trade",
		"exploration",
	]);
	expect(
		investigateShipment(i, "unknown" as Ladder, report.incidentId!),
	).toBeNull();
	expect(i).toEqual(before);
});

test("a rung-zero pilot can approach, identify and recover every item without an investigation", async () => {
	const { applyHoldEvent } = await import("../src/holdings");
	const { emptyPending } = await import("../src/ladder");
	const { emptyRequests } = await import("../src/requests");
	const { newCommander } = await import("../src/station-commerce");
	const { missingShipmentWreck } = await import(
		"../src/missing-shipment-wreck"
	);
	const { tetherPose } = await import("../src/derelict");
	const { STOCK_SCOOP } = await import("../src/raider-wreck");
	const system = makeSystem(it.record, world.gameTime);
	const holdings = {
		commander: newCommander("courier"),
		requests: emptyRequests(),
		ladders: record(),
		ladderPending: emptyPending(),
	};
	const wreck = missingShipmentWreck(world, system, world.gameTime)!;
	const found = applyHoldEvent(holdings, world, {
		kind: "derelict-identify",
		system,
		shipPos: wreck.pose.pos,
		at: world.gameTime,
	});
	let current = found.world;
	for (const containerIndex of [0, 1, 2]) {
		const container = tetherPose(wreck.pose, containerIndex);
		current = applyHoldEvent(holdings, current, {
			kind: "wreck-scoop",
			key: wreck.key,
			galaxyIndex: 0,
			instanceOrdinal: wreck.row.instanceOrdinal,
			containerIndex,
			at: world.gameTime,
			container,
			ship: container,
			gear: STOCK_SCOOP,
			bankE: 100,
		}).world;
	}
	expect(
		Object.values(current.galaxies[0].missingShipment!.items).every(
			(i) => i.state === "held",
		),
	).toBe(true);
	expect(holdings.ladders.banked).toEqual({
		trade: 0,
		combat: 0,
		exploration: 0,
	});
});

test("exact banked trade credit is authoritative over the legacy number", async () => {
	const { money } = await import("../src/exact-amount");
	const ladders = record("trade");
	ladders.tradeExact = money.fromNumber(0);
	expect(
		shipmentReport(input(ladders))!.actions!.find((a) => a.career === "trade")!
			.enabled,
	).toBe(false);
});

test("missing report, sweep, wrong system and resolved incidents refuse their actions", () => {
	const all = record("trade", "exploration", "combat");
	const sweepOnly = recordBeaconSweep(it.lost, 0, 2, it.lost.gameTime);
	const sweepInput = { ...input(all), world: sweepOnly };
	const sweepReport = shipmentReport(sweepInput)!;
	expect(
		investigateShipment(sweepInput, "trade", sweepReport.incidentId!),
	).toBeNull();
	const reportOnly = {
		...input(all),
		world: recordDestinationReport(
			it.lost,
			{ galaxy: 0, system: 2, stationId: it.binding.to },
			it.lost.gameTime,
		),
	};
	expect(
		investigateShipment(
			reportOnly,
			"exploration",
			shipmentReport(reportOnly)!.incidentId!,
		),
	).toBeNull();
	const away = { ...input(all), system: 3 };
	expect(shipmentReport(away)!.actions!.every((a) => !a.enabled)).toBe(true);
	const resolved = {
		...world,
		galaxies: world.galaxies.map((g, n) =>
			n
				? g
				: {
						...g,
						missingShipment: {
							...g.missingShipment!,
							resolvedAtS: world.gameTime,
						},
					},
		),
	};
	expect(shipmentReport({ ...input(all), world: resolved })).toBeNull();
	expect(shipmentReport({ ...input(all), world: it.reserved })).toBeNull();
});
