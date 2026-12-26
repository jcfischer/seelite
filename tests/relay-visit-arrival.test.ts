import { describe, expect, test } from "bun:test";
import { RELAY_INTEGRITY, RELAY_WRECK_S } from "../src/pirate-relay";
import { RELAY_TENDER_INBOUND_S } from "../src/relay-tender";
import { jumpWorldTo } from "../src/sim";
import { ACTIVE, INACTIVE, type RelayGame, relayGame } from "./lib/relay-game";

const shown = (run: RelayGame) => {
	run.draw();
	const { readout, cue, listed, drawn, tenderStruck, frame } = run.snapshot();
	const { view, hull, tender } = readout;
	return { view, hull, tender, cue, listed, drawn, tenderStruck, frame };
};

const AT_BOOT = {
	view: null,
	hull: RELAY_INTEGRITY,
	tender: null,
	cue: null,
	listed: [],
	drawn: { relay: false, tender: false },
	tenderStruck: false,
	frame: "STAR FRAME",
};

const besideRelay = async () => {
	const run = await relayGame();
	run.frame();
	run.near("relay", 1);
	run.frame(25);
	run.game.targetId = run.game.relayContact.id;
	expect(shown(run)).toMatchObject({
		view: { identified: true },
		hull: RELAY_INTEGRITY - 25,
		cue: { phase: "identified" },
		drawn: { relay: true },
		frame: "RELAY FRAME",
	});
	return run;
};

const besideTender = async () => {
	const run = await besideRelay();
	run.frame(RELAY_INTEGRITY);
	run.frame(0, RELAY_WRECK_S);
	run.frame(0, RELAY_TENDER_INBOUND_S);
	run.near("tender", 0.5);
	run.frame(25);
	expect(shown(run)).toMatchObject({
		hull: 0,
		tenderStruck: true,
		drawn: { relay: true, tender: true },
	});
	return run;
};

const jumpTo = ({ game }: RelayGame, index: number) =>
	game.performJump(game.world.galaxy.systems[index]);

test("a fresh flight has read no relay and met no tender", async () => {
	expect(shown(await relayGame())).toEqual(AT_BOOT);
});

describe("a jump leaves the departed system's relay behind before the arrival frame (node #1655)", () => {
	for (const [name, index] of [
		["a system with no relay", INACTIVE],
		["a system with its own relay", ACTIVE],
	] as const)
		test(`into ${name}`, async () => {
			const run = await besideRelay();
			jumpTo(run, index);
			expect(run.game.world.system.record.index).toBe(index);
			expect(shown(run)).toEqual(AT_BOOT);
		});

	test("and its tender", async () => {
		const run = await besideTender();
		jumpTo(run, ACTIVE);
		expect(shown(run)).toEqual(AT_BOOT);
	});

	test("the first step after arrival reads the new system's relay", async () => {
		const run = await besideRelay();
		jumpTo(run, ACTIVE);
		run.frame();
		expect(run.game.relayReadout().view).toMatchObject({
			key: `${ACTIVE}:relay-00`,
			condition: "operational",
			identified: false,
		});
	});

	test("the calls the relay made are kept (#515)", async () => {
		const run = await besideRelay();
		const { defenderWatches } = run.game.relayReadout();
		expect(Object.values(defenderWatches)).toMatchObject([{ calls: 1 }]);
		jumpTo(run, ACTIVE);
		expect(run.game.relayReadout().defenderWatches).toEqual(defenderWatches);
	});
});

describe("a reset to the start leaves the relay and tender as a boot does (node #1657)", () => {
	const resets = {
		"in the start system": () => {},
		"from another system": ({ game }: RelayGame) =>
			jumpWorldTo(game.world, game.world.galaxy.systems[ACTIVE]),
	};
	for (const [name, leave] of Object.entries(resets)) {
		test(`${name}, with a damaged relay`, async () => {
			const run = await besideRelay();
			leave(run);
			run.game.resetFlightToStart();
			expect(shown(run)).toEqual(AT_BOOT);
		});

		test(`${name}, with a damaged tender`, async () => {
			const run = await besideTender();
			leave(run);
			run.game.resetFlightToStart();
			expect(shown(run)).toEqual(AT_BOOT);
		});

		test(`${name}, the calls are forgotten and the saved carriers are not`, async () => {
			const run = await besideTender();
			const saved = run.game.commerceWorld.galaxies[0];
			leave(run);
			run.game.resetFlightToStart();
			expect(run.game.relayReadout().defenderWatches).toEqual({});
			expect(run.game.commerceWorld.galaxies[0]).toBe(saved);
			expect(Object.keys(saved.objective)).not.toEqual([]);
		});
	}

	test("station state goes with a change of system and stays on a reset within it", async () => {
		const { game } = await relayGame();
		const keep = () => {
			game.dockingStates.set("station-trade", {});
			game.interiors.set("station-trade", {});
			game.berthOccupancy.set("station-trade", {});
			game.stationConsoleCacheKey = "station-trade";
		};
		const held = () => [
			game.dockingStates.size,
			game.interiors.size,
			game.berthOccupancy.size,
			game.stationConsoleCacheKey,
		];
		keep();
		game.resetFlightToStart();
		expect(held()).toEqual([1, 1, 1, "station-trade"]);
		jumpWorldTo(game.world, game.world.galaxy.systems[ACTIVE]);
		game.resetFlightToStart();
		expect(held()).toEqual([0, 0, 0, null]);
	});
});
