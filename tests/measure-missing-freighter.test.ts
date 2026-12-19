import { expect, test } from "bun:test";
import { generateGalaxy } from "../src/galaxy";
import {
	measureMissingFreighter,
	summarizeLegs,
} from "../scripts/measure-missing-freighter";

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
import { carrierManifest } from "../src/carrier-manifest";
import { fittedCapacity } from "../src/loadout";
import { npcFitSeed, npcLoadout } from "../src/npc-loadout";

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
	expect(leg.manifest).toEqual(
		carrierManifest(record.seed, plan.actor.key, 0, 0, {
			holdT: fittedCapacity(
				plan.actor.hullId,
				npcLoadout(
					plan.actor.hullId,
					npcFitSeed(record.seed, plan.actor.key, 0),
				),
			).holdT,
			government: record.government,
		}),
	);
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

test("counts a refinery arrival on the return leg and traverses later round trips", () => {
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
