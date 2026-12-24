import { ringHeightfield } from "../src/ring-ice";
import { radiusAt } from "../src/rock-heightfields";
import { describe, expect, test } from "bun:test";
import { depositKey } from "../src/deposit-state";
import { type BeamTarget, beamHit } from "../src/rock-extraction";
import {
	reserveLeftT,
	rockBeamTargets,
	type RockSite,
	rockInReach,
} from "../src/rock-site";
import { ROCK_DROP_KM, rockTargetId } from "../src/rock-target";
import { add, scale, v3 } from "../src/vec3";
import {
	contentsOfSlot,
	plan,
	record,
	refAt,
	rockBySlot,
	targetAt,
} from "./lib/mining-rig-scenario";
import { rockHeightfields } from "./setup/rock-shapes";

const SLOT = 21;
const rock = { ...rockBySlot(SLOT), radiusKm: 0.5 };
const id = rockTargetId(plan, SLOT);
const site = (rows: RockSite["rows"] = {}): RockSite => ({
	fields: [{ plan, rocks: [rock] }],
	system: record,
	rows,
});

describe("rockInReach", () => {
	const { pos } = refAt(SLOT, 0);
	const from = (km: number) =>
		rockInReach(site(), id, add(pos, v3(km, 0, 0)), 0);

	test("a rock is held up to the drop distance and no farther", () => {
		expect(from(ROCK_DROP_KM + 0.5)?.distKm).toBe(ROCK_DROP_KM);
		expect(from(ROCK_DROP_KM + 0.75)).toBeNull();
	});

	test("an id that names no rock gives null", () => {
		expect(rockInReach(site(), rockTargetId(plan, 99999), pos, 0)).toBeNull();
	});
});

test("a deposit holds what was generated, less the debit that has not grown back", () => {
	const ref = refAt(SLOT, 0);
	const { deepT, surfaceT } = contentsOfSlot(SLOT);
	const key = depositKey(record.index, plan.id, SLOT);
	const small = { ...ref, rock: rockBySlot(SLOT) };
	expect(reserveLeftT(site(), small, "deep", 100)).toBe(deepT);
	const rows = { [key]: { surface: 7, at: 100 } };
	expect(reserveLeftT(site(rows), small, "surface", 100)).toBe(surfaceT - 7);
	expect(reserveLeftT(site(rows), small, "deep", 100)).toBe(deepT);
	expect(reserveLeftT(site(rows), small, "surface", 1e9)).toBe(surfaceT);
});

test("a beam target is the drawn rock, turned as it stands now", () => {
	for (const now of [0, 37.5, 3600]) {
		const ref = refAt(SLOT, now);
		for (const out of [v3(1, 0, 0), v3(0, 1, 0), v3(0, 0, -1)]) {
			const meet = (targets: BeamTarget[]) =>
				beamHit(add(ref.pos, out), scale(out, -1), targets, 2);
			const hit = meet(rockBeamTargets([ref], now, rockHeightfields()));
			expect(hit).not.toBeNull();
			expect(hit).toEqual(meet([targetAt(SLOT, now)]));
		}
	}
});

test("an ice beam follows the fractured surface instead of the ordinary rock bank", () => {
	const ref = refAt(SLOT, 0);
	const ice = { ...ref, plan: { ...ref.plan, kind: "ring-ice" as const } };
	const [target] = rockBeamTargets([ice], 0, rockHeightfields());
	expect(target.shape!.radiusAt(v3(1, 0, 0))).toBe(
		radiusAt(ringHeightfield(ice.rock), [1, 0, 0]),
	);
});
