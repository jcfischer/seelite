import { describe, expect, test } from "bun:test";
import { rockPose } from "../src/asteroid-field";
import { depositKey, type DepositRow } from "../src/deposit-state";
import { generateGalaxy } from "../src/galaxy";
import { liveFields, liveRocks } from "../src/live-fields";
import { type LaserFacts, MiningRig } from "../src/mining-rig";
import type { Fragment } from "../src/rock-extraction";
import { debitWater } from "../src/rock-extraction";
import { type RockSite, siteContents } from "../src/rock-site";
import { rockContents } from "../src/rock-survey";
import { type RockRef, rockTargetId } from "../src/rock-target";
import { generateContents } from "../src/system";
import { add, scale, sub, v3 } from "../src/vec3";
import { WATER, waterYieldT } from "../src/water";
import { rockHeightfields } from "./setup/rock-shapes";

function ringSite() {
	for (const record of generateGalaxy(0x5ee11e, 0).systems) {
		const contents = generateContents(record);
		const plan = liveFields(record, contents).find(
			(p) => p.kind === "ring-ice",
		);
		if (!plan) continue;
		const rocks = liveRocks(record, plan);
		const of = (rock: (typeof rocks)[number]) =>
			rockContents(record.seed, plan.slot, plan.profile, rock);
		const ice = rocks.find((r) => of(r).family === "silicate");
		const ore = rocks.find((r) => of(r).family === "metallic");
		if (ice && ore) return { record, plan, rocks, ice, ore };
	}
	throw new Error("no ringed system");
}
const ring = ringSite();
const T = 1000;
const refOf = (rock: (typeof ring.rocks)[number]): RockRef => ({
	id: rockTargetId(ring.plan, rock.slot),
	plan: ring.plan,
	rock,
	...rockPose(ring.plan, rock, T),
	distKm: 0,
});
const keyOf = (ref: RockRef) =>
	depositKey(ring.record.index, ring.plan.id, ref.rock.slot);
const siteWith = (rows: Record<string, DepositRow>): RockSite => ({
	fields: [{ plan: ring.plan, rocks: ring.rocks }],
	system: ring.record,
	rows,
});

const cutFor = (
	rock: (typeof ring.rocks)[number],
	seconds: number,
	rows: Record<string, DepositRow> = {},
) => {
	const rig = new MiningRig(rockHeightfields);
	const ref = refOf(rock);
	const origin = add(ref.pos, v3(0, 0, rock.radiusKm * 3));
	const facts = (): LaserFacts => ({
		now: T,
		ship: { pos: origin, vel: ref.vel },
		site: siteWith(rows),
		fired: [
			{
				muzzleIndex: 0,
				origin,
				aim: scale(sub(origin, ref.pos), -1 / (rock.radiusKm * 3)),
				grade: "E",
				extractionTPerS: 4,
			},
		],
		hold: { usedT: 0, capacityT: 100 },
		gear: { scoopRadiusKm: 0, scoopSpeedKms: 0 },
		energyE: 100,
	});
	for (let i = 0; i < seconds * 10; i++) {
		const { deposit } = rig.stepLaser(0.1, facts());
		if (deposit) rows[keyOf(deposit.rock)] = deposit.row;
	}
	const again = () => {
		rig.fragments = [];
		for (let i = 0; i < 20; i++) rig.stepLaser(0.1, facts());
	};
	return { rig, rows, ref, again };
};

const scoop = (
	cargo: ("water" | "ore")[],
	hold: LaserFacts["hold"],
	waterHold?: LaserFacts["hold"],
) => {
	const rig = new MiningRig(rockHeightfields);
	const ref = refOf(ring.ice);
	rig.fragments = cargo.map(
		(kind, i): Fragment => ({
			id: `${i}`,
			rockId: ref.id,
			ore: kind === "water" ? "water" : { family: "metallic", grade: "rich" },
			offset: v3(),
			ejectVel: v3(),
			bornAt: T,
			expiresAt: T + 60,
		}),
	);
	const { scoopedNames } = rig.stepLaser(0, {
		now: T,
		ship: { pos: ref.pos, vel: ref.vel },
		site: siteWith({}),
		fired: [],
		hold,
		waterHold,
		gear: { scoopRadiusKm: 0.2, scoopSpeedKms: 0.1 },
		energyE: 100,
	});
	return scoopedNames.map((n) => (n === WATER ? "water" : "ore"));
};
const room = (capacityT: number) => ({ usedT: 0, capacityT });
const mixed = ["water", "ore", "water", "ore", "water", "ore"] as const;

describe("cutting ring ice", () => {
	test("releases water at four fifths of the ore rate and debits only water", () => {
		const { rig, rows, ref } = cutFor(ring.ice, 10.05);
		expect(rig.fragments.filter((f) => f.ore === "water")).toHaveLength(16);
		expect(rows[keyOf(ref)]).toStrictEqual({ water: 16, at: T });
	});

	test("a metallic fragment releases ore and debits its surface", () => {
		const { rig, rows, ref } = cutFor(ring.ore, 2.05);
		expect(rig.fragments.some((f) => f.ore === "water")).toBe(false);
		expect(rows[keyOf(ref)].surface).toBeGreaterThan(0);
		expect(rows[keyOf(ref)].water).toBeUndefined();
	});

	test("stops at the water the ice holds and says so", () => {
		const ref = refOf(ring.ice);
		const full = waterYieldT(siteContents(siteWith({}), ref).surfaceT);
		const rows = { [keyOf(ref)]: debitWater(undefined, T, full - 2) };
		const { rig, again } = cutFor(ring.ice, 5, rows);
		expect(rig.fragments.filter((f) => f.ore)).toHaveLength(2);
		expect(rows[keyOf(ref)].water).toBe(full);
		again();
		expect(rig.notice.text).toBe("ICE EXHAUSTED · WASTE ONLY");
	});
});

describe("scooping water", () => {
	test("with one hold, water and ore share its room", () => {
		expect(scoop([...mixed], room(2))).toEqual(["water", "ore"]);
	});

	test("with a water hold, each counts only its own kind", () => {
		expect(scoop([...mixed], room(2), room(3))).toEqual([
			"water",
			"ore",
			"water",
			"ore",
			"water",
		]);
		expect(scoop([...mixed], room(3), room(1))).toEqual([
			"water",
			"ore",
			"ore",
			"ore",
		]);
		expect(scoop(["ore", "ore", "water"], room(3), room(1))).toEqual([
			"ore",
			"ore",
			"water",
		]);
	});
});
