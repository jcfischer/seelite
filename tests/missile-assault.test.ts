import { describe, expect, test } from "bun:test";
import type { HullId } from "../src/hull";
import { legalStandingAt, OFFENCE_HEAT, type Standing } from "../src/legal";
import { PLAYER_SHIP_ID } from "../src/sim";
import {
	type CarrierHitGame,
	carrierHitGame,
	carrierWith,
	START_S,
} from "./lib/carrier-hit-game";

const BEAM = 1.5;

const at = (hull: HullId, standing: Standing = "clean") =>
	carrierHitGame(carrierWith(hull, standing));

const law = ({ game }: CarrierHitGame) =>
	game.commerceWorld.galaxies[0].legalStatus;

const count = ({ heard }: CarrierHitGame, kind: string) =>
	heard.filter((e) => Object.hasOwn(e as object, kind)).length;

describe("a missile the pilot lands on a law-abiding carrier is assault (node #1681)", () => {
	for (const hull of ["carrier", "dreadnought", "voyager"] as const)
		test(`one hit charges, though the shields of a ${hull} absorb it`, async () => {
			const run = await at(hull);
			run.missile();
			const { game, heard } = run;
			expect(run.fight().condition.hull).toBe(run.fight().condition.hullMax);
			expect(law(run).heat).toBe(OFFENCE_HEAT.assault);
			expect(law(run).assaulted).toHaveLength(1);
			expect(law(run).witnesses).toHaveLength(1);
			expect(legalStandingAt(law(run), START_S)).toBe("wanted");
			const name = game.hails[0].name;
			expect(game.hails[0].line.text).toBe(`${name} to you: cease fire!`);
			expect(game.leg.charged.text).toBe(
				`CHARGED  MISSILE HIT ON ${name.toUpperCase()}`,
			);
			expect(game.charges.map((c: { text: string }) => c.text)).toEqual([
				`${name} — missile hit, charged as an offence`,
			]);
			expect(heard.filter((e) => "notify" in (e as object))).toEqual([
				{ notify: ["message", "hail"] },
				{ notify: ["bad"] },
			]);
			expect(count(run, "adopt")).toBe(1);
		});

	test("once per carrier: neither a second missile nor sustained fire adds to it", async () => {
		const run = await at("carrier");
		run.missile();
		run.missile();
		expect(law(run).heat).toBe(OFFENCE_HEAT.assault);
		for (let i = 0; i < 24; i++) run.gun(BEAM);
		expect(law(run).heat).toBe(OFFENCE_HEAT.assault);
		expect(run.game.charges).toHaveLength(1);
		run.game.trafficEngagements.clear();
		run.missile();
		expect(law(run).heat).toBe(OFFENCE_HEAT.assault);
	});

	test("nor does a missile after the gun's five seconds", async () => {
		const run = await at("carrier");
		for (let i = 0; i < 20; i++) run.gun(BEAM);
		const { heat } = law(run);
		expect(heat).toBe(OFFENCE_HEAT.assault);
		run.missile();
		expect(law(run).heat).toBe(heat);
		expect(run.game.charges).toHaveLength(1);
	});

	test("an incident still costs its largest rung", async () => {
		const struck = await at("freighter");
		struck.missile();
		expect(law(struck).heat).toBe(OFFENCE_HEAT.struck);
		struck.missile();
		expect(law(struck).heat).toBe(OFFENCE_HEAT.destroyed);
		expect(struck.game.charges).toHaveLength(1);
		const killed = await at("courier");
		killed.missile();
		expect(killed.fight()).toBeUndefined();
		expect(law(killed).heat).toBe(OFFENCE_HEAT.destroyed);
	});

	test("after a hull strike that was already charged it adds nothing", async () => {
		const run = await at("carrier");
		run.gun(BEAM);
		run.condition({ fore: 0, aft: 0 });
		run.gun(BEAM);
		run.condition({ fore: 5_000, aft: 5_000 });
		const { heat } = law(run);
		expect(heat).toBe(OFFENCE_HEAT.struck);
		run.missile();
		expect(law(run).heat).toBe(heat);
		expect(run.game.charges).toEqual([]);
	});
});

describe("what a missile does not charge", () => {
	for (const standing of ["wanted", "fugitive"] as const)
		test(`a hit on a ${standing} carrier is lawful`, async () => {
			const run = await at("carrier", standing);
			run.missile();
			expect(law(run).heat).toBe(0);
			expect(law(run).assaulted).toEqual([]);
			expect(run.game.charges).toEqual([]);
			expect(run.game.hails).toEqual([]);
			expect(run.game.leg.charged.text).toBe("");
		});

	for (const hull of ["carrier", "freighter", "courier"] as const)
		test(`one the pilot did not fire at a ${hull} is not theirs`, async () => {
			const run = await at(hull);
			run.missile({ shooterName: "Lethargy One" });
			expect(law(run)).toEqual({
				heat: 0,
				updatedAt: law(run).updatedAt,
				witnesses: [],
				assaulted: [],
			});
			expect(run.game.charges).toEqual([]);
			expect(run.game.hails).toEqual([]);
		});

	test("a collision with the pilot stays free", async () => {
		const run = await at("carrier");
		run.impact([{ with: PLAYER_SHIP_ID, damage: 240 }]);
		expect(law(run).heat).toBe(0);
		expect(run.game.charges).toEqual([]);
	});
});
