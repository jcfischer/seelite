import { expect, test } from "bun:test";
import { recordBeaconSweep, shipmentLead } from "../src/missing-shipment-clues";
import { fnv1a } from "../src/rng";
import {
	newCommanderRecord,
	parseSave,
	serializeSave,
} from "../src/save-envelope";
import {
	replaceSystemReadings,
	type SweepReading,
	sweepSources,
} from "../src/system-sweep";
import { sweepPanel } from "../src/system-sweep-view";
import { identifyMissingShipment, type WorldState } from "../src/world-state";
import { incident } from "./helpers/shipment-incident";

const { binding, lost } = incident(47, 2);
const now = lost.gameTime;
const system = binding.system;

const sweep = (world: WorldState, readings: SweepReading[] = []) =>
	replaceSystemReadings(readings, sweepSources(world, 0, system), 0, system);
const beaconRows = (readings: SweepReading[], at: number) =>
	sweepPanel(readings, at, lost.seed, {
		fitted: true,
		flying: true,
		cruise: false,
		galaxyIndex: 0,
		systemIndex: system,
		visible: true,
		charge: null,
		status: "",
	}).rows.filter((r) => r.label === "Damaged beacon signal");

test("the beacon reading outlives identification until the next sweep", () => {
	const readings = sweep(lost);
	const heard = recordBeaconSweep(lost, 0, system, now);
	const region = shipmentLead(heard, 0)!.region;
	const row = {
		id: `sweep:0:${system}:beacon`,
		label: "Damaged beacon signal",
		region,
	};
	expect(beaconRows(readings, now + 5)).toEqual([{ ...row, age: "5s ago" }]);
	expect(readings[0].id).toBe(row.id);

	const identified = identifyMissingShipment(heard, 0, now + 10, "flown");
	expect(shipmentLead(identified, 0)).toBeNull();
	expect(beaconRows(readings, now + 20)).toEqual([{ ...row, age: "20s ago" }]);

	const next = sweep({ ...identified, gameTime: now + 30 }, readings);
	expect(beaconRows(next, now + 30)).toEqual([]);
});

test("only the lost shipment's own system hears a beacon", () => {
	const heard = (readings: SweepReading[]) =>
		readings.filter((r) => r.kind === "beacon");
	expect(heard(sweepSources(lost, 0, system + 1))).toEqual([]);
	expect(heard(sweepSources(lost, 1, system))).toEqual([]);
	expect(heard(sweepSources(incident(47, 2).reserved, 0, system))).toEqual([]);
});

const commander = () => ({
	...newCommanderRecord("courier"),
	sweepReadings: sweep(lost),
});

test("the save round-trip keeps the beacon reading", () => {
	const record = commander();
	const loaded = parseSave(serializeSave({ world: lost, commander: record }));
	expect(loaded.commander.sweepReadings).toEqual(record.sweepReadings);
});

const resealed = (edit: (body: any) => void) => {
	const { integrity: _, ...body } = JSON.parse(
		JSON.stringify(serializeSave({ world: lost, commander: commander() })),
	);
	edit(body);
	return { ...body, integrity: fnv1a(JSON.stringify(body)) };
};
const beaconIn = (body: any) =>
	body.commander.sweepReadings.find((r: any) => r.kind === "beacon");

test("a version 23 save cannot carry a beacon reading", () => {
	expect(() =>
		parseSave(
			resealed((body) => {
				body.saveSchemaVersion = 23;
			}),
		),
	).toThrow("system sweep");
});

test.each([
	["another subject", { id: `sweep:0:${system}:other` }],
	["another region kind", { region: { kind: "system-space" } }],
])("a beacon reading with %s is refused", (_, change) => {
	expect(() =>
		parseSave(resealed((body) => Object.assign(beaconIn(body), change))),
	).toThrow("system sweep");
});

test.each([
	["an unknown anchor", { anchorId: "nowhere" }],
	["a negative band", { loKm: -1 }],
	["a fractional edge", { loKm: 0.5 }],
	["an unsafe far edge", { hiKm: 2 ** 60 }],
	["an empty band", { loKm: 5, hiKm: 5 }],
	["a position", { pos: { x: 1, y: 2, z: 3 } }],
	["another kind", { kind: "point" }],
	["no fields", null],
])("a beacon area with %s is refused", (_, change) => {
	expect(() =>
		parseSave(resealed((body) => Object.assign(beaconIn(body).region, change))),
	).toThrow("system sweep");
});

test("only a beacon reading may name a beacon area", () => {
	expect(() =>
		parseSave(
			resealed((body) => {
				const row = body.commander.sweepReadings.find(
					(r: any) => r.kind === "pressure",
				);
				row.region = beaconIn(body).region;
			}),
		),
	).toThrow("system sweep");
});
