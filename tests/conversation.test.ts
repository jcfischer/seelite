import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { carrierKey } from "../src/carrier-key";
import { carrierInstanceSeed } from "../src/carrier-standing";
import * as talk from "../src/conversation";
import type {
	Comms,
	Party,
	HailTarget,
	Presence,
	Report,
	Speaker,
	SpeakerFacts,
	TopicRow,
	World,
} from "../src/conversation";
import { mix } from "../src/rng";
import { codeOf } from "./lib/source-scan";

const party = (
	id: string,
	type: Party["type"] = "ship",
	does: string | null = "freighter",
): Party => ({ id, type, name: id.toUpperCase(), does });

const speaker = (id: string, over: Partial<Speaker> = {}): Speaker => ({
	party: party(id),
	kind: "freighter",
	opening: [`TEST opening ${id}`],
	goodbye: `TEST goodbye ${id}`,
	...over,
});

const row = (id: string, over: Partial<TopicRow> = {}): TopicRow => ({
	id,
	speaker: "freighter",
	rank: 1,
	say: `TEST say ${id}`,
	answer: [`TEST answer ${id}`],
	...over,
});

const facts = (over: Partial<SpeakerFacts> = {}): SpeakerFacts => ({
	own: {},
	record: {},
	reports: [],
	found: new Set(),
	...over,
});

const near: Presence = { distanceKm: 100, onScanner: true, firedOn: false };

const world = (over: Partial<World> = {}): World => ({
	nowS: 0,
	readS: 0,
	inFlight: true,
	warning: { sounded: false, missile: false },
	who: () => near,
	...over,
});

const target = (
	who: Speaker,
	over: Partial<Extract<HailTarget, { crewed: true }>> = {},
): HailTarget => ({
	crewed: true,
	speaker: who,
	distanceKm: 100,
	attacked: false,
	busy: null,
	refusals: {
		attacked: "TEST refuse attacked",
		fight: "TEST refuse fight",
		transit: "TEST refuse transit",
	},
	...over,
});

const comms = (rows: TopicRow[] = []) =>
	talk.createComms(talk.topicBook(rows), 0);

const listen = (c: Comms): Comms => {
	let now = c;
	while (talk.isSpeaking(now)) now = talk.nextLine(now);
	return now;
};

const open = (c: Comms, who: Speaker = speaker("a")): Comms =>
	listen(talk.hail(c, target(who), true).comms);

const topics = (c: Comms, f: SpeakerFacts = facts()): string[] =>
	talk.replies(c, f).flatMap((r) => (r.topic === null ? [] : [r.topic]));

const heard = (c: Comms): string[] =>
	(c.talk?.heard ?? []).map((line) => line.text);

const ring = (c: Comms, id: string, reachKm = talk.HAIL_RANGE_KM) =>
	talk.ring(c, { speaker: speaker(id), reachKm }, world());

const names = (c: Comms) => c.calls.map((call) => call.speaker.party.id);
const missed = (c: Comms) => c.missed.map((m) => m.party.id);

describe("hailing (T2, T3)", () => {
	const answer = (t: HailTarget | null, inFlight = true) =>
		talk.hail(comms(), t, inFlight);

	test("nothing selected", () => {
		const r = answer(null, false);
		expect(r.answer).toEqual({
			kind: "ship",
			text: "Select a ship or station to hail.",
		});
		expect(r.comms.talk).toBeNull();
		expect(r.ended).toBeNull();
	});

	test("nobody aboard, even when the radio is closed", () => {
		const r = answer({ crewed: false }, false);
		expect(r.answer).toEqual({
			kind: "ship",
			text: "No one aboard to answer.",
		});
		expect(r.ended).toBeNull();
	});

	test("out of range beats a closed radio, and a million km is still in range", () => {
		const far = answer(
			target(speaker("a"), { distanceKm: 1_000_000.1 }),
			false,
		);
		expect(far.answer).toEqual({
			kind: "ship",
			text: "Out of radio range. Close to 1 million km.",
		});
		expect(far.ended).toBeNull();
		const edge = answer(target(speaker("a"), { distanceKm: 1_000_000 }));
		expect(edge.answer).toEqual({ kind: "open" });
	});

	test("a closed radio beats a refusal", () => {
		const r = answer(target(speaker("a"), { attacked: true }), false);
		expect(r.answer).toEqual({
			kind: "ship",
			text: "Radio is closed until you are in flight.",
		});
		expect(r.ended).toBeNull();
	});

	test.each([
		[{ attacked: true, busy: "fight" }, "TEST refuse attacked"],
		[{ busy: "fight" }, "TEST refuse fight"],
		[{ busy: "transit" }, "TEST refuse transit"],
	] as const)("a refusal %p is spoken and kept", (over, text) => {
		const r = answer(target(speaker("a"), over));
		expect(r.answer).toEqual({ kind: "refused", text });
		expect(r.comms.talk).toBeNull();
		expect(r.ended).toEqual({
			party: party("a"),
			reason: "refused",
			lines: [{ by: "speaker", text, atS: 0 }],
			atS: 0,
		});
	});

	test("anyone else opens, with the opening lines in order", () => {
		const two = speaker("a", { opening: ["TEST one", "TEST two"] });
		const r = answer(target(two));
		expect(r.answer).toEqual({ kind: "open" });
		expect(heard(r.comms)).toEqual(["TEST one"]);
		expect(heard(talk.nextLine(r.comms))).toEqual(["TEST one", "TEST two"]);
	});

	test("a hail during a conversation changes nothing", () => {
		const c = open(comms());
		const r = talk.hail(c, target(speaker("b")), true);
		expect(r.answer).toEqual({ kind: "talking" });
		expect(r.comms).toBe(c);
	});

	test("hailing someone who is calling answers their call", () => {
		const c = ring(ring(comms(), "a").comms, "b").comms;
		expect(names(talk.hail(c, target(speaker("a")), true).comms)).toEqual([
			"b",
		]);
	});
});

describe("offered topics (T8, T9, T12)", () => {
	test("by rank, then by id, whatever order they were written in", () => {
		const c = open(
			comms([
				row("c", { rank: 2 }),
				row("b", { rank: 2 }),
				row("a", { rank: 3 }),
				row("z", { rank: 1 }),
			]),
		);
		expect(topics(c)).toEqual(["z", "b", "c", "a"]);
	});

	test("five at most, then End the call, and the sixth moves up", () => {
		const c = open(
			comms([1, 2, 3, 4, 5, 6].map((n) => row(`t${n}`, { rank: n }))),
		);
		expect(talk.replies(c, facts())).toEqual([
			...[1, 2, 3, 4, 5].map((n) => ({
				topic: `t${n}`,
				say: `TEST say t${n}`,
			})),
			{ topic: null, say: "End the call" },
		]);
		const next = listen(talk.choose(c, "t2", facts()).comms);
		expect(topics(next)).toEqual(["t1", "t3", "t4", "t5", "t6"]);
	});

	test("only rows for this kind of speaker or this very person", () => {
		const rows = [
			row("mine"),
			row("patrol", { speaker: "patrol" }),
			row("named", { speaker: { person: "a" } }),
			row("other", { speaker: { person: "b" } }),
		];
		expect(topics(open(comms(rows)))).toEqual(["mine", "named"]);
	});

	test("a condition is read from the facts", () => {
		const c = open(
			comms([row("wanted", { when: (f) => f.record.standing?.fact === 1 })]),
		);
		expect(topics(c)).toEqual([]);
		const standing = { text: "TEST wanted", fact: 1 };
		expect(topics(c, facts({ record: { standing } }))).toEqual(["wanted"]);
	});

	test("a found thing becomes a question, and only then", () => {
		const c = open(
			comms([row("alloy", { say: "Ask about: TEST alloy", about: "alloy" })]),
		);
		expect(topics(c)).toEqual([]);
		expect(topics(c, facts({ found: new Set(["other"]) }))).toEqual([]);
		expect(topics(c, facts({ found: new Set(["alloy"]) }))).toEqual(["alloy"]);
	});

	test("operands are bound in the pilot's words and the answer", () => {
		const c = open(
			comms([
				row("go", { say: "TEST to {place}?", answer: ["TEST {place}."] }),
			]),
		);
		expect(topics(c)).toEqual([]);
		const f = facts({ own: { place: { text: "Lave", fact: "7" } } });
		expect(talk.replies(c, f)[0]).toEqual({
			topic: "go",
			say: "TEST to Lave?",
		});
		expect(heard(talk.choose(c, "go", f).comms).slice(-2)).toEqual([
			"TEST to Lave?",
			"TEST Lave.",
		]);
	});

	test("no replies while someone is speaking or nobody is", () => {
		const c = talk.hail(comms([row("a")]), target(speaker("a")), true).comms;
		expect(talk.replies(c, facts())).toEqual([]);
		expect(talk.replies(comms([row("a")]), facts())).toEqual([]);
	});
});

describe("authored rows are checked when they are gathered (T8, T12, T15)", () => {
	test.each<[string, TopicRow[], string]>([
		["a repeated id", [row("a"), row("a")], "a: id is used twice"],
		["a long say", [row("a", { say: "x".repeat(41) })], "a: say is over 40"],
		[
			"a long answer",
			[row("a", { answer: ["x".repeat(91)] })],
			"a: a line is over 90",
		],
		[
			"a long second answer",
			[row("a", { again: ["x".repeat(91)] })],
			"a: a line is over 90",
		],
		[
			"no answer and no effect",
			[row("a", { answer: [] })],
			"a: nothing would be said",
		],
		["an empty again", [row("a", { again: [] })], "a: nothing would be said"],
		[
			"an unknown follower",
			[row("a", { unlocks: ["b"] })],
			"a: unlocks unknown topic b",
		],
		[
			"a question without its prefix",
			[row("a", { about: "alloy" })],
			"a: say must start with Ask about:",
		],
		[
			"news with no age",
			[row("a", { answer: ["TEST {source} says so."] })],
			"a: news needs both {source} and {age}",
		],
		[
			"news with no source",
			[row("a", { again: ["TEST {age} ago."] })],
			"a: news needs both {source} and {age}",
		],
	])("%s", (_, rows, message) => {
		expect(() => talk.topicBook(rows)).toThrow(message);
	});

	test("the limits themselves pass, and an operand's name is not counted", () => {
		const say = `${"x".repeat(40)}{a_long_operand_name}`;
		const answer = [`${"x".repeat(90)}{a_long_operand_name}`];
		expect(() => talk.topicBook([row("a", { say, answer })])).not.toThrow();
	});

	test("only a topic that another unlocks starts locked", () => {
		expect(talk.topicBook([row("a")]).locked.size).toBe(0);
		const book = talk.topicBook([row("a", { unlocks: ["b"] }), row("b")]);
		expect([...book.locked]).toEqual(["b"]);
	});

	test("an effect may stand in for the answer", () => {
		const effect = { kind: "request-docking" } as const;
		expect(() =>
			talk.topicBook([row("a", { answer: [], effect })]),
		).not.toThrow();
	});
});

describe("one choice (T10, T11)", () => {
	const effect = { kind: "remember", as: "kindness" } as const;

	test("returns its lines in order and its effect once, even when pressed twice", () => {
		const c = open(comms([row("a", { answer: ["TEST 1", "TEST 2"], effect })]));
		const first = talk.choose(c, "a", facts());
		expect(first.effect).toEqual({
			do: effect,
			topic: "a",
			party: party("a"),
			report: null,
		});
		expect(heard(listen(first.comms))).toEqual([
			"TEST opening a",
			"TEST say a",
			"TEST 1",
			"TEST 2",
		]);
		expect(first.comms.talk?.heard[1]?.by).toBe("pilot");
		expect(talk.isSpeaking(comms())).toBe(false);
		for (const pressed of [first.comms, listen(first.comms)]) {
			const second = talk.choose(pressed, "a", facts());
			expect(second.effect).toBeNull();
			expect(second.comms).toBe(pressed);
		}
	});

	test("a follower is offered only after its topic, and stays open on the next hail", () => {
		const c = open(comms([row("a", { unlocks: ["b"] }), row("b"), row("c")]));
		expect(topics(c)).toEqual(["a", "c"]);
		expect(talk.choose(c, "b", facts()).comms).toBe(c);
		const after = listen(talk.choose(c, "a", facts()).comms);
		expect(topics(after)).toEqual(["b", "c"]);
		expect(topics(open(talk.hangUp(after).comms))).toEqual(["b", "c"]);
	});

	test("a topic with no followers opens none", () => {
		const rows = [row("a"), row("b", { unlocks: ["c"] }), row("c")];
		const c = open(comms(rows));
		const after = listen(talk.choose(c, "a", facts()).comms);
		expect(topics(after)).toEqual(["b"]);
	});

	test("the game's own answer is the next line, for this person only", () => {
		const docking = { kind: "request-docking" } as const;
		const c = open(comms([row("dock", { answer: [], effect: docking })]));
		const chosen = talk.choose(c, "dock", facts());
		expect(chosen.effect?.do).toEqual(docking);
		const told = talk.tell(chosen.comms, "a", "TEST no berth");
		expect(heard(told).at(-1)).toBe("TEST no berth");
		expect(talk.isSpeaking(told)).toBe(true);
		expect(talk.tell(chosen.comms, "b", "TEST no berth")).toBe(chosen.comms);
	});

	test("a told line waits for the line being read", () => {
		const c = talk.hail(comms(), target(speaker("a")), true).comms;
		const told = talk.tell(c, "a", "TEST later");
		expect(heard(told)).toEqual(["TEST opening a"]);
		expect(heard(talk.nextLine(told)).at(-1)).toBe("TEST later");
	});
});

describe("asking again (T13)", () => {
	const again = (
		rows: TopicRow[],
		who: Speaker = speaker("a"),
		first = facts(),
	) => {
		const c = open(comms(rows), who);
		const asked = listen(talk.choose(c, "a", first).comms);
		expect(topics(asked, first)).not.toContain("a");
		return open(talk.hangUp(asked).comms, who);
	};

	test("a plain topic does not return to the same ship", () => {
		expect(topics(again([row("a")]))).toEqual([]);
	});

	test("it returns with its second answer", () => {
		const c = again([row("a", { again: ["TEST still a"] })]);
		expect(topics(c)).toEqual(["a"]);
		expect(heard(talk.choose(c, "a", facts()).comms).at(-1)).toBe(
			"TEST still a",
		);
	});

	test("it returns with its full answer when the facts have changed", () => {
		const place = (text: string) =>
			facts({ own: { place: { text, fact: text } } });
		const rows = [row("a", { answer: ["TEST {place}"], again: ["TEST same"] })];
		const c = again(rows, speaker("a"), place("Lave"));
		expect(heard(talk.choose(c, "a", place("Lave")).comms).at(-1)).toBe(
			"TEST same",
		);
		expect(heard(talk.choose(c, "a", place("Diso")).comms).at(-1)).toBe(
			"TEST Diso",
		);
	});

	test("a report that has only grown older is not a change", () => {
		const rows = [row("a", { answer: ["TEST {source}, {age} ago"] })];
		const report = (atS: number): Report => ({
			id: `r${atS}`,
			source: "TEST dock",
			atS,
			operands: {},
		});
		const first = facts({ reports: [report(-60)] });
		const c = again(rows, speaker("a"), first);
		const later = talk.step(c, world({ nowS: 4000 })).comms;
		expect(topics(listen(later), first)).toEqual([]);
		expect(topics(listen(later), facts({ reports: [report(-30)] }))).toEqual([
			"a",
		]);
	});

	test("another ship is asked afresh, and so is a station", () => {
		const c = again([row("a")]);
		expect(topics(open(talk.hangUp(c).comms, speaker("b")))).toEqual(["a"]);
		const station = speaker("s", { party: party("s", "station") });
		expect(topics(again([row("a")], station))).toEqual(["a"]);
	});

	test("the last 16 ships are kept, by when they were last spoken to", () => {
		const meet = (c: Comms, id: string) => {
			const opened = open(c, speaker(id));
			return talk.hangUp(listen(talk.choose(opened, "a", facts()).comms)).comms;
		};
		let c = comms([row("a")]);
		for (let n = 0; n < 16; n++) c = meet(c, `s${n}`);
		c = talk.hangUp(open(c, speaker("s0"))).comms;
		c = meet(c, "s16");
		expect(topics(open(c, speaker("s0")))).toEqual([]);
		expect(topics(open(c, speaker("s2")))).toEqual([]);
		expect(topics(open(c, speaker("s1")))).toEqual(["a"]);
	});

	test("a ship is known by its instance and its voyage", () => {
		const key = carrierKey(3, "berth-1");
		const ids = [
			talk.shipPartyId(key, 0, 4),
			talk.shipPartyId(key, 1, 4),
			talk.shipPartyId(key, 0, 5),
			talk.shipPartyId(carrierKey(3, "berth-2"), 0, 4),
		];
		expect(new Set(ids).size).toBe(4);
		expect(talk.shipPartyId(key, 0, 4)).toBe(ids[0]);
	});
});

describe("what a speaker knows (T14 to T18)", () => {
	const report: Report = {
		id: "r1",
		source: "TEST dock",
		atS: 3600,
		operands: { good: { text: "TEST food", fact: "food" } },
	};
	const news = row("news", {
		answer: ["TEST {source}: {good}, {age} ago"],
		effect: { kind: "hear-report" },
	});

	test("news carries its source and its own age, and the report goes with the effect", () => {
		const c = talk.step(open(comms([news])), world({ nowS: 10_800 })).comms;
		const f = facts({ reports: [report] });
		const said = talk.choose(c, "news", f);
		expect(heard(said.comms).at(-1)).toBe(
			"TEST TEST dock: TEST food, 2 hours ago",
		);
		expect(said.effect?.report).toBe(report);
	});

	test("without a report there is no news", () => {
		expect(topics(open(comms([news])))).toEqual([]);
	});

	test("the newest report that can fill the line is the one told", () => {
		const bare = { ...report, id: "r3", source: "TEST yard", operands: {} };
		const f = facts({ reports: [bare, report] });
		expect(talk.choose(open(comms([news])), "news", f).effect?.report).toBe(
			report,
		);
	});

	test("an effect that tells no news carries no report", () => {
		const plain = row("plain", { effect: { kind: "request-docking" } });
		const said = talk.choose(
			open(comms([plain])),
			"plain",
			facts({ reports: [report] }),
		);
		expect(said.effect?.report).toBeNull();
	});

	test("a plain first answer needs no report, though its second is news", () => {
		const later = row("later", { again: ["TEST {source}, {age} ago"] });
		const c = open(comms([later]));
		expect(topics(c)).toEqual(["later"]);
		const asked = listen(talk.choose(c, "later", facts()).comms);
		const back = open(talk.hangUp(asked).comms);
		expect(topics(back)).toEqual([]);
		expect(topics(back, facts({ reports: [report] }))).toEqual(["later"]);
	});

	test("a general question is answered with news of any subject", () => {
		const f = facts({ reports: [{ ...report, about: "alloy" }] });
		expect(topics(open(comms([news])), f)).toEqual(["news"]);
	});

	test("a report's words cannot be said without its source and age", () => {
		const bare = row("bare", { answer: ["TEST {good}"] });
		const c = open(comms([bare]));
		expect(topics(c, facts({ reports: [report] }))).toEqual([]);
	});

	test("news never fills a gap from the speaker's own ship", () => {
		const f = facts({
			own: { good: { text: "TEST own", fact: "own" } },
			reports: [{ ...report, operands: {} }],
		});
		expect(topics(open(comms([news])), f)).toEqual([]);
	});

	test("a question about a found thing uses the report on that thing", () => {
		const about = row("q", {
			say: "Ask about: TEST alloy",
			about: "alloy",
			answer: ["TEST {source}: {good}, {age} ago"],
		});
		const c = open(comms([about]));
		const found = new Set(["alloy"]);
		expect(topics(c, facts({ found, reports: [report] }))).toEqual([]);
		const alloy = { ...report, id: "r2", about: "alloy", source: "TEST yard" };
		const f = facts({ found, reports: [report, alloy] });
		expect(heard(talk.choose(c, "q", f).comms).at(-1)).toContain("TEST yard");
	});

	const manifest = [
		{ good: "TEST a", tonnes: 2 },
		{ good: "TEST b", tonnes: 9 },
		{ good: "TEST c", tonnes: 3 },
	];

	test("a smuggler never names its cargo; one honest ship in four declines", () => {
		const legal = () => false;
		let declined = 0;
		for (let instance = 0; instance < 4000; instance++) {
			const seed = carrierInstanceSeed(
				42,
				carrierKey(3, "berth-1"),
				instance,
				0,
			);
			const named = talk.cargoNamed(manifest, legal, seed);
			expect(talk.cargoNamed(manifest, legal, seed)).toBe(named);
			if (named === null) declined++;
			else expect(named).toBe("TEST b");
			expect(
				talk.cargoNamed(manifest, (good) => good === "TEST a", seed),
			).toBeNull();
		}
		expect(declined / 4000).toBeGreaterThan(0.22);
		expect(declined / 4000).toBeLessThan(0.28);
	});

	test("an empty hold names nothing", () => {
		for (let n = 0; n < 20; n++)
			expect(talk.cargoNamed([], () => false, mix(n, 1))).toBeNull();
	});

	test("of two equal goods the first in the manifest is named", () => {
		const even = [
			{ good: "TEST a", tonnes: 4 },
			{ good: "TEST b", tonnes: 4 },
		];
		const named = Array.from({ length: 20 }, (_, n) =>
			talk.cargoNamed(even, () => false, mix(n, 1)),
		);
		expect(new Set(named)).toEqual(new Set(["TEST a", null]));
	});

	test("a speaker is introduced by name and trade", () => {
		expect(talk.introduction(party("raanar"))).toBe("RAANAR, freighter");
		expect(talk.introduction(party("raider 01", "ship", null))).toBe(
			"RAIDER 01",
		);
	});
});

describe("calls (T4 to T6)", () => {
	test("a call waits 45 s of game time and is then missed", () => {
		const c = ring(comms(), "a").comms;
		const waiting = talk.step(c, world({ nowS: 44.9, readS: 500 }));
		expect(waiting.comms.calls[0]?.waitS).toBeCloseTo(0.1);
		expect(waiting.missed).toEqual([]);
		const late = talk.step(waiting.comms, world({ nowS: 45 }));
		expect(late.missed).toEqual([{ party: party("a"), atS: 45 }]);
		expect(late.effect).toBeNull();
		expect(names(late.comms)).toEqual([]);
		expect(missed(late.comms)).toEqual(["a"]);
	});

	test("a session that starts late gives a caller the full wait", () => {
		const c = talk.createComms(talk.topicBook([]), 9_000);
		const waiting = talk.step(ring(c, "a").comms, world({ nowS: 9_001 }));
		expect(waiting.comms.calls[0]?.waitS).toBe(44);
	});

	test("an ignored call is missed, and hailing back clears it", () => {
		const c = ring(ring(comms(), "a").comms, "b").comms;
		const ignored = talk.ignore(c, "a");
		expect(ignored.missed).toEqual([{ party: party("a"), atS: 0 }]);
		expect(ignored.effect).toBeNull();
		expect(names(ignored.comms)).toEqual(["b"]);
		expect(missed(open(ignored.comms))).toEqual([]);
		const both = talk.ignore(ignored.comms, "b").comms;
		expect(missed(open(both))).toEqual(["b"]);
		expect(talk.ignore(ignored.comms, "a").comms).toBe(ignored.comms);
	});

	test("one missed row for each caller, and the last 16 callers", () => {
		let c = comms();
		for (let n = 0; n < 17; n++)
			c = talk.ignore(ring(c, `s${n}`).comms, `s${n}`).comms;
		c = talk.ignore(ring(c, "s5").comms, "s5").comms;
		expect(missed(c)).toHaveLength(16);
		expect(missed(c)).not.toContain("s0");
		expect(missed(c).filter((id) => id === "s5")).toEqual(["s5"]);
		expect(missed(c).at(-1)).toBe("s5");
	});

	test("answering opens the conversation, and only for someone calling", () => {
		const c = ring(comms(), "a").comms;
		const answered = talk.answer(c, "a").comms;
		expect(heard(answered)).toEqual(["TEST opening a"]);
		expect(names(answered)).toEqual([]);
		expect(talk.answer(c, "b").comms).toBe(c);
	});

	test("three calls wait; a fourth does not ring and is not missed", () => {
		let c = open(comms(), speaker("z"));
		for (const id of ["a", "b", "c"]) {
			const r = ring(c, id);
			expect(r.rang).toBe(true);
			c = r.comms;
		}
		const fourth = ring(c, "d");
		expect(fourth.rang).toBe(false);
		expect(fourth.comms).toBe(c);
		expect(missed(c)).toEqual([]);
		expect(names(talk.hangUp(c).comms)).toEqual(["a", "b", "c"]);
	});

	test("time runs for a call that waits behind a conversation", () => {
		const c = ring(open(comms(), speaker("z")), "a").comms;
		const late = talk.step(c, world({ nowS: 45 }));
		expect(late.missed).toEqual([{ party: party("a"), atS: 45 }]);
		expect(missed(late.comms)).toEqual(["a"]);
		expect(late.comms.talk?.speaker.party.id).toBe("z");
	});

	test("nobody rings twice, or while already talking, or with the radio closed", () => {
		const c = ring(open(comms(), speaker("z")), "a").comms;
		expect(ring(c, "a").rang).toBe(false);
		expect(ring(c, "z").rang).toBe(false);
		const docked = world({ inFlight: false });
		const call = { speaker: speaker("b"), reachKm: 10_000 };
		expect(talk.ring(c, call, docked).rang).toBe(false);
	});

	test("a call rings from its own reach and no farther", () => {
		const at = (distanceKm: number) =>
			world({ who: () => ({ ...near, distanceKm }) });
		const call = { speaker: speaker("a"), reachKm: 50_000 };
		expect(talk.ring(comms(), call, at(50_000)).rang).toBe(true);
		expect(talk.ring(comms(), call, at(50_001)).rang).toBe(false);
		const plain = { speaker: speaker("a"), reachKm: 10_000 };
		expect(talk.ring(comms(), plain, at(10_001)).rang).toBe(false);
	});

	test.each<[string, Partial<World>]>([
		["docks", { inFlight: false }],
		["is destroyed", { who: () => "destroyed" }],
		["leaves", { who: () => "gone" }],
	])("a waiting caller is missed when it %s", (_, over) => {
		const r = talk.step(ring(comms(), "a").comms, world(over));
		expect(missed(r.comms)).toEqual(["a"]);
		expect(names(r.comms)).toEqual([]);
	});

	test("a caller that is no display contact has no distance to show", () => {
		expect(talk.shownDistance(near)).toBe(100);
		expect(
			talk.shownDistance({ ...near, distanceKm: 48_000, onScanner: false }),
		).toBe("beyond scanner range");
	});
});

describe("how a conversation ends (T7)", () => {
	const effect = { kind: "request-docking" } as const;
	const rows = [row("a", { effect }), row("bye", { ends: true })];
	const last = (r: talk.Turn) => ({
		reason: r.ended?.reason,
		line: r.ended?.lines.at(-1),
	});

	const closed = (r: talk.Turn) => {
		expect(r.effect).toBeNull();
		expect(r.comms.talk?.speaker.party.id).not.toBe("a");
		const after = talk.choose(r.comms, "a", facts());
		expect(after.effect).toBeNull();
		expect(talk.tell(r.comms, "a", "TEST late")).toBe(r.comms);
	};

	test("the pilot ends it, even while someone is speaking", () => {
		const c = talk.hail(comms(rows), target(speaker("a")), true).comms;
		const r = talk.hangUp(c);
		expect(last(r)).toEqual({
			reason: "pilot",
			line: { by: "speaker", text: "TEST goodbye a", atS: 0 },
		});
		closed(r);
		expect(talk.hangUp(r.comms).ended).toBeNull();
	});

	test("the pilot answers another call", () => {
		const c = ring(open(comms(rows)), "b").comms;
		const r = talk.answer(c, "b");
		expect(last(r)).toEqual({
			reason: "answered-another",
			line: { by: "speaker", text: "TEST goodbye a", atS: 0 },
		});
		expect(heard(r.comms)).toEqual(["TEST opening b"]);
		closed(r);
	});

	test("a raider's demand arrives, ahead of the calls that wait", () => {
		const c = ring(open(comms(rows)), "b").comms;
		const r = talk.demand(c, { speaker: speaker("r"), reachKm: 10_000 });
		expect(last(r)).toEqual({
			reason: "demand",
			line: { by: "ship", text: "Call ended.", atS: 0 },
		});
		expect(heard(r.comms)).toEqual(["TEST opening r"]);
		expect(names(r.comms)).toEqual(["b"]);
		expect(r.effect).toBeNull();
		expect(talk.replies(r.comms, facts()).length).toBeGreaterThan(1);
	});

	test("a speaker can end it with one last word", () => {
		const r = talk.speakerEnds(open(comms(rows)), "TEST last word");
		expect(last(r)).toEqual({
			reason: "speaker",
			line: { by: "speaker", text: "TEST last word", atS: 0 },
		});
		closed(r);
	});

	test("a raider that asks again has every reply again, and no one else forgets", () => {
		const raider = { speaker: speaker("r"), reachKm: 10_000 };
		const before = talk.choose(
			listen(open(comms(rows))),
			rows[0].id,
			facts(),
		).comms;
		const asked = talk.choose(
			talk.demand(before, raider).comms,
			rows[0].id,
			facts(),
		).comms;
		expect(asked.ships.get("r")?.size).toBe(1);
		const again = talk.demand(asked, raider).comms;
		expect(again.talk?.earlier.size).toBe(0);
		expect(again.ships.get("a")).toEqual(before.ships.get("a")!);
		expect(talk.isSpeaking(again)).toBe(false);
	});

	test("the speaker ends it once their last line has been read", () => {
		const chosen = talk.choose(open(comms(rows)), "bye", facts());
		expect(chosen.ended).toBeNull();
		expect(talk.replies(listen(chosen.comms), facts())).toEqual([]);
		expect(
			talk.step(chosen.comms, world({ readS: 2.9 })).comms.talk,
		).not.toBeNull();
		const r = talk.step(chosen.comms, world({ readS: 3 }));
		expect(last(r)).toEqual({
			reason: "speaker",
			line: { by: "speaker", text: "TEST answer bye", atS: 0 },
		});
		closed(r);
	});

	const at = (distanceKm: number): Partial<World> => ({
		who: () => ({ ...near, distanceKm }),
	});

	test.each<[string, Partial<World>, talk.EndReason, string]>([
		["passes 1,200,000 km", at(1_200_000.1), "out-of-range", "Signal lost."],
		[
			"is no longer there",
			{ who: () => "gone" },
			"out-of-range",
			"Signal lost.",
		],
		[
			"is destroyed",
			{ who: () => "destroyed" },
			"destroyed",
			"The signal stopped.",
		],
		[
			"loses the pilot to a dock, a jump or a pod",
			{ inFlight: false, who: () => "gone" },
			"left-flight",
			"Call ended.",
		],
		[
			"is fired on",
			{ who: () => ({ ...near, firedOn: true }) },
			"fired-on",
			"A has cut the call.",
		],
	])("the speaker %s", (_, over, reason, text) => {
		const r = talk.step(open(comms(rows)), world({ nowS: 9, ...over }));
		expect(last(r)).toEqual({ reason, line: { by: "ship", text, atS: 9 } });
		closed(r);
	});

	test("the end is noticed while a warning holds the conversation", () => {
		const warning = { sounded: true, missile: false };
		const r = talk.step(
			open(comms(rows)),
			world({ warning, ...at(1_300_000) }),
		);
		expect(r.ended?.reason).toBe("out-of-range");
	});

	test("it lasts to 1,200,000 km, or to the call's own reach", () => {
		const c = open(comms(rows));
		expect(talk.step(c, world(at(1_200_000))).ended).toBeNull();
		const distress = talk.ring(
			comms(rows),
			{ speaker: speaker("a"), reachKm: 5_000_000 },
			world(),
		);
		const far = talk.answer(distress.comms, "a").comms;
		expect(talk.step(far, world(at(5_000_000))).ended).toBeNull();
		expect(talk.step(far, world(at(5_000_001))).ended?.reason).toBe(
			"out-of-range",
		);
	});
});

describe("reading time (T39's figures, on the wall clock)", () => {
	test("3 s, or 60 ms a character when that is longer", () => {
		expect(talk.lineReadS("x".repeat(50))).toBe(3);
		expect(talk.lineReadS("x".repeat(90))).toBeCloseTo(5.4);
	});

	test("lines follow each other, however the time is cut up", () => {
		const who = speaker("a", { opening: ["TEST 1", "TEST 2", "TEST 3"] });
		const c = talk.hail(comms(), target(who), true).comms;
		const early = talk.step(c, world({ readS: 2.9 })).comms;
		expect(heard(early)).toEqual(["TEST 1"]);
		const next = talk.step(early, world({ readS: 0.1 })).comms;
		expect(heard(next)).toEqual(["TEST 1", "TEST 2"]);
		const once = talk.step(c, world({ readS: 6.5 })).comms;
		let many = c;
		for (let n = 0; n < 13; n++)
			many = talk.step(many, world({ readS: 0.5 })).comms;
		expect(heard(once)).toEqual(["TEST 1", "TEST 2", "TEST 3"]);
		expect(heard(many)).toEqual(heard(once));
		expect(talk.isSpeaking(talk.step(once, world({ readS: 2.4 })).comms)).toBe(
			true,
		);
		expect(talk.isSpeaking(talk.step(once, world({ readS: 2.5 })).comms)).toBe(
			false,
		);
	});

	test("game time alone reads nothing", () => {
		const c = talk.hail(comms(), target(speaker("a")), true).comms;
		expect(talk.isSpeaking(talk.step(c, world({ nowS: 900 })).comms)).toBe(
			true,
		);
	});

	test("a line told long after the last one is still read in full", () => {
		const quiet = talk.step(open(comms()), world({ readS: 600 })).comms;
		const told = talk.tell(quiet, "a", "TEST late");
		expect(talk.isSpeaking(talk.step(told, world({ readS: 1 })).comms)).toBe(
			true,
		);
	});
});

describe("who is heard first (T27, T28)", () => {
	test("warnings, stations, calls, chatter", () => {
		expect(talk.heardFirst(["chatter", "call", "station", "warning"])).toBe(
			"warning",
		);
		expect(talk.heardFirst(["chatter", "call", "station"])).toBe("station");
		expect(talk.heardFirst(["chatter", "call"])).toBe("call");
		expect(talk.heardFirst(["chatter"])).toBe("chatter");
		expect(talk.heardFirst([])).toBeNull();
	});

	const sounded = { sounded: true, missile: false };
	const missile = { sounded: false, missile: true };

	test("a warning holds the talk control, and it returns 4 s after the last sound", () => {
		const effect = { kind: "bluff" } as const;
		const before = ring(open(comms([row("a", { effect })])), "b").comms;
		const c = talk.step(before, world({ warning: sounded })).comms;
		expect(talk.isHeld(c)).toBe(true);
		expect(talk.holdLine(party("a"))).toBe("A, on hold");
		expect(talk.replies(c, facts())).toEqual([]);
		expect(talk.choose(c, "a", facts())).toMatchObject({
			comms: c,
			effect: null,
		});
		expect(talk.hangUp(c).comms).toBe(c);
		expect(talk.answer(c, "b").comms).toBe(c);
		expect(talk.ignore(c, "b").comms).toBe(c);
		expect(talk.demand(c, { speaker: speaker("r"), reachKm: 1 }).comms).toBe(c);

		const again = talk.step(c, world({ nowS: 3, warning: sounded })).comms;
		const still = talk.step(again, world({ nowS: 6.9 })).comms;
		expect(talk.isHeld(still)).toBe(true);
		const back = talk.step(still, world({ nowS: 7 })).comms;
		expect(talk.isHeld(back)).toBe(false);
		expect(heard(back)).toEqual(heard(before));
		expect(talk.replies(back, facts())).toEqual(talk.replies(before, facts()));
	});

	test("the next line and a waiting call hold as well", () => {
		const who = speaker("a", { opening: ["TEST 1", "TEST 2"] });
		const c = ring(talk.hail(comms(), target(who), true).comms, "b").comms;
		const held = talk.step(
			c,
			world({ nowS: 60, readS: 60, warning: missile }),
		).comms;
		expect(heard(held)).toEqual(["TEST 1"]);
		expect(talk.nextLine(held)).toBe(held);
		expect(held.calls[0]?.waitS).toBe(45);
		const told = talk.step(open(comms()), world({ warning: missile })).comms;
		const waits = talk.tell(told, "a", "TEST told");
		expect(heard(waits)).not.toContain("TEST told");
		expect(talk.isSpeaking(waits)).toBe(true);
		expect(heard(talk.step(waits, world()).comms).at(-1)).toBe("TEST told");
	});

	test("a caller lost during a warning is still reported as missed", () => {
		const c = ring(open(comms(), speaker("z")), "a").comms;
		const who = (id: string): Presence => (id === "a" ? "destroyed" : near);
		const r = talk.step(c, world({ warning: missile, who }));
		expect(r.missed).toEqual([{ party: party("a"), atS: 0 }]);
		expect(r.comms.talk).not.toBeNull();
	});

	test("a missile holds until it is gone, and no longer", () => {
		const c = talk.step(
			open(comms([row("a")])),
			world({ nowS: 30, warning: missile }),
		).comms;
		expect(talk.isHeld(c)).toBe(true);
		const gone = talk.step(c, world({ nowS: 30.1 })).comms;
		expect(talk.isHeld(gone)).toBe(false);
		expect(topics(gone)).toEqual(["a"]);
	});

	test("a hail in a warning is answered, and the talk begins on hold", () => {
		const c = talk.step(comms([row("a")]), world({ warning: sounded })).comms;
		const r = talk.hail(c, target(speaker("a")), true);
		expect(r.answer).toEqual({ kind: "open" });
		expect(talk.isHeld(r.comms)).toBe(true);
		expect(talk.replies(r.comms, facts())).toEqual([]);
	});

	test("a clock that is set back does not lengthen a wait", () => {
		const c = talk.step(ring(comms(), "a").comms, world({ nowS: 10 })).comms;
		expect(talk.step(c, world({ nowS: 5 })).comms.calls[0]?.waitS).toBe(35);
	});
});

test("a ship is one person on every voyage, and a new one in the next instance", () => {
	const id = (instance: number, voyage: number) =>
		talk.shipPartyId(carrierKey(58, "station-trade/tr-0"), instance, voyage);
	expect(talk.personOf(id(12, 345))).toBe(talk.personOf(id(12, 6)));
	expect(talk.personOf(id(12, 6))).not.toBe(talk.personOf(id(13, 6)));
	expect(talk.personOf(id(12, 345))).toBe(
		`${carrierKey(58, "station-trade/tr-0")}#12`,
	);
	expect(talk.personOf("58:station-trade")).toBe("58:station-trade");
	expect(talk.personOf("a#1/2/b")).toBe("a#1/2/b");
});

test("the last eight finished conversations are kept, with the newest sixty lines of each", () => {
	const ended = (n: number): talk.Ended => ({
		party: party(`p${n}`),
		reason: "refused",
		atS: n,
		lines: Array.from({ length: 70 }, (_, i) => ({
			by: "speaker" as const,
			text: `${n}-${i}`,
			atS: i,
		})),
	});
	let past: readonly talk.Ended[] = [];
	for (let n = 0; n < 11; n++) past = talk.keepTalk(past, ended(n));
	expect(past.map((p) => p.party.id)).toEqual(
		[3, 4, 5, 6, 7, 8, 9, 10].map((n) => `p${n}`),
	);
	expect(past[0].lines).toHaveLength(60);
	expect(past[0].lines[0].text).toBe("3-10");
	expect(past[0].lines.at(-1)?.text).toBe("3-69");
});

test("the module reaches neither Three.js nor src/main.ts", () => {
	const seen = new Set<string>();
	const reach = (file: string) => {
		if (seen.has(file)) return;
		seen.add(file);
		const specifiers = [
			...codeOf(file).matchAll(
				/(?:^|\n)\s*(?:import|export)\s+(?!type\b)(?:[^;"']*?from\s*)?["']([^"']+)["']/g,
			),
		].map((m) => m[1] ?? "");
		for (const specifier of specifiers) {
			expect(specifier).toStartWith("./");
			const next = `src/${specifier.slice(2)}`;
			reach(existsSync(next) ? next : `${next}.ts`);
		}
	};
	reach("src/conversation.ts");
	expect(seen.size).toBeGreaterThan(1);
	expect([...seen]).not.toContain("src/main.ts");
});
