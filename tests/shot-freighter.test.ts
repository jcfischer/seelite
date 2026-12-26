import { describe, expect, test } from "bun:test";
import { incidentPhaseAt } from "../src/incident-time";
import {
	type MissingShipmentRow,
	parseMissingShipment,
} from "../src/missing-shipment-state";
import { missingShipmentWreck } from "../src/missing-shipment-wreck";
import { shotDown, withoutWreckTonne } from "../src/shot-freighter";
import { makeSystem } from "../src/sim";
import { departShipmentSystem, type WorldState } from "../src/world-state";
import {
	armed,
	begun,
	binding,
	due,
	facts,
	incident,
	near,
	onset,
	record,
	reload,
	rowOf,
	sceneOf,
	step,
} from "./helpers/attack-steps";

/** https://github.com/jcfischer/seelite/issues/1451 */
const during = onset + 100;
const before = (binding.departureAtS + onset) / 2;
const shot = { key: binding.key, instance: binding.instance };
const at = (world: WorldState, now: number) => ({ ...world, gameTime: now });
const taken = step(begun, during, near);
const fought = incident.shotDown(
	facts(taken, during, { km: 1, scene: sceneOf(taken) }),
	{ ...shot, pos: { x: 1, y: 2, z: 3 } },
).world;
const place = { x: 5e6, y: -4e6, z: 3e6 };
const early = shotDown(at(armed, before), record, {
	...shot,
	pos: place,
}).world;

describe("a freighter the pilot destroys", () => {
	test("during an attack becomes a wreck where the fight was", () => {
		const row = rowOf(fought);
		expect(row).toMatchObject({
			phase: "lost",
			attack: { endedAtS: during, byPilot: true, scene: sceneOf(taken) },
			loss: { damage: "pirate", observation: { attacker: "unidentified" } },
		});
		expect(row.clock).toBeUndefined();
		const wreck = missingShipmentWreck(
			fought,
			makeSystem(record, during),
			during,
		)!;
		expect(wreck.row.containers.map((c) => c.left)).toEqual([1, 1, 1]);
		expect(wreck.pose.pos).toEqual(row.loss!.pos);
	});

	test("before the pirates reach it becomes the same wreck there", () => {
		const row = rowOf(early);
		expect(row.attack).toEqual({ endedAtS: before, byPilot: true });
		expect(row.loss!.pos).toEqual(place);
		expect(incidentPhaseAt(row, before)).toBe("intervention");
		const wreck = missingShipmentWreck(
			early,
			makeSystem(record, before),
			before,
		)!;
		expect(wreck.beacon).toBe(true);
		expect(wreck.row.containers.map((c) => c.left)).toEqual([1, 1, 1]);
	});

	test.each<[string, number, Partial<typeof shot>]>([
		["another ship", before, { key: `${binding.key}x` as typeof binding.key }],
		["its replacement", before, { instance: binding.instance + 1 }],
		["an earlier voyage", binding.departureAtS - 1, {}],
	])("changes nothing for %s", (_, now, other) => {
		const world = at(armed, now);
		const left = shotDown(world, record, { ...shot, pos: place, ...other });
		expect(left).toEqual({ world, good: null });
	});

	test("is destroyed once", () => {
		const again = shotDown(early, record, { ...shot, pos: place });
		expect(again).toEqual({ world: early, good: null });
	});

	test("keeps its row until the loss it was bound to is past", () => {
		const elsewhere = binding.system + 1;
		expect(departShipmentSystem(early, 0, elsewhere)).toBe(early);
		const later = departShipmentSystem(at(early, onset), 0, elsewhere);
		expect(later.galaxies[0].missingShipments).toEqual([]);
		expect(later.galaxies[0].freedShortages).toHaveLength(1);
		expect(reload(later)).toEqual(later);
	});
});

test("one tonne of the wreck's good is not afloat as well", () => {
	const manifest = [
		{ good: "Food", tonnes: 3 },
		{ good: "Alloys", tonnes: 1 },
	];
	expect(withoutWreckTonne(manifest, "Food")).toEqual([
		{ good: "Food", tonnes: 2 },
		{ good: "Alloys", tonnes: 1 },
	]);
	expect(withoutWreckTonne(manifest, "Alloys")).toEqual([manifest[0]]);
	expect(withoutWreckTonne(manifest, null)).toEqual(manifest);
});

describe("its saved row", () => {
	const read = (
		row: MissingShipmentRow,
		now: number,
		edit: (raw: Record<string, any>) => void = () => {},
	) => {
		const raw = JSON.parse(JSON.stringify(row));
		edit(raw);
		return parseMissingShipment(raw, 47, 0, now);
	};
	const cases = { early: [early, before], fought: [fought, during] } as const;

	test("is read back as it was", () => {
		for (const [world, now] of Object.values(cases)) {
			expect(read(rowOf(world), now)).toEqual(rowOf(world));
			expect(read(rowOf(world), due)).toEqual(rowOf(world));
		}
	});

	test.each<[string, keyof typeof cases, (r: Record<string, any>) => void]>([
		["a text for the pilot", "fought", (r) => (r.attack.byPilot = "true")],
		["a number for the pilot", "fought", (r) => (r.attack.byPilot = 1)],
		["false for the pilot", "fought", (r) => (r.attack.byPilot = false)],
		["null for the pilot", "fought", (r) => (r.attack.byPilot = null)],
		["no loss after a fight", "fought", (r) => delete r.loss],
		["another place after a fight", "fought", (r) => (r.loss.pos.x += 1)],
		["a text for the early pilot", "early", (r) => (r.attack.byPilot = "yes")],
		["a number for the early pilot", "early", (r) => (r.attack.byPilot = 1)],
		["no early pilot", "early", (r) => delete r.attack.byPilot],
		["no end", "early", (r) => delete r.attack.endedAtS],
		["a text for its end", "early", (r) => (r.attack.endedAtS += "")],
		[
			"a list for its end",
			"early",
			(r) => (r.attack.endedAtS = [r.attack.endedAtS]),
		],
		["an end to come", "early", (r) => (r.attack.endedAtS += 1)],
		[
			"an end before it departed",
			"early",
			(r) => (r.attack.endedAtS = binding.departureAtS - 1),
		],
		["a raider too", "early", (r) => (r.attack.slot = "2:raider-00")],
		["a clock", "early", (r) => (r.clock = { sinceS: before, leftS: 1 })],
		["no loss", "early", (r) => delete r.loss],
		["no place", "early", (r) => (r.loss.pos.x = null)],
		["a text for its place", "early", (r) => (r.loss.pos.x += "")],
		["a phase that is not over", "early", (r) => (r.phase = "scheduled")],
		["a list for its attack", "early", (r) => (r.attack = [])],
		["a cause", "early", (r) => (r.cause = "accident")],
	])("is refused with %s", (_, which, edit) => {
		const [world, now] = cases[which];
		expect(() => read(rowOf(world), now, edit)).toThrow();
	});

	test("is refused when a freighter under attack names the pilot", () => {
		const edit = (r: Record<string, any>) => (r.attack.byPilot = true);
		expect(() => read(rowOf(taken), during, edit)).toThrow();
	});
});
