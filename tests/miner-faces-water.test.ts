import { expect, test } from "bun:test";
import { type MinerFaceState, minerFaceRows } from "../src/miner-faces";

const state = (waterT?: number): MinerFaceState => ({
	surveyDesignation: null,
	minedT: 12,
	waterT,
	holdLabel: "RAW ORE",
	holdUsedT: 12,
	holdCapacityT: 3000,
	fireGroup: "BUILT-IN DRILL",
	heatPercent: 20,
	energyPercent: 80,
	drill: {
		fine: null,
		block: null,
		gapM: 0.3,
		anchored: false,
		anchorWhy: "OK",
		feetOnRock: 4,
	},
});
const texts = (waterT?: number) =>
	minerFaceRows(state(waterT)).ore.map(([text]) => text);

test("the ore screen lists water only when some is aboard", () => {
	expect(texts(7)).toEqual(["ORE 12 T", "WATER 7 T", "RAW ORE 12/3000 T"]);
	expect(texts(0)).toEqual(["ORE 12 T", "RAW ORE 12/3000 T"]);
	expect(texts()).toEqual(["ORE 12 T", "RAW ORE 12/3000 T"]);
});
