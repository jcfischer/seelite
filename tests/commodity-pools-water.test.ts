import { describe, expect, test } from "bun:test";
import {
	accountOf,
	type CommodityAccount,
	type CommodityPool,
	encodeAccount,
	parseAccount,
} from "../src/commodity-pools";
import { newCommander } from "../src/station-commerce";
import { WATER } from "../src/water";

const dry = () => accountOf(newCommander("courier"));
const withWater = (over: Record<string, unknown>): CommodityAccount => {
	const a = dry();
	return {
		...a,
		pools: {
			...a.pools,
			[WATER]: { ...a.pools[WATER], ...over } as CommodityPool,
		},
	};
};

describe("the Water pool on the wire", () => {
	test("an empty one is left out and every earlier pool is written", () => {
		const names = Object.keys(encodeAccount(dry()).pools);
		expect(names).toHaveLength(17);
		expect(names).not.toContain(WATER);
		expect(parseAccount(encodeAccount(dry()))).toEqual(dry());
	});

	test("mass alone or cost alone is enough to write it", () => {
		for (const account of [
			withWater({ totalMass: 5n }),
			withWater({ unrecoveredCost: 5n }),
		]) {
			const encoded = encodeAccount(account);
			expect(Object.keys(encoded.pools)).toHaveLength(18);
			expect(parseAccount(encoded)).toEqual(account);
		}
	});

	test("a missing earlier pool or an unknown one is refused", () => {
		const encoded = encodeAccount(withWater({ totalMass: 5n }));
		const { Food, ...short } = encoded.pools;
		expect(() => parseAccount({ ...encoded, pools: short })).toThrow(
			/pool catalogue mismatch/,
		);
		expect(() =>
			parseAccount({ ...encoded, pools: { ...encoded.pools, Ice: Food } }),
		).toThrow(/pool catalogue mismatch/);
	});
});
