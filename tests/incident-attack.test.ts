import { describe, expect, test } from "bun:test";
import {
	type AttackScene,
	endurance,
	INCIDENT_ATTACK_S,
	isAttackScene,
	isClock,
	latestLossAtS,
	lostAtS,
	rested,
	wornTo,
} from "../src/incident-attack";
import type { MissingShipmentRow } from "../src/missing-shipment-state";
import {
	fullCondition,
	type ShipCondition,
	stepCondition,
} from "../src/ship-condition";

/** https://github.com/jcfischer/seelite/issues/1447 */
const onset = 40;
const due = onset + INCIDENT_ATTACK_S;
const binding = { lossAtS: onset } as MissingShipmentRow["binding"];
const hull = (id: "freighter" | "raider") => ({
	offset: { x: 1, y: 2, z: 3 },
	vel: { x: 0, y: 1, z: 0 },
	nose: { x: 0, y: 0, z: -1 },
	up: { x: 0, y: 1, z: 0 },
	condition: fullCondition(id),
});
const sample: AttackScene = {
	bodyId: "star",
	freighter: hull("freighter"),
	raider: hull("raider"),
	paceS: 60,
};

describe("the figures of a fight", () => {
	test("a loss is due after its attack, or at once where there is none", () => {
		expect(latestLossAtS({ binding, attack: {} })).toBe(due);
		expect(latestLossAtS({ binding })).toBe(onset);
	});
	const whole = fullCondition("freighter");

	test("wear takes the shields first", () => {
		const half = wornTo(whole, whole.hull);
		expect([half.fore, half.aft, half.hull]).toEqual([0, 0, whole.hull]);
		expect(endurance(wornTo(whole, 7))).toBe(7);
		expect(wornTo(whole, endurance(whole))).toEqual(whole);
	});

	test("wear takes from both shields, and none leaves a ship as it is", () => {
		const struck = { ...whole, fore: whole.fore - 5, aft: whole.aft - 2 };
		expect(wornTo(struck, endurance(struck))).toEqual(struck);
		const worn = wornTo(struck, endurance(struck) - 3);
		expect([worn.fore, worn.aft]).toEqual([struck.fore - 3, struck.aft - 3]);
		expect(endurance(worn)).toBe(endurance(struck) - 3);
	});

	test("a rest is counted in whole and part seconds", () => {
		const bare = wornTo(whole, whole.hull);
		const once = (from: ShipCondition, s: number) =>
			stepCondition(from, s, false).condition;
		expect(rested(bare, 2)).toEqual(once(once(bare, 1), 1));
		expect(rested(bare, 1.5)).toEqual(once(once(bare, 1), 0.5));
	});

	test("a loss is dated by its end, or by its start where it was instant", () => {
		expect(lostAtS({ binding, attack: { endedAtS: due } })).toBe(due);
		expect(lostAtS({ binding, attack: {} })).toBe(onset);
		expect(lostAtS({ binding })).toBe(onset);
	});

	test.each<[string, (scene: any) => unknown]>([
		["nothing", () => null],
		["a list", () => []],
		["a missing ship", (s) => (delete s.raider, s)],
		["an unknown field", (s) => ({ ...s, boss: 1 })],
		["no ship", (s) => ({ ...s, raider: null })],
		["a ship without a heading", (s) => (delete s.raider.nose, s)],
		["a ship with a name", (s) => ((s.freighter.name = "x"), s)],
		["a flat vector", (s) => (delete s.freighter.vel.z, s)],
		["a fourth axis", (s) => ((s.freighter.vel.w = 1), s)],
		["a vector in words", (s) => ((s.freighter.vel.x = "1"), s)],
		["half a condition", (s) => (delete s.raider.condition.heat, s)],
		["too much condition", (s) => ((s.raider.condition.luck = 1), s)],
		["a lock in words", (s) => ((s.raider.condition.heatLocked = "no"), s)],
		["a figure in words", (s) => ((s.raider.condition.energy = "5"), s)],
		["a figure below nothing", (s) => ((s.raider.condition.energy = -1), s)],
		["too strong a fore shield", (s) => ((s.raider.condition.fore = 1e6), s)],
		["too strong an aft shield", (s) => ((s.raider.condition.aft = 1e6), s)],
		["too strong a hull", (s) => ((s.raider.condition.hull = 1e6), s)],
		["a dead ship", (s) => ((s.raider.condition.hull = 0), s)],
		["less than no time", (s) => ({ ...s, paceS: -1 })],
		["too much time", (s) => ({ ...s, paceS: INCIDENT_ATTACK_S + 1 })],
	])("a scene with %s is refused", (_, edit) => {
		const bodies = [sample.bodyId];
		expect(isAttackScene(sample, bodies)).toBe(true);
		expect(isAttackScene(edit(structuredClone(sample)), bodies)).toBe(false);
	});

	test("a scene may be at the first and the last instant", () => {
		for (const paceS of [0, INCIDENT_ATTACK_S])
			expect(isAttackScene({ ...sample, paceS }, [sample.bodyId])).toBe(true);
	});

	test.each<[string, unknown]>([
		["nothing", null],
		["no start", { leftS: 5 }],
		["a mark", { sinceS: 5, leftS: 5, by: 1 }],
		["no time", { sinceS: 5, leftS: 0 }],
	])("a clock with %s is refused", (_, clock) => {
		expect(isClock({ sinceS: 5, leftS: 5 }, 0, 10, 5)).toBe(true);
		expect(isClock(clock, 0, 10, 5)).toBe(false);
	});

	test("a rest refills the shields in its own time, of a hull that still can", () => {
		const bare = wornTo(whole, whole.hull);
		expect(rested(bare, 0)).toEqual(bare);
		expect(rested(bare, 5).fore).toBeGreaterThan(0);
		expect(rested(bare, 5).fore).toBeLessThan(whole.shieldMax);
		expect(rested(bare, INCIDENT_ATTACK_S).fore).toBe(whole.shieldMax);
		expect(rested(wornTo(whole, 1), INCIDENT_ATTACK_S).fore).toBe(0);
		expect(rested({ ...whole, hull: 9, heat: 5 }, 10)).toMatchObject({
			hull: 9,
			heat: 0,
		});
	});

	test("only whole scenes and possible clocks are read back", () => {
		const scene = structuredClone(sample);
		const bodies = [scene.bodyId];
		expect(isAttackScene(scene, bodies)).toBe(true);
		expect(isAttackScene({ ...scene, provoked: true }, bodies)).toBe(true);
		expect(isAttackScene({ ...scene, provoked: false }, bodies)).toBe(false);
		expect(isAttackScene({ ...scene, paceS: "1" }, bodies)).toBe(false);
		expect(isAttackScene([], bodies)).toBe(false);
		const dead = structuredClone(scene);
		dead.freighter.condition.hull = 0;
		expect(isAttackScene(dead, bodies)).toBe(false);
		const lame = structuredClone(scene) as any;
		lame.raider.nose.x = null;
		expect(isAttackScene(lame, bodies)).toBe(false);
		const clock = { sinceS: 5, leftS: 10 };
		expect(isClock(clock, 5, 10, 5)).toBe(true);
		expect(isClock({ ...clock, local: true }, 0, 20, 9)).toBe(true);
		expect(isClock({ ...clock, local: false }, 0, 20, 9)).toBe(false);
		expect(isClock(clock, 6, 10, 9)).toBe(false);
		expect(isClock(clock, 0, 9, 9)).toBe(false);
		expect(isClock(clock, 0, 10, 4)).toBe(false);
	});
});
