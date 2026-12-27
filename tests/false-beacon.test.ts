import { describe, expect, test } from "bun:test";
import { DOMAIN } from "../src/domains";
import { callDue, called } from "../src/distress-call";
import { drawTrap, TRAP_SHARE } from "../src/false-beacon";
import { INCIDENT_ATTACK_S } from "../src/incident-attack";
import { voyageDraw } from "../src/incident-cause";
import { hearIncidents, stationNotices } from "../src/incident-reports";
import { emptyLadderRecord } from "../src/ladder";
import { missingShipmentWreck } from "../src/missing-shipment-wreck";
import { parseMissingShipment } from "../src/missing-shipment-state";
import { raiderSlots } from "../src/raider-slots";
import { shotDown } from "../src/shot-freighter";
import { makeSystem } from "../src/sim";
import {
	advanceTo,
	departShipmentSystem,
	type WorldState,
} from "../src/world-state";
import {
	armed,
	begun,
	binding,
	carrier,
	contactAt,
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
	SYSTEM,
} from "./helpers/attack-steps";
import { incident as guided } from "./helpers/shipment-incident";
import { arrival } from "./helpers/trap-case";

/** https://github.com/jcfischer/seelite/issues/1452 */
const real = arrival(false);
const trap = arrival(true);
const rows = (world: WorldState) => world.galaxies[0].missingShipments;
const now = trap.gameTime;

describe("a false call", () => {
	test("is one share of the voyages under attack, drawn on its own", () => {
		const voyages = Array.from({ length: 400 }, (_, voyage) => ({
			...binding,
			voyage,
		}));
		const drawn = voyages.filter((b) => drawTrap(47, b, now));
		expect(drawn).toEqual(
			voyages.filter(
				(b) => voyageDraw(47, b, DOMAIN.SHIPMENT_TRAP) < TRAP_SHARE,
			),
		);
		expect(drawn.length / voyages.length).toBeCloseTo(TRAP_SHARE, 1);
	});

	test("starts only while the attack would run", () => {
		expect(drawTrap(47, binding, onset - 1)).toBe(false);
		expect(drawTrap(47, binding, onset)).toBe(true);
		expect(drawTrap(47, binding, due - 1)).toBe(true);
		expect(drawTrap(47, binding, due)).toBe(false);
	});

	test("is set up for a pilot in flight, and the attack is real otherwise", () => {
		expect(rowOf(trap).attack!.trap).toBe(true);
		expect(rowOf(real).attack).toEqual({
			slot: rowOf(trap).attack!.slot,
			instance: 0,
		});
	});

	test("comes instead of an attack that is still running, never one that is over", () => {
		const late = arrival(true, { afterS: INCIDENT_ATTACK_S });
		expect(rows(late).some((row) => row.attack?.trap)).toBe(false);
	});

	test("is never the first case or one with another cause", () => {
		const first = (world: WorldState) => ({
			...world,
			galaxies: world.galaxies.map(({ shipmentCadence: _, ...env }) => env),
		});
		for (const world of [
			arrival(true, { edit: first }),
			arrival(true, { system: 18 }),
		])
			for (const row of rows(world)) expect(row.attack?.trap).toBeUndefined();
	});

	test("needs a raider that can fly", () => {
		const grounded = (world: WorldState): WorldState => {
			const objective = Object.fromEntries(
				raiderSlots(SYSTEM, record.government).map(({ key }) => [
					key,
					{
						condition: "destroyed" as const,
						instanceOrdinal: 0,
						startedAt: world.gameTime,
					},
				]),
			);
			return {
				...world,
				galaxies: world.galaxies.map((env, i) =>
					i ? env : ({ ...env, objective } as typeof env),
				),
			};
		};
		expect(rows(arrival(true, { edit: grounded }))).toEqual([]);
	});

	test("leaves the freighter flying its route", () => {
		expect(carrier(real).condition).not.toBe("operational");
		expect(carrier(trap)).toMatchObject({
			condition: "operational",
			instanceOrdinal: binding.instance,
		});
		const { binding: b } = rowOf(trap);
		const shot = {
			key: b.key,
			instance: b.instance,
			pos: { x: 0, y: 0, z: 0 },
		};
		expect(shotDown(trap, record, shot)).toEqual({ world: trap, good: null });
	});

	test("ends with no loss, no shortage and no second one", () => {
		const over = step(trap, due);
		expect(rows(over)).toEqual([]);
		expect(over.galaxies[0].deficits).toEqual({});
		expect(over.galaxies[0].freedShortages).toBeUndefined();
		expect(over.galaxies[0].shipmentCadence).toMatchObject({ heard: 2 });
		expect(over.galaxies[0].shipmentCadence!.jumpsLeft).toBeGreaterThan(0);
		expect(rows(advanceTo(trap, due - 1))).toHaveLength(1);
		expect(reload(over).galaxies[0]).toEqual(over.galaxies[0]);
	});

	test("ends the same way after the pilot has left the system", () => {
		const away = departShipmentSystem(trap, 0, SYSTEM + 1);
		expect(rows(away)).toEqual(rows(trap));
		expect(rows(advanceTo(away, due))).toEqual([]);
	});
});

describe("before the pilot is near, a real and a false call", () => {
	const heard = (world: WorldState) => called(world, rowOf(world));
	const known = (world: WorldState) => ({
		call: callDue(world, record)?.binding,
		contact: contactAt(world),
		place: JSON.stringify(
			missingShipmentWreck(
				world,
				makeSystem(record, world.gameTime),
				world.gameTime,
			),
		),
		journal: incident.reports({
			world,
			now: world.gameTime,
			record,
			port: null,
			ladders: emptyLadderRecord(),
			marketOnScreen: [],
		}),
		notices: makeSystem(record, now).contents.stations.map(({ id }) =>
			stationNotices(world, { galaxy: 0, system: SYSTEM, stationId: id }),
		),
		reports: world.galaxies[0].incidentReports,
		clock: rowOf(world).clock,
	});

	test("are the same to everyone at every moment", () => {
		expect(known(trap)).toEqual(known(real));
		expect(known(trap).contact).not.toBeNull();
		for (let atS = now + 1; atS < due; atS += 7) {
			const seen = known(step(heard(trap), atS));
			expect(seen).toEqual(known(step(heard(real), atS)));
		}
	});

	test("are filed by a station in range as the same Mayday", () => {
		const { reserved, binding: b } = guided(47, 1);
		const under = advanceTo(reserved, b.lossAtS + 1);
		const { cause: _, loss: _pos, ...row } = rowOf(under);
		const filed = (mark: object) => {
			const attack = { slot: rowOf(trap).attack!.slot, instance: 0, ...mark };
			const [env, ...rest] = under.galaxies;
			const { incidentReports: _heard, ...unheard } = env;
			const missingShipments = [{ ...row, phase: "attacked" as const, attack }];
			const world = {
				...under,
				galaxies: [{ ...unheard, missingShipments }, ...rest],
			};
			return hearIncidents(world, under.gameTime).galaxies[0].incidentReports;
		};
		expect(filed({ trap: true })).toEqual(filed({}));
		expect(filed({ trap: true })).toMatchObject([{ kind: "mayday" }]);
	});

	test("differ once it was ignored: only a real one leaves a wreck", () => {
		expect(contactAt(step(trap, due))).toBeNull();
		expect(contactAt(step(real, due))).not.toBeNull();
	});
});

describe("a saved false call", () => {
	const spotted = step(trap, now + 5, near);
	test("keeps its time, its call and its raider", () => {
		for (const world of [trap, called(trap, rowOf(trap)), spotted])
			expect(rowOf(reload(world))).toEqual(rowOf(world));
		expect(sceneOf(spotted).raider).toEqual(
			sceneOf(step(real, now + 5, near)).raider,
		);
	});

	const read = (world: WorldState, edit: (row: any) => void) => {
		const raw = JSON.parse(JSON.stringify(rowOf(world)));
		edit(raw);
		return () => parseMissingShipment(raw, 47, 0, world.gameTime);
	};
	const refused = "inconsistent attack";

	test.each<[string, unknown]>([
		["false", false],
		["null", null],
		["a number", 1],
		["a text", "true"],
		["a list", [true]],
	])("is refused when it is marked with %s", (_, mark) => {
		expect(read(trap, (row) => (row.attack.trap = mark))).toThrow(refused);
	});

	const lost = advanceTo(begun, due);
	const taken = step(begun, onset + 100, near);
	const freed = incident.endAttack(
		facts(taken, onset + 100, { km: 1, scene: sceneOf(taken) }),
		"freed",
	);
	test.each<[string, WorldState]>([
		["a lost freighter", lost],
		["a freed freighter", freed],
	])("is refused on %s", (_, world) => {
		const unpaid = (row: any) => delete row.marketAppliedAtS;
		expect(read(world, unpaid)).not.toThrow();
		expect(
			read(world, (row) => {
				unpaid(row);
				row.attack.trap = true;
			}),
		).toThrow(refused);
	});

	test("is refused before it starts and with a shortage", () => {
		expect(read(armed, () => {})).not.toThrow();
		expect(read(armed, (row) => (row.attack.trap = true))).toThrow(refused);
		expect(
			read(trap, (row) => (row.marketAppliedAtS = binding.arrivalAtS)),
		).toThrow(refused);
		expect(rowOf(real).marketAppliedAtS).toBe(binding.arrivalAtS);
	});
});
