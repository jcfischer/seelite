import { expect, test } from "bun:test";
import {
	yardJourney,
	verifyYardJourney,
} from "../scripts/lib/industry-balance";

test("a real order survives reload, consumes only the shortfall and cannot pay twice", () => {
	const journey = yardJourney();
	expect(journey.partial.fromHold).toEqual(["3 t Alloys"]);
	expect(journey.partial.stock).toEqual({
		Alloys: -7,
		Machinery: -2,
		Computers: -1,
	});
	expect(journey.full.stock).toEqual({});
	expect(journey.full.netCr).toBeLessThan(journey.partial.netCr);
	expect(journey.full.repeat).toBe("hull-owned");
	expect(journey.returnedT).toBe(3);
	expect(journey.repeatCancel).toBeTruthy();
	verifyYardJourney(journey);
	for (const change of [
		{ cycleCr: 1 },
		{ cycleCr: NaN },
		{ stock: { Alloys: 1 } },
		{ repeat: null },
	])
		expect(() =>
			verifyYardJourney({
				...journey,
				full: { ...journey.full, ...change } as typeof journey.full,
			}),
		).toThrow();
});
test("actual cargo, reward and stock reach the measured careers only once", async () => {
	const { balancePair, verifyPair } = await import(
		"../scripts/measure-industry"
	);
	const pair = balancePair(2654435761);
	const brokenControl = structuredClone(pair);
	brokenControl.control.cockpitMarket.quotes--;
	expect(() => verifyPair(brokenControl)).toThrow();
	expect(pair.candidate.combatCr).toBeGreaterThan(0);
	expect(pair.control.explorationKinds).toBeGreaterThan(0);
	expect(pair.candidate.loads).toBeGreaterThan(0);
	expect(pair.control.loads).toBe(0);
	expect(pair.candidate.market.serviceChecks).toBeGreaterThan(0);
	for (const change of [
		{ minimumStock: -1 },
		{ serviceChecks: 0 },
		{ marginCr: Infinity },
		{ margins: [] },
	]) {
		expect(() =>
			verifyPair({
				...pair,
				candidate: {
					...pair.candidate,
					market: { ...pair.candidate.market, ...change },
				},
			}),
		).toThrow();
	}
});
test("essential fittings remain available on depleted shelves and the second yard sees no charge", async () => {
	const { supplyStepReport } = await import("../scripts/measure-supply-step");
	const { verifySupply } = await import("../scripts/measure-industry");
	const { serviceAccess } = await import("../scripts/lib/industry-balance");
	const s = serviceAccess(true, true);
	expect(s.freighter).toBe("insufficient-shelf");
	expect(s.fitted).toHaveLength(3);
	const report = supplyStepReport();
	verifySupply(report);
	report.missed.availableT--;
	expect(() => verifySupply(report)).toThrow();
});
