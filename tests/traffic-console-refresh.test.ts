import { expect, test } from "bun:test";
import { gameWith } from "./lib/game-methods";

test("finishing freight catch-up leaves the console revision to its visible projection", () => {
	const game = gameWith(["settleFreight", "updateTrafficAuthority"]);
	let adopted = false;
	let advanced = false;
	Object.assign(game, {
		stationConsoleRevision: 7,
		advanceShipmentClock: () => true,
		ensureTrafficActors() {},
		freightPending: () => true,
		lossFacts: () => ({}),
		freighterIncident: {
			advanceFreight: () => ({ world: {}, ready: true, arrived: false }),
		},
		adoptWorld() {
			adopted = true;
		},
		traffic: {
			haulers: [],
			advance() {
				advanced = true;
			},
		},
	});
	expect(game.updateTrafficAuthority()).toBe(true);
	expect(adopted).toBe(true);
	expect(advanced).toBe(true);
	expect(game.stationConsoleRevision).toBe(7);
});
