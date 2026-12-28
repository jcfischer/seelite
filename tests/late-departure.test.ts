import { describe, expect, test } from "bun:test";
import { DOMAIN } from "../src/domains";
import { INCIDENT_ATTACK_S } from "../src/incident-attack";
import { attackedPos } from "../src/incident-attack-place";
import { drawIncidentCause, voyageDraw } from "../src/incident-cause";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import {
	attackOver,
	chooseShipment,
	delayedLeg,
	LATE_SHARE,
	LEAST_LEFT_S,
	lateAttackAgeS,
	lateLossPos,
} from "../src/late-departure";
import {
	clearForLoss,
	type MissingShipment,
	type MissingShipmentInput,
	selectMissingShipment,
} from "../src/missing-shipment";
import {
	parseFreedShortages,
	parseMissingShipment,
} from "../src/missing-shipment-state";
import { missingShipmentThread } from "../src/missing-shipment-thread";
import { generateContents, placeBodies } from "../src/system";
import {
	advanceTo,
	armMissingShipment,
	departShipmentSystem,
	recordShipmentDeparture,
	shipmentSearch,
	type WorldState,
} from "../src/world-state";
import {
	binding,
	carrier,
	galaxy,
	onset,
	record,
	reload,
	rosters,
	rowOf,
	SYSTEM,
	step,
} from "./helpers/attack-steps";
import { arrival } from "./helpers/trap-case";

/** https://github.com/jcfischer/seelite/issues/1719 */
const OVER = { afterS: INCIDENT_ATTACK_S };
const searchOf = (world: WorldState, system: 2 | 18 = SYSTEM) =>
	shipmentSearch(world, galaxy.systems[system], rosters[system])!;
const waiting = arrival(null, OVER);
const search = searchOf(waiting);
const now = waiting.gameTime;
const onTime = selectMissingShipment(search)!;
const late = chooseShipment(search)!;
const lateReal = arrival("always-real", OVER);
const lateTrap = arrival("trap-may-come", OVER);
const { lossPos: _, ...bound } = late;
const over = armMissingShipment(waiting, search, onTime);
const shortages = (world: WorldState) => world.galaxies[0].deficits;

describe("a freighter that left late", () => {
	test("is one share of the voyages, and its attack has a drawn time left", () => {
		const voyages = Array.from({ length: 400 }, (_, voyage) => ({
			...binding,
			voyage,
		}));
		const drawn = voyages.filter(
			(b) => voyageDraw(47, b, DOMAIN.SHIPMENT_LATE) < LATE_SHARE,
		);
		expect(drawn.length / voyages.length).toBeCloseTo(LATE_SHARE, 1);
		const ages = voyages.map((b) => lateAttackAgeS(47, b));
		const oldest = INCIDENT_ATTACK_S - LEAST_LEFT_S;
		expect(Math.min(...ages)).toBeWithin(0, oldest * 0.02);
		expect(Math.max(...ages)).toBeWithin(oldest * 0.98, oldest);
	});

	test("flies the same voyage, every time of it later", () => {
		const { lateS } = late;
		expect(lateS).toBeGreaterThan(0);
		expect(late).toEqual({
			...onTime,
			scheduledDepartureAtS: onTime.scheduledDepartureAtS + lateS!,
			departureAtS: onTime.departureAtS + lateS!,
			arrivalAtS: onTime.arrivalAtS + lateS!,
			completedAtS: onTime.completedAtS + lateS!,
			lossAtS: onTime.lossAtS + lateS!,
			lossPos: late.lossPos,
			lateS,
		});
		expect(now - late.lossAtS).toBeCloseTo(lateAttackAgeS(47, onTime), 6);
	});

	test("is chosen in the search's own thread", async () => {
		expect(await missingShipmentThread(search).found).toEqual(late);
	});

	test("is stopped at a clear place of its flown route", () => {
		const at = late.lossAtS;
		const bodies = placeBodies(generateContents(record), at);
		expect(clearForLoss(late.lossPos, bodies)).toBe(true);
		const { x, y, z } = attackedPos(47, rowOf(lateReal), at);
		expect(x).toBeCloseTo(late.lossPos.x, 3);
		expect(y).toBeCloseTo(late.lossPos.y, 3);
		expect(z).toBeCloseTo(late.lossPos.z, 3);
	});

	test("is under attack when the pilot arrives", () => {
		expect(rowOf(over).phase).toBe("lost");
		expect(rowOf(lateReal)).toMatchObject({
			phase: "attacked",
			binding: bound,
			clock: { sinceS: late.lossAtS, leftS: INCIDENT_ATTACK_S },
		});
		expect(carrier(lateReal).condition).not.toBe("operational");
		expect(carrier(lateTrap).condition).toBe("operational");
	});

	test("gives the same answer whenever the pilot arrives", () => {
		for (const afterS of [
			INCIDENT_ATTACK_S - 60,
			INCIDENT_ATTACK_S - 59,
			INCIDENT_ATTACK_S + 20,
			INCIDENT_ATTACK_S + 40,
		]) {
			const world = arrival("trap-may-come", { afterS });
			const row = rowOf(world);
			expect(row.binding).toMatchObject({
				key: onTime.key,
				voyage: onTime.voyage,
				lateS: expect.any(Number),
			});
			expect(world.gameTime - row.binding.lossAtS).toBeCloseTo(
				now - late.lossAtS,
				6,
			);
			expect(row.attack!.trap).toBe(true);
			expect(row.attack!.slot).toBe(rowOf(lateTrap).attack!.slot);
		}
	});

	test("is lost when its time is out, and missed at its later arrival", () => {
		const due = late.lossAtS + INCIDENT_ATTACK_S;
		expect(rowOf(lateReal).marketAppliedAtS).toBe(late.arrivalAtS);
		expect(rowOf(advanceTo(lateReal, due - 1)).phase).toBe("attacked");
		expect(rowOf(advanceTo(lateReal, due))).toMatchObject({
			phase: "lost",
			attack: { endedAtS: due },
		});
		expect(shortages(step(lateTrap, due))).toEqual({});
	});

	test("is not missed before its later arrival", () => {
		const world = arrival("always-real", { afterS: 2_640 });
		const { lateS, arrivalAtS } = rowOf(world).binding;
		expect(lateS).toBeGreaterThan(0);
		expect(arrivalAtS).toBeGreaterThan(world.gameTime);
		expect(shortages(advanceTo(world, arrivalAtS - 1))).toEqual({});
		expect(shortages(advanceTo(world, arrivalAtS))).not.toEqual({});
	});

	test("is found where it is, also after another arrival was tried", () => {
		const at = (world: WorldState) =>
			attackedPos(47, rowOf(world), world.gameTime);
		const first = at(lateReal);
		const later = arrival("always-real", {
			afterS: INCIDENT_ATTACK_S + 40,
		});
		expect(rowOf(later).binding.voyage).toBe(late.voyage);
		expect(at(later)).not.toEqual(first);
		expect(at(lateReal)).toEqual(first);
	});
});

describe("a case stays as it is", () => {
	const unmoved = (input: MissingShipmentInput) => {
		const found = selectMissingShipment(input)!;
		expect(found).not.toBeNull();
		expect(chooseShipment(input)).toEqual(found);
		return found;
	};

	test("while its attack runs", () => {
		for (const afterS of [0, INCIDENT_ATTACK_S - 61])
			expect(unmoved(searchOf(arrival(null, { afterS }))).lossAtS).toBe(onset);
	});

	test("when it has yet to start", () => {
		const { bindingAtS: _now, ...ahead } = { ...search, searchStartAtS: now };
		expect(unmoved(ahead).lossAtS).toBeGreaterThan(now);
	});

	test("when it is the guided first one", () => {
		const first = (world: WorldState) => ({
			...world,
			galaxies: world.galaxies.map(({ shipmentCadence: _, ...env }) => env),
		});
		const guided = searchOf(arrival(null, { ...OVER, edit: first }));
		expect(guided.late).toBeUndefined();
		unmoved(guided);
	});

	test("when it is a failure", () => {
		const world = arrival(null, { afterS: 4_320, system: 18 });
		const found = unmoved(searchOf(world, 18));
		expect(voyageDraw(47, found, DOMAIN.SHIPMENT_LATE)).toBeLessThan(
			LATE_SHARE,
		);
		expect(
			rowOf(arrival("always-real", { afterS: 4_320, system: 18 })),
		).toMatchObject({ cause: "failure" });
	});

	test("when the search does not allow a late departure", () => {
		expect(chooseShipment({ ...search, late: undefined })).toEqual(onTime);
	});

	const searchIn = (system: number, gameTime: number) =>
		shipmentSearch(
			{ ...waiting, gameTime },
			galaxy.systems[system],
			buildHaulerPlans(galaxy, system, (i) =>
				generateContents(galaxy.systems[i]),
			).map((p) => p.actor),
		)!;
	const causeIn = (system: number, found: MissingShipment) =>
		drawIncidentCause(47, found, galaxy.systems[system].government);

	test("when its freighter drew no late departure", () => {
		const input = searchIn(6, 900);
		const found = unmoved(input);
		expect(causeIn(6, found)).toBe("piracy");
		expect(attackOver(found.lossAtS, 900)).toBe(true);
		expect(voyageDraw(47, found, DOMAIN.SHIPMENT_LATE)).toBeGreaterThan(
			LATE_SHARE,
		);
	});

	test("when the later voyage has no clear place there", () => {
		const input = searchIn(50, 1_094);
		const found = unmoved(input);
		expect(attackOver(found.lossAtS, 1_094)).toBe(true);
		const lateS = 1_094 - lateAttackAgeS(47, found) - found.lossAtS;
		const { actor } = input.roster.find((r) => r.actor.key === found.key)!;
		const blocked = {
			...delayedLeg(found, lateS),
			lossAtS: found.lossAtS + lateS,
			lateS,
		};
		expect(lateLossPos(galaxy.systems[50], actor, blocked)).toBeNull();
		expect(voyageDraw(47, found, DOMAIN.SHIPMENT_LATE)).toBeLessThan(
			LATE_SHARE,
		);
		expect(causeIn(50, found)).toBe("piracy");
	});

	test("on its final approach a late freighter is never stopped", () => {
		const { actor } = search.roster.find((r) => r.actor.key === late.key)!;
		expect(lateLossPos(record, actor, late)).toEqual(late.lossPos);
		const landing = { ...late, lossAtS: late.arrivalAtS + 1 };
		expect(lateLossPos(record, actor, landing)).toBeNull();
	});
});

describe("a pilot who saw the freighter", () => {
	const { scheduledDepartureAtS: planned, key } = onTime;
	const sighted =
		(atS: number) =>
		(world: WorldState): WorldState => ({
			...world,
			galaxies: world.galaxies.map((env, i) =>
				i
					? env
					: ({
							...env,
							knowledge: {
								...env.knowledge,
								[key]: { observedCondition: "operational", observedAt: atS },
							},
						} as typeof env),
			),
		});
	const left =
		(atS: number) =>
		(world: WorldState): WorldState => ({
			...world,
			galaxies: world.galaxies.map((env, i) =>
				i ? env : { ...env, shipmentDepartures: { [SYSTEM]: atS } },
			),
		});

	test.each<[string, (atS: number) => (world: WorldState) => WorldState]>([
		["on the scanner", sighted],
		["from inside the system", left],
	])(
		"at its planned departure or later, %s, finds it on schedule",
		(_, saw) => {
			const chosen = (atS: number) =>
				chooseShipment(searchOf(arrival(null, { ...OVER, edit: saw(atS) })))!;
			expect(chosen(planned - 1).lateS).toBeDefined();
			for (const atS of [planned, planned + 1])
				expect(chosen(atS)).toEqual({
					...onTime,
					searchStartAtS: saw === left ? atS : 0,
				});
		},
	);

	test("while the search ran gets no late departure", () => {
		const arm = (atS: number) =>
			armMissingShipment(sighted(atS)(waiting), search, late).galaxies[0]
				.missingShipments;
		expect(arm(planned - 1)).toHaveLength(1);
		expect(arm(late.scheduledDepartureAtS - late.lateS!)).toEqual([]);
		expect(arm(planned + 1)).toEqual([]);
		expect(arm(now)).toEqual([]);
	});
});

describe.each([
	["a real attack", lateReal],
	["a trap", lateTrap],
])("%s on a late freighter", (_, world) => {
	test("stays what it is when the pilot leaves and returns, or reloads", () => {
		expect(rowOf(reload(world))).toEqual(rowOf(world));
		const away = departShipmentSystem(
			recordShipmentDeparture(world, 0, SYSTEM),
			0,
			SYSTEM + 1,
		);
		const back = departShipmentSystem(
			advanceTo(reload(away), now + 20),
			0,
			SYSTEM,
		);
		expect(rowOf(back)).toMatchObject({
			binding: rowOf(world).binding,
			phase: "attacked",
			clock: rowOf(world).clock!,
		});
		expect(shipmentSearch(back, record, rosters[SYSTEM])).toBeNull();
	});

	test("is chosen again alike after a reload before the arrival", () => {
		const again = reload(waiting);
		const found = chooseShipment(searchOf(again));
		expect(found).toEqual(late);
		const mode = rowOf(world).attack!.trap ? "trap-may-come" : "always-real";
		expect(rowOf(armMissingShipment(again, search, found, mode))).toEqual(
			rowOf(world),
		);
	});
});

describe("a saved late departure", () => {
	type Edit = (row: any) => void;
	const read = (world: WorldState, edit: Edit = () => {}) => {
		const raw = JSON.parse(JSON.stringify(rowOf(world)));
		edit(raw);
		return () => parseMissingShipment(raw, 47, 0, world.gameTime);
	};
	const moveBy = (b: MissingShipment, byS: number) => {
		b.lateS = b.lateS! + byS;
		for (const time of [
			"scheduledDepartureAtS",
			"departureAtS",
			"arrivalAtS",
			"completedAtS",
			"lossAtS",
		] as const)
			b[time] = onTime[time] + b.lateS;
	};

	test("is read back at every stage", () => {
		const due = late.lossAtS + INCIDENT_ATTACK_S;
		for (const world of [lateReal, lateTrap, advanceTo(lateReal, due + 5)])
			expect(read(world)()).toEqual(rowOf(world));
	});

	test("from before there was one is read and runs as saved", () => {
		const running = arrival("always-real");
		for (const world of [over, running]) {
			expect(rowOf(world).binding.lateS).toBeUndefined();
			expect(rowOf(reload(world))).toEqual(rowOf(world));
			const later = world.gameTime + INCIDENT_ATTACK_S;
			expect(rowOf(advanceTo(reload(world), later))).toEqual(
				rowOf(advanceTo(world, later)),
			);
		}
	});

	test.each<[string, unknown]>([
		["null", null],
		["a text", String(bound.lateS)],
		["a list", [bound.lateS]],
		["a mark", true],
		["no number", Number.NaN],
		["no end", Number.POSITIVE_INFINITY],
	])("is refused when it is %s", (_, lateS) => {
		const raw = structuredClone(rowOf(lateReal)) as any;
		raw.binding.lateS = lateS;
		expect(() => parseMissingShipment(raw, 47, 0, now)).toThrow(
			"invalid delay",
		);
	});

	test.each<[string, Edit, string]>([
		["is missing", (r) => delete r.binding.lateS, "scheduledDepartureAtS"],
		["fits no time", (r) => (r.binding.lateS += 1), "scheduledDepartureAtS"],
		["skips the loss", (r) => (r.binding.lossAtS += 1), "inconsistent"],
		[
			"stops it after the pilot arrived",
			(r) => {
				moveBy(r.binding, now - late.lossAtS + 1);
				r.clock.sinceS = r.binding.lossAtS;
			},
			"inconsistent",
		],
		[
			"ends the attack before the pilot arrived",
			(r) => moveBy(r.binding, now - late.lossAtS - INCIDENT_ATTACK_S),
			"inconsistent delay",
		],
		[
			"ends before the attack",
			(r) => {
				r.attack = { endedAtS: late.lossAtS - 1, byPilot: true };
			},
			"a delay without",
		],
	])("is refused when it %s", (_, edit, rule) => {
		expect(read(lateReal)).not.toThrow();
		expect(read(lateReal, edit)).toThrow(rule);
	});

	test("is refused when a lost freighter was never attacked", () => {
		const lost = advanceTo(lateReal, late.lossAtS + INCIDENT_ATTACK_S);
		expect(read(lost, (r) => delete r.attack)).toThrow("a delay without");
	});

	test("is refused on an attack that still ran on schedule", () => {
		const running = arrival("always-real");
		expect(
			read(running, (r) => {
				r.binding.lateS = 0;
			}),
		).toThrow("inconsistent delay");
		expect(
			read(running, (r) => {
				r.binding.lateS = 0;
				moveBy(r.binding, 10);
			}),
		).toThrow("inconsistent delay");
	});

	test("starts its attack no later than the pilot arrived", () => {
		const world = arrival("always-real", { afterS: INCIDENT_ATTACK_S + 40 });
		const { lossAtS } = rowOf(world).binding;
		const boundAt = (atS: number) =>
			read(world, (r) => {
				r.boundAtS = atS;
			});
		expect(boundAt(lossAtS)).not.toThrow();
		expect(boundAt(lossAtS - 1)).toThrow("inconsistent delay");
	});

	test("is kept while a shortage is owed for it", () => {
		const { boundAtS } = rowOf(lateReal);
		const owed = (binding: object) => () =>
			parseFreedShortages([{ binding, boundAtS }], 47, 0, now, []);
		expect(owed(bound)()).toEqual([{ binding: bound, boundAtS }]);
		expect(owed({ ...bound, lateS: bound.lateS! + 1 })).toThrow("binding");
	});
});
