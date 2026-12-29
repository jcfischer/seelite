import type { CarrierKey } from "../../src/carrier-key";
import type { HoldOutcome } from "../../src/holdings";
import { emptyLadderRecord, emptyPending } from "../../src/ladder";
import { heatAt } from "../../src/legal";
import { emptyRequests } from "../../src/requests";
import { newCommander } from "../../src/station-commerce";
import { TRAFFIC_DEMATERIALIZE_KM } from "../../src/station-traffic";
import { add, normalizeOr, sub, v3 } from "../../src/vec3";
import type { WorldState } from "../../src/world-state";
import { attackedGame, binding, DT } from "../lib/attack-game";

/** `Game`'s shipped attack methods, the pilot's guns included, beside the
 *  freighter under attack. */
export async function intercept({
	from,
	armed,
}: {
	from?: number;
	armed?: WorldState;
} = {}) {
	const flown = await attackedGame({
		from,
		armed,
		entries: ["engageCarrier"],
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
