import { describe, expect, test } from "bun:test";
import { callDue, called } from "../src/distress-call";
import { DOMAIN } from "../src/domains";
import { drawTrap, TRAP_SHARE } from "../src/false-beacon";
import { INCIDENT_ATTACK_S } from "../src/incident-attack";
import { voyageDraw } from "../src/incident-cause";
import { hearIncidents, stationNotices } from "../src/incident-reports";
import {
	INCIDENT_INTERVENTION_S,
	INCIDENT_WRECK_S,
} from "../src/incident-time";
import { emptyLadderRecord } from "../src/ladder";
import { selectMissingShipment } from "../src/missing-shipment";
import { shipmentHandoffs } from "../src/missing-shipment-handoff";
import { parseMissingShipment } from "../src/missing-shipment-state";
import { missingShipmentWreck } from "../src/missing-shipment-wreck";
import { raiderSlots } from "../src/raider-slots";
import { emptyRequests } from "../src/requests";
import {
	boardBody,
	journalBody,
	type RequestsView,
} from "../src/requests-view";
import { shotDown } from "../src/shot-freighter";
import { makeSystem } from "../src/sim";
import { generateContents } from "../src/system";
import {
	advanceTo,
	armMissingShipment,
	departShipmentSystem,
	recordShipmentDeparture,
	shipmentSearch,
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
	galaxy,
	incident,
	near,
	onset,
	record,
	reload,
	rosters,
	rowOf,
	SYSTEM,
	sceneOf,
	step,
} from "./helpers/attack-steps";
import { incident as guided } from "./helpers/shipment-incident";
import { arrival } from "./helpers/trap-case";

/** https://github.com/jcfischer/seelite/issues/1452 */
const real = arrival("always-real");
const trap = arrival("trap-may-come");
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

	test("comes to a pilot in flight; to a busy one comes neither it nor an attack", () => {
		const busy = arrival("trap-dropped");
		expect(rows(busy)).toEqual([]);
		expect(shipmentSearch(busy, record, rosters[SYSTEM])).not.toBeNull();
		expect(rowOf(trap).attack!.trap).toBe(true);
		expect(rowOf(real).attack).toEqual({
			slot: rowOf(trap).attack!.slot,
			instance: 0,
		});
	});

	test("comes instead of an attack that is still running, never one that is over", () => {
		const world = arrival(null, { afterS: INCIDENT_ATTACK_S });
		const search = shipmentSearch(world, record, rosters[SYSTEM])!;
		const over = armMissingShipment(
			world,
			search,
			selectMissingShipment(search),
			"trap-may-come",
		);
		expect(rowOf(over)).toMatchObject({
			binding: { voyage: rowOf(trap).binding.voyage },
			phase: "lost",
		});
		expect(rowOf(over).attack!.trap).toBeUndefined();
	});

	test("is never the first case or one with another cause", () => {
		const first = (world: WorldState) => ({
			...world,
			galaxies: world.galaxies.map(({ shipmentCadence: _, ...env }) => env),
		});
		for (const world of [
			arrival("trap-may-come", { edit: first }),
			arrival("trap-may-come", { system: 18 }),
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
		expect(rows(arrival("trap-may-come", { edit: grounded }))).toEqual([]);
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

	test("is the same draw whenever the pilot arrives while it runs", () => {
		const { arrivalAtS } = rowOf(trap).binding;
		for (const afterS of [arrivalAtS - now, 0, 100, due - now - 1])
			expect(rowOf(arrival("trap-may-come", { afterS }))).toMatchObject({
				binding: { key: binding.key, voyage: rowOf(trap).binding.voyage },
				attack: { trap: true },
			});
	});

	test.each<[string, WorldState]>([
		["a trap", trap],
		["a real attack", real],
	])(
		"%s stays what it is when the pilot leaves and comes back, or reloads",
		(_, world) => {
			const left = departShipmentSystem(
				recordShipmentDeparture(world, 0, SYSTEM),
				0,
				SYSTEM + 1,
			);
			const back = departShipmentSystem(
				advanceTo(reload(left), now + 100),
				0,
				SYSTEM,
			);
			expect(rowOf(back)).toEqual(rowOf(world));
			expect(shipmentSearch(back, record, rosters[SYSTEM])).toBeNull();
		},
	);

	test("never comes back as a real loss once it is over", () => {
		const over = recordShipmentDeparture(step(trap, due), 0, SYSTEM);
		const waited = {
			...over,
			galaxies: over.galaxies.map((env, i) =>
				i ? env : { ...env, shipmentCadence: { heard: 2, jumpsLeft: 0 } },
			),
		};
		for (const later of [1, 600, 3_600]) {
			const world = advanceTo(waited, due + later);
			const search = shipmentSearch(world, record, rosters[SYSTEM])!;
			const found = selectMissingShipment(search)!;
			expect(found.lossAtS).toBeGreaterThan(due);
		}
	});

	test("never replaces an attack that has yet to start", () => {
		const world = arrival(null, { afterS: -160 });
		const { bindingAtS: _, ...search } = {
			...shipmentSearch(world, record, rosters[SYSTEM])!,
			searchStartAtS: world.gameTime,
		};
		const found = { ...binding, lossPos: { x: 0, y: 0, z: 0 } };
		const ahead = armMissingShipment(world, search, found, "trap-may-come");
		expect(rowOf(ahead)).toMatchObject({ phase: "scheduled", attack: {} });
		const running = rowOf(advanceTo(reload(ahead), now));
		expect(running.phase).toBe("attacked");
		expect(running.attack!.trap).toBeUndefined();
	});

	test("puts nothing in the Journal or on the Board, while it runs or after", () => {
		const pages = (world: WorldState) => {
			const port = null;
			const at = { world, now: world.gameTime, record, port };
			const ladders = emptyLadderRecord();
			const view: RequestsView = {
				state: emptyRequests(),
				offers: [],
				selectedId: null,
				message: "",
				revision: 0,
				now: world.gameTime,
				docked: null,
				hold: null,
				equipment: [],
				shipments: incident.reports({ ...at, ladders, marketOnScreen: [] }),
				handoffs: shipmentHandoffs(world, port, world.gameTime),
			};
			return [journalBody(view), boardBody(view)];
		};
		const quiet = pages(arrival(null));
		expect(quiet[0]).toContain('data-live-request-empty="journal"');
		const over = step(trap, due);
		const left = departShipmentSystem(over, 0, SYSTEM + 1);
		for (const world of [
			trap,
			called(trap, rowOf(trap)),
			step(trap, now + 5, near),
			over,
			advanceTo(left, due + INCIDENT_INTERVENTION_S + INCIDENT_WRECK_S),
		])
			expect(pages(world)).toEqual(quiet);
	});

	test("ends the same way after the pilot has left the system", () => {
		const away = departShipmentSystem(trap, 0, SYSTEM + 1);
		expect(rows(away)).toEqual(rows(trap));
		expect(rows(advanceTo(away, due))).toEqual([]);
	});
});

const lateBy = { afterS: INCIDENT_ATTACK_S };
const lateReal = arrival("always-real", lateBy);
const lateTrap = arrival("trap-may-come", lateBy);

describe.each([
	["on schedule", real, trap, {}],
	["late", lateReal, lateTrap, lateBy],
])(
	"before the pilot is near a freighter that left %s, a real and a false call",
	(when, real, trap, options) => {
		const now = trap.gameTime;
		const due = rowOf(trap).binding.lossAtS + INCIDENT_ATTACK_S;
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
			expect(rowOf(trap).binding).toEqual(rowOf(real).binding);
			expect(rowOf(trap).binding.lateS !== undefined).toBe(when === "late");
			expect(rowOf(trap).attack!.trap).toBe(true);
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
				const missingShipments = [
					{ ...row, phase: "attacked" as const, attack },
				];
				const world = {
					...under,
					galaxies: [{ ...unheard, missingShipments }, ...rest],
				};
				return hearIncidents(world, under.gameTime).galaxies[0].incidentReports;
			};
			expect(filed({ trap: true })).toEqual(filed({}));
			expect(filed({ trap: true })).toMatchObject([{ kind: "mayday" }]);
		});

		test("leave what the pilot heard before arriving as it was", () => {
			const { reserved, binding: b } = guided(47, 1);
			const { incidentReports } = advanceTo(reserved, b.lossAtS + 1)
				.galaxies[0];
			expect(incidentReports).not.toBeEmpty();
			const edit = (world: WorldState): WorldState => ({
				...world,
				galaxies: world.galaxies.map((env, i) =>
					i ? env : { ...env, incidentReports },
				),
			});
			const word = (world: WorldState) =>
				[SYSTEM, b.system].flatMap((system) =>
					generateContents(galaxy.systems[system]).stations.map(({ id }) =>
						stationNotices(world, { galaxy: 0, system, stationId: id }),
					),
				);
			const before = arrival(null, { ...options, edit });
			expect(word(before).flat()).not.toBeEmpty();
			for (const mode of ["trap-may-come", "always-real"] as const) {
				const world = arrival(mode, { ...options, edit });
				expect(rowOf(world).binding).toEqual(rowOf(trap).binding);
				expect(word(world)).toEqual(word(before));
			}
		});

		test("differ once it was ignored: only a real one leaves a wreck", () => {
			expect(contactAt(step(trap, due))).toBeNull();
			expect(contactAt(step(real, due))).not.toBeNull();
		});
	},
);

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
