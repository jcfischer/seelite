import { beforeEach, describe, expect, test } from "bun:test";
import { carrierKey } from "../src/carrier-key";
import { carrierName } from "../src/carrier-name";
import { destructionText } from "../src/death-cost";
import { gameWith } from "./lib/game-methods";

const actor = {
	key: carrierKey(2, "station-trade/tr-0"),
	callsign: "Porter TR-01",
};
const seed = 47;
const instance = 3;
const name = carrierName(seed, actor.key, instance);
let game: any;

beforeEach(() => {
	game = gameWith(["applyCarrierConsequence", "fleetName", "drawnName"], {
		carrierName,
	});
	Object.assign(game, {
		leg: { encounter: { slot: { key: "raider:0" }, name: "Raider 01" } },
		trafficActorByKey: (key: string) => (key === actor.key ? actor : null),
		trafficHomeRecord: () => ({ seed }),
		carrierCondition: () => ({ instanceOrdinal: instance }),
	});
});

describe("the ship named by a death", () => {
	test("return fire passes the glass label's current drawn name to damage", () => {
		let cause: Parameters<typeof destructionText>[0] | undefined;
		game.takeDamage = (
			_amount: number,
			_side: string,
			_reason: string,
			value: typeof cause,
		) => {
			cause = value;
		};
		game.applyCarrierConsequence(
			{ kind: "return-fire", amount: 10, side: "fore" },
			actor,
			{},
			{},
		);
		expect(cause).toEqual({ kind: "gunfire", name });
		expect(destructionText(cause!)).toBe(`Shot down by ${name}.`);
	});

	test("a collision names the carrier's current instance as the glass does", () => {
		expect(game.fleetName(actor.key)).toBe(name);
		expect(
			destructionText({
				kind: "ship-collision",
				name: game.fleetName(actor.key),
			}),
		).toBe(`Collided with ${name}.`);
		game.carrierCondition = () => ({ instanceOrdinal: instance + 1 });
		expect(game.fleetName(actor.key)).toBe(
			carrierName(seed, actor.key, instance + 1),
		);
	});

	test("a raider keeps its encounter name and an unknown ship keeps its fallback", () => {
		expect(game.fleetName("raider:0")).toBe("Raider 01");
		expect(game.fleetName("unknown")).toBe("a ship");
	});
});
