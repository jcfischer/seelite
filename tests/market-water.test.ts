import { describe, expect, test } from "bun:test";
import {
	commodity,
	marketRow,
	marketStationOf,
	type StationTypeKey,
	WATER_PRICE_CR,
} from "../src/market";
import { WATER } from "../src/water";

const port = (type: StationTypeKey) =>
	marketStationOf(
		{ type, localCarrierId: `station-${type}`, blackMarket: false },
		47,
	);

describe("the Water market row", () => {
	test("is sell-only at a fixed price per station type", () => {
		expect(commodity(WATER).sellOnly).toBe(true);
		expect(WATER_PRICE_CR).toEqual({ refinery: 8, shipyard: 7, trade: 5 });
		for (const type of ["refinery", "shipyard", "trade"] as const) {
			const priceCr = WATER_PRICE_CR[type];
			expect(marketRow(commodity(WATER), 3, port(type), 500)).toStrictEqual({
				commodity: commodity(WATER),
				priceCr,
				unflooredPriceCr: priceCr,
				quantity: 0,
				priceOverflowed: false,
				floorFired: false,
			});
		}
	});
});
