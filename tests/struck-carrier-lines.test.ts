import { beforeEach, describe, expect, test } from "bun:test";
import { carrierKey } from "../src/carrier-key";
import { carrierName } from "../src/carrier-name";
import * as standing from "../src/carrier-standing";
import { offenceExit } from "../src/carrier-hit";
import * as charge from "../src/charge-notice";
import * as distress from "../src/distress";
import { gameWith } from "./lib/game-methods";

const SEED = 47;
const INSTANCE = 3;
const actor = {
	key: carrierKey(2, "station-trade/tr-0"),
	callsign: "Porter TR-01",
};
const NAME = carrierName(SEED, actor.key, INSTANCE);

let game: any;
beforeEach(() => {
	game = gameWith(
		[
			"chargeTrafficOffence",
			"drawnName",
			"hailTrafficCarrier",
			"keepHail",
			"hailRailValue",
		],
		{
			...charge,
			...distress,
			...standing,
			carrierName,
			offenceExit,
			carrierStanding: () => "clean",
			chargeOffence: (world: unknown) => ({ world, heat: 13 }),
			CHARGE_LOG_KEEP: 8,
			HAIL_LOG_KEEP: 8,
		},
	);
	Object.assign(game, {
		hails: [],
		charges: [],
		hailed: new Map(),
		leg: { charged: { text: "", left: 0 }, lastExit: "" },
		trafficEngagements: new Map([[actor.key, {}]]),
		world: { gameTime: 90, system: { record: { galaxy: 0 } } },
		trafficHomeRecord: () => ({ seed: SEED }),
		carrierCondition: () => ({ instanceOrdinal: INSTANCE }),
		offenceFacts: () => ({}),
		adoptWorld() {},
		consoleNotify() {},
		sayComms() {},
	});
});

describe("a struck carrier has one name (T18, T35)", () => {
	test("its hail and the rail give the name on the glass label", () => {
		game.hailTrafficCarrier(actor);
		expect(game.hails[0].line.text).toBe(`${NAME} to you: cease fire!`);
		expect(game.hailRailValue()).toBe(NAME);
	});

	test("the charge gives it on the glass and in Events", () => {
		game.chargeTrafficOffence(
			{ kind: "offence", offence: "assault", act: "sustained fire" },
			actor,
			{},
			{},
		);
		expect(game.leg.charged.text).toBe(
			`CHARGED  SUSTAINED FIRE ON ${NAME.toUpperCase()}`,
		);
		expect(game.charges[0].text).toBe(
			`${NAME} — sustained fire, charged as an offence`,
		);
		expect(game.leg.lastExit).toBe(
			`${NAME} — sustained fire on a citizen, and that is an offence`,
		);
	});

	test("a line already said keeps its name when a new ship takes the slot", () => {
		game.hailTrafficCarrier(actor);
		game.carrierCondition = () => ({ instanceOrdinal: INSTANCE + 1 });
		expect(game.hailRailValue()).toBe(NAME);
	});
});
