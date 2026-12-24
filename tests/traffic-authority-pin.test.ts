import { describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { generateContents } from "../src/system";
import { repoPath } from "./lib/source-scan";
import { divertCarrier, trafficGame, trafficTickAt } from "./lib/traffic-game";

const PIN = repoPath("tests/fixtures/traffic-authority-pin.json");
const HOME_54 = 232;

type Script = (game: any, tick: number) => void;

const transcript = (
	game: any,
	fromTick: number,
	ticks: number,
	script: Script = () => {},
): string[] => {
	const rows: string[] = [];
	const said = new Map<string, string>();
	const say = (tick: number, id: string, value: string) => {
		if (said.get(id) === value) return;
		said.set(id, value);
		rows.push(`${tick} ${id} ${value}`);
	};
	const read = (tick: number) => {
		const drawn = new Set<string>();
		for (const route of game.trafficRoutes) {
			drawn.add(route.key);
			say(
				tick,
				route.key,
				`${route.phase} ${route.terminalStationId ?? "-"}/${route.berthId ?? "-"}`,
			);
		}
		for (const id of said.keys())
			if (id.includes("/traffic-") && !drawn.has(id)) say(tick, id, "absent");
		for (const id of new Set([
			...game.berthOccupancy.keys(),
			...[...said.keys()].flatMap((k) =>
				k.startsWith("held:") ? [k.slice(5)] : [],
			),
		]))
			say(
				tick,
				`held:${id}`,
				[...(game.berthOccupancy.get(id) ?? [])].sort().join(",") || "-",
			);
		say(
			tick,
			"lanes",
			game.trafficCarrierTimeline
				.map((e: any) => `${e.participant.key}:${e.movement}`)
				.join(","),
		);
	};
	let frames = 0;
	do {
		trafficTickAt(game, fromTick / 10);
		say(-++frames, "warm", String(game.trafficWarmIndex));
		read(-frames);
	} while (!game.trafficAuthorityReady() && frames < 2_000);
	for (let tick = fromTick + 1; tick <= fromTick + ticks; tick++) {
		script(game, tick);
		trafficTickAt(game, tick / 10);
		read(tick);
	}
	return rows;
};

const SCENARIOS: Record<string, () => string[]> = {
	"queues promote, seed 47 system 2": () =>
		transcript(trafficGame(47, 2), 5100, 300),
	"settled berths under a lost grant cache, seed 54 home": () =>
		transcript(trafficGame(54, HOME_54), 10_000, 260, (game, tick) => {
			if (tick % 50 === 0) game.trafficBerthCache.clear();
		}),
	"a player holds a berth, a turn and a lane, seed 47 system 248": () => {
		const game = trafficGame(47, 248);
		const id = "station-trade";
		return transcript(game, 17_700, 260, (g, tick) => {
			if (tick === 17_710) {
				g.dockingStates.set(id, { berthId: "deck-near" });
				g.playerLaneRequests.set(id, {
					readyAt: tick / 10,
					movement: "arrival",
				});
				g.openPlayerTrafficEvent(id, "clearance", tick / 10);
			}
			if (tick === 17_760) {
				g.closePlayerTrafficEvent(id, "clearance");
				g.playerLaneRequests.clear();
				g.dock = { phase: "arriving", stationId: id };
			}
			if (tick === 17_840) {
				g.dock = { phase: "docked", stationId: id };
				g.dockingStates.clear();
			}
		});
	},
	"struck carriers stand in their home berths, seed 47 system 2": () => {
		const struck: string[] = [];
		return transcript(trafficGame(47, 2), 5800, 260, (game, tick) => {
			if (tick !== 5820 && tick !== 5900) return;
			const route = game.trafficRoutes.find(
				(r: any) =>
					r.phase !== "parked-home" &&
					!struck.includes(r.key) &&
					game.trafficActors.some((a: any) => a.key === r.key),
			);
			struck.push(route.key);
			divertCarrier(game, route.key);
		});
	},
	"a jump replaces the roster, seed 47 home to system 2": () => {
		const game = trafficGame(47, null);
		const left = transcript(game, 400, 20);
		const record = game.world.galaxy.systems[2];
		game.world.system = {
			...game.world.system,
			...trafficGame(47, 2).world.system,
			record,
			contents: generateContents(record),
		};
		return [...left, "jump", ...transcript(game, 430, 40)];
	},
};

if (process.env.SEELITE_WRITE_TRAFFIC_PIN)
	writeFileSync(
		PIN,
		`${JSON.stringify(
			Object.fromEntries(
				Object.entries(SCENARIOS).map(([name, run]) => [name, run()]),
			),
			null,
			"\t",
		)}\n`,
	);

const pinned: Record<string, string[]> = JSON.parse(readFileSync(PIN, "utf8"));

describe("Traffic authority deals the routes and berths it dealt before the move", () => {
	test("the pin holds exactly these scenarios", () => {
		expect(Object.keys(pinned)).toEqual(Object.keys(SCENARIOS));
	});
	for (const [name, run] of Object.entries(SCENARIOS))
		test(name, () => {
			expect(run()).toEqual(pinned[name]);
		}, 60_000);
	test("the scenarios reach a warm-up, a promotion, a settle and a divert", () => {
		const queues = pinned["queues promote, seed 47 system 2"].join("\n");
		expect(queues).toMatch(/^-1 warm 0$/m);
		expect(queues).toContain("lane-queued");
		expect(queues).toContain("clearance-queued");
		expect(queues).toMatch(/^5\d\d\d \S+ arriving /m);
		const settled = pinned[
			"settled berths under a lost grant cache, seed 54 home"
		].filter((row) => /^10\d+ \S+ parked-home /.test(row));
		expect(settled.length).toBeGreaterThan(0);
		const struck =
			pinned["struck carriers stand in their home berths, seed 47 system 2"];
		expect(struck.some((r) => /^5820 \S+ parked-home /.test(r))).toBe(true);
		expect(struck.some((r) => /^5900 \S+ parked-home /.test(r))).toBe(true);
	});
});
