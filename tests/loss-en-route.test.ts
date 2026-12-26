import { describe, expect, test } from "bun:test";
import { targetDesignation } from "../src/display-contact";
import { flyFreighter } from "../src/freighter-voyages";
import { generateGalaxy } from "../src/galaxy";
import { deliveryDueS, INCIDENT_REPAIR_S } from "../src/incident-time";
import { carrierActor, resumedFlight } from "../src/incident-resume";
import { stoppedFreighter } from "../src/incident-radio";
import { JUMP_CHARGE_S } from "../src/hyperspace";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import { wreckContact } from "../src/long-range-scanner";
import {
	clearForLoss,
	LOSS_CLEARANCE_KM,
	poseMatchesBinding,
	replayMissingShipment,
	routeLossPoint,
	selectMissingShipment,
} from "../src/missing-shipment";
import {
	recordDestinationReport,
	shipmentLeads,
} from "../src/missing-shipment-clues";
import { heardOf } from "../src/missing-shipment-rows";
import {
	identifyShipmentWreck,
	missingShipmentReading,
	missingShipmentWreck,
} from "../src/missing-shipment-wreck";
import { makeSystem } from "../src/sim";
import { resumeTrafficFlight } from "../src/station-route";
import { generateContents } from "../src/system";
import { NEAR_FAR_KM } from "../src/units";
import { add, length, normalizeOr, scale, sub, type Vec3 } from "../src/vec3";
import {
	advanceTo,
	parseWorld,
	serializeWorld,
	shortageDueAtS,
	type WorldState,
} from "../src/world-state";
import { laterCase } from "./helpers/later-case";

/** https://github.com/jcfischer/seelite/issues/1661 */
const galaxy = generateGalaxy(47, 0);
const contentsOf = (i: number) => generateContents(galaxy.systems[i]);
const inputFor = (system: number, searchStartAtS = 0) => ({
	galaxy: 0,
	record: galaxy.systems[system],
	roster: buildHaulerPlans(galaxy, system, contentsOf)
		.filter((p) => p.vocation === "local")
		.map((p) => ({ actor: p.actor, instance: 0 })),
	searchStartAtS,
});
const reload = (world: WorldState) =>
	parseWorld(JSON.parse(JSON.stringify(serializeWorld(world))));
const apart = (a: Vec3, b: Vec3) => length(sub(a, b));

describe("where a freighter is lost", () => {
	test.each([1, 2, 4, 18])("on its cruise, far out: system %d", (system) => {
		const input = inputFor(system);
		const found = selectMissingShipment(input)!;
		expect(found.enRoute).toBe(true);
		const { actor } = input.roster.find((p) => p.actor.key === found.key)!;
		const pose = replayMissingShipment(
			input.record,
			actor,
			found,
			found.lossAtS,
		);
		expect(pose.phase).toBe("cruise");
		expect(pose.pos).toEqual(found.lossPos);
		expect(poseMatchesBinding(pose, found)).toBe(true);
		expect(poseMatchesBinding(pose, { ...found, enRoute: undefined })).toBe(
			false,
		);
		const { bodies } = makeSystem(input.record, found.lossAtS);
		for (const body of bodies) {
			const keepOut = body.kind === "station" ? LOSS_CLEARANCE_KM : 0;
			expect(apart(body.pos, found.lossPos)).toBeGreaterThan(
				Math.max(body.radiusKm, keepOut),
			);
		}
	});

	test("one place a voyage, whenever it is asked for", () => {
		const input = inputFor(2);
		const { actor } = input.roster.find(
			(p) => p.actor.key === "2:station-trade/traffic-00",
		)!;
		const { legs } = flyFreighter(input.record, actor, 4);
		const drawn = legs
			.filter((leg) => leg.destinationType === "refinery")
			.map((leg) => ({ leg, loss: routeLossPoint(input.record, actor, leg)! }));
		const into = drawn.map(({ leg, loss }) => loss.lossAtS - leg.departureAtS);
		expect(into.map((s) => Math.round(s))).toEqual([131, 125, 142, 99]);
		const [{ leg, loss }] = drawn;
		expect(routeLossPoint(input.record, actor, leg)).toEqual(loss);
		const other = { ...leg, instance: 1 };
		expect(routeLossPoint(input.record, actor, other)).not.toEqual(loss);
	});

	test("a voyage that is never far enough out has no loss", () => {
		const input = inputFor(2);
		const { actor } = input.roster.find(
			(p) => p.actor.key === "2:station-trade/traffic-00",
		)!;
		const [leg] = flyFreighter(input.record, actor, 1).legs;
		const near = { ...leg, arrivalAtS: leg.departureAtS + 40 };
		expect(routeLossPoint(input.record, actor, near)).toBeNull();
	});

	test("clear means outside every body and far from every station", () => {
		const at = (x: number) => ({ x, y: 0, z: 0 });
		const bodies = [
			{ kind: "station", radiusKm: 1, pos: at(0) },
			{ kind: "planet", radiusKm: 6000, pos: at(500_000) },
		];
		expect(clearForLoss(at(LOSS_CLEARANCE_KM), bodies)).toBe(true);
		expect(clearForLoss(at(LOSS_CLEARANCE_KM - 1), bodies)).toBe(false);
		expect(clearForLoss(at(495_000), bodies)).toBe(false);
		expect(clearForLoss(at(490_000), bodies)).toBe(true);
	});
});

const failure = laterCase(18);
const { binding, rowOf } = failure;
const hullAt = (world: WorldState, at: number) =>
	missingShipmentWreck(world, makeSystem(failure.record, at), at);
const told = (world: WorldState) => {
	const at = shortageDueAtS(binding) + 1;
	return recordDestinationReport(
		advanceTo(world, at),
		{ galaxy: 0, system: 18, stationId: binding.to },
		at,
	);
};
const contactAt = (world: WorldState, at = world.gameTime) => {
	const reading = missingShipmentReading(
		hullAt(world, at),
		{ x: 0, y: 0, z: 0 },
		[],
	);
	return reading && wreckContact(reading);
};

test("a save may only hold a loss that was still to come when it was drawn", () => {
	const boundAt = (atS: number) => {
		const world = structuredClone(failure.lost);
		rowOf(world).boundAtS = atS;
		return () => reload(world);
	};
	expect(boundAt(binding.lossAtS - 1)).not.toThrow();
	expect(boundAt(binding.lossAtS)).toThrow("missing shipment");
});

test("no far-out loss reads as a final approach", () => {
	expect(NEAR_FAR_KM).toBeLessThan(LOSS_CLEARANCE_KM);
	const stationIds = makeSystem(failure.record, binding.lossAtS)
		.bodies.filter((b) => b.kind === "station")
		.map((b) => b.id);
	const { pose } = hullAt(failure.lost, binding.lossAtS)!;
	expect(stationIds).not.toContain(pose.bodyId);
});

describe("the distress beacon", () => {
	test("is raised by a clue, not by finding the ship", () => {
		expect(heardOf(rowOf(failure.found))).toBe(false);
		expect(heardOf(rowOf(told(failure.lost)))).toBe(true);
	});

	test("is on no list before the pilot hears of the loss", () => {
		expect(contactAt(failure.lost)).toBeNull();
	});

	test("then stands at the ship and says nothing about it", () => {
		const world = told(failure.lost);
		const beacon = contactAt(world)!;
		expect(beacon).toEqual({
			id: "18:missing-freighter",
			name: "Distress beacon",
			kind: "beacon",
			color: 0xe5aa52,
			radiusKm: 0.01,
			standing: null,
			scannerClass: "unknown",
			pos: rowOf(world).loss!.pos,
			velocity: { x: 0, y: 0, z: 0 },
		});
		expect(targetDesignation(beacon)).toBe("BEACON");
		expect(contactAt(reload(world))).toEqual(beacon);
	});

	test("gives way to the ship once it is found, and is gone after the tow", () => {
		expect(contactAt(failure.found)).toMatchObject({
			id: "18:missing-freighter",
			kind: "wreck",
			condition: "disabled",
		});
		const end = binding.lossAtS + 8 * 3600;
		const world = told(failure.lost);
		expect(contactAt(advanceTo(world, end - 1))).not.toBeNull();
		expect(contactAt(advanceTo(world, end))).toBeNull();
	});

	test("the lead points at the list only in its own system, until the ship is found", () => {
		const world = told(failure.lost);
		const detail = (system: number, from = world) =>
			shipmentLeads(from, 0, { system, stationId: null }, true)[0].detail;
		const listed = " Its distress beacon is on the Navigation list.";
		expect(detail(18)).toEndWith(listed);
		expect(detail(19)).not.toContain(listed);
		const at = world.gameTime;
		const place = makeSystem(failure.record, at);
		const beside = hullAt(world, at)!.pose.pos;
		const met = identifyShipmentWreck(world, place, beside, [], at);
		expect(detail(18, met)).not.toContain(listed);
	});
});

describe("a repaired freighter", () => {
	const world = failure.aided();
	const row = rowOf(world);
	const due = deliveryDueS(row)!;
	const repaired = row.timeline!.aidAtS! + INCIDENT_REPAIR_S;
	const restart = repaired + JUMP_CHARGE_S;
	const poseAt = (at: number) => hullAt(world, at)!.pose;
	const stationAt = (at: number) =>
		makeSystem(failure.record, at).byId.get(binding.to)!.pos;

	test("lies where it stopped until its drive has spooled up", () => {
		for (const at of [binding.lossAtS, repaired, repaired + 1, restart]) {
			expect(poseAt(at).pos).toEqual(row.loss!.pos);
			expect(poseAt(at).vel).toEqual({ x: 0, y: 0, z: 0 });
		}
		const region = "Far from any station";
		expect(hullAt(world, repaired)).toMatchObject({ damage: "none", region });
		for (const at of [repaired + 0.1, restart])
			expect(hullAt(world, at)).toMatchObject({ damage: "under-way", region });
		expect(apart(poseAt(restart + 0.1).pos, row.loss!.pos)).toBeGreaterThan(
			1000,
		);
	});

	test("is an obstacle until it leaves", () => {
		const { solidAt } = hullAt(world, repaired + 0.1)!;
		expect([repaired, repaired + 1, restart].map(solidAt)).toEqual([
			true,
			true,
			true,
		]);
		expect(solidAt(restart + 0.02)).toBe(false);
	});

	test("says that the repair goes well, then greets as any freighter", () => {
		const opening = (at: number) =>
			stoppedFreighter(world, makeSystem(failure.record, at), at)!.speaker;
		expect(opening(repaired)).toEqual(opening(repaired - 600));
		expect(opening(repaired + 1)).not.toEqual(opening(repaired));
	});

	test("arrives after its repair, its spool and the rest of its route", () => {
		const flight = resumedFlight(47, row, restart)(due);
		expect(flight.arrivalStartedAtS).toBe(due);
		expect(row.timeline!.arrivesAtS).toBe(due);
	});

	test("flies the rest of its route without a jump, and reaches its station", () => {
		const whole = apart(row.loss!.pos, stationAt(restart));
		let last = poseAt(restart).pos;
		let flown = 0;
		for (let at = restart + 0.1; at < due; at += 0.1) {
			const { pos } = poseAt(at);
			const step = apart(pos, last);
			expect(step).toBeLessThan(whole / 20);
			flown += step;
			last = pos;
		}
		expect(flown).toBeGreaterThan(whole * 0.99);
		expect(flown).toBeLessThan(whole * 1.2);
		expect(apart(last, stationAt(due))).toBeLessThan(100);
		expect(hullAt(world, due - 0.1)!.pose.bodyId).toBe(binding.to);
		expect(hullAt(world, due - 0.1)!.region).toBeUndefined();
	});

	test("ends the shortage at that arrival and not before", () => {
		const shortAt = (at: number) => {
			const { deficits } = advanceTo(world, at).galaxies[0];
			return Object.values(deficits).some((d) => JSON.stringify(d) !== "{}");
		};
		expect(shortAt(due - 1)).toBe(true);
		const before = rowOf(advanceTo(world, due - 1));
		expect(before.timeline?.outcome).toBeUndefined();
		const after = rowOf(advanceTo(reload(world), due));
		expect(after).toMatchObject({
			resolvedAtS: due,
			timeline: { outcome: "recovered" },
		});
	});

	test("a stop beside a planet moves with that planet until the restart", () => {
		const planetAt = (at: number) =>
			makeSystem(failure.record, at).bodies.find((b) => b.kind === "planet")!;
		const { pos, id } = planetAt(binding.lossAtS);
		const beside = { ...pos, x: pos.x + 19_000 };
		const loss = { ...row.loss!, pos: beside };
		const startAtS = binding.lossAtS + 5_000;
		const from = resumedFlight(47, { binding, loss }, startAtS)(startAtS);
		const later = planetAt(startAtS).pos;
		expect(apart(later, pos)).toBeGreaterThan(1000);
		expect(from.pos.x - later.x).toBeCloseTo(19_000, 3);
		expect(from.pos.y).toBeCloseTo(later.y, 3);
		const world = failure.aided();
		rowOf(world).loss = loss;
		for (const at of [repaired, restart]) {
			const { pose } = hullAt(world, at)!;
			expect(pose.pos.x - planetAt(at).pos.x).toBeCloseTo(19_000, 3);
		}
		const lying = hullAt(world, restart);
		expect(lying!.pose.bodyId).toBe(id);
		expect(lying!.region).toBeUndefined();
	});

	test("flies around the planet that hides its station, and docks", () => {
		const { record } = failure;
		const place = makeSystem(record, restart);
		const planet = place.byId.get("planet-1")!;
		const station = place.byId.get("station-trade")!;
		const beyond = normalizeOr(sub(planet.pos, station.pos), planet.pos);
		const cruiseCache = new Map();
		const flight = (gameTime: number) =>
			resumeTrafficFlight({
				record,
				actor: carrierActor(47, binding),
				stationId: station.id,
				from: {
					pos: add(planet.pos, scale(beyond, 500_000)),
					nose: scale(beyond, -1),
					up: { x: 0, y: 1, z: 0 },
					chargeAu: 12,
					atS: restart,
				},
				gameTime,
				cruiseCache,
			});
		expect(flight(restart).phase).toBe("cruise");
		for (let at = restart; at < restart + 60; at += 0.1) {
			const { pos } = makeSystem(record, at).byId.get(planet.id)!;
			expect(apart(flight(at).pos, pos)).toBeGreaterThan(planet.radiusKm);
		}
		expect(flight(restart + 3_600)).toMatchObject({
			phase: "docked-away",
			destinationStationId: station.id,
		});
	});

	test("stays a target while it flies", () => {
		const going = contactAt(world, restart + 5)!;
		expect(going).toMatchObject({ kind: "wreck", condition: "operational" });
		const { vel } = poseAt(restart + 5);
		expect(length(vel)).toBeGreaterThan(1000);
	});
});
