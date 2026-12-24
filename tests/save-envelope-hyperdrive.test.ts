import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { fittingValue } from "../src/loadout";
import { fnv1a } from "../src/rng";
import { parseSave, serializeSave } from "../src/save-envelope";
import { transactAtStation } from "../src/station-commerce";
import { input } from "./helpers/long-range-tank";

const HYPERDRIVE = "Galactic Hyperdrive";

describe("a version-12 save that holds the hyperdrive", () => {
	const raw = () =>
		JSON.parse(
			readFileSync(
				new URL(
					"./fixtures/save-v12-galactic-hyperdrive.json",
					import.meta.url,
				),
				"utf8",
			),
		);

	test("the fixture lists it as equipment, as a recovered fitting and in a wreck", () => {
		const save = raw();
		expect(save.saveSchemaVersion).toBe(12);
		expect(save.commander.state.ownedEquipment).toEqual([
			"Fuel Scoops",
			HYPERDRIVE,
		]);
		expect(save.commander.state.recoveredFittings).toEqual([
			{ id: HYPERDRIVE, tonnes: 1 },
		]);
		expect(save.commander.state.credits).toBe(1234);
	});

	test("it loads and the fitted one refunds 5,000 Cr", () => {
		const { state } = parseSave(raw()).commander;
		expect(state.credits).toBe(1234 + 5000);
		expect(Object.values(state.loadout).map((m) => m.module)).toContain(
			"fuel-scoop",
		);
	});

	test("the recovered one keeps its value, sells for 90% and cannot be fitted", () => {
		const { state } = parseSave(raw()).commander;
		expect(state.recoveredFittings).toEqual([{ id: HYPERDRIVE, tonnes: 1 }]);
		expect(fittingValue(state.recoveredFittings![0])).toBe(5000);
		const sold = transactAtStation(
			input(state, { type: "sell-recovered", index: 0 }),
		);
		expect(sold.accepted).toBe(true);
		expect(sold.commander.credits).toBe(6234 + 4500);
		for (const slot of [undefined, "flex"])
			expect(
				transactAtStation(
					input(state, { type: "fit-recovered", index: 0, slot }),
				).reason,
			).toBe("equipment-unavailable");
	});

	test("the wreck that carries it loads, and the save round-trips", () => {
		const save = parseSave(raw());
		expect(
			save.world.galaxies[0].deathWreck?.containers.map((c) => c.id),
		).toEqual([HYPERDRIVE, HYPERDRIVE]);
		expect(parseSave(serializeSave(save))).toEqual(save);
	});

	test("a recovered fitting no build ever sold is still refused", () => {
		const { integrity: _, ...body } = raw();
		body.commander.state.recoveredFittings[0].id = "Unknown Fitting";
		const edited = { ...body, integrity: fnv1a(JSON.stringify(body)) };
		expect(() => parseSave(edited)).toThrow(/recoveredFittings/);
	});
});
