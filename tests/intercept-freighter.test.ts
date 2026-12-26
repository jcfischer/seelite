import { describe, expect, test } from "bun:test";
import { type CarrierKey, carrierKey } from "../src/carrier-key";
import { DISTRESS_RANGE_KM } from "../src/distress";
import { readDeficit } from "../src/deficits";
import type { HoldOutcome } from "../src/holdings";
import { deliveryDueS } from "../src/incident-time";
import { emptyLadderRecord, emptyPending } from "../src/ladder";
import { heatAt, OFFENCE_HEAT } from "../src/legal";
import { emptyRequests } from "../src/requests";
import { stationOf } from "../src/sim";
import { newCommander } from "../src/station-commerce";
import { TRAFFIC_DEMATERIALIZE_KM } from "../src/station-traffic";
import { generateContents } from "../src/system";
import { add, normalizeOr, sub, v3 } from "../src/vec3";
import {
	advanceTo,
	parseWorld,
	serializeWorld,
	type WorldState,
} from "../src/world-state";
import { attackedGame, binding, DT, record, rowOf } from "./lib/attack-game";

/** https://github.com/jcfischer/seelite/issues/1451 */
const refinery = carrierKey(
	binding.system,
	generateContents(record).stations.find((s) => s.id === binding.to)!
		.localCarrierId,
);
const shortOf = (world: WorldState) =>
	readDeficit(
		world.galaxies[0].deficits,
		refinery,
		binding.good,
		world.gameTime / 60,
	);
const reload = (world: WorldState) =>
	parseWorld(JSON.parse(JSON.stringify(serializeWorld(world))));

async function intercept() {
	const flown = await attackedGame({
		shipped: ["applyCarrierTransition", "hailTrafficCarrier"],
		state: {
			commander: newCommander("courier"),
			requests: emptyRequests(),
			ladders: emptyLadderRecord(),
			ladderPending: emptyPending(),
			hails: [],
			charges: [],
			hailed: new Map(),
			frameBody: null,
			trafficRoutes: [],
			legalStatus() {
				return flown.game.commerceWorld.galaxies[0].legalStatus;
			},
			consoleNotify() {},
			sayComms() {},
			localFrame: () => v3(),
			adoptHoldings(outcome: HoldOutcome) {
				flown.game.commerceWorld = outcome.world;
				flown.game.ladderPending = outcome.holdings.ladderPending;
			},
		},
	});
	const { game, victim, pilot, beside } = flown;
	const world = (): WorldState => game.commerceWorld;
	return {
		...flown,
		world,
		shootFreighter(damage: number, dt = DT) {
			const at = victim().flight.ship.pos;
			game.world.ship.pos = add(at, v3(0, 0, 2));
			const aim = normalizeOr(sub(at, game.world.ship.pos), v3());
			const shot = { fired: true, damage };
			game.stepEngagedTraffic(
				{ ...pilot(), aimNose: aim, nose: aim },
				shot,
				dt,
			);
		},
		shootRaider(damage: number) {
			beside(3);
			game.stepRaider(DT, { fired: true, damage }, []);
		},
		depart() {
			game.world.ship.pos = add(
				victim().flight.ship.pos,
				v3(TRAFFIC_DEMATERIALIZE_KM + 1, 0, 0),
			);
			game.advanceShipmentClock();
		},
		heat: () => heatAt(world().galaxies[0].legalStatus, game.world.gameTime),
		latest: (key: CarrierKey = binding.key) =>
			world().galaxies[0].episodes[key]!.latest,
	};
}
type Intercept = Awaited<ReturnType<typeof intercept>>;

const LETHAL = 1e5;
const GRAZE = 0.01;
const cargoOf = ({ game }: Intercept) =>
	game.leg.canisters.map(
		(c: { commodity: string; tonnes: number }) => `${c.tonnes} ${c.commodity}`,
	);
const sustain = (flown: Intercept) => {
	for (let s = 0; s < 6; s += DT) {
		flown.game.stepRaider(DT, { fired: false, damage: 0 }, []);
		flown.shootFreighter(GRAZE);
	}
};

describe("a pilot who destroys the raider in time", () => {
	const defended = async () => {
		const flown = await intercept();
		flown.shootRaider(LETHAL);
		return flown;
	};

	test("sets the freighter free, is credited once and breaks no law", async () => {
		const flown = await defended();
		const { game, row, heat, latest } = flown;
		expect(row().phase).toBe("freed");
		expect(latest(row().attack!.slot)).toMatchObject({
			kind: "destroy",
			cause: { actorId: "player", playerRole: "direct" },
		});
		expect(latest().kind).not.toBe("destroy");
		expect(game.ladderPending.combat).toBeGreaterThan(0);
		expect(heat()).toBe(0);
		expect(game.hails).toEqual([]);
		expect(game.leg.lastExit).toContain("destroyed");
		const { combat } = game.ladderPending;
		const cargo = cargoOf(flown);
		game.stepRaider(DT, { fired: true, damage: LETHAL }, []);
		expect(game.ladderPending.combat).toBe(combat);
		expect(cargoOf(flown)).toEqual(cargo);
	});

	test("ends the shortage when the freighter delivers, also from a save", async () => {
		const { world, row } = await defended();
		const arrivesAtS = deliveryDueS(row())!;
		for (const from of [world(), reload(world())]) {
			expect(shortOf(advanceTo(from, arrivesAtS - 1))).toBeGreaterThan(0);
			const home = advanceTo(from, arrivesAtS);
			expect(shortOf(home)).toBe(0);
			expect(rowOf(home).timeline!.outcome).toBe("recovered");
			expect(shortOf(advanceTo(reload(home), arrivesAtS + 600))).toBe(0);
		}
	});
});

test("a pilot who does nothing leaves one loss, a shortage and no credit", async () => {
	const { game, world, row, depart, heat } = await intercept();
	const { leftS } = row().clock!;
	depart();
	const lost = advanceTo(world(), game.world.gameTime + leftS);
	expect(rowOf(lost).phase).toBe("lost");
	expect(shortOf(lost)).toBeGreaterThan(0);
	expect(lost.galaxies[0].episodes[binding.key]!.latest).toMatchObject({
		kind: "destroy",
		cause: { actorId: row().attack!.slot, playerRole: "none" },
	});
	expect(game.ladderPending).toEqual(emptyPending());
	expect(game.leg.canisters).toEqual([]);
	expect(heat()).toBe(0);
});

describe("a pilot who fires on the attacked freighter", () => {
	test("pays for sustained fire once, across a retreat and a save", async () => {
		const flown = await intercept();
		const { game, row, heat, victim } = flown;
		sustain(flown);
		expect(heat()).toBe(OFFENCE_HEAT.assault);
		expect(game.hails).toHaveLength(1);
		expect(game.charges).toHaveLength(1);
		const { condition } = victim();
		flown.depart();
		expect(row().clock!.local).toBeUndefined();
		game.commerceWorld = reload(flown.world());
		expect(row().attack!.scene!.freighter.condition).toEqual(condition);
		game.world.ship.pos = add(game.world.ship.pos, v3(-5_000, 0, 0));
		game.advanceShipmentClock();
		game.openAttackSite();
		expect(victim().condition).toEqual(condition);
		sustain(flown);
		expect(heat()).toBe(OFFENCE_HEAT.assault);
		expect(game.hails).toHaveLength(1);
		expect(game.charges).toHaveLength(1);
	});

	test("pays for the kill as for any other ship and gets its cargo once", async () => {
		const flown = await intercept();
		const { game, heat, latest, victim } = flown;
		const manifest = game.trafficManifest(
			game.trafficActorByKey(binding.key),
			binding.instance,
			binding.voyage,
		);
		sustain(flown);
		flown.shootFreighter(LETHAL);
		expect(heat()).toBe(OFFENCE_HEAT.destroyed);
		expect(latest()).toMatchObject({
			kind: "destroy",
			instanceOrdinal: binding.instance,
			cause: { actorId: "player", playerRole: "direct" },
		});
		expect(cargoOf(flown)).toEqual(
			manifest.map(
				(line: { good: string; tonnes: number }) =>
					`${line.tonnes} ${line.good}`,
			),
		);
		expect(cargoOf(flown)).toContain(`${binding.tonnes} ${binding.good}`);
		expect(victim()).toBeUndefined();
		expect(game.leg.lastExit).toContain("an offence");
	});

	test("is reported by the stations that the freighter's call reaches", async () => {
		const flown = await intercept();
		const { game, world, victim } = flown;
		const [near, far] = generateContents(record).stations;
		const from = victim().flight.ship.pos;
		const berth = ({ id }: typeof near, km: number) => ({
			key: game.stationKey(stationOf(game.world.system, id)),
			type: "trade",
			pos: add(from, v3(km, 0, 0)),
		});
		const heard = berth(near, DISTRESS_RANGE_KM / 2);
		game.earshotStations = () => [heard, berth(far, DISTRESS_RANGE_KM * 2)];
		sustain(flown);
		expect(world().galaxies[0].legalStatus.witnesses).toEqual([heard.key]);
	});

	test("is not credited when the raider lands the last hit", async () => {
		const flown = await intercept();
		const { game, row, heat, latest, fly } = flown;
		sustain(flown);
		fly(600, () => row().phase === "lost");
		expect(row().phase).toBe("lost");
		expect(latest().cause).toMatchObject({
			actorId: row().attack!.slot,
			playerRole: "none",
		});
		expect(game.ladderPending).toEqual(emptyPending());
		expect(heat()).toBe(OFFENCE_HEAT.assault);
	});
});
