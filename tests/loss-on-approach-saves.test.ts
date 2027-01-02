import { fnv1a } from "../src/rng";
import { describe, expect, test } from "bun:test";
import { generateGalaxy } from "../src/galaxy";
import { deliveryDueS } from "../src/incident-time";
import { anchorFor } from "../src/incident-resume";
import {
	recordCarrierRelay,
	shipmentLeads,
} from "../src/missing-shipment-clues";
import {
	identifyShipmentWreck,
	missingShipmentWreck,
} from "../src/missing-shipment-wreck";
import { recordBeaconSweep } from "../src/missing-shipment-clues";
import { STOCK_SCOOP } from "../src/raider-wreck";
import { makeSystem } from "../src/sim";
import { placeBodies } from "../src/system";
import { TRAFFIC_STATION_EXCLUSION_KM } from "../src/station-traffic";
import { dot, length, normalizeOr, sub } from "../src/vec3";
import {
	advanceTo,
	parseWorld,
	serializeWorld,
	type WorldState,
} from "../src/world-state";
import saves from "./fixtures/loss-on-approach-saves.json";
import { offerAid } from "./helpers/offer-aid";
import { carriers } from "./helpers/shipment-incident";

/** Saves written by the code before losses lay on the route.
 *  https://github.com/jcfischer/seelite/issues/1661 */
const galaxy = generateGalaxy(47, 0);
const load = (save: unknown): WorldState => parseWorld(structuredClone(save));
const written = (world: WorldState) => {
	const current = serializeWorld(world);
	expect(parseWorld(current)).toEqual(world);
	const { integrity, ...body } = JSON.parse(JSON.stringify(current));
	body.worldGeneratorVersion = 11;
	return { ...body, integrity: fnv1a(JSON.stringify(body)) };
};
const rowOf = (world: WorldState) => world.galaxies[0].missingShipments[0];
const hullAt = (world: WorldState, at = world.gameTime) =>
	missingShipmentWreck(
		world,
		makeSystem(galaxy.systems[rowOf(world).binding.system], at),
		at,
	);
const { piracy, failure } = saves;
const helped = [failure.system18, failure.system55];

test.each([
	["scheduled", piracy.scheduled],
	["lost", piracy.lost],
	["disabled", failure.system18.disabled],
	["helped", failure.system18.helped],
	["disabled in another system", failure.system55.disabled],
	["helped in another system", failure.system55.helped],
])("a %s freighter loads and saves unchanged", (_what, save) => {
	const world = load(save);
	expect(written(world)).toEqual(save as never);
	expect(rowOf(world).binding.enRoute).toBeUndefined();
});

test("a scheduled loss still happens at its old place", () => {
	const lost = advanceTo(load(piracy.scheduled), piracy.lost.gameTime);
	const expected = piracy.lost.galaxies[0].missingShipments![0];
	expect(rowOf(lost).loss).toEqual(expected.loss as never);
	expect(hullAt(lost)!.region).toBeUndefined();
	expect(hullAt(lost)!.solidAt(lost.gameTime)).toBe(true);
});

test("its clues still name the final approach", () => {
	const lost = load(piracy.lost);
	const at = lost.gameTime;
	const place = { galaxy: 0, system: 2, carriers };
	const region = (world: WorldState) => shipmentLeads(world, 0)[0].region;
	expect(region(recordCarrierRelay(lost, place, at))).toBe(
		"Final approach to ZAERERLE, 36–67 km from ZAERERLE",
	);
	expect(region(recordBeaconSweep(lost, 0, 2, at))).toBe(
		"Damaged beacon area, 39–50 km from ZAERERLE",
	);
});

test("a place the old rule never drew is refused", () => {
	for (const change of [
		(b: any) => (b.enRoute = true),
		(b: any) => (b.enRoute = false),
		(b: any) => (b.lossAtS += 1),
	]) {
		const save = structuredClone(piracy.scheduled);
		change(save.galaxies[0].missingShipments![0].binding);
		expect(() => parseWorld(save)).toThrow("missing shipment");
	}
});

describe("a freighter disabled on its approach", () => {
	const { disabled, dueAtS } = failure.system18;

	test("can still be found, helped and seen to arrive", () => {
		const world = load(disabled);
		const at = world.gameTime;
		const system = makeSystem(galaxy.systems[18], at);
		const { pos, vel } = hullAt(world)!.pose;
		const ship = { pos: { ...pos, x: pos.x + 0.06 }, vel };
		const found = identifyShipmentWreck(world, system, ship.pos, [], at);
		const aided = offerAid(found, system, ship, STOCK_SCOOP, at);
		expect(aided.answer).toBe("accepted");
		expect(written(aided.world)).toEqual(failure.system18.helped as never);
		const row = rowOf(aided.world);
		expect(deliveryDueS(row)).toBe(dueAtS);
		expect(rowOf(advanceTo(aided.world, dueAtS)).timeline?.outcome).toBe(
			"recovered",
		);
	});

	test.each(helped)("flies the same course as before", (it) => {
		const world = load(it.helped);
		for (const { atS, pos } of it.poses)
			expect(length(sub(hullAt(world, atS)!.pose.pos, pos))).toBeLessThan(1e-6);
	});

	test.each(helped)("never flies nearer than the corridor opens", (it) => {
		const world = load(it.helped);
		const { to, system } = rowOf(world).binding;
		for (let at = it.dueAtS - 60; at < it.dueAtS; at++) {
			const { contents } = makeSystem(galaxy.systems[system], at);
			const station = placeBodies(contents, at).find((b) => b.id === to)!;
			const { pose, damage, solidAt } = hullAt(world, at)!;
			expect(length(sub(pose.pos, station.pos))).toBeGreaterThan(
				TRAFFIC_STATION_EXCLUSION_KM,
			);
			expect(solidAt(at)).toBe(true);
			expect(damage).toBe(at > it.dueAtS - 60 ? "under-way" : "none");
		}
	});

	test("turns from the way it lay to the way it flies in a quarter minute", () => {
		const world = load(failure.system18.helped);
		const restart = dueAtS - 60;
		const { poseAt } = hullAt(world, restart + 1)!;
		const lay = poseAt(restart - 1);
		const offBy = (a: typeof lay.nose, b: typeof lay.nose) =>
			(Math.acos(Math.min(1, dot(a, b))) * 180) / Math.PI;
		expect(offBy(lay.nose, poseAt(restart + 0.05).nose)).toBeLessThan(2);
		const [a, b] = [poseAt(restart + 20), poseAt(restart + 20.01)];
		const flown = normalizeOr(sub(b.offset, a.offset), lay.nose);
		expect(offBy(a.nose, flown)).toBeLessThan(0.1);
		expect(offBy(a.nose, lay.nose)).toBeGreaterThan(5);
		const speed = length(sub(b.pos, a.pos)) / 0.01;
		expect(speed).toBeCloseTo(length(a.vel), 1);
	});

	test("lies at rest beside the station it was flying to", () => {
		const world = load(disabled);
		const { binding, loss } = rowOf(world);
		const { contents } = makeSystem(galaxy.systems[18], binding.lossAtS);
		const bodies = placeBodies(contents, binding.lossAtS);
		const { bodyId, offset } = anchorFor(bodies, loss!.pos, contents.star.id);
		expect(bodyId).toBe(binding.to);
		expect(hullAt(world)!.pose).toMatchObject({ bodyId, offset });
	});
});
