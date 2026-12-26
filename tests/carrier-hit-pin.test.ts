import { expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import type { HullId } from "../src/hull";
import type { Standing } from "../src/legal";
import { PLAYER_SHIP_ID } from "../src/sim";
import { TRAFFIC_DEMATERIALIZE_KM } from "../src/station-traffic";
import { add, v3 } from "../src/vec3";
import {
	type CarrierHitGame,
	carrierHitGame,
	carrierWith,
} from "./lib/carrier-hit-game";
import { repoPath } from "./lib/source-scan";

const PIN = repoPath("tests/fixtures/carrier-hit-pin.json");
const BEAM = 1.5;
const RAM = { with: PLAYER_SHIP_ID, damage: 20 };
const STATION = { with: "station-trade", damage: 30 };

const settled = (value: unknown): unknown =>
	JSON.parse(
		JSON.stringify(value, (_, v) =>
			typeof v === "number" ? Number(v.toPrecision(9)) : v,
		),
	);

type Case = [
	name: string,
	hull: HullId,
	standing: Standing,
	play: (run: CarrierHitGame, note: (name: string) => void) => void,
];

const bare = { fore: 0, aft: 0 };

const CASES: Case[] = [
	[
		"gun on a Clean freighter",
		"freighter",
		"clean",
		(run, note) => {
			run.gun(0);
			note("no shot engages nobody");
			run.gun(BEAM, 0.25, false);
			note("a shot that misses engages nobody");
			run.gun(BEAM);
			note("the first hit hails");
			run.gun(BEAM, 0.25, false);
			note("a miss holds the clock");
			for (let i = 0; i < 18; i++) run.gun(BEAM);
			note("just under the clock");
			run.gun(BEAM);
			note("the clock crosses");
			run.gun(BEAM);
			note("charged once");
			run.condition(bare);
			run.gun(BEAM);
			note("the hull gives way");
			run.gun(BEAM);
			note("diverted once");
			run.condition({ ...bare, hull: 1 });
			run.gun(BEAM);
			note("killed on its way home");
		},
	],
	[
		"gun kills outright",
		"freighter",
		"clean",
		(run, note) => {
			run.gun(1e6);
			note("killed by its first hit");
		},
	],
	[
		"gun crosses the clock and kills in one frame",
		"freighter",
		"clean",
		(run, note) => {
			run.gun(1e6, 5);
			note("both");
		},
	],
	[
		"gun on a Wanted freighter",
		"freighter",
		"wanted",
		(run, note) => {
			for (let i = 0; i < 20; i++) run.gun(BEAM);
			note("five seconds are free");
			run.condition(bare);
			run.gun(BEAM);
			note("diverted for nothing");
			run.condition({ ...bare, hull: 1 });
			run.gun(BEAM);
			note("killed for nothing");
		},
	],
	[
		"gun on a Clean patrol",
		"patrol",
		"clean",
		(run, note) => {
			for (let i = 0; i < 80; i++) run.gun(i ? 0 : BEAM);
			note("it fires back");
		},
	],
	[
		"gun, then out of range",
		"freighter",
		"clean",
		(run, note) => {
			const away = () => {
				run.game.world.ship.pos = add(
					run.game.world.ship.pos,
					v3(TRAFFIC_DEMATERIALIZE_KM * 2, 0, 0),
				);
				run.game.stepTrafficEngagements(0.25, { fired: false, damage: 0 }, []);
			};
			run.gun(BEAM);
			away();
			note("an operational one keeps its contact");
			run.gun(BEAM);
			run.condition(bare);
			run.gun(BEAM);
			away();
			note("a diverted one loses it");
		},
	],
	[
		"gun, then the carrier leaves the roster",
		"freighter",
		"clean",
		(run, note) => {
			run.gun(BEAM);
			run.game.trafficActorByKey = () => undefined;
			run.gun(BEAM);
			note("the fight ends");
		},
	],
	...(
		[
			["freighter", "clean"],
			["carrier", "clean"],
			["courier", "clean"],
			["patrol", "clean"],
			["carrier", "wanted"],
			["freighter", "fugitive"],
		] as const
	).map(
		([hull, standing]): Case => [
			`missiles on a ${standing} ${hull}`,
			hull,
			standing,
			(run, note) => {
				for (let i = 1; i <= 4 && (i === 1 || run.fight()); i++) {
					run.missile();
					note(`missile ${i}`);
				}
			},
		],
	),
	[
		"missile after sustained fire",
		"carrier",
		"clean",
		(run, note) => {
			for (let i = 0; i < 20; i++) run.gun(BEAM);
			note("charged by the gun");
			run.missile();
			note("missile");
		},
	],
	[
		"missile, then sustained fire",
		"carrier",
		"clean",
		(run, note) => {
			run.missile();
			note("missile");
			for (let i = 0; i < 20; i++) run.gun(BEAM);
			note("five seconds of gun");
		},
	],
	[
		"missile at nobody Traffic knows",
		"freighter",
		"clean",
		(run, note) => {
			run.game.trafficActorByKey = () => undefined;
			run.missile();
			note("nothing");
		},
	],
	[
		"impacts on a projected freighter",
		"freighter",
		"clean",
		(run, note) => {
			run.impact([]);
			note("no meeting engages nobody");
			run.impact([RAM]);
			note("shields only");
			run.condition(bare);
			run.impact([RAM]);
			note("diverted by the player");
			run.impact([RAM]);
			note("diverted once");
			run.condition({ ...bare, hull: 1 });
			run.impact([STATION, RAM]);
			note("killed on its way home, named for the worse meeting");
		},
	],
	[
		"an impact with a station",
		"patrol",
		"clean",
		(run, note) => {
			run.impact([STATION]);
			note("runs from nobody");
			run.impact([]);
			note("moves with no meeting");
			run.impact([RAM]);
			note("the player's ram gives cause");
			run.condition(bare);
			run.game.dead = true;
			run.impact([STATION]);
			note("a dead pilot hears no divert");
			run.condition({ ...bare, hull: 1 });
			run.impact([STATION]);
			note("killed by the station");
		},
	],
	[
		"an impact kills outright",
		"courier",
		"clean",
		(run, note) => {
			run.impact([{ ...RAM, damage: 1e6 }]);
			note("killed");
			run.impact([RAM], true);
			note("a wreck is not engaged");
		},
	],
	[
		"an impact, then the gun",
		"freighter",
		"clean",
		(run, note) => {
			run.impact([STATION]);
			run.gun(BEAM);
			note("the first hit still hails");
		},
	],
];

async function record() {
	const phases: Record<string, Record<string, unknown>> = {};
	for (const [name, hull, standing, play] of CASES) {
		const run = await carrierHitGame(carrierWith(hull, standing));
		const seen: Record<string, unknown> = {};
		play(run, (phase) => {
			seen[phase] = settled(run.snapshot());
		});
		phases[name] = seen;
	}
	return phases;
}

test("gun, missile and collision do to a carrier what they did before the hit had a module (node #1681)", async () => {
	const now = await record();
	if (process.env.SEELITE_WRITE_CARRIER_HIT_PIN)
		writeFileSync(PIN, `${JSON.stringify(now, null, "\t")}\n`);
	expect(now).toEqual(JSON.parse(readFileSync(PIN, "utf8")));
}, 60_000);
