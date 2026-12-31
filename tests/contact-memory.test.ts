import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { carrierKey } from "../src/carrier-key";
import { CommsControl } from "../src/comms-control";
import { peopleGroups } from "../src/comms-page";
import {
	HAIL_RANGE_KM,
	type HailTarget,
	PEOPLE_KEPT,
	REMARKS_KEPT,
} from "../src/conversation";
import { DERELICT_SALVAGER_S } from "../src/derelict-slots";
import { handOverEnvelope, holdingsAfterDeath } from "../src/holdings";
import { stoppedAtS } from "../src/incident-attack";
import { rememberIncident } from "../src/incident-memory";
import { mayStillTip } from "../src/incident-time";
import { COURIER, visitStation } from "../src/incident-reports";
import {
	type KnownPerson,
	dealsIn,
	settledIncidents,
	stationRemembers,
	survivorIn,
	withPerson,
} from "../src/known-people";
import { parseKnownPeople } from "../src/known-people-save";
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
	REMARK_LINES,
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
import { stationOfCarrier } from "../src/shipment-port";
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
	shipName: ({ galaxy, key, instance }) => {
		expect([galaxy, key, instance]).toEqual([0, binding.key, binding.instance]);
		return "RAANAR";
	},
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

test("each key finds its own station", () => {
	for (const id of [binding.to, binding.from])
		expect(stationOfCarrier(47, 0, keyOf(id))!.id).toBe(id);
});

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

	test("every topic has its own name", () => {
		expect(PEOPLE_TOPICS.map(({ id }) => id)).toEqual([
			"survivor-home",
			"survivor-ashore",
			"survivor-work",
			"survivor-no-work",
			"merchant-work",
		]);
	});

	test("the goodbyes and the page's remarks are the spec's as well", () => {
		const at = spec.indexOf("**Goodbyes, and the Comms page.** For #1578");
		expect(at).toBeGreaterThan(0);
		const start = spec.indexOf("| Moment", at);
		const table = spec.slice(start, spec.indexOf("\n\n", start));
		const lines = [...table.matchAll(/`(.*?)`/g)].map(([, line]) => line);
		expect(lines.sort()).toEqual(
			[
				PILOT_VOICES.survivor.goodbye,
				PILOT_VOICES.buyer.goodbye.replace("{name} {does}", "{station} {role}"),
				...Object.values(REMARK_LINES),
			].sort(),
		);
	});
});

describe("a rescued survivor", () => {
	test("counts on the pilot while aboard, then thanks them once at home", () => {
		const aboard = talk(later(taken()), SURVIVOR);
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
		expect(met(again, SURVIVOR)).toMatchObject({
			party: { type: "person", does: null },
			refuses: false,
			facts: { own: { home: { text: "", fact: 1 } } },
		});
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

	test("landed at a like-named station elsewhere, was not brought home", () => {
		for (const over of [
			{ galaxy: 1 },
			{ system: record.index + 1 },
			{ galaxy: 1, system: record.index + 1 },
		]) {
			const s = act(fresh(), "pod", home);
			const [row] = s.world.galaxies[0].missingShipments;
			Object.assign(row.rescue!, over);
			expect(survivorIn(row)!.how).toBe("ashore");
		}
	});

	test("is nobody while still in the pod, and is known from the rescue on", () => {
		expect(rememberedIn(memories(fresh()), 0)).toEqual([]);
		const s = later(landed());
		const [row] = s.world.galaxies[0].missingShipments;
		expect(met(s, SURVIVOR).atS).toBe(stoppedAtS(row));
		const home = later(broughtHome());
		expect(met(home, SURVIVOR).atS).toBe(
			home.world.galaxies[0].missingShipments[0].memory!.contacts[0].atS,
		);
		const spoken = talk(home, SURVIVOR);
		expect(met(later(spoken), SURVIVOR).atS).toBe(spoken.world.gameTime);
	});

	test("says every time that the promise was broken, where it ended", () => {
		const s = letDown();
		const broken = [said(SURVIVOR_LINES.broken, ship)];
		expect(opening(s)).toEqual(broken);
		expect(opening(later(talk(later(s), SURVIVOR)))).toEqual(broken);
		expect(met(s, SURVIVOR).place).toEqual(abroad);
		expect(met(s, SURVIVOR).facts.own.ashore).toBeDefined();
	});

	test("cannot be hailed when an older save did not keep where they went ashore", () => {
		const s = structuredClone(letDown());
		const [row] = s.world.galaxies[0].missingShipments;
		delete row.memory!.contacts[0].ashore;
		expect(met(reload(s), SURVIVOR).place).toBeNull();
		expect(rememberedHere(memories(s), here)).toEqual([]);
	});

	const marked = (s: SaveEnvelope, mark: object): SaveEnvelope => {
		const next = structuredClone(s);
		Object.assign(next.world.galaxies[0].missingShipments[0], mark);
		return next;
	};
	const shot = (s: SaveEnvelope) =>
		reload(marked(s, { assaultedByPilot: true }));
	const REFUSAL = "You shot at me. I'm not talking to you.";
	test.each<[string, () => SaveEnvelope]>([
		["never asked", landed],
		["who declined", () => act(landed(), "passage-decline")],
		["brought home", broughtHome],
		["landed at home", () => act(fresh(), "pod", home)],
		["let down", letDown],
		["aboard", taken],
		["already talked to", () => talk(later(broughtHome()), SURVIVOR)],
	])(
		"%s, will not talk to the pilot who attacked or destroyed their ship",
		(_, make) => {
			for (const mark of [
				{ assaultedByPilot: true },
				{ attack: { byPilot: true } },
			]) {
				const person = met(marked(make(), mark), SURVIVOR);
				expect(person.refuses).toBe(true);
				expect(person.place).toEqual(met(make(), SURVIVOR).place);
				expect(person.opening).toEqual([REFUSAL]);
				expect(person.facts.own.home).toBeUndefined();
				expect(person.facts.own.ashore).toBeUndefined();
				expect(personVoice(person).refusals.attacked).toBe(REFUSAL);
			}
		},
	);

	test("shot at by the pilot, refuses on a hail and is not remembered as talked to", () => {
		const s = shot(broughtHome());
		const person = met(s, SURVIVOR);
		const begun: string[] = [];
		const radio = new CommsControl(
			quietCommsHost({
				reach: () => ({
					crewed: true,
					distanceKm: 0,
					...personVoice(person),
					attacked: person.refuses,
					busy: null,
				}),
				facts: () => person.facts,
				talkBegins: ({ id }) => begun.push(id),
			}),
		);
		radio.step(0);
		radio.pickOnPage(SURVIVOR, "hail");
		expect(radio.saidWith(SURVIVOR)[0].lines.at(-1)!.text).toBe(REFUSAL);
		expect(begun).toEqual([]);
	});

	test("can be hailed up to radio range, and stands on the page once", () => {
		const s = broughtHome();
		const person = met(s, SURVIVOR);
		const m = memories(s);
		const at = (distanceKm: number) => {
			const radio = new CommsControl(
				quietCommsHost({
					reach: () => ({
						crewed: true,
						distanceKm,
						...personVoice(person),
						attacked: false,
						busy: null,
					}),
				}),
			);
			radio.step(0);
			const groups = peopleGroups({
				calls: [],
				near: rememberedHere(m, here).map(({ party }) => ({
					party,
					distanceKm,
				})),
				missed: [],
				met: metPeople(rememberedIn(m, 0)),
				talking: null,
			});
			return {
				says: radio.pageRows(SURVIVOR).map(({ say }) => say),
				groups: groups.map(({ title, rows }) => [
					title,
					rows.map(({ party }) => party.id),
				]),
			};
		};
		expect(at(HAIL_RANGE_KM)).toEqual({
			says: ["Hail"],
			groups: [["In range", [SURVIVOR]]],
		});
		expect(at(HAIL_RANGE_KM + 1)).toEqual({
			says: [],
			groups: [["You have met", [SURVIVOR]]],
		});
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

	test("an arc that is no lead, or a lead that names no tip or place, is not passed on", () => {
		const s = later(broughtHome());
		const [arc] = Object.values(lead(TIP, s.world.gameTime, food));
		const reports = (over: object) =>
			met(withArcs(s, { [TIP]: { ...arc, ...over } }), SURVIVOR).facts.reports;
		expect(reports({})).toHaveLength(1);
		expect(reports({ followUp: undefined })).toEqual([]);
		expect(
			reports({ current: { ...arc.current, requesterName: undefined } }),
		).toEqual([]);
		expect(reports({ current: { ...arc.current, kind: "step" } })).toEqual([]);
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
		const none = withArcs(s, {}).commander.requests;
		const gone = withArcs(s, dropped).commander.requests;
		const [arc] = Object.values(lead(TIP, 0, food));
		const step = withArcs(s, {
			[TIP]: { ...arc, current: { kind: "step", offerId: "x" } },
		}).commander.requests;
		for (const [before, after] of [
			[open, open],
			[open, none],
			[none, gone],
			[gone, gone],
			[step, gone],
		])
			expect(rememberDeclinedTip(s.world, { before, after }, TIP, 0)).toBe(
				s.world,
			);
	});

	test("is found among others the two have already spoken about", () => {
		const s = decline(later(talk(later(broughtHome()), SURVIVOR)));
		const [row] = s.world.galaxies[0].missingShipments;
		const [mine] = row.memory!.contacts;
		const [refusal] = mine.remarks!;
		const opened = (remarks: Remark[]) => {
			mine.remarks = remarks;
			return opening(s);
		};
		const old = remarkOf("tip-declined", mine.lastAtS! - 1);
		expect(opened([old, refusal])).toEqual([SURVIVOR_LINES.tipDeclined]);
		expect(opened([remarkOf("report-carried", refusal.atS)])).toEqual([
			SURVIVOR_LINES.again,
		]);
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
		expect(opening(later(s, EXCLUSIVE_WINDOW_S - 3600), MERCHANT)).toEqual([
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

	test("is asked about each recording by its own promise", () => {
		const s = later(act(copied(), "recording-exclusive"));
		const { memory } = s.world.galaxies[0].missingShipments[0];
		const [promise] = memory!.promises;
		const [receipt] = memory!.receipts;
		const deals = (promises: object[], receipts: object[] = [receipt]) =>
			dealsIn(
				{ ...memory!, promises, receipts } as typeof memory,
				s.world.gameTime,
			).map(({ how }) => how);
		expect(deals([promise])).toEqual(["binding"]);
		for (const other of [
			{ kind: "passage" },
			{ subject: "another" },
			{ beneficiary: "authority" },
			{ kind: "passage", subject: "another" },
			{ kind: "passage", beneficiary: "authority" },
			{ subject: "another", beneficiary: "authority" },
		])
			expect(deals([{ ...promise, ...other }])).toEqual(["sold"]);
		expect(deals([], [{ ...receipt, buyer: "a stranger" }])).toHaveLength(0);
		expect(dealsIn(undefined, 0)).toEqual([]);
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
		const { party, refuses, remarks, row } = met(s, MERCHANT);
		expect(party).toEqual({
			id: MERCHANT,
			type: "person",
			name: stationName(binding.to),
			does: "merchant",
		});
		expect([refuses, remarks]).toEqual([false, []]);
		expect(row).toBe(s.world.galaxies[0].missingShipments[0]);
	});

	test("passes on a word about goods as well", () => {
		const s = later(act(copied(), "recording-merchant"), 600);
		const tip = lead(`followup:${ID}:buyer`, s.world.gameTime, food);
		expect(met(withArcs(s, tip), MERCHANT).facts.reports).toHaveLength(1);
	});

	test("of two recordings passes on a tip from either", () => {
		const s = act(copied(), "recording-merchant");
		const [row] = s.world.galaxies[0].missingShipments;
		const second = structuredClone(row);
		second.binding.voyage += 1;
		s.world.galaxies[0].missingShipments = [row, second];
		for (const each of [row, second]) {
			const id = `followup:${memoryIncidentId(each)}:buyer`;
			const tip = lead(id, s.world.gameTime, food);
			expect(met(withArcs(s, tip), MERCHANT).facts.reports).toHaveLength(1);
		}
	});

	test("in the list and in an incident is one buyer, who judges by all deals", () => {
		const s = act(copied(), "recording-merchant");
		const soldAtS = met(s, MERCHANT).atS;
		const listed = (how: "kept" | "shared", atS: number, lastAtS: number) => {
			const next = structuredClone(later(s));
			next.world.galaxies[0].knownPeople = [
				{
					id: MERCHANT,
					lastAtS,
					remarks: [remarkOf("report-carried", 1)],
					dealt: { how, atS },
				},
			];
			return next;
		};
		const newer = listed("kept", soldAtS + 30, soldAtS + 40);
		expect(opening(newer, MERCHANT)).toEqual([BUYER_LINES.kept]);
		expect(met(newer, MERCHANT)).toMatchObject({
			atS: soldAtS + 40,
			remarks: [{ topic: "report-carried" }],
		});
		const reloaded = parseSave(
			JSON.parse(JSON.stringify(serializeSave(newer))),
		);
		expect(opening(reloaded, MERCHANT)).toEqual([BUYER_LINES.kept]);
		expect(
			metPeople(rememberedIn(memories(reloaded), 0)).filter(
				({ party }) => party.id === MERCHANT,
			),
		).toHaveLength(1);
		const same = listed("shared", soldAtS, soldAtS);
		expect(opening(same, MERCHANT)).toEqual([BUYER_LINES.sold]);
		const broken = breached(600);
		broken.world.galaxies[0].knownPeople = newer.world.galaxies[0].knownPeople;
		const tip = lead(`followup:${ID}:buyer`, broken.world.gameTime, food);
		expect(met(withArcs(broken, tip), MERCHANT).facts.reports).toEqual([]);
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

	test("thanks for the latest deed, in whatever order they are kept", () => {
		const world = structuredClone(later(claimed()).world);
		const [known] = world.galaxies[0].knownPeople!;
		const [cargo] = known.remarks;
		known.lastAtS = 0;
		known.remarks = [cargo, remarkOf("report-carried", cargo.atS - 1)];
		expect(
			stationVoice(world, 0, party(binding.to)).speaker.opening[0],
		).toContain("Thanks for returning");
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
		const tied = [{ ...person(8), id: "first" }, person(8), ...people];
		expect(names(withPerson(tied, station(300)))).not.toContain("first");
	});

	test("a remark names a good only when there is one", () => {
		expect(Object.keys(remarkOf("report-carried", 1))).not.toContain("good");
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

	test("after many rescues stays inside the limits", () => {
		const { env, world } = after(broughtHome());
		const [row, newer] = env.missingShipments;
		const rescues = PEOPLE_KEPT + 3;
		let knownPeople: KnownPerson[] | undefined;
		for (let n = 1; n <= rescues; n++) {
			const each = structuredClone(row);
			each.binding.voyage += n;
			each.memory!.contacts[0].lastAtS = world.gameTime - rescues + n;
			({ knownPeople } = settledIncidents(
				47,
				{ ...env, missingShipments: [each, newer], knownPeople },
				world.gameTime,
			));
		}
		const voyages = knownPeople!.map(({ id }) =>
			Number(/:(\d+)\//.exec(id)![1]),
		);
		expect(voyages).toHaveLength(PEOPLE_KEPT);
		expect(Math.min(...voyages)).toBe(binding.voyage + 4);
		world.galaxies[0] = { ...world.galaxies[0], knownPeople };
		expect(
			parseWorld(serializeWorld(world)).galaxies[0].knownPeople,
		).toHaveLength(PEOPLE_KEPT);
	});

	test.each<[string, () => SaveEnvelope]>([
		["never asked", landed],
		["who declined", () => act(landed(), "passage-decline")],
		["brought home", broughtHome],
		["let down", letDown],
	])(
		"a survivor %s, from a save before this list, is one person",
		(_, make) => {
			const old = make();
			for (const c of old.world.galaxies[0].missingShipments[0].memory
				?.contacts ?? [])
				delete c.ashore;
			const text = JSON.stringify(serializeSave(old));
			expect(text).not.toMatch(/"(ashore|lastAtS|remarks|knownPeople)"/);
			const loaded = parseSave(JSON.parse(text));
			expect(JSON.stringify(serializeSave(loaded))).toBe(text);
			const talked = talk(later(talk(later(loaded), SURVIVOR)), SURVIVOR);
			const { contacts } = talked.world.galaxies[0].missingShipments[0].memory!;
			expect(contacts.map(({ name }) => name)).toEqual(["Freighter survivor"]);
			met(talked, SURVIVOR);
			if (_ !== "never asked") met(moved(talked), SURVIVOR);
		},
	);

	test("shot at by the pilot, still refuses from the list and after a reload", () => {
		const { env, world } = after(broughtHome());
		const [row] = env.missingShipments;
		row.assaultedByPilot = true;
		const { knownPeople } = settledIncidents(47, env, world.gameTime);
		world.galaxies[0] = { ...env, missingShipments: [], knownPeople };
		const s = {
			...broughtHome(),
			world: parseWorld(serializeWorld(world)),
		};
		expect(met(s, SURVIVOR)).toMatchObject({
			refuses: true,
			opening: ["You shot at me. I'm not talking to you."],
		});
	});

	test("hands on what they last said and refused, and nobody still in a pod", () => {
		const s = talk(later(broughtHome()), SURVIVOR);
		const refusal = remarkOf("tip-declined", s.world.gameTime);
		s.world.galaxies[0].missingShipments[0].memory!.contacts[0].remarks = [
			refusal,
		];
		expect(moved(s).world.galaxies[0].knownPeople).toMatchObject([
			{ id: SURVIVOR, lastAtS: s.world.gameTime, remarks: [refusal] },
		]);
		const unmet = after(act(copied(), "recording-merchant"));
		unmet.env.missingShipments[0].items.pod.state = "held";
		expect(
			settledIncidents(47, unmet.env, unmet.world.gameTime).knownPeople!.map(
				({ id }) => id,
			),
		).toEqual([MERCHANT]);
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
			).knownPeople!.find(({ id }) => id === MERCHANT)!;
		const now = world.gameTime;
		expect(known(now)).toMatchObject({ lastAtS: now, dealt: { how: "kept" } });
		const { lastAtS, dealt } = known(0);
		expect(dealt!.how).toBe("sold");
		expect(lastAtS).toBe(dealt!.atS);
		expect(known(lastAtS).dealt!.how).toBe("sold");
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

	test("keeps a full list, a full page of remarks, the first second and a long id", () => {
		const id = (n: number) => SURVIVOR.replace(/:(\d+)\//, `:${100 + n}/`);
		const zero = known({
			lastAtS: 0,
			remarks: Array(REMARKS_KEPT).fill(remarkOf("report-carried", 0)),
		});
		const long = survivor({ id: id(1).padEnd(256, "x") });
		const far = survivor({
			id: "0:12:station-trade/traffic-00:34:56/Freighter survivor",
		});
		const { index } = generateGalaxy(47, 0).systems.find(
			(s) => s.index > 9 && generateContents(s).stations.length,
		)!;
		const [there] = generateContents(
			generateGalaxy(47, 0).systems[index],
		).stations;
		const distant = known({ id: carrierKey(index, there.localCarrierId) });
		const people = [zero, long, far, distant];
		for (let n = 2; people.length < PEOPLE_KEPT; n++)
			people.push(survivor({ id: id(n) }) as KnownPerson);
		expect(load(people).galaxies[0].knownPeople).toEqual(
			people as KnownPerson[],
		);
	});

	test("a survivor in any incident is refused a second record", () => {
		const { world } = fresh();
		const [row] = world.galaxies[0].missingShipments;
		const other = structuredClone(row);
		other.binding.voyage += 1;
		for (const rows of [
			[row, other],
			[other, row],
		])
			expect(() =>
				parseKnownPeople(
					[survivor({ id: SURVIVOR })],
					47,
					0,
					world.gameTime,
					rows,
				),
			).toThrow("also in an incident");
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
		["text before an id", [known({ id: `x${REFINERY}` })], "is nobody"],
		["text after an id", [buyer({ id: `${MERCHANT}/x` })], "is nobody"],
		["text before a survivor", [survivor({ id: `x${SURVIVOR}` })], "is nobody"],
		["text after a survivor", [survivor({ id: `${SURVIVOR}/x` })], "is nobody"],
		["a nameless survivor", [survivor({ id: `${ID}/ ` })], "is nobody"],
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
			"a topic in a list",
			[
				known({
					remarks: [{ topic: ["report-carried"], kind: "kindness", atS: 1 }],
				}),
			],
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
		["a rescue as text", [survivor({ rescued: "home" })], "the rescue of"],
		["a deal as text", [buyer({ dealt: "sold" })], "the deal of"],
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
		["talked to as text", { lastAtS: "500" }, "last conversation is out"],
		["talked to as a list", { lastAtS: [now] }, "last conversation is out"],
		["with remarks as null", { remarks: null }, "not a list"],
		["ashore as text", { ashore: "x" }, "a place is not a record"],
		["ashore as a number", { ashore: 4 }, "a place is not a record"],
		["ashore as a list", { ashore: [place] }, "a place is not a record"],
		["ashore as null", { ashore: null }, "a place is not a record"],
		["ashore beyond", { ashore: { ...place, galaxy: 8 } }, "no station"],
		["ashore before", { ashore: { ...place, system: -1 } }, "no station"],
		["ashore as names", { ashore: { ...place, system: "2" } }, "no station"],
		["ashore with a time", { ashore: { ...place, atS: 1 } }, "no station"],
		["ashore nowhere", { ashore: { ...place, stationId: "x" } }, "no station"],
		["resting on no fact", { fact: "nothing" }, "inconsistent record"],
		["with an unknown field", { mood: 1 }, "inconsistent record"],
		["without a name", { name: "", ashore: undefined }, "inconsistent record"],
		["met before the fact", { atS: 1 }, "inconsistent record"],
		["met later", { atS: future }, "inconsistent record"],
		["met as text", { atS: "430" }, "inconsistent record"],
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
		const metAt = (atS: number) => () =>
			rememberIncident(s.world, 0, ID, {
				...memory,
				contacts: [{ ...contacts[0], atS }, contacts[1]],
			});
		expect(metAt(contacts[0].atS)).not.toThrow();
		expect(metAt(contacts[0].atS + 1)).toThrow();
		contacts[0].atS = s.world.gameTime + 1;
		expect(metAt(contacts[0].atS)).toThrow();
		expect(change({ fact: "rescue" })).toThrow();
		expect(change({ atS: memoryOf(s).contacts[1].atS + 1 })).toThrow();
		expect(change({ lastAtS: undefined })).toThrow();
		expect(change({ lastAtS: s.world.gameTime - 1 })).toThrow();
		expect(change({ ashore: undefined })).toThrow();
		expect(change({ ashore: home })).toThrow();
	});

	test("does not lend one person another's words or promises", () => {
		const s = structuredClone(taken());
		const memory = memoryOf(s);
		const [mine] = memory.promises;
		const place = () => met(s, SURVIVOR).place;
		for (const other of [{ subject: "Mara" }, { kind: "exclusive" as const }]) {
			memory.promises = [{ ...mine, ...other, status: "settled" }, mine];
			expect(place()).toBe("aboard");
		}
		const spokeAtS = memory.contacts[0].atS + 5;
		memory.contacts[0].lastAtS = spokeAtS;
		memory.contacts.unshift({ name: "Mara", fact: "x", atS: 1, lastAtS: 1 });
		expect(met(s, SURVIVOR).atS).toBe(spokeAtS);
	});

	test("asks for passage and goes ashore as themselves, beside somebody else", () => {
		const s = structuredClone(landed());
		const { gameTime: atS } = s.world;
		const mara = { name: "Mara", fact: "sighting", atS };
		s.world.galaxies[0].missingShipments[0].memory = {
			incidentId: ID,
			facts: [
				{
					id: "sighting",
					source: HOME,
					atS,
					knower: "Mara",
					subject: "saw the ship leave",
				},
			],
			copies: [],
			contacts: [mara],
			promises: [],
			receipts: [],
		};
		const accepted = act(s, "passage-accept");
		expect(memoryOf(accepted).contacts).toEqual([
			mara,
			{ name: "Freighter survivor", fact: "passage-request", atS },
		]);
		expect(memoryOf(act(accepted, "passage-end", abroad)).contacts).toEqual([
			mara,
			{
				name: "Freighter survivor",
				fact: "passage-request",
				atS,
				ashore: abroad,
			},
		]);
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
	const [row] = world.galaxies[0].missingShipments;
	const refusal = remarkOf("tip-declined", row.memory!.facts[0].atS - 1);
	row.memory!.contacts[0].remarks = [refusal];
	const m = memories({ ...s, world });
	const people = metPeople([...rememberedIn(m, 0), ...stationsMet(m, 0)]);
	expect(people.map(({ party }) => party.name)).toEqual([
		"Survivor of the RAANAR",
		stationName(binding.to),
	]);
	expect(people[1].party.does).toBe("approach control");
	const atS = s.world.gameTime;
	expect(people[1]).toEqual({
		party: {
			id: REFINERY,
			type: "station",
			name: stationName(binding.to),
			does: "approach control",
		},
		atS,
		parts: [
			{
				atS,
				lines: [{ by: "ship", text: "You carried in a distress report.", atS }],
			},
		],
	});
	expect(people[0].parts[0].lines[0].text).toBe("You turned down their tip.");
	expect(
		people[0].parts.flatMap(({ lines }) => lines.map(({ text }) => text)),
	).toContain(`Passage to ${HOME}: settled.`);
});

test("the page names returned cargo, and gives a buyer nothing of the survivor's", () => {
	const s = structuredClone(act(copied(), "recording-merchant"));
	const [row] = s.world.galaxies[0].missingShipments;
	row.memory!.facts[0].knower = "merchant";
	const world = stationRemembers(
		s.world,
		0,
		REFINERY,
		remarkOf("cargo-returned", s.world.gameTime, "Food"),
	);
	const m = memories({ ...s, world });
	const buyer = rememberedIn(m, 0).filter(({ party }) => party.id === MERCHANT);
	const [merchant, station] = metPeople([...buyer, ...stationsMet(m, 0)]);
	expect(merchant.parts).toEqual([]);
	expect(station.parts[0].lines[0].text).toBe("You returned their food.");
	const people = [...world.galaxies[0].knownPeople!];
	world.galaxies[0].knownPeople = [
		...people,
		{ id: MERCHANT, lastAtS: 1, remarks: [], dealt: { how: "sold", atS: 1 } },
		{ id: `${ID}9/A`, lastAtS: 1, remarks: [], rescued: { how: "home" } },
	];
	expect(stationsMet({ world }, 0)).toHaveLength(1);
	expect(stationsMet({ world: s.world }, 0)).toEqual([]);
});

test("a call reaches the right one of two incidents", () => {
	const s = later(broughtHome());
	const [row] = s.world.galaxies[0].missingShipments;
	const inPod = structuredClone(fresh().world.galaxies[0].missingShipments[0]);
	inPod.binding.voyage += 1;
	s.world.galaxies[0].missingShipments = [inPod, row];
	const next = rememberTalk(s.world, 0, SURVIVOR, s.world.gameTime);
	const [first, second] = next.galaxies[0].missingShipments;
	expect(first.memory).toBeUndefined();
	expect(second.memory!.contacts[0].lastAtS).toBe(s.world.gameTime);
	expect(rememberTalk(s.world, 0, SURVIVOR.replace("survivor", "x"), 0)).toBe(
		s.world,
	);
});
