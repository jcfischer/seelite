import { describe, expect, test } from "bun:test";
import { carrierKey } from "../src/carrier-key";
import { CommsControl } from "../src/comms-control";
import type { Speaker } from "../src/conversation";
import { stationsInEarshot } from "../src/distress";
import { holdingsAfterDeath } from "../src/holdings";
import {
	COURIER,
	fileReports,
	galacticAlerts,
	hearIncidents,
	INCIDENT_REPORT_LIMIT,
	type IncidentReport,
	loseRecording,
	type Notice,
	parseIncidentReports,
	stationNotices,
	stationReportFacts,
	visitStation,
} from "../src/incident-reports";
import { INCIDENT_INTERVENTION_S } from "../src/incident-time";
import { boardBody } from "../src/requests-view";
import { emptyRequests } from "../src/requests";
import {
	newCommanderRecord,
	parseSave,
	serializeSave,
} from "../src/save-envelope";
import { generateGalaxy } from "../src/galaxy";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import { makeWorldAtSystem } from "../src/sim";
import { generateContents } from "../src/system";
import {
	advanceTo,
	newWorld,
	reserveMissingShipment,
	type WorldState,
} from "../src/world-state";
import { idleIncident } from "./helpers/idle-incident";
import { incidentGame } from "./helpers/incident-game";
import { incident } from "./helpers/shipment-incident";

const voyage = incident(47, 1);
const { system } = voyage.binding;
const galaxy = generateGalaxy(47, 0);
const stations = generateContents(voyage.record).stations;
const stationOfType = (type: string) => stations.find((s) => s.type === type)!;
const hearing = stationOfType("refinery");
const outOfRange = stationOfType("trade");
const outpost = stationOfType("outpost");
const keyOf = (s: { localCarrierId: string }) =>
	carrierKey(system, s.localCarrierId);
const berth = (s: { id: string }) => ({ galaxy: 0, system, stationId: s.id });
const lossAtS = voyage.binding.lossAtS;
const unansweredAtS = lossAtS + INCIDENT_INTERVENTION_S;
const early = advanceTo(voyage.reserved, lossAtS + 1);
const later = advanceTo(voyage.reserved, lossAtS + 600);

const reportsOf = (world: WorldState) =>
	world.galaxies[0].incidentReports ?? [];
const notices = (world: WorldState, station: { id: string }) =>
	stationNotices(world, berth(station));
const roundTrip = (world: WorldState) =>
	parseSave(serializeSave({ world, commander: newCommanderRecord("courier") }));

describe("what a station hears for itself", () => {
	test("nothing is heard before the attack", () => {
		const before = advanceTo(voyage.reserved, lossAtS - 1);
		expect(reportsOf(before)).toEqual([]);
		expect(notices(before, hearing)).toEqual([]);
	});

	test("the station in range hears it, dated to the attack, and the other does not", () => {
		expect(reportsOf(early)).toEqual([
			{
				incidentId: expect.any(String),
				system,
				source: keyOf(hearing),
				holder: keyOf(hearing),
				kind: "mayday",
				atS: lossAtS,
			},
		]);
		expect(notices(early, hearing)).toEqual([
			{
				text: `Mayday from an unknown freighter under fire, near ${voyage.record.name}.`,
				source: hearing.name,
				atS: lossAtS,
			},
		]);
		expect(notices(early, outOfRange)).toEqual([]);
	});

	test("an unanswered call shows where it was heard, and only there", () => {
		const [row] = reportsOf(later);
		expect(reportsOf(later)).toHaveLength(1);
		expect(row).toMatchObject({ kind: "unanswered", atS: unansweredAtS });
		expect(notices(later, hearing)[0].text).toContain(
			"went silent, unanswered",
		);
		expect(notices(later, outOfRange)).toEqual([]);
	});

	test("it names neither the ship, its cargo nor its attacker", () => {
		const said = JSON.stringify(notices(later, hearing));
		expect(said).not.toContain(voyage.binding.good);
		expect(said).not.toContain(voyage.binding.key);
		expect(said).not.toContain("raider");
	});

	test("advancing again, late or early, adds nothing", () => {
		expect(advanceTo(later, later.gameTime).galaxies[0].incidentReports).toBe(
			later.galaxies[0].incidentReports,
		);
		expect(reportsOf(advanceTo(voyage.reserved, lossAtS + 600))).toEqual(
			reportsOf(advanceTo(early, lossAtS + 600)),
		);
	});
});

describe("the pilot's ship as messenger", () => {
	const visit = (world: WorldState, station: { id: string }, at: number) =>
		visitStation(advanceTo(world, at), berth(station));
	const visited = visit(later, hearing, lossAtS + 900);
	const delivered = visit(visited, outOfRange, lossAtS + 1800);

	test("a visit to the hearing station puts its report aboard", () => {
		expect(reportsOf(visited).filter((r) => r.holder === COURIER)).toHaveLength(
			1,
		);
		expect(notices(visited, outOfRange)).toEqual([]);
	});

	test("the next dock gets it with the first source and date", () => {
		expect(notices(delivered, outOfRange)).toEqual([
			{
				text: notices(later, hearing)[0].text,
				source: `${hearing.name}, carried here by your ship`,
				atS: unansweredAtS,
			},
		]);
		const filed = reportsOf(delivered).find(
			(r) => r.holder === keyOf(outOfRange),
		);
		expect(filed).toMatchObject({
			source: keyOf(hearing),
			atS: unansweredAtS,
		});
		expect(reportsOf(delivered).filter((r) => r.holder === COURIER)).toEqual(
			[],
		);
	});

	test("it is carried one dock, and a repeat of the same visit changes nothing", () => {
		expect(visitStation(delivered, berth(outOfRange))).toBe(delivered);
		expect(visitStation(visited, berth(hearing))).toBe(visited);
	});

	test("carrying the same source again collapses into one row and keeps its date", () => {
		const again = visit(delivered, hearing, lossAtS + 2000);
		const twice = visit(again, outOfRange, lossAtS + 2100);
		expect(notices(twice, outOfRange)).toEqual(notices(delivered, outOfRange));
		expect(
			reportsOf(twice).filter((r) => r.holder === keyOf(outOfRange)),
		).toHaveLength(1);
	});

	test("a relayed copy confirms nothing for the galactic news", () => {
		expect(galacticAlerts(reportsOf(delivered))).toEqual([]);
	});

	test("only a docked ship is a messenger, and a visit sounds no hail", () => {
		const hear = (phase: string, world: WorldState) =>
			idleIncident().hear({
				world,
				now: world.gameTime,
				record: voyage.record,
				dock: { phase, stationId: hearing.id },
				inContact: new Map(),
				homes: [],
				nameOf: () => "",
			} as never);
		const heardAll: WorldState = {
			...later,
			galaxies: later.galaxies.map((env, i) =>
				i ? env : { ...env, missingShipments: [] },
			),
		};
		const docked = hear("docked", heardAll);
		expect(docked?.hailed).toBe(false);
		expect(
			reportsOf(docked!.world).filter((r) => r.holder === COURIER),
		).toHaveLength(1);
		expect(hear("arriving", heardAll)).toBeNull();
		expect(hear("flying", heardAll)).toBeNull();
	});

	test("an unlawful station takes and gives nothing", () => {
		expect(visitStation(visited, berth(outpost))).toBe(visited);
	});

	test("a ship with no recording aboard loses nothing", () => {
		expect(loseRecording(delivered)).toBe(delivered);
	});

	test("a save reload keeps the history and duplicates nothing", () => {
		const loaded = roundTrip(delivered).world;
		expect(reportsOf(loaded)).toEqual(reportsOf(delivered));
		const resumed = visitStation(
			advanceTo(loaded, delivered.gameTime + 5),
			berth(outOfRange),
		);
		expect(reportsOf(resumed)).toEqual(reportsOf(delivered));
	});

	test("the history outlives the incident row", () => {
		const dropped: WorldState = {
			...delivered,
			galaxies: delivered.galaxies.map((env) => ({
				...env,
				missingShipments: [],
			})),
		};
		expect(notices(roundTrip(dropped).world, outOfRange)).toHaveLength(1);
	});

	test.each(["destroyed", "eject"] as const)(
		"a ship lost (%s) loses its recording, not what stations were told or charged",
		(cause) => {
			const aboard = visit(delivered, hearing, lossAtS + 2000);
			const charged: WorldState = {
				...aboard,
				galaxies: aboard.galaxies.map((env, i) =>
					i
						? env
						: {
								...env,
								missingShipments: [],
								legalStatus: {
									heat: 40,
									updatedAt: aboard.gameTime,
									witnesses: [keyOf(hearing)],
									assaulted: [],
								},
							},
				),
			};
			const after = holdingsAfterDeath(
				newCommanderRecord("courier"),
				{ world: charged, commander: newCommanderRecord("courier") },
				cause,
				undefined,
				early,
			);
			const kept = reportsOf(charged).filter((r) => r.holder !== COURIER);
			expect(kept).toHaveLength(reportsOf(charged).length - 1);
			expect(reportsOf(after.world)).toEqual(kept);
			expect(notices(after.world, hearing)).toEqual(notices(charged, hearing));
			expect(after.world.galaxies[0].legalStatus).toEqual(
				charged.galaxies[0].legalStatus,
			);
			expect(kept).toHaveLength(2);
		},
	);
});

describe("through the game's docking step", () => {
	const started = () => {
		const harness = incidentGame(voyage.reserved);
		harness.game.world = makeWorldAtSystem(47, system);
		harness.game.world.ship.pos = { x: 1e12, y: 0, z: 0 };
		harness.game.trafficActors = buildHaulerPlans(galaxy, system, (i) =>
			generateContents(galaxy.systems[i]),
		).map((p) => p.actor);
		harness.game.trafficCandidates = () => harness.game.trafficActors;
		harness.game.world.gameTime = harness.game.commerceWorld.gameTime;
		return harness;
	};
	const visit = (
		harness: ReturnType<typeof incidentGame>,
		station: { id: string },
		at: number,
	): Notice[] => {
		harness.at(at);
		harness.dock(station.id);
		harness.game.stepShipmentClues();
		const found = harness.game.stationNotices();
		harness.dock(null);
		return found;
	};

	test("the far station hears only after the hearing one was visited", () => {
		const harness = started();
		expect(visit(harness, outOfRange, lossAtS + 600)).toEqual([]);
		expect(visit(harness, hearing, lossAtS + 900)).toHaveLength(1);
		const told = visit(harness, outOfRange, lossAtS + 1800);
		expect(told.map((n) => [n.source, n.atS])).toEqual([
			[`${hearing.name}, carried here by your ship`, unansweredAtS],
		]);

		const loaded = roundTrip(harness.game.commerceWorld).world;
		const resumed = started();
		resumed.game.commerceWorld = loaded;
		resumed.game.world.gameTime = loaded.gameTime;
		const cr = resumed.game.commander.credits;
		expect(visit(resumed, outOfRange, loaded.gameTime + 1)).toEqual(told);
		expect(resumed.game.commander.credits).toBe(cr);
	});
});

describe("galactic news", () => {
	const pair = incident(42, 220);
	const world = advanceTo(pair.reserved, pair.binding.lossAtS + 1);
	const contents = generateContents(pair.record);

	test("two stations that each heard it pass the region to the news", () => {
		const direct = reportsOf(world);
		expect(direct).toHaveLength(2);
		expect(galacticAlerts(direct)).toEqual([
			{
				incidentId: direct[0].incidentId,
				system: 220,
				atS: pair.binding.lossAtS,
			},
		]);
		const elsewhere = stationNotices(world, {
			galaxy: 0,
			system: 220,
			stationId: contents.stations.find((s) => s.type === "refinery")!.id,
		});
		expect(elsewhere).toEqual([
			{
				text: `Shipping disrupted near ${pair.record.name}. Two stations confirm it.`,
				source: "Galactic news",
				atS: pair.binding.lossAtS,
			},
		]);
	});

	test("one station is not enough, however many copies it has", () => {
		const [first] = reportsOf(world);
		const copy = { ...first, holder: COURIER } as const;
		expect(galacticAlerts([first, copy])).toEqual([]);
	});
});

describe("the station radio", () => {
	function hail(world: WorldState, station: typeof hearing) {
		const speaker: Speaker = {
			party: {
				id: keyOf(station),
				type: "station",
				name: station.name,
				does: null,
			},
			kind: "station",
			opening: ["Go ahead."],
			goodbye: "Out.",
		};
		const radio = new CommsControl({
			gameTime: () => world.gameTime,
			inFlight: () => true,
			fitted: () => true,
			onScreen: () => true,
			missileIncoming: () => false,
			who: () => ({ distanceKm: 10, onScanner: true, firedOn: false }),
			targetId: () => station.id,
			reach: () => null,
			target: () => ({
				crewed: true,
				speaker,
				distanceKm: 10,
				busy: null,
				attacked: false,
			}),
			facts: (party) => stationReportFacts(world, 0, party.id),
			requestDocking: () => "",
			offerAid: () => "",
			answerDemand: () => "",
			hearReport: () => {},
			shipSays: () => {},
			tone: () => {},
		});
		radio.step(0);
		radio.talk();
		radio.step(20);
		const rows = () => radio.screen()?.rows.map((r) => r.say) ?? [];
		return { radio, rows };
	}

	test("answers with what it heard, who heard it and how old it is", () => {
		const { radio, rows } = hail(later, hearing);
		expect(rows()).toContain("Any distress calls?");
		radio.walk(1);
		expect(radio.screen()?.rows.find((r) => r.marked)?.id).toBe(
			"topic:distress-calls",
		);
		radio.talk();
		radio.step(20);
		expect(radio.screen()?.line?.text).toContain(
			`went silent, unanswered. Heard by ${hearing.name}, 8 minutes ago.`,
		);
	});

	test("a station that heard nothing is not asked", () => {
		expect(hail(later, outOfRange).rows()).not.toContain("Any distress calls?");
	});
});

describe("the Board", () => {
	test("shows the bulletin with its source and age", () => {
		const html = boardBody({
			state: emptyRequests(),
			offers: [],
			selectedId: null,
			message: "",
			now: unansweredAtS + 30,
			notices: notices(later, hearing),
		} as never);
		expect(html).toContain("data-live-station-report");
		expect(html).toContain(hearing.name);
		expect(html).toContain("30s old");
		const two = boardBody({
			state: emptyRequests(),
			offers: [],
			selectedId: null,
			message: "",
			now: unansweredAtS,
			notices: [...notices(later, hearing), ...notices(later, hearing)],
		} as never);
		expect(two.match(/data-live-station-report/g)).toHaveLength(2);
		expect(two).not.toMatch(/<\/p>[^<]+<p/);
	});
});

describe("which attacks call", () => {
	type Row = WorldState["galaxies"][number]["missingShipments"][number];
	const attackedRow = (change: Partial<Row>): WorldState => ({
		...early,
		galaxies: early.galaxies.map((env, i) =>
			i
				? env
				: {
						...env,
						incidentReports: undefined,
						missingShipments: [{ ...env.missingShipments[0], ...change }],
					},
		),
	});
	const kinds = (change: Partial<Row>, at = unansweredAtS) =>
		reportsOf(hearIncidents(attackedRow(change), at)).map((r) => r.kind);
	const lost = { intervention: "none", outcome: "lost" } as const;

	test.each([
		["nobody yet answering", {}, ["mayday"]],
		["a loss nobody answered", { timeline: lost }, ["unanswered"]],
		["a row from before the timeline", { timeline: undefined }, ["mayday"]],
		[
			"a freighter that arrived",
			{ timeline: { intervention: "none", outcome: "recovered" } },
			["mayday"],
		],
		[
			"the pilot's kill during the attack",
			{ timeline: lost, attack: { byPilot: true, endedAtS: lossAtS + 1 } },
			["mayday"],
		],
		[
			"the pilot's kill before it",
			{ attack: { byPilot: true, endedAtS: lossAtS - 1 } },
			[],
		],
		[
			"the pilot's kill as it began",
			{ attack: { byPilot: true, endedAtS: lossAtS } },
			[],
		],
		[
			"a raider's early kill",
			{ attack: { endedAtS: lossAtS - 1 } },
			["mayday"],
		],
		["a collision", { cause: "accident" }, []],
		["a voyage still on its way", { phase: "scheduled" }, []],
	] as const)("%s", (_, change, expected) => {
		expect(kinds(change as Partial<Row>)).toEqual([...expected]);
	});

	test("the call is unanswered from the moment the window closes, not before", () => {
		expect(kinds({ timeline: lost }, unansweredAtS - 1)).toEqual(["mayday"]);
		expect(kinds({ timeline: lost }, unansweredAtS)).toEqual(["unanswered"]);
	});

	test("an attack still being fought is heard from where it began", () => {
		const record = galaxy.systems[36];
		const reserved = reserveMissingShipment(
			newWorld(47),
			record,
			buildHaulerPlans(galaxy, 36, (i) =>
				generateContents(galaxy.systems[i]),
			).map((p) => p.actor),
		);
		const [row] = reserved.galaxies[0].missingShipments;
		const world: WorldState = {
			...reserved,
			galaxies: reserved.galaxies.map((env, i) =>
				i
					? env
					: {
							...env,
							missingShipments: [{ ...row, phase: "attacked", attack: {} }],
						},
			),
		};
		expect(
			reportsOf(hearIncidents(world, row.binding.lossAtS + 1)),
		).toHaveLength(1);
	});

	test("a station exactly at the reach hears", () => {
		const at = (x: number) =>
			stationsInEarshot(
				[{ key: keyOf(hearing), type: "refinery", pos: { x, y: 0, z: 0 } }],
				{ x: 0, y: 0, z: 0 },
				10,
			);
		expect(at(10)).toEqual([keyOf(hearing)]);
		expect(at(11)).toEqual([]);
	});
});

describe("who holds what", () => {
	const world = (reports: IncidentReport[]): WorldState => ({
		...early,
		galaxies: early.galaxies.map((env, i) =>
			i ? env : { ...env, incidentReports: reports },
		),
	});
	const report = (change: Partial<IncidentReport>): IncidentReport => ({
		incidentId: "a",
		system,
		source: keyOf(hearing),
		holder: keyOf(hearing),
		kind: "mayday",
		atS: 1,
		...change,
	});

	test("only a station's own copy of what it heard goes aboard", () => {
		const elsewhere = world([report({ holder: keyOf(outOfRange) })]);
		expect(visitStation(elsewhere, berth(hearing))).toBe(elsewhere);
		expect(
			reportsOf(visitStation(world([report({})]), berth(hearing))).map(
				(r) => r.holder,
			),
		).toContain("courier");
	});

	test("notices run newest first, the news among them", () => {
		const mixed = world([
			report({ atS: 5 }),
			report({ incidentId: "b", atS: 9 }),
			report({ incidentId: "c", atS: 7 }),
			report({
				incidentId: "c",
				source: keyOf(outOfRange),
				holder: keyOf(outOfRange),
				atS: 7,
			}),
		]);
		expect(notices(mixed, hearing).map((n) => [n.source, n.atS])).toEqual([
			[hearing.name, 9],
			[hearing.name, 7],
			["Galactic news", 7],
			[hearing.name, 5],
		]);
	});

	test("a station's radio answers only from what it holds", () => {
		const both = world([
			report({ atS: 5 }),
			report({ incidentId: "b", atS: 9 }),
			report({ incidentId: "c", holder: keyOf(outOfRange) }),
		]);
		expect(
			stationReportFacts(both, 0, keyOf(hearing)).reports.map((r) => r.id),
		).toEqual([`b|${keyOf(hearing)}|mayday`, `a|${keyOf(hearing)}|mayday`]);
	});
});

describe("the store", () => {
	const parse = (raw: unknown, now: number) =>
		parseIncidentReports(raw, now, 47, 0);
	const report = (n: number): IncidentReport => ({
		incidentId: `i${n}`,
		system: 1,
		source: keyOf(hearing),
		holder: keyOf(hearing),
		kind: "mayday",
		atS: n,
	});
	const full = fileReports(
		[],
		Array.from({ length: INCIDENT_REPORT_LIMIT }, (_, i) => report(i + 1)),
	);

	test("is bounded, drops the oldest, and does not take it back", () => {
		const next = fileReports(full, [report(100)]);
		expect(next).toHaveLength(INCIDENT_REPORT_LIMIT);
		expect(next[0].atS).toBe(2);
		expect(fileReports(next, [report(1)])).toBe(next);
	});

	test("reads an absent list as a save from before it", () => {
		expect(parse(undefined, 0)).toBeUndefined();
		expect(roundTrip(voyage.reserved).world.galaxies[0]).not.toHaveProperty(
			"incidentReports",
		);
	});

	test("accepts every value at its bound", () => {
		const edges = [
			{ ...report(1), atS: 0, system: 0, incidentId: "a".repeat(128) },
			{ ...report(100), system: 255, holder: "courier" },
		];
		expect(parse(edges, 100)).toEqual(edges as never);
		expect(parse(full, 100)).toHaveLength(INCIDENT_REPORT_LIMIT);
	});

	test("a save naming a station that does not exist is refused whole", () => {
		const forged: WorldState = {
			...early,
			galaxies: early.galaxies.map((env, i) =>
				i
					? env
					: {
							...env,
							incidentReports: [
								{
									...reportsOf(early)[0],
									source: `${system}:nowhere` as never,
								},
							],
						},
			),
		};
		expect(() => roundTrip(forged)).toThrow("incident reports");
	});

	test.each([
		["not a list", {}],
		["too long", [...full, report(99)]],
		["a repeat", [report(1), report(1)]],
		["from the future", [report(500)]],
		["dated before the game began", [{ ...report(5), atS: -1 }]],
		["an unknown field", [{ ...report(5), pos: 1 }]],
		["an unknown kind", [{ ...report(5), kind: "rumour" }]],
		["no source", [{ ...report(5), source: "someone" }]],
		["no holder", [{ ...report(5), holder: "someone" }]],
		[
			"a source that is no station",
			[{ ...report(5), source: `${system}:nowhere` }],
		],
		["a source one past the chart", [{ ...report(5), source: "256:nowhere" }]],
		[
			"a recording from no station",
			[{ ...report(5), holder: "courier", source: `${system}:nowhere` }],
		],
		["a holder that is no station", [{ ...report(5), holder: "1:nowhere" }]],
		["an unlawful source", [{ ...report(5), source: keyOf(outpost) }]],
		["no incident", [{ ...report(5), incidentId: "" }]],
		["a system off the chart", [{ ...report(5), system: 256 }]],
		["an empty row", [null]],
		["an identity that is not text", [{ ...report(5), incidentId: ["a"] }]],
		["an identity too long", [{ ...report(5), incidentId: "a".repeat(129) }]],
		["one good row and one bad", [report(5), null]],
		["a time that is not a number", [{ ...report(5), atS: "5" }]],
	])("refuses a saved list that is %s", (_, raw) => {
		expect(() => parse(raw, 100)).toThrow("incident reports");
	});
});
