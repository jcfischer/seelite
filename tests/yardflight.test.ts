import { PROBE_ROOTS } from "../scripts/lib/probe-contract-roots.mjs";
import { accountOf } from "../src/commodity-pools";
import { yardUnits } from "../src/yard-custody";
import { expect, test } from "bun:test";
import {
	industrialJourney,
	pilotSnapshot,
} from "../scripts/lib/industrial-journey";

test("a lost RIORON load costs BEEDGE three tonnes until the pilot supplies BIEDTIGE", () => {
	const { trace } = industrialJourney();
	expect(trace.machinery).toBe(34);
	expect(trace.intact).toEqual({ sent: 23, received: 23, available: 51 });
	expect(trace.missed).toEqual({ sent: 20, received: 20, available: 48 });
	expect(trace.repaired).toEqual(trace.intact);
});
test("two saved refinery jobs fund one yard order with an exact return", () => {
	const { trace, finish } = industrialJourney();
	expect(trace.deliveries).toEqual([8, 16]);
	expect(finish.commander.state).toMatchObject({
		hull: "freighter",
		cargo: { Minerals: 14, Alloys: 6 },
	});
	expect(finish.commander.state.yardProjects).toBeUndefined();
});
test("surplus and purchase retain the exact basis, refuse repeats and never pay twice", () => {
	const { firstDock, secondDock, switched, reclaimed, finish, plain } =
		industrialJourney();
	expect(switched.commander.state.cargo).toEqual({ Alloys: 5, Minerals: 15 });
	const cost = (e: typeof finish): bigint =>
		accountOf(e.commander.state).basis.Alloys.cost;
	const p = switched.commander.state.yardProjects![0];
	expect(yardUnits(p.reclaimable.Alloys)).toBe(1);
	expect(yardUnits(p.deposited.Alloys)).toBe(10);
	expect(cost(firstDock) + cost(secondDock)).toBe(
		cost(switched) + p.reclaimable.Alloys!.cost + p.deposited.Alloys!.cost,
	);
	expect(cost(reclaimed)).toBe(cost(switched) + p.reclaimable.Alloys!.cost);
	expect(cost(finish)).toBe(cost(reclaimed));
	expect(finish.commander.state.credits).toBeCloseTo(51504.32);
	expect(plain.commander.state.hull).toBe("freighter");
	expect(plain.commander.state.cargo).toEqual(firstDock.commander.state.cargo);
	expect(plain.commander.state.yardProjects).toBeUndefined();
});
test("the industrial browser journey owns the pilot, refinery and settlement contracts", () => {
	const roots = PROBE_ROOTS["probe-industrial-journey.mjs"];
	expect(roots).toContain("scripts/lib/industrial-journey.ts");
	expect(roots).toContain("src/refinery-desk.ts");
	expect(roots).toContain("src/station-commit.ts");
});
test("each recorded checkpoint has a pilot the browser can compare", () => {
	const { trace, ...saves } = industrialJourney();
	for (const { commander } of Object.values(saves)) {
		const snapshot = pilotSnapshot(
			commander.state,
			commander.dockedAt!,
			commander.state.hull,
		);
		expect(snapshot.station).toBeTruthy();
	}
	expect(trace.repeat).toEqual(["invalid-quantity", "hull-owned"]);
});
