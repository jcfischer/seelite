import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { chartedField } from "../src/asteroid-field";
import {
	type CarrierKey,
	carrierKey,
	systemIndexOfKey,
} from "../src/carrier-key";
import { carrierManifest } from "../src/carrier-manifest";
import {
	CARGO_DECLINE_SHARE,
	choose,
	createComms,
	hail,
	hangUp,
	nextLine,
	type Party,
	type Report,
	replies,
	type SpeakerFacts,
	spokenSpan,
	topicBook,
} from "../src/conversation";
import { isTrap, type TrapMode } from "../src/false-beacon";
import { INCIDENT_INTERVENTION_S } from "../src/incident-time";
import { generateGalaxy } from "../src/galaxy";
import {
	buildHaulerPlans,
	type HaulerPlan,
	inboundCandidates,
	routeVoyages,
} from "../src/inter-system-traffic";
import { chooseShipment } from "../src/late-departure";
import { commodity } from "../src/market";
import {
	cargoFacts,
	pilotFacts,
	stationShortage,
	withStationFacts,
} from "../src/pilot-facts";
import { memoryIncidentId } from "../src/missing-shipment-rows";
import { tradeOf, voiced } from "../src/pilot-lines";
import { hearOverdue, shipReports, stationOverdue } from "../src/pilot-news";
import { PilotTalk, type TalkingShip } from "../src/pilot-talk";
import { PILOT_TOPICS, RADIO_TOPICS } from "../src/pilot-topics";
import {
	type DockVisit,
	flownLeg,
	legDueAtS,
	type MetShip,
	voyageDocks,
} from "../src/pilot-voyage";
import { projectSystemTrafficAuthority } from "../src/station-route";
import { generateContents, type SystemContents } from "../src/system";
import {
	advanceTo,
	armMissingShipment,
	freightStockNow,
	newWorld,
	parseWorld,
	serializeWorld,
	shipmentSearch,
	shortageDueAtS,
	type WorldState,
} from "../src/world-state";
import { laterCase } from "./helpers/later-case";
import { incident } from "./helpers/shipment-incident";

const SEED = 47;
const SYSTEM = 2;
const galaxy = generateGalaxy(SEED, 0);
const record = galaxy.systems[SYSTEM];
const contents = new Map<number, SystemContents>();
const contentsFor = (index: number) => {
	const known = contents.get(index) ?? generateContents(galaxy.systems[index]);
	contents.set(index, known);
	return known;
};
const plans: HaulerPlan[] = [
	...buildHaulerPlans(galaxy, SYSTEM, contentsFor),
	...inboundCandidates(galaxy, SYSTEM, contentsFor),
];
const stationName = (system: number, id: string) =>
	contentsFor(system).stations.find((s) => s.id === id)!.name;

const metAt = (flown: HaulerPlan, now: number): MetShip => {
	const plan = flown.vocation === "hauler" ? flown : undefined;
	const route = projectSystemTrafficAuthority({
		record,
		actor: flown.actor,
		gameTime: now,
		haulerVoyages: plan && routeVoyages(galaxy, plan, SYSTEM, now, contentsFor),
	});
	return { galaxy, record, actor: flown.actor, route, plan, contentsFor };
};
const TIMES = [20_000, 20_150, 20_300, 20_750, 20_900, 21_050];
const met = TIMES.flatMap((now) =>
	plans.slice(0, 60).map((plan) => ({ now, ship: metAt(plan, now) })),
);
const flying = met.flatMap(({ now, ship }) => {
	const leg = flownLeg(ship);
	return leg ? [{ now, ship, leg }] : [];
});

const manifestOf = ({ actor, route }: MetShip) =>
	carrierManifest(record.seed, actor.key, 0, route.visitAwayOrdinal!, {
		holdT: 20,
		government: record.government,
	});
const talking = (
	ship: MetShip,
	over: Partial<TalkingShip> = {},
): TalkingShip => ({
	...ship,
	instance: 0,
	voyage: ship.route.visitAwayOrdinal!,
	manifest: manifestOf(ship),
	homeSeed: record.seed,
	...over,
});

const world = newWorld(SEED);
const factsOf = (
	ship: TalkingShip,
	now: number,
	standing: "clean" | "wanted" | "fugitive" = "clean",
) => new PilotTalk().ship({ world, now, standing }, ship);

type Voice = "freighter" | "patrol" | "miner" | "prospector" | "station";
const partyOf = (voice: Voice): Party => ({
	id: `${voice}#0/0`,
	type: voice === "station" ? "station" : "ship",
	name: "TESTER",
	does: voice,
});
const settled = (comms: ReturnType<typeof createComms>) => {
	let at = comms;
	while (at.talk?.waiting.length) at = nextLine(at);
	return nextLine(at);
};
function call(
	voice: Voice,
	radio = createComms(topicBook(RADIO_TOPICS), 30_000),
) {
	let comms = settled(
		hail(
			radio,
			{
				crewed: true,
				...voiced(voice, partyOf(voice)),
				distanceKm: 10,
				attacked: false,
				busy: null,
			},
			true,
		).comms,
	);
	return {
		offered: (facts: SpeakerFacts) =>
			replies(comms, facts).map(({ say }) => say),
		ask(say: string, facts: SpeakerFacts) {
			const topic = replies(comms, facts).find((r) => r.say === say)?.topic;
			if (!topic) return null;
			const turn = choose(comms, topic, facts);
			comms = settled(turn.comms);
			return { text: turn.comms.talk!.heard.at(-1)!.text, turn };
		},
		again: () => call(voice, hangUp(comms).comms),
	};
}
const say = (voice: Voice, asks: string, facts: SpeakerFacts) =>
	call(voice).ask(asks, facts)?.text;

describe("the approved lines", () => {
	const spec = readFileSync("docs/specs/communications.md", "utf8");
	const section = spec.slice(
		spec.indexOf("## 11."),
		spec.indexOf("**Rescued survivor"),
	);
	const approved = (who: string) => {
		const at = section.indexOf(`**${who}.**`);
		const table = section.slice(
			section.indexOf("| Moment", at),
			section.indexOf("\n\n", section.indexOf("| Moment", at)),
		);
		return [...table.matchAll(/`(.*?)` \|$/gm)].map(([, line]) => line);
	};
	const fixed =
		/^\{(ship|station)\}|^Hello there|^Patrol out|^Good talking|^All right|^Right\.|^Not now|^Clearance|^Docking request/;

	test.each([
		["Freighter", "freighter"],
		["Patrol", "patrol"],
		["Miner", "miner"],
		["Prospector", "prospector"],
		["Station", "station"],
	])("%s says what the principal approved and nothing else", (who, speaker) => {
		const spoken = PILOT_TOPICS.filter((r) => r.speaker === speaker).flatMap(
			({ answer, again = [], news = {} }) => [
				...answer,
				...again,
				...Object.values(news).flat(),
			],
		);
		expect(spoken.sort()).toEqual(
			approved(who)
				.filter((line) => !fixed.test(line))
				.sort(),
		);
	});
});

test("each speaker's topics come in this order", () => {
	const { rows } = topicBook(PILOT_TOPICS);
	const speakers = ["freighter", "patrol", "miner", "prospector", "station"];
	expect(
		speakers.flatMap((who) =>
			rows.filter(({ speaker }) => speaker === who).map(({ id }) => id),
		),
	).toEqual([
		"freighter-route",
		"freighter-cargo",
		"freighter-cargo-declined",
		"freighter-news",
		"patrol-record-clean",
		"patrol-record-wanted",
		"patrol-trouble",
		"patrol-route",
		"miner-route",
		"miner-cargo",
		"miner-cargo-declined",
		"miner-news",
		"prospector-route",
		"prospector-rock",
		"prospector-cargo",
		"prospector-news",
		"station-shortage",
		"station-news",
	]);
});

describe("a ship on a real voyage", () => {
	test("the sample has local ships and haulers, on both legs", () => {
		const kinds = new Set(
			flying.map(
				({ ship, leg }) => `${ship.plan ? "hauler" : "local"} ${leg.direction}`,
			),
		);
		expect(kinds).toContain("local outbound");
		expect(kinds).toContain("local return");
		expect(kinds).toContain("hauler outbound");
		expect(kinds).toContain("hauler return");
	});

	test("is in the berth it named at the time it said, in this system or the next", () => {
		for (const { now, ship, leg } of flying) {
			const dueAtS = legDueAtS(ship, leg, now)!;
			expect(dueAtS).toBeGreaterThan(now);
			const { plan, actor, route } = ship;
			const seen = (atS: number) =>
				projectSystemTrafficAuthority({
					record: galaxy.systems[leg.to.system],
					actor,
					gameTime: atS,
					haulerVoyages:
						plan &&
						routeVoyages(
							galaxy,
							plan,
							leg.to.system,
							atS,
							contentsFor,
							route.visitAwayOrdinal,
						),
				});
			const there = seen(dueAtS + 1);
			expect(there.terminalStationId).toBe(leg.to.stationId);
			expect(["docked-away", "parked-home", "launch-queued"]).toContain(
				there.phase,
			);
			expect(["docked-away", "parked-home"]).not.toContain(
				seen(dueAtS - 1).phase,
			);
		}
	});

	test("a ship that left late says when it arrives, and not when it should have", () => {
		const { now, ship } = flying.find(
			(f) => !f.ship.plan && f.leg.direction === "outbound",
		)!;
		const { route, actor } = ship;
		const late = 40;
		const activeVisit = {
			departureAtS: route.visitDepartureAtS!,
			launchReadyAtS: route.visitLaunchReadyAtS! + late,
			awayOrdinal: route.visitAwayOrdinal!,
			homeBerthId: route.visitHomeBerthId,
			outboundDepartureAtS: route.visitOutboundDepartureAtS! + late,
		};
		const project = (gameTime: number) =>
			projectSystemTrafficAuthority({ record, actor, gameTime, activeVisit });
		const delayed = { ...ship, route: project(now + late) };
		const leg = flownLeg(delayed)!;
		const dueAtS = legDueAtS(delayed, leg, now + late)!;
		expect(leg).toEqual(flownLeg(ship)!);
		expect(dueAtS).toBeGreaterThan(legDueAtS(ship, flownLeg(ship)!, now)!);
		expect(project(dueAtS + 1).phase).toBe("docked-away");
		expect(project(dueAtS - 1).phase).not.toBe("docked-away");
	});

	test("a leg that never ends has no arrival", () => {
		const { ship, leg, now } = flying.find((f) => f.ship.plan)!;
		const route = { ...ship.route, visitAwayOrdinal: 1_000_000 };
		expect(legDueAtS({ ...ship, route }, leg, now)).toBeNull();
	});

	test.each([
		"parked-home",
		"launch-queued",
		"docked-away",
		"abstract-away",
		"hyperspace-away",
	] as const)("a ship that is %s flies no leg", (phase) => {
		const { ship } = flying[0];
		expect(flownLeg({ ...ship, route: { ...ship.route, phase } })).toBeNull();
	});

	test("a ship on no voyage flies no leg", () => {
		const { ship } = flying.find((f) => f.ship.plan)!;
		const route = { ...ship.route, visitAwayOrdinal: undefined };
		expect(flownLeg({ ...ship, route })).toBeNull();
	});

	test("a hauler that leaves the system names the station it jumps to", () => {
		const leaving = flying.filter(({ leg }) => leg.to.system !== SYSTEM);
		expect(leaving.length).toBeGreaterThan(0);
		for (const { now, ship, leg } of leaving) {
			const facts = factsOf(talking(ship), now);
			expect(facts.own.destination?.text).toBe(
				stationName(leg.to.system, leg.to.stationId),
			);
			expect(facts.own.time).toBeDefined();
		}
	});

	test("a ship in its berth is not asked where it is headed", () => {
		const berthed = met.filter(({ ship }) =>
			["parked-home", "docked-away"].includes(ship.route.phase),
		);
		expect(berthed.length).toBeGreaterThan(0);
		for (const { ship, now } of berthed) {
			expect(flownLeg(ship)).toBeNull();
			expect(
				call("freighter").offered(factsOf(talking(ship), now)),
			).not.toContain("Where are you headed?");
		}
	});

	test("a route that is worked out later gets its destination in the same talk", () => {
		const [{ ship, now }] = flying;
		const talk = new PilotTalk();
		const ask = (warmIncomplete: boolean) =>
			talk.ship(
				{ world, now, standing: "clean" },
				talking({ ...ship, route: { ...ship.route, warmIncomplete } }),
			);
		ask(true);
		expect(ask(false)).toEqual(factsOf(talking(ship), now));
	});

	test("answers the route in its own words, and notices a second question", () => {
		const { ship, now, leg } = flying[0];
		const facts = factsOf(talking(ship), now);
		const to = stationName(leg.to.system, leg.to.stationId);
		const first = call("freighter");
		expect(first.ask("Where are you headed?", facts)?.text).toBe(
			`${to}. I'm due there in ${facts.own.time!.text}.`,
		);
		const later = factsOf(talking(ship), now + 61);
		expect(first.again().ask("Where are you headed?", later)?.text).toBe(
			`Still ${to}. Nothing has changed.`,
		);
		expect(say("miner", "Where are you headed?", facts)).toBe(
			`${to}. I'll sleep when I've docked.`,
		);
		expect(say("patrol", "Where are you headed?", facts)).toBe(
			"I'm on patrol. I don't give out my route.",
		);
	});

	test("one pilot's answers do not leak into the next ship's", () => {
		const talk = new PilotTalk();
		const moment = { world, standing: "clean" as const };
		for (const { ship, now } of flying.slice(0, 6)) {
			const kept = talk.ship({ ...moment, now }, talking(ship));
			expect(kept).toEqual(factsOf(talking(ship), now));
		}
	});
});

describe("what a ship carries", () => {
	const [{ ship, now }] = flying;
	const answers = (manifest: TalkingShip["manifest"], voyage = 0) =>
		cargoFacts({
			systemSeed: 1,
			key: ship.actor.key,
			instance: 0,
			voyage,
			homeward: false,
			manifest,
		});

	test("the good it names is the main good of the load it carries", () => {
		let named = 0;
		for (const { ship, now } of flying) {
			const { good } = factsOf(talking(ship), now).own;
			if (!good) continue;
			named++;
			const lines = manifestOf(ship);
			const most = Math.max(...lines.map((l) => l.tonnes));
			expect(
				lines.filter((l) => l.tonnes === most).map((l) => l.good),
			).toContain(good.fact as string);
		}
		expect(named).toBeGreaterThan(0);
	});

	test("a ship draws its answer for the leg it is on", () => {
		const load = [{ good: "Food", tonnes: 5 }];
		for (const { ship, now, leg } of flying) {
			const { good, declines } = factsOf(
				talking(ship, { manifest: load }),
				now,
			).own;
			const { good: named } = cargoFacts({
				systemSeed: record.seed,
				key: ship.actor.key,
				instance: 0,
				voyage: ship.route.visitAwayOrdinal!,
				homeward: leg.direction === "return",
				manifest: load,
			});
			expect(good).toEqual(named);
			expect(declines === undefined).toBe(named !== undefined);
		}
	});

	test("an empty hold is not asked about", () => {
		const facts = factsOf(talking(ship, { manifest: [] }), now);
		expect(call("freighter").offered(facts)).not.toContain(
			"What are you carrying?",
		);
	});

	test("a load keeps its answer for the whole leg, and the draw never moves", () => {
		const draw = (homeward: boolean) =>
			Array.from({ length: 24 }, (_, voyage) =>
				cargoFacts({
					systemSeed: 1,
					key: carrierKey(SYSTEM, "traffic-0"),
					instance: 0,
					voyage,
					homeward,
					manifest: [{ good: "Food", tonnes: 5 }],
				}).declines
					? "-"
					: "+",
			).join("");
		expect([draw(false), draw(true)]).toMatchInlineSnapshot(`
		  [
		    "+++--+-++++--+-++++++-++",
		    "++-++++++--+++++++-+++++",
		  ]
		`);
	});

	test("the same leg gives the same answer when it is asked again, also after a reload", () => {
		const reloaded = parseWorld(
			JSON.parse(JSON.stringify(serializeWorld(world))),
		);
		for (const { ship, now } of flying) {
			const own = (from: WorldState) =>
				new PilotTalk().ship(
					{ world: from, now, standing: "clean" },
					talking(ship, { manifest: [{ good: "Food", tonnes: 5 }] }),
				).own;
			expect(own(reloaded).good).toEqual(own(world).good);
			expect(own(reloaded).declines).toEqual(own(world).declines);
		}
	});

	const FOOD = [{ good: "Food", tonnes: 5 }];
	const voyages = Array.from({ length: 4000 }, (_, i) => i);

	test("one honest load in four is not named", () => {
		const declined = voyages.filter((v) => answers(FOOD, v).declines).length;
		const share = declined / voyages.length;
		expect(Math.abs(share - CARGO_DECLINE_SHARE)).toBeLessThan(0.03);
	});

	test("the two legs of a voyage are drawn apart", () => {
		const back = (voyage: number) =>
			cargoFacts({
				systemSeed: 1,
				key: ship.actor.key,
				instance: 0,
				voyage,
				homeward: true,
				manifest: FOOD,
			}).declines;
		expect(voyages.some((v) => !!back(v) !== !!answers(FOOD, v).declines)).toBe(
			true,
		);
	});

	test("contraband is never named, whatever lies on top of it", () => {
		const hidden = [
			{ good: "Food", tonnes: 9 },
			{ good: "Narcotics", tonnes: 1 },
		];
		expect(commodity("Narcotics").illegal).toBe(true);
		expect(
			voyages.slice(0, 200).every((v) => answers(hidden, v).declines),
		).toBe(true);
	});

	test("the question reads the same whether the ship answers or declines", () => {
		const base = factsOf(talking(ship), now);
		const own = { voyage: base.own.voyage };
		const names = {
			...base,
			own: { ...own, good: { text: "food", fact: "Food" } },
		};
		const declines = {
			...base,
			own: { ...own, declines: { text: "", fact: 1 } },
		};
		for (const voice of ["freighter", "miner"] as const)
			expect(call(voice).offered(names)).toEqual(call(voice).offered(declines));
		expect(say("freighter", "What are you carrying?", names)).toBe(
			"Mostly food.",
		);
		expect(say("freighter", "What are you carrying?", declines)).toBe(
			"That's between me and the buyer.",
		);
		expect(say("prospector", "What are you carrying?", names)).toBe(
			"If I told you, you'd go and look for it.",
		);
	});
});

describe("the public record", () => {
	const [{ ship, now }] = flying;
	const ASK = "Is my record clean?";

	test("a patrol tells the pilot's standing, and notices when it changes", () => {
		const clean = factsOf(talking(ship), now);
		const first = call("patrol");
		expect(first.ask(ASK, clean)?.text).toBe(
			"Your record is clean. Keep it that way.",
		);
		const second = first.again();
		expect(second.ask(ASK, clean)?.text).toBe("Still clean.");
		for (const standing of ["wanted", "fugitive"] as const)
			expect(
				second.again().ask(ASK, factsOf(talking(ship), now, standing))?.text,
			).toStartWith("No. You're wanted here");
	});

	test("only a patrol is asked about the pilot's record", () => {
		const facts = factsOf(talking(ship), now);
		expect(call("freighter").offered(facts)).not.toContain(ASK);
	});

	test("a prospector names the charted field, where there is one", () => {
		const { hostId } = chartedField(record, contentsFor(SYSTEM))!;
		const facts = factsOf(talking(ship), now);
		expect(say("prospector", "Know any good rock?", facts)).toBe(
			`There's a charted field near ${stationName(SYSTEM, hostId!)}. Everyone knows that one.`,
		);
		const { body: _, ...elsewhere } = facts.record;
		expect(
			call("prospector").offered({ ...facts, record: elsewhere }),
		).not.toContain("Know any good rock?");
	});
});

describe("what a pilot has to answer from", () => {
	const YES = { text: "", fact: 1 };
	const pilot = {
		heading: { station: "QUERIOR", dueAtS: 1_000 as number | null },
		cargo: {},
		standing: "clean" as const,
		rockNear: null,
		reports: [],
		now: 100,
	};

	test("the time to go is to the nearest minute, and one leg is one fact", () => {
		expect(pilotFacts(pilot)).toEqual({
			own: {
				voyage: YES,
				destination: { text: "QUERIOR", fact: "QUERIOR" },
				time: { text: "15 minutes", fact: "QUERIOR" },
			},
			record: { clean: YES },
			reports: [],
			found: new Set(),
		});
		const nearly = pilotFacts({ ...pilot, now: 135 });
		expect(nearly.own.time?.text).toBe("14 minutes");
	});

	test("an unknown arrival keeps the destination and leaves the time out", () => {
		const heading = { station: "QUERIOR", dueAtS: null };
		const { own } = pilotFacts({ ...pilot, heading });
		expect(own.destination?.text).toBe("QUERIOR");
		expect("time" in own).toBe(false);
	});

	test("a good is written in small letters inside a sentence", () => {
		const named = Array.from({ length: 40 }, (_, voyage) =>
			cargoFacts({
				systemSeed: 1,
				key: carrierKey(SYSTEM, "traffic-0"),
				instance: 0,
				voyage,
				homeward: false,
				manifest: [{ good: "Food", tonnes: 5 }],
			}),
		);
		expect(named).toContainEqual({ good: { text: "food", fact: "Food" } });
		expect(named).toContainEqual({ declines: YES });
	});

	test("a ship that is late gives its destination and no time", () => {
		const { ship, now, leg } = flying.find((f) => !f.ship.plan)!;
		const talk = new PilotTalk();
		const at = (when: number) =>
			talk.ship({ world, now: when, standing: "clean" }, talking(ship));
		const dueAtS = legDueAtS(ship, leg, now)!;
		expect(at(now).own.time).toBeDefined();
		expect(at(dueAtS).own.time).toBeUndefined();
		expect(at(dueAtS).own.destination).toBeDefined();
	});

	test("a system with no charted field has nothing to point at", () => {
		const bare = galaxy.systems.find(
			(r) => !chartedField(r, contentsFor(r.index)),
		)!;
		const { ship, now } = met.find(
			(m) => m.ship.route.phase === "parked-home",
		)!;
		expect(
			"body" in
				factsOf(
					talking({
						...ship,
						record: bare,
						route: { ...ship.route, phase: "hyperspace-away" },
					}),
					now,
				).record,
		).toBe(false);
		expect("body" in factsOf(talking(ship), now).record).toBe(true);
	});

	test("a station adds its shelves and its loads to what it heard", () => {
		const heard = {
			id: "h",
			source: "ORRERE",
			atS: 1,
			operands: {},
		};
		const own = { ...heard, id: "o" };
		const base = {
			own: {},
			record: {},
			reports: [heard],
			found: new Set<string>(),
		};
		expect(
			withStationFacts(base, { shortage: "Food", overdue: [own] }),
		).toEqual({
			...base,
			own: { good: { text: "food", fact: "Food" }, answersNews: YES },
			reports: [heard, own],
		});
		expect(withStationFacts(base, { shortage: null, overdue: null })).toEqual(
			base,
		);
	});
});

describe("ships that are not on an ordinary voyage", () => {
	const nothing: SpeakerFacts = {
		own: {},
		record: {},
		reports: [],
		found: new Set(),
	};

	test("they are asked nothing about a voyage, a load or the news", () => {
		for (const voice of ["freighter", "patrol", "miner", "prospector"] as const)
			expect(call(voice).offered(nothing)).toEqual(["End the call"]);
	});

	test("every ordinary trade has its own topics", () => {
		for (const hull of ["freighter", "interceptor", "miner", "explorer"])
			expect(
				PILOT_TOPICS.some(
					({ speaker }) => speaker === tradeOf(hull as never).voice,
				),
			).toBe(true);
	});
});

const localOverdue = (
	world: WorldState,
	place: { galaxy: number; system: number },
	key: CarrierKey,
	now: number,
) =>
	shipReports(
		world,
		contentsFor,
		{ ...place, key, isLocal: true, docks: [] },
		now,
	);

describe("news of an overdue load", () => {
	const { lost, due, binding, stationName: nameOf } = incident(SEED, SYSTEM);
	const place = { galaxy: 0, system: SYSTEM };
	const other = carrierKey(SYSTEM, "traffic-99");
	const at = due + 60;

	test("a local pilot passes it on under the refinery's name and its own age", () => {
		const [report] = localOverdue(lost, place, other, at);
		expect(report).toMatchObject({ source: nameOf(binding.to), atS: due });
		const facts = {
			own: { voyage: { text: "", fact: 1 } },
			record: {},
			reports: [report],
			found: new Set<string>(),
		};
		const radio = call("freighter", createComms(topicBook(RADIO_TOPICS), at));
		expect(radio.ask("Any news?", facts)?.text).toBe(
			`${nameOf(binding.to)} says a load of ${binding.good.toLowerCase()} from ${nameOf(binding.from)} never arrived. That was 1 minute ago.`,
		);
		expect(radio.again().ask("Any news?", facts)?.text).toBe(
			"You've had all my news.",
		);
	});

	test("a ship in local trade has heard, and a hauler only at the refinery", () => {
		const told = (ship: MetShip) =>
			new PilotTalk().ship(
				{ world: lost, now: at, standing: "clean" },
				talking(ship),
			).reports;
		const refinery = contentsFor(SYSTEM).stations.find(
			(s) => s.id === binding.to,
		)!;
		const key = carrierKey(SYSTEM, refinery.localCarrierId);
		const locals = flying.filter(
			({ ship }) => !ship.plan && ship.actor.key !== binding.key,
		);
		for (const { ship } of locals)
			expect(told(ship).map(({ kind }) => kind)).toEqual(["overdue"]);
		const beenThere = locals.map(({ ship, leg, now }) =>
			voyageDocks(ship, leg, now).some(({ station }) => station === key),
		);
		expect(beenThere).toContain(false);
		const knows = flying
			.filter(({ ship }) => ship.plan)
			.map(({ ship, leg, now }) => {
				const docked = voyageDocks(ship, leg, now).some(
					({ station }) => station === key,
				);
				expect(told(ship).length > 0).toBe(docked);
				return docked;
			});
		expect(new Set(knows).size).toBe(2);
	});

	test("the report is known by its incident, from the moment it is due", () => {
		const [report] = localOverdue(lost, place, other, due);
		expect(report.id).toBe(
			`${memoryIncidentId(lost.galaxies[0].missingShipments[0])}|overdue`,
		);
	});

	test("nobody has heard of it before it was due, or in another system", () => {
		expect(localOverdue(lost, place, other, due - 1)).toEqual([]);
		expect(localOverdue(lost, { ...place, system: 3 }, other, at)).toEqual([]);
	});

	test("the lost ship does not report itself", () => {
		expect(localOverdue(lost, place, binding.key, at)).toEqual([]);
	});

	test("only the refinery that waits for it reports it as its own", () => {
		const ask = (stationId: string) =>
			stationOverdue(lost, contentsFor, { ...place, stationId }, at);
		expect(ask(binding.to)).toHaveLength(1);
		expect(ask(binding.from)).toEqual([]);
	});

	test("the same berth in another system waits for nothing", () => {
		expect(
			stationOverdue(
				lost,
				contentsFor,
				{ ...place, system: 3, stationId: binding.to },
				at,
			),
		).toEqual([]);
	});

	test("the newest of several loads is told first", () => {
		const [row] = lost.galaxies[0].missingShipments;
		const older = {
			...row,
			binding: { ...row.binding, voyage: row.binding.voyage - 1 },
		};
		const early = {
			...older,
			binding: {
				...older.binding,
				arrivalAtS: row.binding.arrivalAtS - 100,
				lossAtS: row.binding.lossAtS - 100,
			},
		};
		const both: WorldState = {
			...lost,
			galaxies: lost.galaxies.map((env, i) =>
				i === 0 ? { ...env, missingShipments: [early, row] } : env,
			),
		};
		for (const reports of [
			localOverdue(both, place, other, at),
			stationOverdue(
				both,
				contentsFor,
				{ ...place, stationId: binding.to },
				at,
			)!,
		]) {
			expect(reports).toHaveLength(2);
			expect(reports[0].atS).toBeGreaterThan(reports[1].atS);
		}
	});

	test("a merchant who does not trust the pilot is not asked for its loads", () => {
		const promise = {
			id: "p",
			kind: "exclusive",
			subject: "recording",
			beneficiary: "merchant",
			destination: binding.to,
			atS: at - 10,
			status: "broken",
			breach: { buyer: "other", atS: at - 8, heardAtS: at - 5 },
		};
		const wary = edited({ memory: { promises: [promise] } });
		const here = { ...place, stationId: binding.to };
		expect(stationOverdue(wary, contentsFor, here, at)).toBeNull();
		expect(stationOverdue(wary, contentsFor, here, due - 1)).toEqual([]);
	});

	const edited = (row: object): WorldState => ({
		...lost,
		galaxies: lost.galaxies.map((env, i) =>
			i === 0
				? {
						...env,
						missingShipments: env.missingShipments.map((r) => ({
							...r,
							...row,
						})),
					}
				: env,
		),
	});

	test("a load that was never lost is not overdue, and neither is a trap", () => {
		for (const row of [{ phase: "freed" }, { attack: { trap: true } }])
			expect(localOverdue(edited(row), place, other, at)).toEqual([]);
	});

	test("a hauler knows it only from the refinery's own dock, after it was due", () => {
		const port = (id: string) =>
			carrierKey(
				SYSTEM,
				contentsFor(SYSTEM).stations.find((s) => s.id === id)!.localCarrierId,
			);
		const told = (id: string, untilS: number) =>
			shipReports(
				lost,
				contentsFor,
				{
					galaxy: 0,
					system: 3,
					key: other,
					isLocal: false,
					docks: [{ station: port(id), untilS }],
				},
				at,
			).filter(({ kind }) => kind === "overdue");
		expect(told(binding.to, due)).toHaveLength(1);
		expect(told(binding.to, due)[0].system).toBe(SYSTEM);
		expect(told(binding.to, due - 1)).toEqual([]);
		expect(told(binding.from, at)).toEqual([]);
	});

	test("a load whose freighter was helped is not named, though it is late", () => {
		const failed = laterCase(18);
		const dueAtS = shortageDueAtS(failed.binding);
		const news = (world: WorldState, now: number) =>
			localOverdue(world, { galaxy: 0, system: 18 }, other, now);
		const aided = failed.aided();
		const stuck = advanceTo(failed.found, dueAtS);
		expect(news(stuck, dueAtS).map(({ kind }) => kind)).toEqual(["overdue"]);
		for (const now of [dueAtS, dueAtS + 600, dueAtS + 7_200])
			expect(news(advanceTo(aided, now), now)).toEqual([]);
	});

	test("a load whose freighter was freed is not named, before or after it docks", () => {
		const freed = edited({ phase: "freed" });
		expect(localOverdue(freed, place, other, at)).toEqual([]);
	});

	test("a settled load is no longer overdue", () => {
		expect(localOverdue(edited({ resolvedAtS: at }), place, other, at)).toEqual(
			[],
		);
		expect(
			localOverdue(edited({ timeline: { expiredAtS: at } }), place, other, at),
		).toEqual([]);
		for (const outcome of ["recovered", "towed"])
			expect(
				localOverdue(edited({ timeline: { outcome } }), place, other, at),
			).toEqual([]);
	});

	test("hearing it on the radio records the clue once, and a second time changes nothing", () => {
		const by = { stationId: binding.to };
		const said = hearOverdue(lost, place, by, at);
		const [row] = said.galaxies[0].missingShipments;
		expect(row.observations.map((o) => o.channel)).toEqual(["report"]);
		expect(hearOverdue(said, place, by, at + 5)).toBe(said);
		const passed = hearOverdue(lost, place, { key: other, name: "AD-77" }, at);
		expect(
			passed.galaxies[0].missingShipments[0].observations.map((o) => o.source),
		).toEqual([`${nameOf(binding.to)} refinery report, relayed by AD-77`]);
	});
});

describe("where a ship has docked on this voyage", () => {
	const port = ({ system, stationId }: { system: number; stationId: string }) =>
		carrierKey(
			system,
			contentsFor(system).stations.find((s) => s.id === stationId)!
				.localCarrierId,
		);

	test("a ship under way left its home, and then the far end", () => {
		for (const { now, ship, leg } of flying) {
			const docks = voyageDocks(ship, leg, now);
			const inOrder =
				leg.direction === "return" ? [leg.to, leg.from] : [leg.from];
			expect(docks.map(({ station }) => station)).toEqual(inOrder.map(port));
			const times = docks.map(({ untilS }) => untilS);
			expect(times).toEqual([...times].sort((a, b) => a - b));
			expect(times.at(-1)!).toBeLessThanOrEqual(now);
		}
	});

	test("it was in the berth until the time it says it left", () => {
		for (const { ship, leg, now } of flying) {
			for (const { station, untilS } of voyageDocks(ship, leg, now)) {
				const { plan, actor } = ship;
				const system = systemIndexOfKey(station);
				const seen = projectSystemTrafficAuthority({
					record: galaxy.systems[system],
					actor,
					gameTime: untilS - 1,
					haulerVoyages:
						plan && routeVoyages(galaxy, plan, system, untilS - 1, contentsFor),
				});
				expect(["parked-home", "docked-away", "launch-queued"]).toContain(
					seen.phase,
				);
				expect(port({ system, stationId: seen.terminalStationId! })).toBe(
					station,
				);
			}
		}
	});

	test("a ship in a berth hears that station until now", () => {
		const berthed = met.filter(({ ship }) =>
			["parked-home", "docked-away"].includes(ship.route.phase),
		);
		const seen = new Set<string>();
		for (const { now, ship } of berthed) {
			const { plan, actor, route } = ship;
			const isHome = route.phase === "parked-home";
			seen.add(`${plan ? "hauler" : "local"} ${route.phase}`);
			const docks = voyageDocks(ship, null, now);
			expect(docks.at(-1)).toEqual({
				station: port({ system: SYSTEM, stationId: route.terminalStationId! }),
				untilS: now,
			});
			expect(docks).toHaveLength(isHome ? 1 : 2);
			if (isHome) continue;
			expect(docks[0].station).toBe(
				port({
					system: plan ? plan.homeRecord.index : SYSTEM,
					stationId: actor.homeStationId,
				}),
			);
			expect(docks[0].untilS).toBeLessThan(now);
		}
		expect(seen.size).toBe(4);
	});

	test("a ship that is nowhere has docked nowhere", () => {
		const { ship, now } = flying[0];
		const route = { ...ship.route, phase: "hyperspace-away" as const };
		expect(voyageDocks({ ...ship, route }, null, now)).toEqual([]);
	});
});

describe("the distress calls a ship passes on", () => {
	const voyage = incident(SEED, 1);
	const { lossAtS, system } = voyage.binding;
	const stations = generateContents(voyage.record).stations;
	const named = (type: string) => stations.find((s) => s.type === type)!;
	const keyOf = (s: { localCarrierId: string }) =>
		carrierKey(system, s.localCarrierId);
	const hearing = named("refinery");
	const deaf = named("trade");
	const pilot = carrierKey(system, "traffic-99");
	const silentAtS = lossAtS + INCIDENT_INTERVENTION_S;
	const running = advanceTo(voyage.reserved, lossAtS + 1);
	const over = advanceTo(voyage.reserved, lossAtS + 600);
	const docks = (untilS: number, at = hearing): DockVisit[] => [
		{ station: keyOf(at), untilS },
	];
	const news = (world: WorldState, docked: DockVisit[], key = pilot) =>
		shipReports(
			world,
			contentsFor,
			{ galaxy: 0, system, key, isLocal: false, docks: docked },
			world.gameTime,
		).filter(({ kind }) => kind !== "overdue");

	test("it carries what the station heard, under the station's name and time", () => {
		const [report, ...rest] = news(running, docks(lossAtS + 1));
		expect(rest).toEqual([]);
		expect(report).toMatchObject({
			kind: "mayday",
			system,
			source: hearing.name,
			atS: lossAtS,
			operands: { system: { text: voyage.record.name, fact: system } },
		});
		const facts = {
			own: { voyage: { text: "", fact: 1 } },
			record: {},
			reports: [report],
			found: new Set<string>(),
		};
		const radio = createComms(topicBook(RADIO_TOPICS), lossAtS + 180);
		expect(call("freighter", radio).ask("Any news?", facts)?.text).toBe(
			`${hearing.name} heard a freighter call for help near ${voyage.record.name}. That was 3 minutes ago.`,
		);
	});

	test("it knows nothing if it left before the call, or lay out of earshot", () => {
		expect(news(running, docks(lossAtS - 1))).toEqual([]);
		expect(news(running, docks(lossAtS + 1, deaf))).toEqual([]);
		expect(news(running, [])).toEqual([]);
		expect(news(running, docks(lossAtS))).toHaveLength(1);
	});

	test("a ship that left before the silence tells the call it heard, at its own time", () => {
		expect(news(over, docks(silentAtS - 1))).toMatchObject([
			{ kind: "mayday", atS: lossAtS },
		]);
		expect(news(over, docks(silentAtS))).toMatchObject([
			{ kind: "unanswered", atS: silentAtS },
		]);
		expect(news(over, docks(lossAtS))).toHaveLength(1);
		expect(news(over, docks(lossAtS - 1))).toEqual([]);
	});

	test("two docks and one incident make one report, the later", () => {
		const both = [...docks(silentAtS), ...docks(silentAtS - 1)];
		for (const docked of [both, [...both].reverse()])
			expect(news(over, docked).map(({ kind }) => kind)).toEqual([
				"unanswered",
			]);
	});

	test("two stations that heard one call at once are told as the first of them", () => {
		const env = running.galaxies[0];
		const [own] = env.incidentReports!;
		const second = { ...own, source: keyOf(deaf), holder: keyOf(deaf) };
		const world = {
			...running,
			galaxies: [
				{ ...env, incidentReports: [own, second] },
				...running.galaxies.slice(1),
			],
		};
		const docked = [...docks(lossAtS + 1), ...docks(lossAtS + 1, deaf)];
		expect(news(world, docked).map(({ source }) => source)).toEqual([
			hearing.name,
		]);
	});

	test("a call and the silence after it are two pieces of news", () => {
		const id = memoryIncidentId(running.galaxies[0].missingShipments[0]);
		const ids = [
			...news(over, docks(silentAtS - 1)),
			...news(over, docks(silentAtS)),
		].map((report) => report.id);
		expect(ids).toEqual([`${id}|mayday`, `${id}|unanswered`]);
	});

	test("a silence whose incident is forgotten is not turned back into a call", () => {
		const env = over.galaxies[0];
		const gone = {
			...over,
			galaxies: [{ ...env, missingShipments: [] }, ...over.galaxies.slice(1)],
		};
		expect(news(gone, docks(silentAtS - 1))).toEqual([]);
		expect(news(gone, docks(silentAtS))).toHaveLength(1);
	});

	test("what the pilot's ship delivered is not what the station heard for itself", () => {
		const env = running.galaxies[0];
		const copied = env.incidentReports!.map((r) => ({
			...r,
			holder: keyOf(deaf),
		}));
		const world = {
			...running,
			galaxies: [
				{ ...env, incidentReports: [...env.incidentReports!, ...copied] },
				...running.galaxies.slice(1),
			],
		};
		expect(news(world, docks(lossAtS + 1, deaf))).toEqual([]);
	});

	test("the ship that called does not report itself", () => {
		expect(news(running, docks(lossAtS + 1), voyage.binding.key)).toEqual([]);
	});

	test("the newest news is told first, whatever kind it is", () => {
		const dueAtS = shortageDueAtS(voyage.binding);
		const late = advanceTo(voyage.reserved, dueAtS);
		const all = shipReports(
			late,
			contentsFor,
			{
				galaxy: 0,
				system,
				key: pilot,
				isLocal: true,
				docks: docks(silentAtS - 1),
			},
			dueAtS,
		);
		expect(all.map(({ kind }) => kind)).toEqual(["overdue", "mayday"]);
	});

	describe("while an attack runs", () => {
		const NEAR = 132;
		const ON_TIME = 660;
		const LATE = 1_020;
		const actors = buildHaulerPlans(galaxy, NEAR, contentsFor).map(
			(p) => p.actor,
		);
		const heardIn = (mode: TrapMode, gameTime: number) => {
			const fresh = newWorld(SEED);
			const [env, ...rest] = fresh.galaxies;
			const shipmentCadence = { heard: 1, jumpsLeft: 0 };
			const before = {
				...fresh,
				gameTime,
				galaxies: [{ ...env, shipmentCadence }, ...rest],
			};
			const search = shipmentSearch(before, galaxy.systems[NEAR], actors)!;
			const armed = armMissingShipment(
				before,
				search,
				chooseShipment(search),
				mode,
			);
			const heard = advanceTo(armed, gameTime + 1);
			const row = heard.galaxies[0].missingShipments[0];
			const from = (untilS: number, key: CarrierKey) =>
				shipReports(
					heard,
					contentsFor,
					{
						galaxy: 0,
						system: NEAR,
						key,
						isLocal: true,
						docks: contentsFor(NEAR).stations.map((s) => ({
							station: carrierKey(NEAR, s.localCarrierId),
							untilS,
						})),
					},
					heard.gameTime,
				);
			return { heard, row, from };
		};
		const someone = carrierKey(NEAR, "traffic-99");

		test.each([
			["on time", ON_TIME],
			["late", LATE],
		])("a trap and a real call give the same news, %s", (_, arrivedAtS) => {
			const real = heardIn("always-real", arrivedAtS);
			const trap = heardIn("trap-may-come", arrivedAtS);
			expect(isTrap(trap.row)).toBe(true);
			expect(isTrap(real.row)).toBe(false);
			const now = real.heard.gameTime;
			expect(trap.from(now, someone)).toHaveLength(1);
			for (const untilS of [
				now,
				real.row.binding.lossAtS,
				real.row.binding.lossAtS - 1,
			])
				expect(trap.from(untilS, someone)).toEqual(real.from(untilS, someone));
		});

		test("the ship a trap borrowed its voyage from has heard the call like any other", () => {
			const { row, from, heard } = heardIn("trap-may-come", ON_TIME);
			expect(from(heard.gameTime, row.binding.key)).toEqual(
				from(heard.gameTime, someone),
			);
		});

		test("a late freighter's call has its actual time, and nobody heard it sooner", () => {
			const { row, from, heard } = heardIn("always-real", LATE);
			const { lossAtS, lateS } = row.binding;
			expect(lateS).toBeGreaterThan(0);
			expect(from(heard.gameTime, someone)).toMatchObject([
				{ kind: "mayday", atS: lossAtS },
			]);
			expect(lossAtS).toBeLessThanOrEqual(heard.gameTime);
			expect(from(lossAtS - 1, someone)).toEqual([]);
			expect(from(lossAtS - lateS!, someone)).toEqual([]);
		});
	});
});

describe("choosing among reports", () => {
	const report = (id: string, kind: string, atS: number): Report => ({
		id,
		kind,
		source: "QUERIOR",
		atS,
		operands: {
			system: { text: "Lave", fact: 1 },
			good: { text: "food", fact: 1 },
			origin: { text: "ORRERE", fact: 1 },
		},
	});
	const withNews = (...reports: Report[]): SpeakerFacts => ({
		own: { voyage: { text: "", fact: 1 } },
		record: {},
		reports,
		found: new Set(),
	});

	test("each kind has its own line, newest first, one for each call", () => {
		const facts = withNews(
			report("b", "unanswered", 29_400),
			report("a", "mayday", 26_400),
		);
		const first = call("patrol");
		const told = first.ask("Any trouble about?", facts)!;
		expect(told.text).toBe(
			"QUERIOR heard a Mayday near Lave go silent, 10 minutes ago. Nobody had answered it.",
		);
		expect(told.turn.effect?.report?.id).toBe("b");
		expect(first.offered(facts)).not.toContain("Any trouble about?");
		const second = first.again();
		expect(second.ask("Any trouble about?", facts)?.text).toBe(
			"QUERIOR heard a freighter call for help near Lave, 1 hour ago. I have nothing newer.",
		);
		expect(second.again().ask("Any trouble about?", facts)?.text).toBe(
			"Nothing new since you last asked.",
		);
	});

	test("with nothing to tell it says so, and reports nothing to the game", () => {
		const told = call("miner").ask("Any news?", withNews())!;
		expect(told.text).toBe("No news here. I've had nobody to talk to.");
		expect(told.turn.effect?.report).toBeNull();
	});

	test("a report that cannot fill its line gives way to an older one that can", () => {
		const bare = { ...report("c", "mayday", 29_900), operands: {} };
		const both = withNews(bare, report("a", "mayday", 26_400));
		expect(say("miner", "Any news?", both)).toStartWith(
			"Somebody called Mayday near Lave.",
		);
		expect(say("miner", "Any news?", withNews(bare))).toStartWith("No news");
	});

	test("what the pilot was told is kept by report, for ships", () => {
		const facts = withNews(report("b", "unanswered", 29_400));
		const { turn } = call("patrol").ask("Any trouble about?", facts)!;
		expect(turn.comms.ships.get("patrol#0/0")?.get("patrol-trouble")).toBe(
			'["b"]',
		);
	});

	test("a kind with no line for this speaker is not told", () => {
		const facts = {
			...withNews(report("a", "mayday", 26_400)),
			own: { answersNews: { text: "", fact: 1 } },
		};
		expect(say("station", "Any news?", facts)).toBe(
			"Nothing overdue that we know of.",
		);
	});
});

describe("a station's own market", () => {
	const stations = contentsFor(SYSTEM).stations.filter(
		(s) => s.type !== "outpost",
	);
	const heard = { own: {}, record: {}, reports: [], found: new Set<string>() };

	test("a shelf that is full is not short of anything", () => {
		for (const station of stations)
			expect(stationShortage(world, record, station)).toBeNull();
	});

	test("the good it is shortest of is the one it names", () => {
		const [station] = stations;
		const key = carrierKey(SYSTEM, station.localCarrierId);
		const env = world.galaxies[0];
		const short = (goods: Record<string, number>): WorldState => ({
			...world,
			galaxies: [
				{
					...env,
					deficits: {
						...env.deficits,
						[key]: { goods, updatedAt: world.gameTime / 60 },
					},
				} as never,
				...world.galaxies.slice(1),
			],
		});
		const good = stationShortage(
			short({ Food: 3, Textiles: 6 }),
			record,
			station,
		);
		expect(good).toBe("Textiles");
		const of = (goods: Record<string, number>) =>
			stationShortage(short(goods), record, station);
		expect(of({ Textiles: 4, Food: 4 })).toBe("Food");
		expect(of({ Textiles: 6, Food: 3 })).toBe("Textiles");
		expect(of({ Food: 1 })).toBe("Food");
		expect(
			stationShortage(short({ Food: 9 }), record, {
				localCarrierId: "nowhere",
			}),
		).toBeNull();
		const facts = {
			...heard,
			own: { good: { text: "textiles", fact: "Textiles" } },
		};
		expect(say("station", "What are you short of?", facts)).toBe(
			"Textiles. We'll buy what you bring.",
		);
	});

	test("a station notices a second question, and still answers a docking request", () => {
		const facts = {
			...heard,
			own: { good: { text: "food", fact: "Food" } },
		};
		const first = call("station");
		first.ask("Request docking", facts);
		first.ask("What are you short of?", facts);
		const second = first.again();
		expect(second.offered(facts)).toContain("Request docking");
		expect(second.ask("What are you short of?", facts)?.text).toBe(
			"Still food.",
		);
		const again = second.again();
		const textiles = {
			...heard,
			own: { good: { text: "textiles", fact: "Textiles" } },
		};
		expect(again.ask("What are you short of?", textiles)?.text).toBe(
			"Textiles. We'll buy what you bring.",
		);
	});

	test("a named person's answers are not kept with the stations'", () => {
		const person = { ...partyOf("station"), id: "p", type: "person" as const };
		const { comms } = hail(
			createComms(topicBook(RADIO_TOPICS), 0),
			{
				crewed: true,
				...voiced("station", person),
				distanceKm: 10,
				attacked: false,
				busy: null,
			},
			true,
		);
		expect(comms.talk).not.toBeNull();
		expect(comms.stations.size).toBe(0);
		expect(comms.ships.size).toBe(0);
	});

	test("a market that is shut wants nothing", () => {
		const armed = incident(SEED, SYSTEM).reserved;
		const { ports } = freightStockNow(armed, record);
		const shut = stations.find(
			(s) => ports[carrierKey(SYSTEM, s.localCarrierId)].shut,
		)!;
		const key = carrierKey(SYSTEM, shut.localCarrierId);
		const [env, ...rest] = armed.galaxies;
		const goods = { Food: 6 };
		const short: WorldState = {
			...armed,
			galaxies: [
				{
					...env,
					deficits: {
						...env.deficits,
						[key]: { goods, updatedAt: armed.gameTime / 60 },
					},
				},
				...rest,
			],
		};
		expect(stationShortage(short, record, shut)).toBeNull();
	});

	test("the station's topics come beside the distress calls it heard", () => {
		const talk = new PilotTalk();
		const [station] = stations;
		const facts = talk.station(
			{ world, now: 30_000, contentsFor },
			record,
			station,
			carrierKey(SYSTEM, station.localCarrierId),
		);
		expect(call("station").offered(facts)).toEqual([
			"Request docking",
			"Any news?",
			"End the call",
		]);
	});
});

describe("a length of time in words", () => {
	test.each([
		[0, "less than a minute"],
		[59, "less than a minute"],
		[60, "1 minute"],
		[719, "11 minutes"],
		[3_600, "1 hour"],
		[7_200, "2 hours"],
		[86_400, "1 day"],
		[200_000, "2 days"],
	])("%i s is %s", (seconds, words) => {
		expect(spokenSpan(seconds)).toBe(words);
	});
});
