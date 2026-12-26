import { expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { RELAY_REPAIR_S, RELAY_WRECK_S } from "../src/pirate-relay";
import { RELAY_TENDER_INBOUND_S } from "../src/relay-tender";
import { ACTIVE, INACTIVE, relayGame } from "./lib/relay-game";
import { repoPath } from "./lib/source-scan";

const PIN = repoPath("tests/fixtures/relay-visit-pin.json");
const HIT = 25;

const settled = (value: unknown): unknown =>
	JSON.parse(
		JSON.stringify(value, (_, v) =>
			typeof v === "number" ? Number(v.toPrecision(9)) : v,
		),
	);

async function record() {
	const run = await relayGame();
	const { game, heard } = run;
	const phases: Record<string, unknown> = {};
	const note = (name: string) => {
		phases[name] = settled({ ...run.snapshot(), heard: heard.splice(0) });
	};
	const quiet = () => {
		game.leg.encounter = null;
	};

	run.frame();
	note("out of the signal's range");
	run.near("relay", 1_000);
	run.unfit();
	run.frame();
	note("in the signal's range without the scanner");
	run.fit();
	run.frame();
	note("in the signal's range with the scanner");
	run.near("relay", 100);
	run.unfit();
	run.frame();
	note("beside it without the scanner");
	run.fit();
	run.frame();
	note("identified");
	game.dock = { phase: "docked" };
	note("no cue while docked");
	game.dock = { phase: "flying" };
	run.frame();
	note("identified once");

	run.near("relay", 1);
	game.targetId = game.relayContact.id;
	run.turnAway();
	run.frame(HIT);
	note("a shot that misses");
	run.turnAway();
	game.openingActive = true;
	run.frame(HIT);
	note("a hit under the opening calls nobody");
	game.openingActive = false;
	run.frame(HIT / 5);
	note("a hit calls a defender");
	run.frame(HIT / 5);
	note("a hit with a fight on calls nobody");
	quiet();
	run.frame(HIT / 5);
	note("a hit after the fight calls again");
	run.frame(HIT);
	note("the relay dies");
	run.frame(HIT);
	note("a shot at the wreck");

	quiet();
	run.frame(0, RELAY_WRECK_S);
	note("the tender arrives");
	run.frame(0, RELAY_TENDER_INBOUND_S / 2);
	note("the tender on its way in");
	run.frame(0, RELAY_TENDER_INBOUND_S);
	run.near("tender", 0.5);
	game.targetId = game.tenderContact.id;
	run.frame();
	note("the tender parked");
	run.frame(HIT);
	note("a hit on the tender calls a defender");
	run.frame(0, 10);
	run.frame(0, 1);
	note("its shields recharge");
	run.near("tender", 0.5);
	run.turnAway();
	run.frame(HIT);
	note("a shot that misses the tender");
	run.turnAway();
	for (let shot = 0; shot < 40 && game.tenderListed; shot++) run.frame(HIT);
	note("the tender dies");
	run.frame(HIT);
	note("a shot where the tender was");

	quiet();
	run.frame(0, RELAY_WRECK_S);
	run.frame(0, RELAY_TENDER_INBOUND_S);
	run.near("tender", 0.5);
	run.frame(HIT);
	note("the next tender is hit");
	run.frame(0, RELAY_REPAIR_S);
	note("the relay is replaced, whole");

	quiet();
	run.near("relay", 1);
	run.frame(HIT);
	note("the replacement is hit");
	const calls = structuredClone(game.relayReadout().defenderWatches);
	game.performJump(game.world.galaxy.systems[INACTIVE]);
	run.frame(HIT);
	note("a system with no relay");
	expect(settled(game.relayReadout().defenderWatches)).toEqual(settled(calls));
	game.performJump(game.world.galaxy.systems[ACTIVE]);
	run.frame();
	note("another system's relay on its first step");
	return phases;
}

test("a relay and its tender read, take fire, call, die and return as they did before they had a module (nodes #1655, #1657)", async () => {
	const now = await record();
	if (process.env.SEELITE_WRITE_RELAY_PIN)
		writeFileSync(PIN, `${JSON.stringify(now, null, "\t")}\n`);
	expect(now).toEqual(JSON.parse(readFileSync(PIN, "utf8")));
});
