import { expect, test } from "bun:test";
import {
	freighterManifest,
	measureCallers,
	measureIncidentCauses,
	measureHelpedArrivals,
	measureLossPlaces,
	measureMissingFreighter,
	summarizeLegs,
} from "../scripts/measure-missing-freighter";
import { generateGalaxy } from "../src/galaxy";

test("empty corpus reports zero without a voyage", () => {
	const galaxy = generateGalaxy(47, 0);
	const result = measureMissingFreighter({ ...galaxy, systems: [] });
	expect(result.freighterLegs).toBe(0);
	expect(result.refineryArrivals).toBe(0);
	expect(result.machineryArrivals).toBe(0);
	expect(result.firstMachinery).toBeNull();
});

import { flyFreighter } from "../scripts/measure-missing-freighter";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import { generateContents } from "../src/system";

const galaxy = generateGalaxy(47, 0);
const get = (index: number) => generateContents(galaxy.systems[index]);
const record = galaxy.systems[2];
const plan = buildHaulerPlans(galaxy, record.index, get).find(
	(p) => p.actor.key === "2:station-trade/traffic-00",
)!;

test("replays a real Machinery arrival deterministically with production visit and manifest identities", () => {
	expect(plan.vocation).toBe("local");
	const first = flyFreighter(record, plan.actor, 1);
	expect(flyFreighter(record, plan.actor, 1)).toEqual(first);
	expect(first.legs.map((leg) => leg.direction)).toEqual([
		"outbound",
		"return",
	]);
	const result = summarizeLegs(first.legs);
	expect(result.freighterLegs).toBe(2);
	expect(result.refineryArrivals).toBe(1);
	expect(result.machineryArrivals).toBe(1);
	expect(result.firstMachinery).toMatchObject({
		systemName: "ISMACERA",
		from: "station-trade",
		to: "station-refinery",
		key: plan.actor.key,
		instance: 0,
		voyage: 0,
		machineryTonnes: 12,
	});
	const leg = first.legs[0];
	expect(leg.departureAtS).toBeCloseTo(142.2672187210992, 6);
	expect(leg.arrivalAtS).toBeCloseTo(327.14721797242476, 6);
	expect(leg.manifest).toEqual(freighterManifest(record, plan.actor, 0, 0));
});

test("excludes a wrong destination, unrelated cargo and an unflown interval", () => {
	const leg = flyFreighter(record, plan.actor, 1).legs[0];
	expect(
		summarizeLegs([{ ...leg, to: "station-trade", destinationType: "trade" }])
			.machineryArrivals,
	).toBe(0);
	const unrelated = summarizeLegs([
		{ ...leg, manifest: [{ good: "Food", tonnes: 12 }] },
	]);
	expect(unrelated.refineryArrivals).toBe(1);
	expect(unrelated.machineryArrivals).toBe(0);
	expect(unrelated.legalCargoArrivals).toBe(1);
	for (const unflown of [
		{ ...leg, voyage: -1 },
		{ ...leg, scheduledDepartureAtS: leg.departureAtS + 1 },
	]) {
		expect(summarizeLegs([unflown]).freighterLegs).toBe(0);
		expect(summarizeLegs([unflown]).firstMachinery).toBeNull();
	}
});

test("counts return-leg refinery arrivals with the production per-voyage manifest", () => {
	const home = galaxy.systems[0];
	const actor = buildHaulerPlans(galaxy, home.index, get).find(
		(p) => p.actor.key === "0:station-refinery/traffic-02",
	)!.actor;
	const result = flyFreighter(home, actor, 8);
	expect(result.legs.length).toBe(16);
	expect(summarizeLegs(result.legs).refineryArrivals).toBe(8);
	expect(
		result.legs
			.filter((leg) => leg.destinationType === "refinery")
			.every((leg) => leg.direction === "return"),
	).toBe(true);
	for (let trip = 0; trip < 8; trip++) {
		const outbound = result.legs[trip * 2];
		const inbound = result.legs[trip * 2 + 1];
		expect(inbound.voyage).toBe(outbound.voyage);
		expect(inbound.manifest).toEqual(outbound.manifest);
		expect(inbound.manifest).toEqual(
			freighterManifest(home, actor, inbound.instance, inbound.voyage),
		);
	}
	expect(new Set(result.legs.map((leg) => leg.voyage)).size).toBe(8);
});

test("generated first galaxy selects the same first voyage and counts on replay", () => {
	const result = measureMissingFreighter(galaxy);
	expect(measureMissingFreighter(galaxy)).toEqual(result);
	expect(result).toMatchObject({
		systems: 256,
		rosterSlots: 2402,
		localSlots: 1780,
		freighterSlots: 469,
		abstractTrips: 211,
		freighterLegs: 516,
		refineryArrivals: 200,
		machineryArrivals: 34,
	});
	expect(result.firstMachinery).toMatchObject({
		key: plan.actor.key,
		instance: 0,
		voyage: 0,
		machineryTonnes: 12,
	});
	expect(result.freighterLegs).toBe(
		(result.freighterSlots - result.abstractTrips) * 2,
	);
});

test("collects both legs when an arrival falls between coarse samples", () => {
	const record = galaxy.systems[69];
	const actor = buildHaulerPlans(galaxy, record.index, get).find(
		(p) => p.actor.key === "69:station-refinery/traffic-02",
	)!.actor;
	const shifted = {
		...actor,
		schedule: {
			...actor.schedule,
			departureAtS: actor.schedule.departureAtS + 1.2e-6,
		},
	};
	for (const fixture of [actor, shifted]) {
		const result = flyFreighter(record, fixture, 1);
		expect(result.abstractTrips).toBe(0);
		expect(result.legs.map((leg) => leg.direction)).toEqual([
			"outbound",
			"return",
		]);
		expect(result.legs[0].to).toBe(result.legs[1].from);
		expect(result.legs[0].voyage).toBe(result.legs[1].voyage);
	}
});

test("a late search counts skips only between the measured trips", () => {
	const searchStartAtS = 10000;
	const first = flyFreighter(record, plan.actor, 1, { searchStartAtS });
	expect(first.legs[0].voyage).toBeGreaterThan(0);
	expect(first.skippedIntervals).toBe(0);
	const result = flyFreighter(record, plan.actor, 3, { searchStartAtS });
	const voyages = [...new Set(result.legs.map((leg) => leg.voyage))];
	expect(voyages).toHaveLength(3);
	expect(result.skippedIntervals).toBe(voyages[2] - voyages[0] - 2);
});

test("one voyage per cause reads the same early, late, unheard and from a save", () => {
	const report = measureIncidentCauses(47, galaxy, [0, 18, 24]) as Record<
		string,
		any
	>;
	for (const [cause, damage, containers, outcome] of [
		["piracy", "attack", 3, "lost"],
		["accident", "collision", 3, "lost"],
		["failure", "none", 0, "towed"],
	] as const) {
		const found = report[cause];
		expect(found).toMatchObject({
			hull: { damage, containers },
			lateHeard: { outcome },
			lateUnheard: { outcome },
			sameDrawAgain: true,
			reloadKeepsRow: true,
			replayMatches: true,
		});
		expect(found.lateHeard.loss).toBe(found.early.loss);
	}
	expect(report.failure.aided).toMatchObject({
		answer: "accepted",
		repeat: "under-way",
		beforeArrival: { outcome: null },
		arrived: { outcome: "recovered" },
		replayMatches: true,
	});
	expect(report.failure.aided.beforeArrival.report).toHaveLength(1);
	expect(report.failure.aided.arrived.report[0]).toStartWith(
		"Arrived 1 minute ago: ",
	);
}, 60000);

test("CLI modes each emit one JSON document and respect an empty corpus", () => {
	for (const flags of [[], ["--binding"]]) {
		const result = Bun.spawnSync([
			process.execPath,
			"scripts/measure-missing-freighter.ts",
			...flags,
			"--empty",
		]);
		expect(result.exitCode).toBe(0);
		const report = JSON.parse(result.stdout.toString());
		if (flags.length) {
			expect(report.kind).toBe("shipment-binding");
			expect(typeof report.failedPredicate).toBe("string");
			expect(report.failedPredicate.length).toBeGreaterThan(0);
		} else
			expect(report).toMatchObject({ kind: "first-round-trip", systems: 0 });
	}
});

test("every system with a freighter route keeps a loss far from its stations", () => {
	const places = measureLossPlaces(47, galaxy, [0, 1, 2, 3, 4, 5]);
	expect(places.systems).toBe(6);
	expect(places.withFreighterAndRefinery).toBeGreaterThan(2);
	expect(places.eligible).toBe(places.withFreighterAndRefinery);
	expect(places.helpedShipsThatArrive).toBe(places.eligible);
	expect(places.nearestStationKm.least).toBeGreaterThanOrEqual(100_000);
	expect(places.restOfRouteS.least).toBeGreaterThan(20);
});

test("a helped freighter arrives whenever help comes", () => {
	const { arrived, unfinished, spoolAndRouteS } = measureHelpedArrivals(
		47,
		galaxy,
		[2, 18],
	);
	expect(arrived).toBe(2 * 2 * 12);
	expect(unfinished).toEqual([]);
	expect(spoolAndRouteS.least).toBeGreaterThan(20);
});

test("a caller out on its route is beyond every station's earshot and within a cruise", () => {
	const { callers, withAStationInDistressRange, fromArrivalPoint } =
		measureCallers(47, galaxy, [2, 18]);
	expect(callers).toBe(1);
	expect(withAStationInDistressRange).toBe(0);
	expect(fromArrivalPoint).toMatchObject({ places: 1, insideAttackTime: 1 });
});
