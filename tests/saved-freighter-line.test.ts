import { describe, expect, test } from "bun:test";
import { type AttackScene, pilotStruck } from "../src/incident-attack";
import { shipmentHandoffs } from "../src/missing-shipment-handoff";
import { memoryIncidentId } from "../src/missing-shipment-rows";
import { parseMissingShipment } from "../src/missing-shipment-state";
import { advanceTo, freeAttacked, type WorldState } from "../src/world-state";
import {
	armed,
	away,
	begun,
	binding,
	facts,
	incident,
	near,
	onset,
	reload,
	rowOf,
	sceneOf,
	step,
} from "./helpers/attack-steps";

/** https://github.com/jcfischer/seelite/issues/1720 */
const port = {
	galaxy: 0,
	system: binding.system,
	stationId: binding.to,
	hostile: false,
};
const taken = step(begun, onset + 100, near);
const endedAt = onset + 150;
const freedWith = (marks: Partial<AttackScene>, world = taken) =>
	reload(
		incident.endAttack(
			facts(world, endedAt, {
				km: 1,
				scene: { ...sceneOf(world), ...marks },
			}),
			"freed",
		),
	);
const reportAt = (world: WorldState, at: number) =>
	shipmentHandoffs(reload(advanceTo(world, at)), port, at);
const arrivalOf = (world: WorldState) => rowOf(world).attack!.arrivesAtS!;

describe("a freighter whose attacker the pilot fought off", () => {
	const saved = freedWith({ struck: true });
	const arrives = arrivalOf(saved);
	const line = (age: string) => [
		{
			incidentId: memoryIncidentId({ binding }),
			closedAtS: arrives,
			lines: [
				`Closed ${age} ago: the freighter got away. You fought off its attacker.`,
			],
			actions: [],
		},
	];

	test("has no line until it has arrived, then one that ages", () => {
		expect(reportAt(saved, endedAt)).toEqual([]);
		expect(reportAt(saved, arrives - 1)).toEqual([]);
		expect(reportAt(saved, arrives)).toEqual(line("1 minute"));
		expect(reportAt(saved, arrives + 3 * 86_400)).toEqual(line("3 days"));
	});

	test("has it from an older save that shows the raider fighting the pilot", () => {
		const old = freedWith({ provoked: true });
		expect(reportAt(old, arrives)).toEqual(line("1 minute"));
	});

	test("keeps the mark while the pilot is away", () => {
		for (const mark of ["struck", "provoked"] as const) {
			const scene = { ...sceneOf(taken), [mark]: true as const };
			const left = step(taken, onset + 110, { ...away, scene });
			expect(rowOf(left).clock!.local).toBeUndefined();
			const back = step(reload(left), onset + 120, near);
			expect(sceneOf(back).struck).toBe(true);
			expect(sceneOf(back).provoked).toBeUndefined();
		}
	});
});

test("an attack that ended without the pilot leaves no line", () => {
	const alone = freedWith({});
	expect(rowOf(alone).phase).toBe("freed");
	expect(reportAt(alone, arrivalOf(alone) + 60)).toEqual([]);
	const back = step(
		step(taken, onset + 110, { ...away, scene: sceneOf(taken) }),
		onset + 120,
		near,
	);
	expect(pilotStruck(sceneOf(back))).toBe(false);
	expect(sceneOf(back)).not.toHaveProperty("struck");
});

test("an attack that no raider was free for leaves nothing", () => {
	const actors = facts(armed, onset);
	const none = incident.advance({
		...actors,
		engaged: new Set([binding.key]),
		shipPos: { x: 0, y: 0, z: 0 },
	})!;
	expect(none.galaxies[0].missingShipments).toEqual([]);
	expect(shipmentHandoffs(none, port, onset)).toEqual([]);
});

describe("the saved mark of a raider the pilot has hit", () => {
	const freed = freeAttacked(taken, 0, rowOf(taken), endedAt);
	const read = (world: WorldState, struck: unknown) => {
		const raw = JSON.parse(JSON.stringify(rowOf(world)));
		raw.attack.scene.struck = struck;
		return () => parseMissingShipment(raw, 47, 0, endedAt);
	};

	test("reads back, and an absent one is no hit", () => {
		expect(read(freed, true)().attack!.scene!.struck).toBe(true);
		expect(read(freed, undefined)()).toEqual(rowOf(freed));
	});

	test.each([[false], [null], [1], ["true"], [[true]], [{}]])(
		"is refused as %p",
		(value) => {
			expect(read(taken, value)).toThrow("missing shipment");
			expect(read(freed, value)).toThrow("missing shipment");
		},
	);
});
