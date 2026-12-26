import { incidentIdOf } from "./helpers/shipment-incident";
import type { MissingShipmentRow } from "../src/missing-shipment-state";
import { expect, test } from "bun:test";
import {
	bankOnDock,
	emptyLadderRecord,
	threshold,
	type Ladder,
	type PendingCredit,
} from "../src/ladder";
import { carrierKey } from "../src/carrier-key";
import {
	shipmentReports,
	type ShipmentInvestigationInput,
	investigateShipment,
} from "../src/missing-shipment-careers";
import {
	recordBeaconSweep,
	recordCarrierRelay,
	recordDestinationReport,
} from "../src/missing-shipment-clues";
import { anchorFor } from "../src/incident-resume";
import { makeSystem } from "../src/sim";
import { length } from "../src/vec3";
import { carriers, incident } from "./helpers/shipment-incident";

const reportOf = (i: ShipmentInvestigationInput) =>
	shipmentReports(i)[0] ?? null;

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
const chosen = (...careers: Ladder[]) =>
	new Map([[incidentIdOf(world), careers]]);
const withShipment = (patch: Partial<MissingShipmentRow>) => ({
	...world,
	galaxies: world.galaxies.map((g, n) =>
		n
			? g
			: { ...g, missingShipments: [{ ...g.missingShipments[0]!, ...patch }] },
	),
});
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
	selected: new Map<string, readonly Ladder[]>(),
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
		const report = reportOf(i)!;
		for (const c of ["trade", "exploration", "combat"] as const) {
			expect(report.actions!.find((a) => a.career === c)!.enabled).toBe(
				careers.includes(c) && c !== "combat",
			);
			const result = investigateShipment(i, c, report.incidentId!);
			expect(result !== null).toBe(careers.includes(c) && c !== "combat");
		}
	});
}
test("pending credit cannot open actions until the production dock banks it", () => {
	const ladders = record();
	const pending: PendingCredit = {
		combat: threshold("combat", 1),
		systems: Array.from(
			{ length: Math.ceil(threshold("exploration", 1)) },
			(_, systemIndex) => ({ galaxyIndex: 0, systemIndex }),
		),
	};
	const i = input(ladders);
	expect(reportOf(i)!.actions!.every((a) => !a.enabled)).toBe(true);
	const banked = bankOnDock(ladders, pending, {
		galaxyIndex: 0,
		station: carrierKey(2, "trade"),
		gameTime: world.gameTime,
	});
	expect(
		reportOf(input(banked))!.actions!.find((a) => a.career === "exploration")!
			.enabled,
	).toBe(true);
	const approached = withShipment({ identifiedAtS: world.gameTime });
	for (const [r, enabled] of [
		[ladders, false],
		[banked, true],
	] as const) {
		const afterApproach = { ...input(r), world: approached };
		const report = reportOf(afterApproach)!;
		expect(
			investigateShipment(afterApproach, "combat", report.incidentId!) !== null,
		).toBe(enabled);
	}
});
test("a stale incident cannot act", () => {
	expect(
		investigateShipment(input(record("trade")), "trade", "stale"),
	).toBeNull();
});
test("trade falls back to the report origin, never live stock", () => {
	const i = input(record("trade"));
	expect(
		investigateShipment(i, "trade", reportOf(i)!.incidentId!)!.text,
	).toContain(it.stationName(it.binding.from));
	expect(
		investigateShipment(i, "trade", reportOf(i)!.incidentId!)!.text,
	).toContain("No visited market quote");
});
test("trade origin uses the report source even when a sweep was heard first", () => {
	const swept = recordBeaconSweep(it.lost, 0, 2, it.lost.gameTime);
	const reported = recordDestinationReport(
		swept,
		{ galaxy: 0, system: 2, stationId: it.binding.to },
		it.lost.gameTime,
	);
	const i = { ...input(record("trade")), world: reported };
	const text = investigateShipment(i, "trade", reportOf(i)!.incidentId!)!.text;
	expect(text).toContain(
		`source: ${it.stationName(it.binding.to)} refinery report, 60s old`,
	);
	expect(text).not.toContain("own sensors");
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
	const text = investigateShipment(i, "trade", reportOf(i)!.incidentId!)!.text;
	expect(text).toContain("7 t");
	expect(text).toContain("42 Cr");
	expect(text).toContain("own docked market");
	expect(text).toContain("60s old");
	expect(text).toContain("Last known");
});
test("exploration halves uncertainty, contains the wreck and grants no target", () => {
	const i = input(record("exploration"));
	const base = reportOf(i)!.band!;
	const selected = { ...i, selected: chosen("exploration") };
	const got = reportOf(selected)!;
	expect(got.band!.hiKm - got.band!.loKm).toBe((base.hiKm - base.loKm) / 2);
	const sys = makeSystem(it.record, it.binding.lossAtS);
	const km = length(
		anchorFor(
			sys.bodies,
			world.galaxies[0].missingShipments[0]!.loss!.pos,
			sys.contents.star.id,
		).offset,
	);
	expect(km).toBeGreaterThanOrEqual(got.band!.loKm);
	expect(km).toBeLessThan(got.band!.hiKm);
	expect(world.galaxies[0].missingShipments[0]!.identifiedAtS).toBeUndefined();
	expect(got).not.toHaveProperty("targetId");
});
test("combat after flown identification is inconclusive without recorded bearings", () => {
	const approached = withShipment({ identifiedAtS: world.gameTime });
	const i = { ...input(record("combat")), world: approached };
	const result = investigateShipment(i, "combat", reportOf(i)!.incidentId!)!;
	expect(result.text).toContain("Inconclusive");
	expect(result.text).toContain("unidentified");
});

test("interpretations stay optional and do not alter the incident, rewards or ladder record", () => {
	const i = {
		...input(record("trade", "exploration", "combat")),
		selected: chosen("trade", "exploration", "combat"),
	};
	const before = structuredClone(i);
	const report = reportOf(i)!;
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
		Object.values(current.galaxies[0].missingShipments[0]!.items).every(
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
		reportOf(input(ladders))!.actions!.find((a) => a.career === "trade")!
			.enabled,
	).toBe(false);
});

test("missing report, sweep, wrong system and resolved incidents refuse their actions", () => {
	const all = record("trade", "exploration", "combat");
	const sweepOnly = recordBeaconSweep(it.lost, 0, 2, it.lost.gameTime);
	const sweepInput = { ...input(all), world: sweepOnly };
	const sweepReport = reportOf(sweepInput)!;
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
			reportOf(reportOnly)!.incidentId!,
		),
	).toBeNull();
	const away = { ...input(all), system: 3 };
	expect(reportOf(away)!.actions!.every((a) => !a.enabled)).toBe(true);
	const resolved = withShipment({ resolvedAtS: world.gameTime });
	expect(
		shipmentReports({ ...input(all), world: resolved })[0] ?? null,
	).toBeNull();
	expect(
		shipmentReports({ ...input(all), world: it.reserved })[0] ?? null,
	).toBeNull();
});

test("report controls carry each career label, refusal and selected interpretation", () => {
	expect(reportOf(input())!.actions).toMatchSnapshot();
	expect(
		reportOf(input(record("trade", "exploration", "combat")))!.actions,
	).toMatchSnapshot();
	const selected = {
		...input(record("trade", "exploration")),
		selected: chosen("exploration"),
	};
	expect(reportOf(selected)!.actions).toMatchSnapshot();
	expect(reportOf(input())!.incidentId).toBe(
		`0:${it.binding.key}:${it.binding.instance}:${it.binding.voyage}`,
	);
	const approached = withShipment({ identifiedAtS: world.gameTime });
	expect(
		reportOf({
			...input(record("trade", "exploration", "combat")),
			world: approached,
			selected: chosen("combat"),
		})!.actions,
	).toMatchSnapshot();
	const sweepOnly = recordBeaconSweep(it.lost, 0, 2, it.lost.gameTime);
	expect(
		reportOf({
			...input(record("exploration")),
			world: sweepOnly,
		})!.actions.find((a) => a.career === "exploration")!.enabled,
	).toBe(true);
	const { newWorld } = require("../src/world-state");
	expect(
		shipmentReports({ ...input(), world: newWorld(47) })[0] ?? null,
	).toBeNull();
	expect(shipmentReports({ ...input(), world: it.lost })[0] ?? null).toBeNull();
});

test("a relay alone authorizes trade; quotes must describe this galaxy, good and past stock", () => {
	const relay = recordCarrierRelay(
		it.lost,
		{ galaxy: 0, system: 2, carriers },
		it.lost.gameTime,
	);
	const i = { ...input(record("trade")), world: relay };
	const report = reportOf(i)!;
	expect(investigateShipment(i, "trade", report.incidentId!)).not.toBeNull();
	const source = relay.galaxies[0].missingShipments[0]!.observations.find(
		(o) => o.channel === "relay",
	)!;
	const provenance = `source: ${source.source}, ${Math.floor(relay.gameTime - source.atS)}s old`;
	expect(investigateShipment(i, "trade", report.incidentId!)!.text).toContain(
		provenance,
	);
	const quote = {
		galaxy: 0,
		system: 2,
		stationId: it.binding.to,
		good: it.binding.good,
		source: "latest visit",
		stock: 9,
		buyCr: 3,
		atS: world.gameTime,
	};
	for (const bad of [
		{ galaxy: 1 },
		{ good: "Food" },
		{ stock: 0 },
		{ stock: -1 },
		{ atS: world.gameTime + 1 },
	]) {
		expect(
			investigateShipment(
				{ ...i, quotes: [{ ...quote, ...bad }] },
				"trade",
				report.incidentId!,
			)!.text,
		).toContain("No visited market quote");
	}
	const quotes = [
		{ ...quote, atS: world.gameTime - 90, source: "old visit" },
		quote,
	];
	const text = investigateShipment(
		{ ...i, quotes },
		"trade",
		report.incidentId!,
	)!.text;
	expect(text).toContain(provenance);
	expect(text).toContain(
		`Last known supplier ${it.stationName(it.binding.to)}: 9 t at 3 Cr, source: latest visit, 0s old.`,
	);
});

for (const [seed, systemIndex] of [
	[47, 2],
	[56, 1],
	[1, 0],
	[2, 2],
	[3, 1],
	[4, 1],
]) {
	test(`interpreted region keeps the wreck and its named anchor: ${seed}/${systemIndex}`, () => {
		const fixture = incident(seed, systemIndex);
		const swept = recordBeaconSweep(
			fixture.lost,
			0,
			systemIndex,
			fixture.lost.gameTime,
		);
		const i = {
			...input(record("exploration")),
			world: swept,
			system: systemIndex,
		};
		const base = reportOf(i)!.band!;
		const report = reportOf({
			...i,
			selected: new Map([[incidentIdOf(swept), ["exploration" as const]]]),
		})!;
		const sys = makeSystem(fixture.record, fixture.binding.lossAtS);
		const anchor = anchorFor(
			sys.bodies,
			swept.galaxies[0].missingShipments[0]!.loss!.pos,
			sys.contents.star.id,
		);
		const km = length(anchor.offset);
		expect(report.band!.hiKm - report.band!.loKm).toBe(
			(base.hiKm - base.loKm) / 2,
		);
		expect(km).toBeGreaterThanOrEqual(report.band!.loKm);
		expect(km).toBeLessThanOrEqual(report.band!.hiKm);
		expect(report.region).toBe(
			`Interpreted beacon area, ${(report.band!.loKm / 1e6).toFixed(1)}–${(report.band!.hiKm / 1e6).toFixed(1)} million km from ${sys.bodies.find((b) => b.id === anchor.bodyId)!.name}`,
		);
	});
}

test("a market comparison alone leaves beacon uncertainty unchanged", () => {
	const i = input(record("trade", "exploration"));
	const before = reportOf(i)!;
	const after = reportOf({ ...i, selected: chosen("trade") })!;
	expect(after.band).toEqual(before.band);
	expect(after.region).toBe(before.region);
});

test("a combat pilot reads a collision and a failed drive as no attack", () => {
	const readings = (cause: "accident" | "failure") =>
		JSON.stringify(
			reportOf({
				...input(record("combat")),
				world: withShipment({ cause, identifiedAtS: world.gameTime }),
				selected: chosen("combat"),
			}),
		);
	expect(readings("accident")).toContain(
		"No attack to reconstruct: the hull is torn by a collision. No attacker recorded.",
	);
	expect(readings("failure")).toContain(
		"No attack to reconstruct: the hull is whole and its drive has failed.",
	);
});
