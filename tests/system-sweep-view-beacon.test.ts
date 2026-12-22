import { expect, test } from "bun:test";
import {
	recordBeaconSweep,
	recordCarrierRelay,
	shipmentLead,
} from "../src/missing-shipment-clues";
import type { SweepReading } from "../src/system-sweep";
import { sweepPanel } from "../src/system-sweep-view";
import { carriers, incident } from "./helpers/shipment-incident";

const { binding, lost } = incident(47, 2);
const now = lost.gameTime;
const beacon = shipmentLead(
	recordBeaconSweep(lost, 0, binding.system, now),
	0,
)!;
const reading: SweepReading = {
	id: `sweep:0:${binding.system}:pressure`,
	galaxyIndex: 0,
	systemIndex: binding.system,
	kind: "pressure",
	source: "own-sensors",
	observedAt: now,
	region: { kind: "cruise-lanes" },
	strength: "light",
};
const panel = (
	over: Partial<Parameters<typeof sweepPanel>[3]> = {},
	readings: SweepReading[] = [],
) =>
	sweepPanel(readings, now + 5, 47, {
		fitted: true,
		flying: true,
		cruise: false,
		galaxyIndex: 0,
		systemIndex: binding.system,
		visible: true,
		charge: null,
		status: "",
		beacon,
		...over,
	});

test("the Sweep tab draws the beacon first, as a region with an age", () => {
	const rows = panel({}, [reading]).rows;
	expect(rows.map((r) => r.id)).toEqual(["shipment:beacon", reading.id]);
	expect(rows[0]).toEqual({
		id: "shipment:beacon",
		label: "Damaged beacon signal",
		region: beacon.region,
		age: "5s ago",
	});
});

test("a hidden tab draws no rows", () => {
	expect(panel({ visible: false }, [reading]).rows).toEqual([]);
});

test("another system's beacon is not drawn", () => {
	expect(panel({ systemIndex: binding.system + 1 }).rows).toEqual([]);
});

test("a lead the sweep never heard draws no beacon", () => {
	const relayed = recordCarrierRelay(
		lost,
		{ galaxy: 0, system: binding.system, carriers },
		now,
	);
	expect(panel({ beacon: shipmentLead(relayed, 0) }).rows).toEqual([]);
	expect(panel({ beacon: null }).rows).toEqual([]);
});

test("readings from another system or galaxy stay off the tab", () => {
	const elsewhere = [
		{ ...reading, id: "other-system", systemIndex: binding.system + 1 },
		{ ...reading, id: "other-galaxy", galaxyIndex: 1 },
	];
	expect(panel({ beacon: null }, [reading, ...elsewhere]).rows).toEqual([
		expect.objectContaining({ id: reading.id }),
	]);
});
