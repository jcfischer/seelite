import { describe, expect, test } from "bun:test";
import { handOverEnvelope } from "../src/holdings";
import {
	quoteShipmentClaim,
	shipmentHandoffs,
	type ShipmentStep,
} from "../src/missing-shipment-handoff";
import { memoryIncidentId } from "../src/missing-shipment-rows";
import { newCommanderRecord } from "../src/save-envelope";
import { shotDown } from "../src/shot-freighter";
import {
	advanceTo,
	freeAttacked,
	identifyMissingShipment,
	type WorldState,
} from "../src/world-state";
import {
	armed,
	begun,
	binding,
	due,
	near,
	onset,
	record,
	reload,
	rowOf,
	step,
} from "./helpers/attack-steps";

/** https://github.com/jcfischer/seelite/issues/1664 */
const port = {
	galaxy: 0,
	system: binding.system,
	stationId: binding.to,
	hostile: false,
};
const pilot = { freeT: 5, jumpRangeLy: 7 };
const report = (world: WorldState) =>
	shipmentHandoffs(world, port, world.gameTime, pilot);
const early = shotDown(
	{ ...armed, gameTime: (binding.departureAtS + onset) / 2 },
	record,
	{
		key: binding.key,
		instance: binding.instance,
		pos: { x: 5e6, y: -4e6, z: 3e6 },
	},
).world;

function rescued(world: WorldState): WorldState {
	const at = world.gameTime;
	const incidentId = memoryIncidentId({ binding });
	const seen = structuredClone(
		identifyMissingShipment(world, 0, incidentId, at, "visual"),
	);
	for (const item of Object.values(rowOf(seen).items)) item.state = "held";
	let next = reload(quoteShipmentClaim(seen, 0, port, at, () => 20));
	const commander = newCommanderRecord("courier", {
		systemIndex: binding.system,
	});
	const steps: ShipmentStep[] = ["pod", "cargo", "recorder"];
	for (const item of [...steps, "passage-decline"] as const) {
		expect(report(next)[0]?.closedAtS).toBeUndefined();
		const transfer = { galaxy: 0, incidentId, item, port } as Parameters<
			typeof handOverEnvelope
		>[1];
		next = reload(handOverEnvelope({ world: next, commander }, transfer).world);
	}
	return next;
}

describe("a freighter under attack", () => {
	test.each([
		["the pirates destroyed", () => advanceTo(begun, due)],
		["the pilot destroyed", () => early],
	])("that %s ends in one past line", (_, lose) => {
		const world = rescued(lose());
		expect(report(world)).toEqual([
			expect.objectContaining({
				closedAtS: world.gameTime,
				lines: [
					`Closed at ${Math.round(world.gameTime)} s: the freighter was lost. You brought the survivor to safety, returned 1 t of ${binding.good} and handed in the flight recorder.`,
				],
				actions: [],
			}),
		]);
	});

	test("that the pilot saved asks for nothing, before or after it arrives", () => {
		const taken = step(begun, onset + 100, near);
		const freed = freeAttacked(taken, 0, rowOf(taken), onset + 150);
		const { arrivesAtS } = rowOf(freed).attack!;
		const home = advanceTo(freed, arrivesAtS! + 1);
		expect(rowOf(home).resolvedAtS).toBe(arrivesAtS!);
		for (const world of [freed, home]) expect(report(world)).toEqual([]);
	});
});
