import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { carrierKey } from "../src/carrier-key";
import { CommsControl } from "../src/comms-control";
import {
	type HailTarget,
	PEOPLE_KEPT,
	REMARKS_KEPT,
} from "../src/conversation";
import { DERELICT_SALVAGER_S } from "../src/derelict-slots";
import { handOverEnvelope, holdingsAfterDeath } from "../src/holdings";
import { rememberIncident } from "../src/incident-memory";
import { mayStillTip } from "../src/incident-time";
import { COURIER, visitStation } from "../src/incident-reports";
import {
	type KnownPerson,
	settledIncidents,
	stationRemembers,
	withPerson,
} from "../src/known-people";
import { type Remark, remarkOf, withRemark } from "../src/meeting";
import type { ShipmentStep } from "../src/missing-shipment-handoff";
import { memoryIncidentId } from "../src/missing-shipment-rows";
import { metPeople } from "../src/people-met";
import {
	type Memories,
	personVoice,
	rememberDeclinedTip,
	rememberedHere,
	rememberedIn,
	rememberTalk,
	stationsMet,
	stationVoice,
} from "../src/people-talk";
import {
	BUYER_LINES,
	PILOT_VOICES,
	STATION_THANKS,
	SURVIVOR_LINES,
} from "../src/pilot-lines";
import { PEOPLE_TOPICS } from "../src/pilot-topics";
import { EXCLUSIVE_WINDOW_S } from "../src/recording-promise";
import { emptyRequests } from "../src/requests";
import {
	newCommanderRecord,
	parseSave,
	type SaveEnvelope,
	serializeSave,
} from "../src/save-envelope";
import { STATION_LAWFUL } from "../src/station";
import { generateGalaxy } from "../src/galaxy";
import { fnv1a } from "../src/rng";
import { generateContents } from "../src/system";
import {
	advanceTo,
	identifyMissingShipment,
	parseWorld,
	serializeWorld,
} from "../src/world-state";
import { quietCommsHost } from "./lib/quiet-comms-host";
import { incident } from "./helpers/shipment-incident";

const { lost, binding, record, due, stationName } = incident(47, 2);
const ID = memoryIncidentId({ binding });
const SURVIVOR = `${ID}/Freighter survivor`;
const stations = generateContents(record).stations;
const keyOf = (id: string) =>
	carrierKey(record.index, stations.find((s) => s.id === id)!.localCarrierId);
const REFINERY = keyOf(binding.to);
const HOME = stationName(binding.from);
const here = { galaxy: 0, system: record.index };
const abroad = generateGalaxy(47, 0).systems.flatMap((system) =>
	system.index === record.index
		? []
		: generateContents(system)
				.stations.filter((s) => STATION_LAWFUL[s.type])
				.map((s) => ({ galaxy: 0, system: system.index, stationId: s.id })),
)[0];
const refinery = { ...here, stationId: binding.to };
const home = { ...here, stationId: binding.from };

const reload = (s: SaveEnvelope): SaveEnvelope =>
	parseSave(JSON.parse(JSON.stringify(serializeSave(s))));
const fresh = (): SaveEnvelope => {
	const found = identifyMissingShipment(lost, 0, ID, due + 60, "visual");
	const world = structuredClone(found);
	world.gameTime = due + 120;
	const row = world.galaxies[0].missingShipments[0];
	for (const item of Object.values(row.items)) item.state = "held";
	return {
		world,
		commander: newCommanderRecord("courier", { systemIndex: record.index }),
	};
};
const act = (s: SaveEnvelope, item: ShipmentStep, berth = refinery) => {
	const next = handOverEnvelope(s, {
		galaxy: 0,
		incidentId: ID,
		item,
		port: { ...berth, hostile: false },
	});
	expect(next.world).not.toBe(s.world);
	return reload(next);
};
const later = (s: SaveEnvelope, afterS = 60): SaveEnvelope => ({
	...s,
	world: advanceTo(s.world, s.world.gameTime + afterS),
});
const memories = (s: SaveEnvelope): Memories => ({
	world: s.world,
	requests: s.commander.requests,
	now: s.world.gameTime,
	shipName: () => "RAANAR",
});
const met = (s: SaveEnvelope, id: string) => {
	const people = rememberedIn(memories(s), 0).filter((p) => p.party.id === id);
	expect(people).toHaveLength(1);
	return people[0];
};
const talk = (s: SaveEnvelope, id: string): SaveEnvelope =>
	reload({ ...s, world: rememberTalk(s.world, 0, id, s.world.gameTime) });
const opening = (s: SaveEnvelope, id = SURVIVOR): readonly string[] =>
	met(s, id).opening;
const said = (line: string, words: Record<string, string> = {}): string =>
	line.replace(/\{(\w+)\}/g, (_, name) => words[name]);
const ship = { ship: "RAANAR" };

const landed = () => act(fresh(), "pod");
const taken = () => act(landed(), "passage-accept");
const broughtHome = () => act(taken(), "passage-arrive", home);
const letDown = () => act(taken(), "passage-end", abroad);

describe("the approved lines", () => {
	const spec = readFileSync("docs/specs/communications.md", "utf8");
	const approved = (who: string) => {
		const at = spec.indexOf(`**${who}.** For #1578`);
		expect(at).toBeGreaterThan(0);
		const start = spec.indexOf("| Moment", at);
		const table = spec.slice(start, spec.indexOf("\n\n", start));
		return [...table.matchAll(/`(.*?)`/g)].map(([, line]) => line).sort();
	};
	const topics = (speaker: string) =>
		PEOPLE_TOPICS.filter((row) => row.speaker === speaker).flatMap((row) => [
			row.say,
			...row.answer,
		]);
	const once = (lines: string[]) => [...new Set(lines)].sort();

	test("a survivor, a buyer and a station say what the spec holds and nothing else", () => {
		expect(
			once([...Object.values(SURVIVOR_LINES), ...topics("survivor")]),
		).toEqual(approved("Rescued survivor, met again"));
		expect(
			once([...Object.values(BUYER_LINES), ...topics("merchant")]),
		).toEqual(approved("Buyer of a flight recording"));
		expect(
			once(
				Object.values(STATION_THANKS).map((line) =>
					line.replace("{name} {does}", "{station} approach control"),
				),
			),
		).toEqual(approved("Station that owes the pilot thanks"));
	});
});

describe("a rescued survivor", () => {
	test("counts on the pilot while aboard, then thanks them once at home", () => {
		const aboard = talk(taken(), SURVIVOR);
		expect(opening(aboard)).toEqual([
			said(SURVIVOR_LINES.promised, { home: HOME }),
		]);
		expect(met(aboard, SURVIVOR).place).toBe("aboard");
		const landedHome = act(later(aboard), "passage-arrive", home);
		expect(opening(landedHome)).toEqual([
			said(SURVIVOR_LINES.broughtHome, ship),
		]);
		const again = later(talk(later(landedHome), SURVIVOR));
		expect(opening(again)).toEqual([SURVIVOR_LINES.again]);
		expect(met(again, SURVIVOR).place).toEqual({
			...here,
			stationId: binding.from,
		});
		expect(met(again, SURVIVOR).facts.own.home).toBeDefined();
	});

	test("is one contact however often they are met", () => {
		const talked = talk(later(broughtHome()), SURVIVOR);
		const row = talked.world.galaxies[0].missingShipments[0];
		expect(row.memory!.contacts).toHaveLength(1);
		expect(row.memory!.contacts[0].lastAtS).toBe(talked.world.gameTime);
		expect(talked.world.galaxies[0].knownPeople).toBeUndefined();
	});

	test("declined or not asked, is safe where they landed", () => {
		for (const s of [landed(), act(landed(), "passage-decline")]) {
			expect(opening(s)).toEqual([said(SURVIVOR_LINES.ashore, ship)]);
			expect(met(s, SURVIVOR).facts.own.ashore).toBeDefined();
			expect(opening(later(talk(later(s), SURVIVOR)))).toEqual([
				SURVIVOR_LINES.again,
			]);
		}
	});

	test("talked to before the pilot answers, can still ask for passage", () => {
		const s = act(talk(later(landed()), SURVIVOR), "passage-accept");
		const { contacts } = s.world.galaxies[0].missingShipments[0].memory!;
		expect(contacts).toHaveLength(1);
		expect(opening(s)).toEqual([said(SURVIVOR_LINES.promised, { home: HOME })]);
	});

	test("landed at their own station, was brought home", () => {
		expect(opening(act(fresh(), "pod", home))).toEqual([
			said(SURVIVOR_LINES.broughtHome, ship),
		]);
	});

	test("says every time that the promise was broken, where it ended", () => {
		const s = letDown();
		const broken = [said(SURVIVOR_LINES.broken, ship)];
		expect(opening(s)).toEqual(broken);
		expect(opening(later(talk(later(s), SURVIVOR)))).toEqual(broken);
		expect(met(s, SURVIVOR).place).toEqual(abroad);
	});

	test("cannot be hailed when an older save did not keep where they went ashore", () => {
		const s = structuredClone(letDown());
		const [row] = s.world.galaxies[0].missingShipments;
		delete row.memory!.contacts[0].ashore;
		expect(met(reload(s), SURVIVOR).place).toBeNull();
		expect(rememberedHere(memories(s), here)).toEqual([]);
	});

	test("will not talk to the pilot who shot at their ship", () => {
		const s = landed();
		const [row] = s.world.galaxies[0].missingShipments;
		row.attack = { byPilot: true } as typeof row.attack;
		const person = met(s, SURVIVOR);
		expect(person.refuses).toBe(true);
		expect(personVoice(person).refusals.attacked).toBe(
			PILOT_VOICES.freighter.attacked,
		);
	});

	test("is reached only in the system they are in, and a passenger anywhere", () => {
		const ids = (s: SaveEnvelope, system: number) =>
			rememberedHere(memories(s), { galaxy: 0, system }).map(
				({ party }) => party.id,
			);
		expect(ids(broughtHome(), record.index)).toEqual([SURVIVOR]);
		expect(ids(broughtHome(), record.index + 1)).toEqual([]);
		expect(ids(taken(), record.index + 1)).toEqual([SURVIVOR]);
	});

	test("survives the pilot's death", () => {
		const s = talk(later(broughtHome()), SURVIVOR);
		const woken = holdingsAfterDeath(s.commander, s, "destroyed");
		expect(opening(reload(woken))).toEqual([SURVIVOR_LINES.again]);
	});
});

const TIP = `followup:${ID}:captain`;
const lead = (id: string, atS: number, followUp: object) => ({
	[id]: {
		status: "open",
		question: "A tip",
		answerPayoutCr: 0,
		finishedStepOfferIds: [],
		followUp,
		current: {
			kind: "lead",
			requester: { galaxyIndex: 0, carrierKey: REFINERY },
			requesterName: "QUERIOR (Lave)",
			source: "a captain",
			observedAt: atS,
		},
	},
});
const withArcs = (s: SaveEnvelope, arcsById: object): SaveEnvelope => ({
	...s,
	commander: {
		...s.commander,
		requests: { ...emptyRequests(), arcsById } as never,
	},
});
const food = { family: "procurement", goodName: "Food" };
const dropped = {
	[TIP]: {
		status: "dropped",
		question: "A tip",
		answer: "dropped",
		stepCount: 0,
	},
};

function radioTo(s: SaveEnvelope, id: string) {
	const person = met(s, id);
	const target: HailTarget = {
		crewed: true,
		distanceKm: 0,
		...personVoice(person),
		attacked: false,
		busy: null,
	};
	const begun: string[] = [];
	const radio = new CommsControl(
		quietCommsHost({
			gameTime: () => s.world.gameTime,
			who: () => ({
				distanceKm: 0,
				onScanner: true,
				firedOn: false,
				aboard: person.place === "aboard",
			}),
			reach: () => target,
			facts: () => person.facts,
			talkBegins: (party) => begun.push(party.id),
		}),
	);
	radio.step(0);
	radio.pickOnPage(id, "hail");
	const settle = () => {
		for (let i = 0; i < 8; i++) radio.step(60);
	};
	const says = () => radio.pageRows(id).map(({ say }) => say);
	const ask = (say: string) => {
		const row = radio.pageRows(id).find((each) => each.say === say);
		if (!row) return null;
		radio.pickOnPage(id, row.id);
		settle();
		return radio.saidWith(id)[0].lines.at(-1)!.text;
	};
	settle();
	return { radio, begun, says, ask };
}

describe("a survivor's topics", () => {
	const WORK = "Heard of any work?";

	test("at home they say so, and pass on the tip in the Journal", () => {
		const s = later(broughtHome(), 2 * 3600);
		const at = s.world.gameTime - 3600;
		const call = radioTo(withArcs(s, lead(TIP, at, food)), SURVIVOR);
		expect(call.says()).toEqual(["How are you?", WORK, "End the call"]);
		expect(call.ask("How are you?")).toBe("Better. I'm glad to be home.");
		expect(call.ask(WORK)).toBe(
			"QUERIOR (Lave) was short of food, 1 hour ago. I thought of you.",
		);
		expect(call.begun).toEqual([SURVIVOR]);
	});

	test("with nothing yet they say so only while a tip can still come", () => {
		expect(radioTo(later(broughtHome()), SURVIVOR).ask(WORK)).toBe(
			"Nothing yet. I'll tell you when I do.",
		);
		const stale = later(broughtHome(), DERELICT_SALVAGER_S);
		expect(radioTo(stale, SURVIVOR).ask(WORK)).toBeNull();
		const turned = withArcs(later(broughtHome()), dropped);
		expect(radioTo(turned, SURVIVOR).ask(WORK)).toBeNull();
	});

	test("safe ashore they are asked how they are, and a passenger is not", () => {
		expect(radioTo(landed(), SURVIVOR).ask("How are you?")).toBe(
			"I'm all right here. It's quiet.",
		);
		const aboard = radioTo(taken(), SURVIVOR);
		expect(aboard.says()).toEqual(["End the call"]);
		expect(aboard.radio.screen()!.distance).toBeNull();
	});

	test("a stale tip is not passed on", () => {
		const s = later(broughtHome(), DERELICT_SALVAGER_S + 60);
		const old = lead(TIP, s.world.gameTime - DERELICT_SALVAGER_S, food);
		expect(met(withArcs(s, old), SURVIVOR).facts.reports).toEqual([]);
	});
});

describe("a tip turned down", () => {
	const decline = (s: SaveEnvelope, id = TIP) => {
		const open = withArcs(s, lead(id, s.world.gameTime, food));
		const after = withArcs(s, {
			[id]: { ...dropped[TIP] },
		});
		const world = rememberDeclinedTip(
			s.world,
			{ before: open.commander.requests, after: after.commander.requests },
			id,
			s.world.gameTime,
		);
		return { ...after, world };
	};

	test("is mentioned after the thanks, or alone once those are said, and once", () => {
		const first = decline(later(broughtHome()));
		expect(opening(first)).toEqual([
			said(SURVIVOR_LINES.broughtHome, ship),
			SURVIVOR_LINES.tipDeclined,
		]);
		const talked = decline(later(talk(later(broughtHome()), SURVIVOR)));
		expect(opening(talked)).toEqual([SURVIVOR_LINES.tipDeclined]);
		const world = rememberTalk(
			talked.world,
			0,
			SURVIVOR,
			talked.world.gameTime + 60,
		);
		expect(opening({ ...talked, world })).toEqual([SURVIVOR_LINES.again]);
	});

	test("is not mentioned when a death has opened the tip again", () => {
		const { world } = decline(later(talk(later(broughtHome()), SURVIVOR)));
		const s = { ...broughtHome(), world };
		expect(opening(withArcs(s, lead(TIP, s.world.gameTime, food)))).toEqual([
			SURVIVOR_LINES.again,
		]);
	});

	test("changes nothing for a buyer, another arc or a refused drop", () => {
		const s = later(broughtHome());
		expect(decline(s, `followup:${ID}:buyer`).world).toBe(s.world);
		expect(decline(s, "signal").world).toBe(s.world);
		const open = withArcs(s, lead(TIP, s.world.gameTime, food)).commander
			.requests;
		const journal = { before: open, after: open };
		expect(rememberDeclinedTip(s.world, journal, TIP, 0)).toBe(s.world);
	});
});

const MERCHANT = `${REFINERY}/merchant`;
const AUTHORITY = `${REFINERY}/authority`;
const copied = () => act(fresh(), "recording-copy");

describe("the buyer of a flight recording", () => {
	const breached = (heardAfterS: number) => {
		const s = later(
			act(act(copied(), "recording-exclusive"), "recording-breach"),
			heardAfterS,
		);
		const [promise] = s.world.galaxies[0].missingShipments[0].memory!.promises;
		const atS = s.world.gameTime;
		promise.breach!.via = {
			system: abroad.system,
			stationId: abroad.stationId,
			atS: promise.breach!.atS,
		};
		promise.breach!.heardAtS = atS;
		return reload(s);
	};

	test("holds the pilot to a running promise, and thanks them when it is over", () => {
		const s = later(act(copied(), "recording-exclusive"), 3600);
		expect(opening(s, MERCHANT)).toEqual([
			said(BUYER_LINES.binding, { time: "7 hours" }),
		]);
		expect(opening(later(s, EXCLUSIVE_WINDOW_S), MERCHANT)).toEqual([
			BUYER_LINES.kept,
		]);
	});

	test("knows nothing of a breach until the news arrives", () => {
		const s = act(act(copied(), "recording-exclusive"), "recording-breach");
		expect(opening(s, MERCHANT)).toEqual([
			said(BUYER_LINES.binding, { time: "8 hours" }),
		]);
		expect(opening(s, AUTHORITY)).toEqual([BUYER_LINES.onFile]);
	});

	test("gives no tips after a breach until it is forgiven", () => {
		const s = breached(600);
		expect(opening(s, MERCHANT)).toEqual([
			said(BUYER_LINES.broken, { buyer: "authority" }),
			BUYER_LINES.noTips,
		]);
		const tip = lead(`followup:${ID}:buyer`, s.world.gameTime, {
			family: "courier",
			buyer: "merchant",
		});
		expect(met(withArcs(s, tip), MERCHANT).facts.reports).toEqual([]);
		expect(opening(later(s, EXCLUSIVE_WINDOW_S), MERCHANT)).toEqual([
			BUYER_LINES.forgiven,
		]);
	});

	test("remembers an ordinary sale and a recording given for nothing", () => {
		expect(opening(act(copied(), "recording-merchant"), MERCHANT)).toEqual([
			BUYER_LINES.sold,
		]);
		const free = structuredClone(act(copied(), "recording-merchant"));
		free.world.galaxies[0].missingShipments[0].memory!.receipts[0].paidCr = 0;
		expect(opening(free, MERCHANT)).toEqual([BUYER_LINES.shared]);
	});

	test("passes on a courier tip that is theirs, and is introduced by station and role", () => {
		const s = later(act(copied(), "recording-merchant"), 600);
		const tip = (buyer: string) =>
			withArcs(
				s,
				lead(`followup:${ID}:buyer`, s.world.gameTime - 300, {
					family: "courier",
					buyer,
				}),
			);
		expect(radioTo(tip("merchant"), MERCHANT).ask("Heard of any work?")).toBe(
			"QUERIOR (Lave) had courier work, 5 minutes ago. You might ask there.",
		);
		expect(radioTo(tip("authority"), MERCHANT).says()).toEqual([
			"End the call",
		]);
		expect(met(s, MERCHANT).party).toMatchObject({
			name: stationName(binding.to),
			does: "merchant",
		});
	});
});

describe("a station", () => {
	const party = (id: string) => ({
		id: keyOf(id),
		type: "station" as const,
		name: stationName(id),
		does: "approach control",
	});
	const greeting = (s: SaveEnvelope, id: string): readonly string[] =>
		stationVoice(s.world, 0, party(id)).speaker.opening;
	const ordinary = (id: string) => [
		`${stationName(id)} approach control. Go ahead.`,
	];
	const claimed = () => {
		const s = fresh();
		s.world.galaxies[0].missingShipments[0].claim = { rewardCr: 1 };
		return act(s, "cargo");
	};

	test("thanks the pilot once for its own cargo", () => {
		const s = later(claimed());
		expect(greeting(s, binding.to)).toEqual([
			`${stationName(binding.to)} approach control. Thanks for returning our ${binding.good.toLowerCase()}. Go ahead.`,
		]);
		expect(greeting(s, binding.from)).toEqual(ordinary(binding.from));
		expect(greeting(talk(s, REFINERY), binding.to)).toEqual(
			ordinary(binding.to),
		);
	});

	test("thanks the pilot for a report they carried in, the latest deed first", () => {
		const s = later(claimed());
		const from = keyOf(binding.from);
		const world = structuredClone(s.world);
		world.galaxies[0].incidentReports = [
			{
				incidentId: ID,
				system: record.index,
				source: from,
				holder: COURIER,
				kind: "mayday",
				atS: due,
			},
		];
		const next = {
			...s,
			world: visitStation(world, { ...here, stationId: binding.to }),
		};
		expect(greeting(reload(next), binding.to)).toEqual([
			`${stationName(binding.to)} approach control. Thanks for the report you carried in. Go ahead.`,
		]);
	});

	test("is not in the save until there is something to remember", () => {
		const s = fresh();
		expect(rememberTalk(s.world, 0, REFINERY, 0)).toBe(s.world);
		expect(rememberTalk(s.world, 0, `${REFINERY}#0/3`, 0)).toBe(s.world);
	});
});

describe("the limits", () => {
	const kept = (kind: Remark["kind"], atS: number): Remark => ({
		topic: "report-carried",
		kind,
		atS,
	});
	const at = (list: readonly Remark[]) => list.map(({ atS }) => atS);

	test("a ninth remark replaces the oldest told, then refusal, then kindness", () => {
		const full = (kinds: Remark["kind"][]) =>
			kinds.map((kind, i) => kept(kind, i));
		const eight = full([
			"kindness",
			"refusal",
			"told",
			"told",
			"refusal",
			"kindness",
			"kindness",
			"kindness",
		]);
		expect(eight).toHaveLength(REMARKS_KEPT);
		const add = (list: readonly Remark[]) =>
			withRemark(list, kept("kindness", 9));
		expect(at(add(eight))).toEqual([0, 1, 3, 4, 5, 6, 7, 9]);
		expect(at(add(eight.filter((r) => r.kind !== "told")))).toHaveLength(7);
		expect(at(add(full(Array(8).fill("kindness"))))).not.toContain(0);
		const refused = full(["kindness", "refusal", ...Array(6).fill("kindness")]);
		expect(at(add(refused))).toEqual([0, 2, 3, 4, 5, 6, 7, 9]);
	});

	const station = (n: number): KnownPerson => ({
		id: `s${n}`,
		lastAtS: n,
		remarks: [],
	});
	const person = (n: number): KnownPerson => ({
		...station(n),
		id: `p${n}`,
		rescued: { how: "home" },
	});
	const names = (list: readonly KnownPerson[]) => list.map(({ id }) => id);

	test("a full list drops the station met longest ago, and people only after the stations", () => {
		const people = Array.from({ length: PEOPLE_KEPT - 2 }, (_, i) =>
			person(i + 10),
		);
		const mixed = [...people, station(200), station(100)];
		const next = withPerson(mixed, person(300));
		expect(next).toHaveLength(PEOPLE_KEPT);
		expect(names(next)).not.toContain("s100");
		expect(names(next)).toContain("p10");
		const only = [person(9), person(8), ...people];
		expect(names(withPerson(only, station(300)))).not.toContain("p8");
		expect(withPerson(only, person(9))).toHaveLength(PEOPLE_KEPT);
		expect(names(withPerson(only, person(9)))).toContain("p8");
	});
});

describe("an incident the galaxy lets go", () => {
	const after = (s: SaveEnvelope, waitS = DERELICT_SALVAGER_S) => {
		const world = structuredClone(later(s, waitS).world);
		const env = world.galaxies[0];
		const [row] = env.missingShipments;
		for (const item of Object.values(row.items)) item.state = "handed-over";
		row.resolvedAtS ??= s.world.gameTime;
		row.marketAppliedAtS ??= s.world.gameTime;
		row.memory!.copies = [];
		const newer = structuredClone(row);
		newer.binding.voyage += 1;
		newer.resolvedAtS = row.resolvedAtS + 1;
		delete newer.memory;
		return {
			env: { ...env, missingShipments: [row, newer] },
			world,
		};
	};
	const settle = (s: SaveEnvelope, waitS?: number) => {
		const { env, world } = after(s, waitS);
		return settledIncidents(47, env, world.gameTime);
	};
	const moved = (s: SaveEnvelope): SaveEnvelope => {
		const { env, world } = after(s);
		const settled = settledIncidents(47, env, world.gameTime);
		world.galaxies[0] = { ...env, ...settled, missingShipments: [] };
		return { ...s, world: parseWorld(serializeWorld(world)) };
	};

	test("hands its survivor to the list as the same person, thanks and all", () => {
		const unsaid = moved(broughtHome());
		expect(opening(unsaid)).toEqual([said(SURVIVOR_LINES.broughtHome, ship)]);
		expect(unsaid.world.galaxies[0].knownPeople).toHaveLength(1);
		expect(opening(talk(later(unsaid), SURVIVOR))).toEqual([
			SURVIVOR_LINES.again,
		]);
		const spoken = moved(talk(later(broughtHome()), SURVIVOR));
		expect(opening(spoken)).toEqual([SURVIVOR_LINES.again]);
		expect(met(spoken, SURVIVOR).place).toEqual({
			...here,
			stationId: binding.from,
		});
	});

	test("hands its buyers on with the last deal", () => {
		const s = moved(act(copied(), "recording-merchant"));
		expect(opening(s, MERCHANT)).toEqual([BUYER_LINES.sold]);
		expect(met(s, MERCHANT).place).toEqual({ ...here, stationId: binding.to });
		expect(
			settle(act(copied(), "recording-authority")).knownPeople,
		).toContainEqual(expect.objectContaining({ id: AUTHORITY }));
	});

	test("keeps a buyer's later deal when an older incident is let go after it", () => {
		const { env, world } = after(act(copied(), "recording-merchant"));
		const known = (atS: number) =>
			settledIncidents(
				47,
				{
					...env,
					knownPeople: [
						{
							id: MERCHANT,
							lastAtS: atS,
							remarks: [],
							dealt: { how: "kept", atS },
						},
					],
				},
				world.gameTime,
			).knownPeople!.find(({ id }) => id === MERCHANT)!.dealt!.how;
		expect(known(world.gameTime)).toBe("kept");
		expect(known(0)).toBe("sold");
	});

	test("is not let go while a passage is promised or an introduction is fresh", () => {
		expect(settle(taken()).missingShipments).toHaveLength(2);
		expect(settle(broughtHome(), 60).missingShipments).toHaveLength(2);
		expect(settle(broughtHome()).missingShipments).toHaveLength(1);
	});
});

describe("the save", () => {
	const known = (over: object = {}): KnownPerson =>
		({
			id: REFINERY,
			lastAtS: 10,
			remarks: [remarkOf("cargo-returned", 10, "Food")],
			...over,
		}) as KnownPerson;
	const survivor = (over: object = {}) => ({
		id: SURVIVOR.replace(/:(\d+)\//, ":99/"),
		lastAtS: 10,
		remarks: [],
		rescued: { how: "home", place: { ...here, stationId: binding.from } },
		...over,
	});
	const buyer = (over: object = {}) => ({
		id: MERCHANT,
		lastAtS: 10,
		remarks: [],
		dealt: { how: "sold", atS: 10 },
		...over,
	});
	const load = (knownPeople: unknown) => {
		const raw = JSON.parse(JSON.stringify(serializeWorld(fresh().world)));
		const { integrity: _, ...body } = raw;
		body.galaxies[0] = Object.fromEntries(
			Object.entries(body.galaxies[0]).flatMap(([key, value]) =>
				key === "capabilityTime"
					? [["knownPeople", knownPeople] as const, [key, value] as const]
					: [[key, value] as const],
			),
		);
		return parseWorld({ ...body, integrity: fnv1a(JSON.stringify(body)) });
	};

	test("keeps a station, a buyer and a survivor whole", () => {
		const people = [
			known(),
			buyer(),
			survivor(),
			survivor({
				id: SURVIVOR.replace(/:(\d+)\//, ":98/"),
				rescued: { how: "broken", thanked: true },
			}),
		];
		const world = load(people);
		expect(world.galaxies[0].knownPeople).toEqual(people as KnownPerson[]);
		const again = parseWorld(serializeWorld(world));
		expect(again.galaxies[0].knownPeople).toEqual(people as KnownPerson[]);
	});

	test("without the list is byte for byte what it was, and an empty list is not written", () => {
		const { world } = fresh();
		const text = JSON.stringify(serializeWorld(world));
		expect(text).not.toContain("knownPeople");
		expect(JSON.stringify(serializeWorld(load([])))).toBe(text);
	});

	const future = 1e9;
	const place = { ...here, stationId: binding.from };
	test.each<[string, unknown, string]>([
		["no list", {}, "the people are not a list"],
		["null", null, "the people are not a list"],
		["too many", Array(PEOPLE_KEPT + 1).fill(known()), "more than 64 people"],
		["a number", [4], "a person is not a record"],
		["a list", [[]], "a person is not a record"],
		["an unknown field", [known({ mood: 1 })], "unknown mood"],
		["no id", [known({ id: 4 })], "no id"],
		["a long id", [known({ id: `2:${"x".repeat(300)}` })], "no id"],
		["no such station", [known({ id: "2:nowhere" })], "is nobody"],
		["no such system", [known({ id: "9999:x" })], "is nobody"],
		[
			"another galaxy's survivor",
			[survivor({ id: `1${SURVIVOR.slice(1)}` })],
			"is nobody",
		],
		["met later", [known({ lastAtS: future })], "met out of time"],
		["met before time", [known({ lastAtS: -1 })], "met out of time"],
		["met as text", [known({ lastAtS: "10" })], "met out of time"],
		["twice", [known(), known()], "is kept twice"],
		[
			"also in an incident",
			[survivor({ id: SURVIVOR })],
			"also in an incident",
		],
		["nothing remembered", [known({ remarks: [] })], "remembers nothing"],
		["remarks as a record", [known({ remarks: {} })], "not a list"],
		[
			"too many remarks",
			[known({ remarks: Array(REMARKS_KEPT + 1).fill(known().remarks[0]) })],
			"more than 8 remarks",
		],
		[
			"a remark as text",
			[known({ remarks: ["x"] })],
			"a remark is not a record",
		],
		[
			"a remark as null",
			[known({ remarks: [null] })],
			"a remark is not a record",
		],
		[
			"a remark as a list",
			[known({ remarks: [[]] })],
			"a remark is not a record",
		],
		[
			"a remark with its text",
			[known({ remarks: [{ ...known().remarks[0], text: "x" }] })],
			"unknown text",
		],
		[
			"an unknown topic",
			[known({ remarks: [{ topic: "toString", kind: "told", atS: 1 }] })],
			"unknown remark",
		],
		[
			"a topic that is no text",
			[known({ remarks: [{ topic: 4, kind: "told", atS: 1 }] })],
			"unknown remark",
		],
		[
			"a wrong kind",
			[
				known({
					remarks: [{ topic: "report-carried", kind: "refusal", atS: 1 }],
				}),
			],
			"is not a refusal",
		],
		[
			"a future remark",
			[known({ remarks: [remarkOf("report-carried", future)] })],
			"out of its time",
		],
		[
			"a remark before time",
			[known({ remarks: [remarkOf("report-carried", -1)] })],
			"out of its time",
		],
		[
			"a remark without time",
			[known({ remarks: [{ ...remarkOf("report-carried", 1), atS: null }] })],
			"out of its time",
		],
		[
			"cargo without a good",
			[known({ remarks: [remarkOf("cargo-returned", 1)] })],
			"wrong good",
		],
		[
			"a good nobody trades",
			[known({ remarks: [remarkOf("cargo-returned", 1, "Moonlight")] })],
			"wrong good",
		],
		[
			"a report with a good",
			[known({ remarks: [remarkOf("report-carried", 1, "Food")] })],
			"wrong good",
		],
		["a rescued station", [known({ rescued: { how: "home" } })], "wrong kind"],
		[
			"a survivor without a rescue",
			[survivor({ rescued: undefined })],
			"wrong kind",
		],
		[
			"a dealing station",
			[known({ dealt: { how: "sold", atS: 1 } })],
			"wrong kind",
		],
		["a buyer without a deal", [buyer({ dealt: undefined })], "wrong kind"],
		[
			"an unknown ending",
			[survivor({ rescued: { how: "aboard" } })],
			"unknown ending",
		],
		["a rescue as text", [survivor({ rescued: "home" })], "is not a record"],
		[
			"thanked as text",
			[survivor({ rescued: { how: "home", thanked: "yes" } })],
			"thanked wrongly",
		],
		[
			"an unknown rescue field",
			[survivor({ rescued: { how: "home", by: 1 } })],
			"unknown by",
		],
		[
			"a place as text",
			[survivor({ rescued: { how: "home", place: "x" } })],
			"a place is not a record",
		],
		[
			"a place as null",
			[survivor({ rescued: { how: "home", place: null } })],
			"a place is not a record",
		],
		[
			"a place as a list",
			[survivor({ rescued: { how: "home", place: [] } })],
			"a place is not a record",
		],
		[
			"a place that is no station",
			[
				survivor({
					rescued: { how: "home", place: { ...place, stationId: "x" } },
				}),
			],
			"no station",
		],
		[
			"a place beyond the galaxies",
			[survivor({ rescued: { how: "home", place: { ...place, galaxy: 8 } } })],
			"no station",
		],
		[
			"a place before the galaxies",
			[survivor({ rescued: { how: "home", place: { ...place, galaxy: -1 } } })],
			"no station",
		],
		[
			"a place in no system",
			[
				survivor({
					rescued: { how: "home", place: { ...place, system: 0.5 } },
				}),
			],
			"no station",
		],
		[
			"a place with more",
			[survivor({ rescued: { how: "home", place: { ...place, berth: 1 } } })],
			"no station",
		],
		[
			"an unknown deal",
			[buyer({ dealt: { how: "binding", atS: 1 } })],
			"unknown ending",
		],
		[
			"a deal out of time",
			[buyer({ dealt: { how: "sold", atS: future } })],
			"dealt out of time",
		],
		[
			"a deal with a price",
			[buyer({ dealt: { how: "sold", atS: 1, paidCr: 4 } })],
			"unknown paidCr",
		],
	])("refuses a person kept with %s, by name", (_, people, fault) => {
		expect(() => load(people)).toThrow(/^known people: /);
		expect(() => load(people)).toThrow(fault);
	});

	const contact = (over: object) => {
		const s = structuredClone(letDown());
		const [row] = s.world.galaxies[0].missingShipments;
		const [first] = row.memory!.contacts;
		row.memory!.contacts = [{ ...first, ...over }];
		return () => reload(s);
	};
	const now = due + 120;
	test.each<[string, object, string]>([
		[
			"talked to before they were met",
			{ lastAtS: now - 1 },
			"last conversation is out of its time",
		],
		[
			"talked to later",
			{ lastAtS: future },
			"last conversation is out of its time",
		],
		[
			"talked to at no time",
			{ lastAtS: null },
			"last conversation is out of its time",
		],
		[
			"with a remark older than they are",
			{ remarks: [remarkOf("tip-declined", 1)] },
			"out of its time",
		],
		["with remarks as a record", { remarks: {} }, "not a list"],
		["ashore nowhere", { ashore: { ...place, stationId: "x" } }, "no station"],
		["resting on no fact", { fact: "nothing" }, "inconsistent record"],
		["with an unknown field", { mood: 1 }, "inconsistent record"],
		["without a name", { name: "", ashore: undefined }, "inconsistent record"],
		["met before the fact", { atS: 1 }, "inconsistent record"],
		["met later", { atS: future }, "inconsistent record"],
	])("refuses a contact %s", (_, over, fault) => {
		expect(contact({})).not.toThrow();
		expect(contact(over)).toThrow(fault);
	});

	test("refuses a survivor ashore without a broken passage, and a rescue nobody made", () => {
		const s = structuredClone(broughtHome());
		const [row] = s.world.galaxies[0].missingShipments;
		row.memory!.contacts[0].ashore = place;
		expect(() => reload(s)).toThrow("without a broken passage");
		const t = structuredClone(talk(landed(), SURVIVOR));
		const memory = t.world.galaxies[0].missingShipments[0].memory!;
		memory.contacts[0].name = "Somebody else";
		expect(() => reload(t)).toThrow("inconsistent record");
	});
});

describe("what an incident already remembers of a person", () => {
	const spoken = () => {
		const s = structuredClone(letDown());
		const memory = s.world.galaxies[0].missingShipments[0].memory!;
		const [fact] = memory.facts;
		memory.contacts.unshift({ name: "Mara", fact: fact.id, atS: fact.atS });
		return talk(later(s), SURVIVOR);
	};
	const memoryOf = (s: SaveEnvelope) =>
		s.world.galaxies[0].missingShipments[0].memory!;
	type Contact = ReturnType<typeof memoryOf>["contacts"][number];
	const change = (over: Partial<Contact>) => () => {
		const s = later(spoken());
		const memory = memoryOf(s);
		return rememberIncident(s.world, 0, ID, {
			...memory,
			contacts: memory.contacts.map((c) =>
				c.name === "Mara" ? c : { ...c, ...over },
			),
		});
	};

	test("is changed for that person alone", () => {
		const { contacts } = memoryOf(spoken());
		expect(contacts.map(({ name, lastAtS }) => [name, lastAtS])).toEqual([
			["Mara", undefined],
			["Freighter survivor", spoken().world.gameTime],
		]);
	});

	test("is kept: who they are, how they were met, when they last spoke and where they went", () => {
		const s = spoken();
		expect(change({ remarks: [] })).not.toThrow();
		expect(change({ lastAtS: s.world.gameTime + 30 })).not.toThrow();
		const { contacts, ...memory } = memoryOf(s);
		const renamed = [{ ...contacts[0], name: "Mira" }, contacts[1]];
		expect(() =>
			rememberIncident(s.world, 0, ID, { ...memory, contacts: renamed }),
		).toThrow();
		expect(change({ fact: "rescue" })).toThrow();
		expect(change({ atS: memoryOf(s).contacts[1].atS + 1 })).toThrow();
		expect(change({ lastAtS: undefined })).toThrow();
		expect(change({ lastAtS: s.world.gameTime - 1 })).toThrow();
		expect(change({ ashore: undefined })).toThrow();
		expect(change({ ashore: home })).toThrow();
	});

	test("a survivor met without a passage rests on the rescue", () => {
		expect(memoryOf(talk(landed(), SURVIVOR)).contacts[0].fact).toBe("rescue");
	});

	test("ashore needs that person's own broken passage", () => {
		const s = spoken();
		const memory = memoryOf(s);
		memory.contacts[0].ashore = home;
		expect(() => reload(s)).toThrow("Mara: went ashore");
		delete memory.contacts[0].ashore;
		const [mine] = memory.promises;
		memory.promises.push({
			...mine,
			id: "other",
			subject: "Mara",
			beneficiary: "Mara",
			status: "settled",
		});
		expect(() => reload(s)).not.toThrow();
		mine.status = "settled";
		expect(() => reload(s)).toThrow("Freighter survivor: went ashore");
	});
});

test("only an introduction or a deal that is fresh can still bring a tip", () => {
	const may = (s: SaveEnvelope, at: number) =>
		mayStillTip(s.world.galaxies[0].missingShipments[0], at);
	const s = broughtHome();
	const now = s.world.gameTime;
	expect(may(s, now + DERELICT_SALVAGER_S - 1)).toBe(true);
	expect(may(s, now + DERELICT_SALVAGER_S)).toBe(false);
	expect(may(act(landed(), "passage-decline"), now)).toBe(false);
	expect(may(landed(), now)).toBe(false);
	expect(may(act(copied(), "recording-merchant"), now)).toBe(true);
});

test("the page keeps what passed between them, and a person once", () => {
	const s = later(broughtHome());
	const world = stationRemembers(
		s.world,
		0,
		REFINERY,
		remarkOf("report-carried", s.world.gameTime),
	);
	const m = memories({ ...s, world });
	const people = metPeople([...rememberedIn(m, 0), ...stationsMet(m, 0)]);
	expect(people.map(({ party }) => party.name)).toEqual([
		"Survivor of the RAANAR",
		stationName(binding.to),
	]);
	expect(people[1].party.does).toBe("approach control");
	expect(people[1].parts.map(({ lines }) => lines[0].text)).toEqual([
		"You carried in a distress report.",
	]);
	expect(
		people[0].parts.flatMap(({ lines }) => lines.map(({ text }) => text)),
	).toContain(`Passage to ${HOME}: settled.`);
});
