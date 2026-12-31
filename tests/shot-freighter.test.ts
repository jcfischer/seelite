import { describe, expect, test } from "bun:test";
import { incidentPhaseAt } from "../src/incident-time";
import {
	type MissingShipmentRow,
	parseMissingShipment,
} from "../src/missing-shipment-state";
import { shipmentHandedOver } from "../src/missing-shipment-handoff";
import { memoryIncidentId, withShipment } from "../src/missing-shipment-rows";
import { missingShipmentWreck } from "../src/missing-shipment-wreck";
import { assaulted, shotDown, withoutWreckTonne } from "../src/shot-freighter";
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
import { laterCase } from "./helpers/later-case";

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

	test("at the moment it departs is one of the incident's", () => {
		const now = binding.departureAtS;
		const { world } = shotDown(at(armed, now), record, { ...shot, pos: place });
		expect(rowOf(world).attack).toEqual({ endedAtS: now, byPilot: true });
		expect(reload(world)).toEqual(world);
	});

	test("changes nothing in a system without an incident", () => {
		const world = at(armed, before);
		const elsewhere = { galaxy: 0, index: binding.system + 1 };
		expect(shotDown(world, elsewhere, { ...shot, pos: place })).toEqual({
			world,
			good: null,
		});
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

describe("a freighter the pilot attacks", () => {
	const hit = (world: WorldState) => assaulted(world, record, shot);

	test("is remembered through the loss to somebody else, and a reload", () => {
		const struck = incident.assaulted(
			facts(taken, during, { km: 1, scene: sceneOf(taken) }),
			shot,
		)!;
		expect(rowOf(struck)).toEqual({ ...rowOf(taken), assaultedByPilot: true });
		const lost = reload(
			incident.endAttack(
				facts(reload(struck), during + 1, { km: 1, scene: sceneOf(taken) }),
				"lost",
			),
		);
		expect(rowOf(lost)).toMatchObject({
			phase: "lost",
			assaultedByPilot: true,
		});
		expect(rowOf(lost).attack!.byPilot).toBeUndefined();
	});

	test("on its way is remembered from the moment it departs", () => {
		const now = binding.departureAtS;
		const struck = hit(at(armed, now));
		expect(rowOf(struck).assaultedByPilot).toBe(true);
		expect(reload(struck)).toEqual(struck);
		const soon = at(armed, now - 1);
		expect(hit(soon)).toBe(soon);
	});

	test("is written once", () => {
		const struck = hit(taken);
		expect(hit(struck)).toBe(struck);
		const again = facts(struck, during, { km: 1, scene: sceneOf(taken) });
		expect(incident.assaulted(again, shot)).toBeNull();
	});

	test.each<[string, Partial<typeof shot>]>([
		["another ship", { key: `${binding.key}x` as typeof binding.key }],
		["its replacement", { instance: binding.instance + 1 }],
	])("is not %s", (_, other) => {
		expect(assaulted(taken, record, { ...shot, ...other })).toBe(taken);
	});

	test("is not one that is gone, nor one in a system without an incident", () => {
		expect(hit(fought)).toBe(fought);
		const elsewhere = { galaxy: 0, index: binding.system + 1 };
		expect(assaulted(taken, elsewhere, shot)).toBe(taken);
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

describe("a tonne its captain releases", () => {
	const accident = laterCase(24);
	const port = {
		galaxy: 0,
		system: binding.system,
		stationId: binding.from,
		hostile: false,
	};
	const rescued = (world: WorldState) => {
		const row = rowOf(world);
		const { identifiedAtS = world.gameTime, items, observations } = row;
		const { galaxy, system, stationId } = port;
		return withShipment(world, 0, {
			...row,
			identifiedAtS,
			observations: [...observations, { source: "scan", atS: identifiedAtS }],
			rescue: { galaxy, system, stationId },
			items: {
				...items,
				pod: { ...items.pod, state: "handed-over" },
				cargo: { ...items.cargo, state: "held" },
			},
		});
	};
	const settled = (
		world: WorldState,
		item: "cargo-release" | "cargo-salvage",
	) => {
		const incidentId = memoryIncidentId(rowOf(world));
		const { gameTime } = world;
		const transfer = { galaxy: 0, incidentId, item, port };
		return shipmentHandedOver(world, transfer, gameTime, 20);
	};
	const handed = (world: WorldState, title: string) => {
		const saved = structuredClone(world);
		Object.assign(rowOf(saved).items.cargo, { state: "handed-over", title });
		return saved;
	};

	test("is paid for after an accident, and the save is read back", () => {
		const paid = settled(rescued(accident.found), "cargo-release");
		expect(rowOf(paid).items.cargo.title).toBe("released");
		expect(reload(paid)).toEqual(paid);
	});

	test("is not released before the captain is safe", () => {
		const { rescue: _none, ...row } = rowOf(rescued(accident.found));
		const world = withShipment(accident.found, 0, row);
		expect(settled(world, "cargo-release")).toBe(world);
		expect(() => reload(handed(world, "released"))).toThrow("cargo title");
	});

	test("is not released to the pilot who shot the captain down", () => {
		const world = rescued(fought);
		expect(settled(world, "cargo-release")).toBe(world);
		expect(() => reload(handed(world, "released"))).toThrow("cargo title");
	});

	test("can be sold as salvage by that pilot, or with no rescue at all", () => {
		const { rescue: _none, ...row } = rowOf(rescued(accident.found));
		for (const world of [
			rescued(fought),
			withShipment(accident.found, 0, row),
		]) {
			const sold = handed(world, "salvage");
			expect(reload(sold)).toEqual(sold);
		}
	});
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

	test.each<[string, unknown]>([
		["a text", "true"],
		["a number", 1],
		["false", false],
		["null", null],
	])("is refused with %s for the pilot's attack", (_, mark) => {
		const edit = (r: Record<string, any>) => (r.assaultedByPilot = mark);
		expect(() => read(rowOf(taken), during, edit)).toThrow(
			"attack by the pilot",
		);
	});

	test("is refused when the pilot attacked it before it departed, or attacked a trap", () => {
		const hit = (r: Record<string, any>) => (r.assaultedByPilot = true);
		const departs = binding.departureAtS;
		expect(() => read(rowOf(armed), departs, hit)).not.toThrow();
		expect(() => read(rowOf(armed), departs - 1, hit)).toThrow(
			"attack by the pilot",
		);
		expect(() =>
			read(rowOf(taken), during, (r) => {
				hit(r);
				r.attack.trap = true;
			}),
		).toThrow("attack by the pilot");
	});

	test("is refused when it ended early at the very time of the attack", () => {
		const edit = (r: Record<string, any>) => (r.attack.endedAtS = onset);
		expect(() => read(rowOf(early), onset, edit)).toThrow();
	});

	test("is refused when it got away and its memory is broken", () => {
		const freed = incident.endAttack(
			facts(taken, during, { km: 1, scene: sceneOf(taken) }),
			"freed",
		);
		expect(read(rowOf(freed), during)).toEqual(rowOf(freed));
		expect(() => read(rowOf(freed), during, (r) => (r.memory = {}))).toThrow();
	});

	test("is refused when a freighter under attack names the pilot", () => {
		const edit = (r: Record<string, any>) => (r.attack.byPilot = true);
		expect(() => read(rowOf(taken), during, edit)).toThrow();
	});
});
