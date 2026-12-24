import { incidentIdOf } from "./helpers/shipment-incident";
import { expect, test } from "bun:test";
import {
	recordBeaconSweep,
	shipmentLeads,
} from "../src/missing-shipment-clues";
import { fnv1a } from "../src/rng";
import {
	newCommanderRecord,
	parseSave,
	SAVE_SCHEMA_VERSION,
	serializeSave,
} from "../src/save-envelope";
import {
	parseSweepReadings,
	replaceSystemReadings,
	type SweepReading,
	sweepSources,
} from "../src/system-sweep";
import { generateContents } from "../src/system";
import {
	sweepPanel,
	sweepRegionLabel,
	sweepRowLabel,
} from "../src/system-sweep-view";
import { identifyMissingShipment, type WorldState } from "../src/world-state";
import { incident } from "./helpers/shipment-incident";

const { record, binding, lost } = incident(47, 2);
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
	const region = (shipmentLeads(heard, 0)[0] ?? null)!.region;
	const row = {
		id: `sweep:0:${system}:beacon`,
		label: "Damaged beacon signal",
		region,
	};
	expect(beaconRows(readings, now + 5)).toEqual([{ ...row, age: "5s ago" }]);
	expect(readings[0].id).toBe(row.id);

	const identified = identifyMissingShipment(
		heard,
		0,
		incidentIdOf(heard, 0),
		now + 10,
		"flown",
	);
	expect(shipmentLeads(identified, 0)[0] ?? null).toBeNull();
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

const resealed = (edit: (body: any) => void, world: WorldState = lost) => {
	const { integrity: _, ...body } = JSON.parse(
		JSON.stringify(serializeSave({ world, commander: commander() })),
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

test("a version 23 swept clue loads without gaining a beacon reading", () => {
	const heard = recordBeaconSweep(lost, 0, system, now);
	const raw = resealed((body) => {
		body.saveSchemaVersion = 23;
		body.commander.sweepReadings = body.commander.sweepReadings.filter(
			(r: any) => r.kind !== "beacon",
		);
	}, heard);
	const loaded = parseSave(raw);
	expect(shipmentLeads(loaded.world, 0)[0] ?? null).toEqual(
		shipmentLeads(heard, 0)[0] ?? null,
	);
	expect(
		(shipmentLeads(loaded.world, 0)[0] ?? null)?.sources.map((s) => s.channel),
	).toEqual(["sweep"]);
	expect(loaded.commander.sweepReadings).toEqual(
		sweep(lost).filter((r) => r.kind !== "beacon"),
	);
});

test.each([
	["another subject", { id: `sweep:0:${system}:other` }],
	["another galaxy's id", { id: `sweep:1:${system}:beacon` }],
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
	const raw = resealed((body) => {
		const row = beaconIn(body);
		row.region = change && { ...row.region, ...change };
	});
	expect(() => parseSave(raw)).toThrow("system sweep");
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

test("a beacon band may start at its anchor", () => {
	const raw = resealed((body) => {
		beaconIn(body).region.loKm = 0;
	});
	expect(parseSave(raw).commander.sweepReadings[0].region).toMatchObject({
		loKm: 0,
	});
});

test("a ledger covering every system of a galaxy loads, and a non-list does not", () => {
	const readings = Array.from({ length: 256 }, (_, i) =>
		sweepSources(lost, 0, i),
	).flat();
	expect(readings.length).toBeGreaterThan((8 * 256) / 8);
	expect(parseSweepReadings(readings, lost, SAVE_SCHEMA_VERSION)).toEqual(
		readings,
	);
	expect(() => parseSweepReadings({}, lost, SAVE_SCHEMA_VERSION)).toThrow(
		"system sweep",
	);
});

test("a station region is named for its station, not as a beacon area", () => {
	const station = generateContents(record).stations[0];
	const reading: SweepReading = {
		...sweep(lost)[0],
		kind: "relay",
		region: { kind: "station-surrounds", stationId: station.id },
	};
	expect(sweepRegionLabel(reading, lost.seed)).toBe(
		`Surrounds of ${station.name}`,
	);
});

test("only a complete belt field subject points pilots to Navigation", () => {
	const field: SweepReading = {
		id: `sweep:0:${system}:field-13`,
		galaxyIndex: 0,
		systemIndex: system,
		source: "own-sensors",
		kind: "field",
		region: { kind: "system-space" },
		observedAt: now,
	};
	expect(sweepRowLabel(field)).toBe("Belt site charted");
	expect(sweepRegionLabel(field, lost.seed)).toBe(
		record.name + " · See Navigation",
	);
	for (const subject of ["field-01", "other-field-13"]) {
		const other = { ...field, id: `sweep:0:${system}:${subject}` };
		expect(sweepRowLabel(other)).toBe("Rare asteroid field signal");
		expect(sweepRegionLabel(other, lost.seed)).toBe(
			record.name + " · unsettled system space",
		);
	}
	expect(sweepRowLabel({ ...field, kind: "wreck" })).toBe(
		"Salvage wreck signal",
	);
});
