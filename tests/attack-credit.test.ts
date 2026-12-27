import { describe, expect, test } from "bun:test";
import { FLEE_HULL_FRACTION } from "../src/combat-enemy";
import { pilotStruck } from "../src/incident-attack";
import { PLAYER_SHIP_ID } from "../src/sim";
import { advanceTo, parseWorld, serializeWorld } from "../src/world-state";
import { attackedGame } from "./lib/attack-game";

/** https://github.com/jcfischer/seelite/issues/1720 */
const flown = () => attackedGame({ entries: ["landMissile", "landFleet"] });
type Flown = Awaited<ReturnType<typeof flown>>;

const wear = ({ game }: Flown, hull: number) => {
	const { encounter } = game.leg;
	const { raider } = encounter;
	const condition = { ...raider.condition, fore: 0, aft: 0, hull };
	game.leg.encounter = { ...encounter, raider: { ...raider, condition } };
};
const critical = ({ game }: Flown) =>
	(game.leg.encounter.raider.condition.hullMax * FLEE_HULL_FRACTION) / 2;
const missile = ({ game }: Flown) => {
	const { slot, raider } = game.leg.encounter;
	const { pos, vel } = raider.flight.ship;
	const target = { id: slot.key, pos, vel, radiusKm: 0.05 };
	game.landMissile({ targetId: slot.key, pos: game.world.ship.pos }, target);
};
const collide =
	(other: string) =>
	({ game }: Flown) => {
		const { slot, raider } = game.leg.encounter;
		const impact = { with: other, damage: 5, side: "fore" };
		const { ship } = raider.flight;
		game.landFleet([{ id: slot.key, ...ship, impacts: [impact] }], [{}]);
	};
const outcome = ({ game, row }: Flown) => {
	expect(row().phase).toBe("freed");
	expect(game.leg.attackSite).toBeNull();
	return pilotStruck(row().attack!.scene!);
};

describe("a raider destroyed in one blow", () => {
	test.each<[string, (f: Flown) => void, boolean]>([
		["by the pilot's gun", (f) => f.hitRaider(), true],
		["by the pilot's missile", missile, true],
		["by the pilot's hull", collide(PLAYER_SHIP_ID), true],
		["by a planet alone", collide("planet-1"), false],
	])("%s", async (_, blow, credited) => {
		const flight = await flown();
		wear(flight, 0.5);
		blow(flight);
		expect(outcome(flight)).toBe(credited);
	});
});

describe("a raider that runs", () => {
	const runs = async (before: (f: Flown) => void) => {
		const flight = await flown();
		before(flight);
		wear(flight, critical(flight));
		flight.fly(200, () => !flight.game.leg.encounter);
		return outcome(flight);
	};

	test("was driven off by a pilot who hit it", async () => {
		expect(await runs((f) => f.hitRaider())).toBe(true);
	});

	test("was driven off when the pilot is in cruise by then", async () => {
		const left = (f: Flown) => {
			f.hitRaider();
			f.game.leg.regime = "cruise";
			f.fly(1);
			expect(f.game.leg.attackSite.provoked).toBe(false);
		};
		expect(await runs(left)).toBe(true);
	});

	test("was not when the pilot only watched", async () => {
		expect(await runs(() => {})).toBe(false);
	});
});

test("the hit is in a save made during the fight", async () => {
	const flight = await flown();
	const saved = () => {
		const { world } = flight.game.saveEnvelope();
		return parseWorld(JSON.parse(JSON.stringify(serializeWorld(world))));
	};
	const scene = () => saved().galaxies[0].missingShipments[0].attack!.scene!;
	expect(scene()).not.toHaveProperty("struck");
	flight.hitRaider();
	expect(scene().struck).toBe(true);
	flight.game.commerceWorld = advanceTo(saved(), flight.game.world.gameTime);
	flight.game.leg.attackSite = null;
	flight.game.leg.encounter = null;
	flight.game.openAttackSite();
	expect(flight.game.leg.attackSite.struck).toBe(true);
});
