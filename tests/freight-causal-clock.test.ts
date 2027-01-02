import { expect, test } from "bun:test";
import { LIVE_INDUSTRY, dispatchFreight } from "../src/load-freight";
import { raiderSlots } from "../src/raider-slots";
import {
	applyTransition,
	parseWorld,
	serializeWorld,
} from "../src/world-state";
import { freightVoyage } from "./helpers/freight-voyage";

test("a delayed departure quotes retained services at settlement and keeps its launch identity", () => {
	const f = freightVoyage();
	const at = f.voyage.departureAtS + 1;
	const raider = raiderSlots(f.record.index, f.record.government)[0];
	const world = applyTransition(f.before, 0, raider.key, {
		kind: "disable",
		occurredAt: at,
		cause: {
			causeKind: "player-weapons",
			actorId: "player",
			playerRole: "direct",
		},
	});
	const dispatched = dispatchFreight(world, f.galaxy, LIVE_INDUSTRY, [
		f.voyage,
	]);
	expect(dispatched.committed).toHaveLength(1);
	expect(dispatched.world.gameTime).toBe(at);
	const load = dispatched.world.galaxies[0].freight!.loads[0];
	expect(load.departedAtS).toBe(f.voyage.departureAtS);
	expect(load.carrier).toBe(f.voyage.key);
	expect(load.voyage).toBe(f.voyage.voyage);
	expect(load.lines.length).toBeGreaterThan(0);
	for (const line of load.lines)
		expect(
			dispatched.world.galaxies[0].freight!.stations[load.from].goods[
				line.good
			],
		).toBe(-line.units);
	const replayed = dispatchFreight(dispatched.world, f.galaxy, LIVE_INDUSTRY, [
		f.voyage,
	]);
	expect(replayed.committed).toHaveLength(0);
	expect(serializeWorld(replayed.world)).toEqual(
		serializeWorld(dispatched.world),
	);
	expect(parseWorld(serializeWorld(dispatched.world))).toEqual(
		dispatched.world,
	);
});
