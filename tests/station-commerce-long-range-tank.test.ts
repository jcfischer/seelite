import { describe, expect, test } from "bun:test";
import { carriedModule, makeModule } from "../src/loadout";
import { marketStationOf } from "../src/market";
import {
	newCommanderRecord,
	parseSave,
	serializeSave,
} from "../src/save-envelope";
import { refusalSentence } from "../src/station-console";
import {
	type CommanderState,
	commanderFuelCapacityLy,
	hullOffer,
	type StationAction,
	transactAtStation,
} from "../src/station-commerce";
import { newWorld } from "../src/world-state";
import {
	buyInto,
	input,
	rich,
	TANK,
	withTank,
} from "./helpers/long-range-tank";

const NAME = "Long-Range Tank";

describe("a ship carries at most one", () => {
	const fitted = (): CommanderState => {
		const c = rich();
		return { ...c, loadout: { ...c.loadout, i1: TANK } };
	};
	const inHold = (): CommanderState => ({
		...rich(),
		recoveredFittings: [carriedModule(TANK)],
	});

	test("a second is refused with one fitted, in another slot or the same one", () => {
		for (const slot of ["flex", "i1"]) {
			const out = transactAtStation(input(fitted(), buyInto(slot)));
			expect(out.reason).toBe("one-per-ship");
		}
		expect(
			refusalSentence("one-per-ship", {
				freeT: 0,
				capacityT: 0,
				entrustedT: 0,
			}),
		).toBe("A ship carries only one of these.");
	});

	test("a second is refused with one in the hold, by either till", () => {
		expect(transactAtStation(input(inHold(), buyInto("flex"))).reason).toBe(
			"one-per-ship",
		);
		expect(
			transactAtStation(
				input(inHold(), { type: "buy-equipment", equipment: NAME }),
			).reason,
		).toBe("one-per-ship");
	});

	test("the one in the hold can be fitted, and a salvaged second cannot", () => {
		const fit: StationAction = {
			type: "fit-recovered",
			index: 0,
			slot: "flex",
		};
		expect(transactAtStation(input(inHold(), fit)).accepted).toBe(true);
		const both = { ...fitted(), recoveredFittings: [carriedModule(TANK)] };
		expect(transactAtStation(input(both, fit)).reason).toBe("one-per-ship");
	});

	test("an ordinary tank is not limited, fitted or in the hold", () => {
		const E1 = makeModule("fuel-tank", 1);
		const c = rich();
		const one = {
			...c,
			loadout: { ...c.loadout, i1: E1 },
			recoveredFittings: [carriedModule(E1)],
		};
		const second = transactAtStation(
			input(one, { type: "buy-module", slot: "flex", module: E1 }),
		);
		expect(second.reason).toBeNull();
		expect(second.commander.loadout.flex?.module).toBe("fuel-tank");
	});

	test("the first is sold with an empty hold or another fitting in it", () => {
		const carrying = {
			...rich(),
			recoveredFittings: [carriedModule(makeModule("fuel-tank", 1))],
		};
		for (const commander of [rich(), carrying])
			expect(
				transactAtStation(input(commander, buyInto("flex"))).commander.loadout
					.flex?.module,
			).toBe("long-range-tank");
	});

	test("other fittings in the hold do not hide the tank among them", () => {
		const mixed = {
			...rich(),
			recoveredFittings: [
				carriedModule(makeModule("fuel-tank", 1)),
				carriedModule(TANK),
			],
		};
		expect(transactAtStation(input(mixed, buyInto("flex"))).reason).toBe(
			"one-per-ship",
		);
	});

	test("the till has no price for a fitting it does not know", () => {
		const unknown = {
			...rich(),
			recoveredFittings: [{ id: "Unknown Fitting", tonnes: 1 }],
		};
		const out = transactAtStation(
			input(unknown, { type: "sell-recovered", index: 0 }),
		);
		expect(out.reason).toBe("equipment-unavailable");
	});
});

describe("losing the tank clamps the fuel", () => {
	test("removing it from a full courier leaves 7 LY", () => {
		const c = { ...withTank("courier"), fuelLy: 17.5 };
		const slot = Object.keys(c.loadout).find(
			(k) => c.loadout[k].module === "long-range-tank",
		)!;
		const out = transactAtStation(input(c, { type: "remove-module", slot }));
		expect(out.accepted).toBe(true);
		expect(out.commander.fuelLy).toBe(7);
	});

	test("moving to a smaller hull keeps the tank and clamps to that hull's 12.5 LY", () => {
		const c = { ...withTank("courier"), fuelLy: 17.5 };
		const offer = hullOffer(
			{
				...input(c, { type: "buy-hull", hull: "interceptor" }),
				station: marketStationOf(
					{
						type: "shipyard",
						localCarrierId: "station-shipyard",
						blackMarket: false,
					},
					1,
				),
			},
			"interceptor",
		);
		expect(offer.accepted).toBe(true);
		expect(commanderFuelCapacityLy(offer.commander)).toBe(12.5);
		expect(offer.commander.fuelLy).toBe(12.5);
	});

	test("a save keeps the tank and the fuel in it", () => {
		const record = newCommanderRecord("courier");
		const save = {
			world: newWorld(47),
			commander: {
				...record,
				state: {
					...record.state,
					loadout: { ...record.state.loadout, i1: TANK },
					fuelLy: 17.5,
				},
			},
		};
		const back = parseSave(JSON.parse(JSON.stringify(serializeSave(save))));
		expect(back.commander.state.loadout.i1).toEqual(TANK);
		expect(back.commander.state.fuelLy).toBe(17.5);
	});
});
