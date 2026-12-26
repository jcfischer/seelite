import { describe, expect, test } from "bun:test";
import { FLEE_HULL_FRACTION } from "../src/combat-enemy";
import { INCIDENT_ATTACK_S } from "../src/incident-attack";
import { TRAFFIC_DEMATERIALIZE_KM } from "../src/station-traffic";
import { add, length, sub, v3 } from "../src/vec3";
import {
	advanceTo,
	parseWorld,
	serializeWorld,
	type WorldState,
} from "../src/world-state";
import { attackedGame, binding, DT, rowOf } from "./lib/attack-game";

const nothing = () => {};

describe("a flight that ends during an attack", () => {
	test("a reset gives the attack back as the fight left it", async () => {
		const { game, victim, fly, row } = await attackedGame();
		const taken = row().attack!.scene!.freighter.condition;
		fly(100);
		const { condition } = victim();
		expect(condition).not.toEqual(taken);
		const at = game.world.gameTime;
		game.resetFlightToStart();
		expect(row().clock).toEqual({ sinceS: at, leftS: INCIDENT_ATTACK_S - 60 });
		expect(row().attack!.scene!.freighter.condition).toEqual(condition);
		expect(game.leg.encounter).toBeNull();
		expect(victim()).toBeUndefined();
	});

	test("the world a dying pilot leaves holds the fight as it was", async () => {
		const { game, victim, fly } = await attackedGame();
		fly(100);
		game.condition = { ...game.condition, hull: 0 };
		game.onDeath = nothing;
		game.noticeDestroyed({ kind: "gunfire", name: "x" });
		expect(game.dead).toBe(true);
		const { world } = game.saveEnvelope();
		const kept = rowOf(
			parseWorld(JSON.parse(JSON.stringify(serializeWorld(world)))),
		);
		expect(kept.attack!.scene!.freighter.condition).toEqual(victim().condition);
	});
});

describe("the raider once its freighter is gone", () => {
	const killed = async () => {
		const flown = await attackedGame();
		flown.fly(INCIDENT_ATTACK_S * 2, () => {
			if (flown.row().phase === "attacked") flown.beside(3);
			return flown.row().phase === "lost";
		});
		expect(flown.row().phase).toBe("lost");
		expect(flown.heard).toEqual([binding.key]);
		return flown;
	};

	test("runs from a pilot who leaves it alone", async () => {
		const { game, heard, fly } = await killed();
		fly(200, () => !game.leg.encounter);
		expect(game.leg.encounter).toBeNull();
		expect(heard).not.toContain("pilot hit");
	});

	test("turns on a pilot who shoots it", async () => {
		const { game, heard, fly, hitRaider } = await killed();
		fly(1);
		expect(game.leg.encounter.raider.flight.phase).toBe("flee");
		hitRaider();
		expect(game.raiderHuntsPilot()).toBe(true);
		fly(120, () => heard.includes("pilot hit"));
		expect(heard).toContain("pilot hit");
	});
});

describe("a raider beaten before its time is up", () => {
	const beaten = async (from: (flown: Flown) => void) => {
		const flown = await attackedGame();
		const { game } = flown;
		from(flown);
		const { raider } = game.leg.encounter;
		const hull = (raider.condition.hullMax * FLEE_HULL_FRACTION) / 2;
		game.leg.encounter = {
			...game.leg.encounter,
			raider: { ...raider, condition: { ...raider.condition, hull } },
		};
		flown.fly(game.leg.attackSite.paceS - 5, () => !game.leg.encounter);
		return flown;
	};
	type Flown = Awaited<ReturnType<typeof attackedGame>>;

	test.each<[string, (flown: Flown) => void]>([
		["from a pilot who stays near", ({ hitRaider }) => hitRaider()],
		["from the freighter alone", () => {}],
	])("flees %s, and the freighter goes free", async (_, from) => {
		const { game, row, heard } = await beaten(from);
		expect(row().phase).toBe("freed");
		expect(game.leg.encounter).toBeNull();
		expect(game.leg.attackSite).toBeNull();
		expect(heard).not.toContain(binding.key);
	});
});

describe("a raider the pilot has provoked", () => {
	test("follows a pilot who runs, and frees nobody while it still fights", async () => {
		const { game, row, fly, hitRaider, beside } = await attackedGame();
		hitRaider();
		expect(game.leg.attackSite.provoked).toBe(true);
		beside(60);
		const gap = () =>
			length(
				sub(game.leg.encounter.raider.flight.ship.pos, game.world.ship.pos),
			);
		const before = gap();
		fly(20);
		expect(gap()).toBeLessThan(before);
		expect(row().phase).toBe("attacked");
		expect(game.leg.encounter.phase).toBe("duel");
	});

	const lured = async () => {
		const flown = await attackedGame();
		flown.hitRaider();
		flown.beside(60);
		flown.fly(40);
		flown.game.leg.regime = "cruise";
		flown.fly(1);
		expect(flown.game.leg.attackSite.provoked).toBe(false);
		return flown;
	};

	test("lured away and left by a cruise, breaks off when its time is up", async () => {
		const { game, row, fly, heard } = await lured();
		let freed = 0;
		const adopt = game.adoptWorld;
		game.adoptWorld = (next: WorldState) => {
			if (row().phase === "attacked" && rowOf(next).phase === "freed") freed++;
			adopt(next);
		};
		fly(game.leg.attackSite.paceS - 5);
		expect(row().phase).toBe("attacked");
		fly(120);
		expect(freed).toBe(1);
		expect(row().phase).toBe("freed");
		expect(heard).not.toContain(binding.key);
		expect(game.leg.encounter).toBeNull();
		expect(game.leg.attackSite).toBeNull();
		expect(game.commerceWorld.galaxies[0].missingShipments).toHaveLength(1);
	});

	test("lured away, still leaves the time that was left to the timeline", async () => {
		const { game, row, victim } = await lured();
		const { leftS } = row().clock!;
		game.world.ship.pos = add(
			victim().flight.ship.pos,
			v3(TRAFFIC_DEMATERIALIZE_KM + 1, 0, 0),
		);
		game.advanceShipmentClock();
		expect(row()).toMatchObject({
			phase: "attacked",
			clock: { sinceS: game.world.gameTime, leftS },
		});
		expect(game.leg.attackSite).toBeNull();
		const due = game.world.gameTime + leftS;
		expect(rowOf(advanceTo(game.commerceWorld, due)).phase).toBe("lost");
	});

	test("in gun range when its time is up, goes on firing and can win", async () => {
		const { game, row, fly } = await attackedGame();
		fly(game.leg.attackSite.paceS - 10);
		game.leg.attackSite = { ...game.leg.attackSite, paceS: 0 };
		fly(DT);
		expect(row().phase).toBe("attacked");
		fly(INCIDENT_ATTACK_S, () => row().phase !== "attacked");
		expect(row().phase).toBe("lost");
	});
});
