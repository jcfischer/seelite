import { describe, expect, test } from "bun:test";
import { INCIDENT_ATTACK_S } from "../src/incident-attack";
import { INCIDENT_WRECK_S } from "../src/incident-time";
import {
	type MissingShipmentRow,
	parseMissingShipment,
} from "../src/missing-shipment-state";
import {
	advanceTo,
	parseWorld,
	serializeWorld,
	type WorldState,
} from "../src/world-state";
import oldSaves from "./fixtures/loss-on-approach-saves.json";
import { laterCase } from "./helpers/later-case";
import {
	armed,
	rowOf,
	failure,
	onset,
	due,
	reload,
	facts,
	incident,
	step,
	begun,
	near,
	sceneOf,
} from "./helpers/attack-steps";

/** https://github.com/jcfischer/seelite/issues/1447 */
describe("a saved attack", () => {
	const at = onset + 100;
	const taken = step(begun, at, near);
	const broken = (
		world: WorldState,
		edit: (row: Record<string, any>) => void,
	) => {
		const raw = JSON.parse(JSON.stringify(serializeWorld(world)));
		edit(raw.galaxies[0].missingShipments[0]);
		return () => parseWorld(raw);
	};

	test("survives a save at every stage", () => {
		for (const world of [armed, begun, taken, advanceTo(begun, due + 5)])
			expect(rowOf(reload(world))).toEqual(rowOf(world));
	});

	test.each<[string, WorldState, (row: Record<string, any>) => void]>([
		["a slot of no system", begun, (r) => (r.attack.slot = "2:raider-99")],
		["no slot", begun, (r) => delete r.attack.slot],
		["no clock", begun, (r) => delete r.clock],
		["a clock that has run out", taken, (r) => (r.clock.leftS = 0)],
		["too much time", begun, (r) => (r.clock.leftS = INCIDENT_ATTACK_S + 1)],
		["a start before the attack", begun, (r) => (r.clock.sinceS = onset - 1)],
		["local without its ships", taken, (r) => delete r.attack.scene],
		["a cause", begun, (r) => (r.cause = "accident")],
		["a loss", begun, (r) => (r.phase = "lost")],
		["an escape", begun, (r) => (r.phase = "freed")],
		["an end", begun, (r) => (r.attack.endedAtS = onset)],
		["an unknown field", begun, (r) => (r.attack.boss = true)],
		["a body of no system", taken, (r) => (r.attack.scene.bodyId = "moon-x")],
		["an attack before its time", armed, (r) => (r.phase = "attacked")],
	])("is refused with %s", (_, world, edit) => {
		expect(broken(world, edit)).toThrow();
	});

	const lost = advanceTo(begun, due + 5);
	const freed = incident.endAttack(
		facts(taken, at, { km: 1, scene: sceneOf(taken) }),
		"freed",
	);
	const { arrivesAtS } = rowOf(freed).attack!;
	const home = advanceTo(freed, arrivesAtS! + 5);
	const other = laterCase(24);
	const crashed = { rowOf: other.rowOf, world: other.lost };
	const read = (
		row: MissingShipmentRow,
		now: number,
		edit?: (row: Record<string, any>) => void,
	) => {
		const raw = JSON.parse(JSON.stringify(row));
		edit?.(raw);
		return parseMissingShipment(raw, 47, 0, now);
	};

	test("is read back as it was, at every stage", () => {
		for (const world of [armed, begun, taken, lost, freed, home, failure.found])
			expect(
				read(world.galaxies[0].missingShipments[0], world.gameTime),
			).toEqual(world.galaxies[0].missingShipments[0]);
		expect(read(rowOf(freed), arrivesAtS! - 1)).toEqual(rowOf(freed));
		expect(read(rowOf(advanceTo(freed, arrivesAtS!)), arrivesAtS!)).toEqual(
			rowOf(advanceTo(freed, arrivesAtS!)),
		);
	});

	const memory = { incidentId: "x" };
	const seen = [{ source: "2:station-trade", atS: onset }];
	test.each<[string, WorldState, (row: Record<string, any>) => void]>([
		["scheduled, with a raider", armed, (r) => (r.attack.slot = "2:raider-00")],
		["scheduled, but attacked", armed, (r) => (r.phase = "attacked")],
		["scheduled, with a clock", armed, (r) => (r.clock = rowOf(begun).clock)],
		["scheduled, on a final approach", armed, (r) => delete r.binding.enRoute],
		["scheduled, with a cause", armed, (r) => (r.cause = "accident")],
		[
			"attacked, by nobody known",
			begun,
			(r) => (r.attack.slot = "2:raider-99"),
		],
		["attacked, by half a raider", begun, (r) => (r.attack.instance = 0.5)],
		[
			"attacked, by a negative instance",
			begun,
			(r) => (r.attack.instance = -1),
		],
		["attacked, by a boss", begun, (r) => (r.attack.boss = true)],
		["attacked, by no instance", begun, (r) => delete r.attack.instance],
		["attacked, beside no body", taken, (r) => (r.attack.scene.bodyId = "x")],
		["attacked, and ended", begun, (r) => (r.attack.endedAtS = onset)],
		["attacked, with an arrival", begun, (r) => (r.attack.arrivesAtS = due)],
		["attacked, with a claim", begun, (r) => (r.claim = { rewardCr: 5 })],
		["attacked, and seen", begun, (r) => (r.observations = seen)],
		["attacked, with an outcome", begun, (r) => (r.timeline.outcome = "lost")],
		["attacked, and settled", begun, (r) => (r.resolvedAtS = onset)],
		["attacked, with a memory", begun, (r) => (r.memory = memory)],
		["attacked, without a clock", begun, (r) => delete r.clock],
		["attacked, here but nowhere", taken, (r) => delete r.attack.scene],
		[
			"attacked for good",
			begun,
			(r) => (r.clock.leftS = INCIDENT_ATTACK_S + 1),
		],
		["lost, but not ended", lost, (r) => delete r.attack.endedAtS],
		["lost, before it began", lost, (r) => (r.attack.endedAtS = onset - 1)],
		["lost, with a text for its end", lost, (r) => (r.attack.endedAtS += "")],
		[
			"lost, with a list for its end",
			lost,
			(r) => (r.attack.endedAtS = [r.attack.endedAtS]),
		],
		["lost, with an arrival", lost, (r) => (r.attack.arrivesAtS = due + 1)],
		["lost, with a clock", lost, (r) => (r.clock = rowOf(begun).clock)],
		["free, but not ended", freed, (r) => delete r.attack.endedAtS],
		["free, with a text for its end", freed, (r) => (r.attack.endedAtS += "")],
		[
			"free, with a list for its end",
			freed,
			(r) => (r.attack.endedAtS = [r.attack.endedAtS]),
		],
		["free, without an arrival", freed, (r) => delete r.attack.arrivesAtS],
		["free, with another arrival", freed, (r) => (r.attack.arrivesAtS += 1)],
		["free, without its ships", freed, (r) => delete r.attack.scene],
		["free, with a clock", freed, (r) => (r.clock = rowOf(begun).clock)],
		["free, with a claim", freed, (r) => (r.claim = { rewardCr: 5 })],
		["free, and seen", freed, (r) => (r.observations = seen)],
		["free, with a memory", freed, (r) => (r.memory = memory)],
		["free, and settled too soon", freed, (r) => (r.resolvedAtS = at)],
		[
			"free, with an outcome too soon",
			freed,
			(r) => {
				r.timeline = rowOf(home).timeline;
			},
		],
		["home, but unsettled", home, (r) => delete r.resolvedAtS],
		["home, settled late", home, (r) => (r.resolvedAtS += 1)],
		["home, but towed", home, (r) => (r.timeline.outcome = "towed")],
		[
			"scheduled after its attack began",
			taken,
			(r) => {
				r.phase = "scheduled";
				delete r.clock;
			},
		],
		[
			"of a phase nobody knows",
			taken,
			(r) => {
				r.phase = "gone";
				delete r.clock;
			},
		],
		["scheduled, with a list for its attack", armed, (r) => (r.attack = [])],
		["of no phase", freed, (r) => (r.phase = "scheduled")],
	])("is refused when %s", (_, world, edit) => {
		const row = rowOf(world);
		expect(read(row, world.gameTime)).toEqual(row);
		expect(() => read(row, world.gameTime, edit)).toThrow("inconsistent");
	});

	test("is refused for a loss on the final approach, which is instant", () => {
		const world = parseWorld(structuredClone(oldSaves.piracy.scheduled));
		const row = world.galaxies[0].missingShipments[0];
		expect(row.binding.enRoute).toBeUndefined();
		expect(read(row, world.gameTime)).toEqual(row);
		expect(() => read(row, world.gameTime, (r) => (r.attack = {}))).toThrow(
			"inconsistent",
		);
	});

	test("is refused with an outcome, however long the pilot has stayed", () => {
		const late = onset + INCIDENT_WRECK_S;
		const held = rowOf(advanceTo(taken, late));
		expect(read(held, late)).toEqual(held);
		expect(() =>
			read(held, late, (r) => {
				r.timeline = { intervention: "none", outcome: "lost" };
			}),
		).toThrow("inconsistent");
	});

	test("is refused at the instant its clock runs out, and not before", () => {
		const left = (leftS: number) => () =>
			read(rowOf(begun), onset + 50, (r) => (r.clock.leftS = leftS));
		expect(left(50)).toThrow("inconsistent");
		expect(left(51)).not.toThrow();
	});

	test("only a disabled freighter or an attack has a clock", () => {
		const clock = { sinceS: other.binding.lossAtS, leftS: 5, local: true };
		const { gameTime } = crashed.world;
		const row = crashed.rowOf(crashed.world);
		expect(read(row, gameTime)).toEqual(row);
		expect(() => read(row, gameTime, (r) => (r.clock = clock))).toThrow();
		const { found, binding: b } = failure;
		const adrift = failure.rowOf(found);
		const timed = (leftS: number) => () =>
			read(
				adrift,
				found.gameTime,
				(r) => (r.clock = { sinceS: b.lossAtS, leftS, local: true }),
			);
		expect(timed(INCIDENT_WRECK_S)).not.toThrow();
		expect(timed(INCIDENT_WRECK_S + 1)).toThrow("inconsistent");
		expect(timed(0)).toThrow("inconsistent");
	});

	test("is refused when its freighter got away later than now", () => {
		expect(read(rowOf(freed), at)).toEqual(rowOf(freed));
		expect(() => read(rowOf(freed), at - 1)).toThrow("inconsistent");
	});

	test("a loss elsewhere is refused", () => {
		expect(broken(lost, (r) => (r.loss.pos.x += 1))).toThrow();
		expect(broken(lost, (r) => (r.attack.endedAtS -= 1))).toThrow();
	});
});
