import { beforeEach, describe, expect, test } from "bun:test";
import type { CarrierKey } from "../src/carrier-key";
import {
	CommsControl,
	type CommsHost,
	shipOfParty,
} from "../src/comms-control";
import {
	HAIL_RANGE_KM,
	MISSED_KEPT,
	CALL_WAIT_S,
	type HailTarget,
	lineReadS,
	type Presence,
	type SpeakerFacts,
	shipPartyId,
	type TopicRow,
	WARNING_HOLD_S,
} from "../src/conversation";
import { STATION_DOES, voiced } from "../src/pilot-lines";

const party = (id: string, name: string, does: string) => ({
	id,
	type: "ship" as const,
	name,
	does,
});
const RAANAR = voiced("freighter", party("raanar", "RAANAR", "freighter"));
const OTHER = voiced("miner", party("other", "OTHER", "mining ship"));
const THIRD = voiced("patrol", party("third", "THIRD", "patrol"));
const QUERIOR = voiced("station", {
	id: "querior",
	type: "station",
	name: "QUERIOR",
	does: STATION_DOES,
});

const near: Presence = { distanceKm: 1200, onScanner: true, firedOn: false };
const target = (
	who: ReturnType<typeof voiced>,
	over: Partial<Extract<HailTarget, { crewed: true }>> = {},
): HailTarget => ({
	crewed: true,
	...who,
	distanceKm: 1200,
	attacked: false,
	busy: null,
	...over,
});

let now: number;
let inFlight: boolean;
let fitted: boolean;
let onScreen: boolean;
let missile: boolean;
let selected: HailTarget | null;
let selectedId: string | null;
let where: Record<string, Presence>;
let reachable: Record<string, HailTarget>;
let said: string[];
let tones: number;
let asked: string[];
let heardReports: string[][];
let begun: string[] = [];
let reports: SpeakerFacts["reports"];
let own: SpeakerFacts["own"];
let radio: CommsControl;

const host: CommsHost = {
	gameTime: () => now,
	inFlight: () => inFlight,
	fitted: () => fitted,
	onScreen: () => onScreen,
	missileIncoming: () => missile,
	who: (id) => where[id] ?? near,
	targetId: () => selectedId,
	target: () => selected,
	reach: (id) => reachable[id] ?? null,
	facts: () => ({ own, record: {}, reports, found: new Set() }),
	requestDocking: (id) => {
		asked.push(id);
		return "Clearance granted. Proceed to your berth.";
	},
	answerDemand: (reply) => {
		asked.push(reply);
		return "TEST last word";
	},
	hearReport: (party, report) => heardReports.push([party.id, report.id]),
	talkBegins: ({ id }) => begun.push(id),
	offerAid: (id) => {
		asked.push(`aid ${id}`);
		return "Thank you.";
	},
	shipSays: (text) => said.push(text),
	tone: () => {
		tones += 1;
	},
};

const run = (seconds: number, step = 0.5) => {
	for (let t = 0; t < seconds; t += step) {
		now += step;
		radio.step(step);
	}
};
const rows = () => radio.screen()?.rows.map((row) => row.say) ?? [];
const marked = () => radio.screen()?.rows.find((row) => row.marked)?.say;
const line = () => {
	const shown = radio.screen()?.line;
	return shown && [shown.by, shown.text];
};
const calls = (who: ReturnType<typeof voiced>) =>
	radio.ring({ speaker: who.speaker, reachKm: 10_000 });
const openStation = () => {
	selected = target(QUERIOR);
	radio.talk();
	radio.talk();
};

beforeEach(() => {
	now = 100;
	inFlight = true;
	fitted = true;
	onScreen = true;
	missile = false;
	own = {};
	selected = null;
	selectedId = null;
	where = {};
	reachable = {};
	said = [];
	tones = 0;
	asked = [];
	heardReports = [];
	begun = [];
	reports = [];
	radio = new CommsControl(host);
	radio.step(0);
});

test("a second call from the same caller starts at Answer again", () => {
	calls(RAANAR);
	expect(marked()).toBe("Answer");
	radio.walk(1);
	calls(OTHER);
	expect(marked()).toBe("Ignore");
	radio.choose("ignore");
	expect(marked()).toBe("Answer");
	radio.walk(1);
	radio.choose("ignore");
	expect(rows()).toEqual([]);
	calls(OTHER);
	expect(marked()).toBe("Answer");
});

test("a hail that opens takes the ship's last answer away", () => {
	radio.talk();
	expect(radio.shipNote).not.toBeNull();
	selected = target(RAANAR);
	radio.talk();
	expect(radio.shipNote).toBeNull();
});

describe("a hail", () => {
	test("opens with the speaker's name, trade, distance and first words", () => {
		selected = target(RAANAR);
		radio.talk();
		expect(radio.screen()).toEqual({
			state: "talk",
			partyId: "raanar",
			name: "RAANAR",
			does: "freighter",
			distance: 1200,
			waitS: null,
			line: {
				by: "speaker",
				text: "RAANAR, freighter. I'm on a schedule, so be quick.",
			},
			rows: [],
			calling: [],
			talk: "next line",
		});
		expect(radio.shipNote).toBeNull();
		expect(said).toEqual([]);
	});

	test("the replies appear when the line has been read, or at once on talk", () => {
		selected = target(RAANAR);
		radio.talk();
		run(lineReadS("RAANAR, freighter. I'm on a schedule, so be quick."));
		expect(rows()).toEqual(["End the call"]);
		expect(radio.screen()?.talk).toBe("choose");
	});

	test("with nothing to hail, the ship says why, for as long as the line takes to read", () => {
		radio.talk();
		const text = "Select a ship or station to hail.";
		expect(radio.shipNote).toBe(text);
		expect(said).toEqual([text]);
		expect(radio.screen()).toBeNull();
		run(2.5);
		expect(radio.shipNote).toBe(text);
		run(0.5);
		expect(radio.shipNote).toBeNull();
	});

	test("a refusal is read, then leaves", () => {
		selected = target(RAANAR, { busy: "transit" });
		radio.talk();
		expect(radio.screen()).toMatchObject({
			state: "ended",
			partyId: "raanar",
			name: "RAANAR",
			does: "freighter",
			distance: null,
			talk: "close",
			rows: [],
		});
		expect(line()).toEqual(["speaker", "Not now. I'm in the station's lane."]);
		expect(radio.shipNote).toBeNull();
		run(2.5);
		expect(radio.screen()).not.toBeNull();
		run(0.5);
		expect(radio.screen()).toBeNull();
	});

	test("talk closes the last words of the selected ship, and hails any other", () => {
		selected = target(RAANAR, { busy: "transit" });
		radio.talk();
		radio.talk();
		expect(radio.screen()).toBeNull();
		radio.talk();
		selected = target(OTHER);
		radio.talk();
		expect(radio.screen()?.name).toBe("OTHER");
		radio.leaveFlight();
		selected = { crewed: false };
		radio.talk();
		expect(radio.screen()).toBeNull();
		expect(said).toEqual(["No one aboard to answer."]);
	});

	test("opens out of the pilot's sight, and goes on without them", () => {
		onScreen = false;
		selected = target(RAANAR);
		radio.talk();
		expect(radio.screen()?.talk).toBe("next line");
		radio.talk();
		expect(radio.screen()?.talk).toBe("next line");
		run(20);
		expect(rows()).toEqual(["End the call"]);
	});

	test("last words out of sight run out by themselves, and no key takes them away", () => {
		onScreen = false;
		selected = target(RAANAR, { busy: "fight" });
		radio.talk();
		radio.talk();
		expect(radio.screen()?.state).toBe("ended");
		run(10);
		expect(radio.screen()).toBeNull();
	});
});

describe("the list", () => {
	test("starts on the first topic, wraps, and says what it chooses", () => {
		openStation();
		expect(rows()).toEqual(["Request docking", "End the call"]);
		expect(marked()).toBe("Request docking");
		radio.walk(-1);
		expect(marked()).toBe("End the call");
		radio.walk(1);
		expect(marked()).toBe("Request docking");
		radio.walk(1);
		radio.talk();
		expect(radio.screen()?.state).toBe("ended");
		expect(line()).toEqual(["speaker", "QUERIOR out."]);
	});

	test("a walk made before the list was drawn counts from its first row", () => {
		openStation();
		radio.walk(1);
		expect(marked()).toBe("End the call");
	});

	test("the mark returns to the first row for a new conversation with the same station", () => {
		openStation();
		radio.walk(1);
		radio.talk();
		run(5);
		openStation();
		expect(marked()).toBe("Request docking");
	});

	test("docking is asked of the station being spoken to, once, and its answer is the next line", () => {
		openStation();
		selected = target(RAANAR);
		radio.talk();
		expect(asked).toEqual(["querior"]);
		expect(line()).toEqual([
			"speaker",
			"Clearance granted. Proceed to your berth.",
		]);
		expect(rows()).toEqual([]);
		radio.talk();
		expect(rows()).toEqual(["End the call"]);
		expect(asked).toHaveLength(1);
	});

	test("help is offered to the ship being spoken to, and its answer is the next line", () => {
		own = { disabled: { text: "RAANAR", fact: "in reach" } };
		selected = target(RAANAR);
		radio.talk();
		run(20, 1);
		asked.length = 0;
		radio.talk();
		expect(asked).toEqual([`aid ${RAANAR.speaker.party.id}`]);
		expect(radio.screen()?.line?.text).toBe("Thank you.");
	});

	test("can be walked only while it is on the screen, with rows", () => {
		expect(radio.listOnScreen).toBe(false);
		selected = target(QUERIOR);
		radio.talk();
		expect(radio.listOnScreen).toBe(false);
		radio.talk();
		expect(radio.listOnScreen).toBe(true);
		onScreen = false;
		expect(radio.listOnScreen).toBe(false);
		radio.walk(1);
		radio.talk();
		radio.choose("end");
		onScreen = true;
		expect(marked()).toBe("Request docking");
		expect(asked).toEqual([]);
	});

	test("a click chooses its own row, and a row that is gone does nothing", () => {
		openStation();
		const gone = radio.screen()?.rows[0]?.id ?? "";
		radio.choose(gone);
		radio.talk();
		radio.choose(gone);
		expect(asked).toHaveLength(1);
		radio.choose(radio.screen()?.rows[0]?.id ?? "");
		expect(radio.screen()?.state).toBe("ended");
	});
});

describe("a call", () => {
	test("rings once and shows who, how far and how long", () => {
		expect(calls(RAANAR)).toBe(true);
		expect(calls(RAANAR)).toBe(false);
		expect(tones).toBe(1);
		run(5);
		expect(radio.screen()).toEqual({
			state: "call",
			partyId: "raanar",
			name: "RAANAR",
			does: "freighter",
			distance: 1200,
			waitS: CALL_WAIT_S - 5,
			line: null,
			rows: [
				{ id: "answer", say: "Answer", marked: true },
				{ id: "ignore", say: "Ignore", marked: false },
			],
			calling: [],
			talk: "choose",
		});
	});

	test("from beyond the scanner says so in place of a distance", () => {
		where.raanar = { distanceKm: 9000, onScanner: false, firedOn: false };
		calls(RAANAR);
		expect(radio.screen()?.distance).toBe("beyond scanner range");
	});

	test("answered, it opens; ignored, it is missed", () => {
		calls(RAANAR);
		calls(OTHER);
		expect(radio.screen()?.calling).toEqual(["OTHER is calling"]);
		radio.walk(1);
		radio.talk();
		expect(radio.radio.missed.map((m) => m.party.id)).toEqual(["raanar"]);
		expect(marked()).toBe("Answer");
		radio.talk();
		expect(radio.screen()?.name).toBe("OTHER");
		expect(radio.screen()?.state).toBe("talk");
	});

	test("during a conversation is one line, and takes its place after the last words", () => {
		openStation();
		calls(OTHER);
		expect(radio.screen()?.calling).toEqual(["OTHER is calling"]);
		radio.walk(-1);
		radio.talk();
		expect(radio.screen()).toMatchObject({
			state: "ended",
			calling: ["OTHER is calling"],
		});
		expect(radio.listOnScreen).toBe(false);
		radio.talk();
		expect(radio.screen()).toMatchObject({
			state: "call",
			partyId: "other",
			name: "OTHER",
			does: "mining ship",
			calling: [],
		});
	});

	test("cannot be answered unseen, and does not wait any longer for that", () => {
		calls(RAANAR);
		onScreen = false;
		radio.talk();
		expect(radio.radio.calls).toHaveLength(1);
		expect(radio.radio.talk).toBeNull();
		run(20);
		expect(radio.screen()?.waitS).toBe(25);
		run(25);
		expect(radio.screen()).toBeNull();
		expect(radio.radio.missed.map((m) => m.party.id)).toEqual(["raanar"]);
	});
});

describe("a warning", () => {
	test("shrinks the conversation to one line and stops the talk control, then gives it back", () => {
		openStation();
		radio.walk(1);
		radio.warningSounded();
		run(0.5);
		expect(radio.screen()).toEqual({
			state: "hold",
			line: { by: "ship", text: "QUERIOR, on hold" },
			partyId: "querior",
			name: "QUERIOR",
			does: "approach control",
			distance: null,
			waitS: null,
			rows: [],
			calling: [],
			talk: "",
		});
		radio.talk();
		radio.walk(1);
		expect(radio.radio.talk).not.toBeNull();
		run(WARNING_HOLD_S - 0.5);
		expect(radio.screen()?.state).toBe("hold");
		run(0.5);
		expect(rows()).toEqual(["Request docking", "End the call"]);
		expect(marked()).toBe("End the call");
	});

	test("a missile holds a waiting call for as long as it flies", () => {
		calls(RAANAR);
		calls(THIRD);
		missile = true;
		run(60);
		expect(radio.screen()).toMatchObject({
			state: "hold",
			line: { by: "ship", text: "RAANAR is calling" },
			partyId: "raanar",
			name: "RAANAR",
			does: "freighter",
		});
		missile = false;
		run(0.5);
		expect(radio.screen()?.state).toBe("call");
	});

	test("hides last words without using up their time", () => {
		selected = target(RAANAR, { busy: "fight" });
		radio.talk();
		missile = true;
		run(10);
		expect(radio.screen()).toBeNull();
		missile = false;
		run(0.5);
		expect(radio.screen()?.state).toBe("ended");
	});
});

describe("approach control answering outside the conversation", () => {
	const granted = "Clearance granted. Proceed to your berth.";

	test("is the next line of a conversation with that station", () => {
		openStation();
		radio.stationSays(QUERIOR.speaker.party, granted);
		expect(line()).toEqual(["speaker", granted]);
	});

	test("interrupts another conversation for one line, which does not lose its place", () => {
		selected = target(RAANAR);
		radio.talk();
		radio.stationSays(QUERIOR.speaker.party, granted);
		expect(radio.screen()).toMatchObject({
			state: "station",
			partyId: "querior",
			name: "QUERIOR",
			does: "approach control",
			talk: "close",
		});
		expect(line()).toEqual(["speaker", granted]);
		run(2.5);
		expect(radio.screen()?.state).toBe("station");
		run(0.5);
		expect(radio.screen()?.name).toBe("RAANAR");
		expect(rows()).toEqual([]);
		radio.stationSays(QUERIOR.speaker.party, granted);
		radio.talk();
		expect(radio.screen()?.talk).toBe("next line");
	});

	test("interrupts a waiting call, and adds nothing to an empty screen", () => {
		radio.stationSays(QUERIOR.speaker.party, granted);
		expect(radio.screen()).toBeNull();
		calls(RAANAR);
		radio.stationSays(QUERIOR.speaker.party, granted);
		expect(radio.screen()?.state).toBe("station");
		expect(radio.listOnScreen).toBe(false);
	});
});

describe("a raider's demand", () => {
	const raider = voiced("demand", {
		...party("raider", "Raider 01", ""),
		does: null,
	});
	beforeEach(() => {
		own = { demand: { text: "", fact: 1 } };
	});

	test("takes the screen, its rows at once and the first of them marked", () => {
		openStation();
		radio.walk(1);
		calls(OTHER);
		radio.stationSays(RAANAR.speaker.party, "TEST passing word");
		expect(line()).toEqual(["speaker", "TEST passing word"]);
		tones = 0;
		radio.demand(raider.speaker);
		expect(tones).toBe(1);
		expect(line()).toEqual(["speaker", raider.speaker.opening[0]]);
		expect(marked()).toBe("I'm keeping my cargo.");
		expect(radio.saidWith("querior").at(-1)?.lines.at(-1)?.text).toBe(
			"Call ended.",
		);
		expect(radio.screen()?.calling).toEqual(["OTHER is calling"]);
	});

	test("takes the ship's own note away", () => {
		radio.talk();
		expect(radio.shipNote).not.toBeNull();
		radio.demand(raider.speaker);
		expect(radio.shipNote).toBeNull();
	});

	test.each([
		["I'm keeping my cargo.", "refuse-demand"],
		["There's a patrol on its way.", "bluff"],
	])(
		"%s is answered once, and that is the raider's last word",
		(say, reply) => {
			radio.demand(raider.speaker);
			radio.choose(radio.screen()!.rows.find((row) => row.say === say)!.id);
			expect(asked).toEqual([reply]);
			expect(line()).toEqual(["speaker", "TEST last word"]);
			expect(radio.talksTo("raider")).toBe(false);
			expect(rows()).toEqual([]);
		},
	);

	test("is ended only for the raider that made it", () => {
		radio.demand(raider.speaker);
		expect(radio.talksTo("raider")).toBe(true);
		radio.endWith("other", "TEST not theirs");
		expect(radio.talksTo("raider")).toBe(true);
		radio.endWith("raider", "TEST silence");
		expect(line()).toEqual(["speaker", "TEST silence"]);
	});

	test("can be made only on a screen in sight, with no warning", () => {
		expect(radio.takesDemand).toBe(true);
		onScreen = false;
		expect([radio.takesDemand, radio.warns]).toEqual([false, false]);
		onScreen = true;
		missile = true;
		expect([radio.takesDemand, radio.warns]).toEqual([false, true]);
		missile = false;
		radio.warningSounded();
		expect([radio.takesDemand, radio.warns]).toEqual([false, true]);
		run(1);
		expect([radio.takesDemand, radio.warns]).toEqual([false, true]);
		run(WARNING_HOLD_S);
		expect([radio.takesDemand, radio.warns]).toEqual([true, false]);
	});
});

describe("an ending", () => {
	test("a ship that is gone, destroyed or fired on gives its reason", () => {
		for (const [at, text] of [
			["gone", "Signal lost."],
			["destroyed", "The signal stopped."],
			[{ ...near, firedOn: true }, "RAANAR has cut the call."],
		] as [Presence, string][]) {
			where = {};
			selected = target(RAANAR);
			radio.leaveFlight();
			run(20);
			radio.talk();
			expect(radio.screen()?.state).toBe("talk");
			where.raanar = at;
			expect(radio.screen()?.distance).toBe(
				typeof at === "string" ? null : 1200,
			);
			run(0.5);
			expect(line()).toEqual(["ship", text]);
		}
	});

	test("leaving flight ends the call, and nothing of it is left on the next glass", () => {
		selected = target(RAANAR);
		radio.talk();
		radio.leaveFlight();
		expect(radio.radio.talk).toBeNull();
		expect(radio.screen()).toBeNull();
	});

	test("docking clears a station's interruption", () => {
		calls(RAANAR);
		radio.stationSays(QUERIOR.speaker.party, "Clearance granted.");
		inFlight = false;
		run(0.5);
		expect(radio.screen()).toBeNull();
		expect(radio.radio.missed).toHaveLength(1);
	});
});

test("a ship's party id gives back its carrier and instance", () => {
	const key = "12:trade/traffic-03" as CarrierKey;
	expect(shipOfParty(shipPartyId(key, 14, 7))).toEqual({
		key,
		instanceOrdinal: 14,
	});
});

describe("with more to ask", () => {
	const ask = (id: string, rank: number): TopicRow => ({
		id,
		speaker: "station",
		rank,
		say: `Ask ${id}`,
		answer: [`Answer ${id}`],
	});

	beforeEach(() => {
		radio = new CommsControl(host, [ask("one", 1), ask("two", 2)]);
		radio.step(0);
		openStation();
	});

	test("the mark goes the way it is told, round both ends", () => {
		expect(radio.screen()?.rows).toEqual([
			{ id: "topic:one", say: "Ask one", marked: true },
			{ id: "topic:two", say: "Ask two", marked: false },
			{ id: "end", say: "End the call", marked: false },
		]);
		const seen = ([1, 1, 1, -1, -1] as const).map((by) => {
			radio.walk(by);
			return marked();
		});
		expect(seen).toEqual([
			"Ask two",
			"End the call",
			"Ask one",
			"End the call",
			"Ask two",
		]);
	});

	test("only the last answer stays on the screen", () => {
		radio.choose("topic:one");
		radio.talk();
		radio.choose("topic:two");
		expect(line()).toEqual(["speaker", "Answer two"]);
	});

	test("a chosen row leaves the mark on the first of what is left", () => {
		radio.walk(-1);
		radio.walk(-1);
		radio.choose("topic:one");
		radio.talk();
		expect(marked()).toBe("Ask two");
	});

	test("a call that waits behind cannot be answered over the open one", () => {
		calls(RAANAR);
		radio.choose("answer");
		expect(radio.radio.talk?.speaker.party.id).toBe("querior");
		expect(radio.radio.calls).toHaveLength(1);
	});

	test("the station's own word joins the open conversation", () => {
		radio.stationSays(QUERIOR.speaker.party, "Hold position.");
		expect(radio.screen()?.state).toBe("talk");
		expect(radio.radio.talk?.heard.at(-1)?.text).toBe("Hold position.");
	});
});

test("two waiting calls offer the first one's rows, and name the second", () => {
	calls(RAANAR);
	calls(OTHER);
	expect(rows()).toEqual(["Answer", "Ignore"]);
	expect(radio.screen()?.calling).toHaveLength(1);
});

test("leaving flight takes the last words and a station's word with it", () => {
	openStation();
	radio.choose("end");
	expect(radio.screen()?.state).toBe("ended");
	radio.leaveFlight();
	expect(radio.screen()).toBeNull();
	calls(RAANAR);
	radio.stationSays(QUERIOR.speaker.party, "Hold position.");
	expect(radio.screen()?.state).toBe("station");
	radio.leaveFlight();
	expect(radio.screen()).toBeNull();
});

test("talk clears last words from the way of a waiting call, whoever is selected", () => {
	openStation();
	calls(RAANAR);
	radio.choose("end");
	selected = null;
	expect(radio.screen()).toMatchObject({ state: "ended", talk: "close" });
	radio.talk();
	expect(radio.screen()?.state).toBe("call");
});

test("with last words up and nothing selected, talk hails and the ship answers", () => {
	openStation();
	radio.choose("end");
	expect(radio.screen()?.talk).toBe("close");
	selected = null;
	expect(radio.screen()?.talk).toBe("hail");
	radio.talk();
	expect(radio.shipNote).toBe("Select a ship or station to hail.");
	expect(radio.screen()).toBeNull();
});

test("a call that nobody took leaves no mark for the next from the same caller", () => {
	calls(RAANAR);
	radio.walk(1);
	run(CALL_WAIT_S + 30);
	expect(radio.screen()).toBeNull();
	calls(RAANAR);
	expect(marked()).toBe("Answer");
});

describe("a cabin with no screen to talk on", () => {
	beforeEach(() => {
		fitted = false;
		onScreen = false;
	});

	test("hails nobody, says nothing about it and rings for no one", () => {
		selected = target(RAANAR);
		radio.talk();
		selected = null;
		radio.talk();
		expect(radio.shipNote).toBeNull();
		expect(said).toEqual([]);
		expect(calls(RAANAR)).toBe(false);
		expect(tones).toBe(0);
		run(1);
		expect(radio.screen()).toBeNull();
		expect(radio.listOnScreen).toBe(false);
	});

	test("ends what was open when the pilot changed ships", () => {
		fitted = true;
		onScreen = true;
		openStation();
		fitted = false;
		run(1);
		expect(radio.radio.talk).toBeNull();
		expect(radio.screen()).toBeNull();
	});
});

describe("talk leaves what it may not answer", () => {
	const word = "Hold position.";

	test("last words that came before a warning are still there after it", () => {
		selected = target(RAANAR, { busy: "transit" });
		radio.talk();
		missile = true;
		radio.step(0.1);
		expect(radio.screen()).toBeNull();
		radio.talk();
		missile = false;
		for (let i = 0; i < 200 && !radio.screen(); i++) radio.step(0.05);
		expect(radio.screen()?.state).toBe("ended");
	});

	test("a station's word that came before a warning is still there after it", () => {
		selected = target(RAANAR);
		radio.talk();
		radio.stationSays(QUERIOR.speaker.party, word);
		missile = true;
		radio.step(0.1);
		expect(radio.screen()?.state).toBe("hold");
		radio.talk();
		missile = false;
		for (let i = 0; i < 200 && radio.screen()?.state === "hold"; i++)
			radio.step(0.05);
		expect(radio.screen()?.state).toBe("station");
	});

	test("a station's word left alone on a screen nobody sees is not a chance to hail", () => {
		calls(RAANAR);
		run(CALL_WAIT_S - 0.2, 0.1);
		radio.stationSays(QUERIOR.speaker.party, word);
		run(0.5, 0.1);
		expect(radio.radio.calls).toEqual([]);
		expect(radio.screen()?.state).toBe("station");
		onScreen = false;
		selected = target(OTHER);
		radio.talk();
		expect(radio.radio.talk).toBeNull();
		onScreen = true;
		expect(radio.screen()?.state).toBe("station");
	});
});

describe("the ship's own answer", () => {
	const far = "Out of radio range. Close to 1 million km.";

	beforeEach(() => {
		selected = target(RAANAR, { distanceKm: 1_000_001 });
		selectedId = "raanar";
		radio.talk();
		expect(radio.shipNote).toBe(far);
	});

	test("leaves by itself when it has been read", () => {
		run(lineReadS(far) - 0.1, 0.1);
		expect(radio.shipNote).toBe(far);
		run(0.3, 0.1);
		expect(radio.shipNote).toBeNull();
	});

	test("leaves when somebody calls", () => {
		calls(OTHER);
		expect(radio.shipNote).toBeNull();
	});

	test("stays when a call cannot ring", () => {
		where.other = "gone";
		expect(calls(OTHER)).toBe(false);
		expect(radio.shipNote).toBe(far);
	});

	test("leaves when the pilot selects something else", () => {
		run(0.1, 0.1);
		expect(radio.shipNote).toBe(far);
		selectedId = "other";
		run(0.1, 0.1);
		expect(radio.shipNote).toBeNull();
	});

	test("leaves when the pilot is close enough and hails again", () => {
		selected = target(RAANAR);
		radio.talk();
		expect(radio.shipNote).toBeNull();
		expect(radio.screen()?.state).toBe("talk");
	});
});

test("a refusal to a pilot who cannot see the screen stays for its reading time, and nothing closes it sooner", () => {
	onScreen = false;
	selected = target(RAANAR, { busy: "transit" });
	const text = "Not now. I'm in the station's lane.";
	radio.talk();
	const shown = () => radio.screen()?.line?.text;
	expect(shown()).toBe(text);
	radio.talk();
	radio.walk(1);
	radio.walk(-1);
	run(lineReadS(text) - 0.1, 0.1);
	expect(shown()).toBe(text);
	run(0.3, 0.1);
	expect(radio.screen()).toBeNull();
	expect(radio.radio.talk).toBeNull();
});

describe("the radio from the Comms page", () => {
	const pressed = (id: string) => radio.pageRows(id).map((row) => row.say);

	test("a person in range is hailed from their own row, with the right screen out of view", () => {
		onScreen = false;
		reachable = { raanar: target(RAANAR) };
		expect(pressed("raanar")).toEqual(["Hail"]);
		radio.pickOnPage("raanar", "hail");
		expect(radio.radio.talk?.speaker.party.id).toBe("raanar");
		expect(pressed("raanar")).toEqual(["Next line"]);
		radio.pickOnPage("raanar", "next");
		expect(pressed("raanar")).toEqual(["End the call"]);
		expect(pressed("other")).toEqual([]);
	});

	test("any waiting call can be answered, and that ends the open talk politely", () => {
		reachable = { raanar: target(RAANAR) };
		radio.pickOnPage("raanar", "hail");
		calls(OTHER);
		calls(THIRD);
		expect(pressed("third")).toEqual(["Answer", "Ignore"]);
		radio.pickOnPage("third", "answer");
		expect(radio.radio.talk?.speaker.party.id).toBe("third");
		expect(radio.saidWith("raanar")[0].lines.at(-1)?.text).toBe(
			RAANAR.speaker.goodbye,
		);
		expect(radio.radio.calls.map((c) => c.speaker.party.id)).toEqual(["other"]);
	});

	test("what a ship said on an earlier voyage stays with that ship", () => {
		const on = (voyage: number) => {
			const { speaker } = RAANAR;
			const party = { ...speaker.party, id: `raanar#0/${voyage}` };
			return target({ ...RAANAR, speaker: { ...speaker, party } });
		};
		reachable = { "raanar#0/1": on(1), "raanar#0/2": on(2) };
		radio.pickOnPage("raanar#0/1", "hail");
		expect(radio.saidWith("raanar#0/2")).toEqual(radio.saidWith("raanar#0/1"));
		expect(radio.saidWith("raanar#0/2")).toHaveLength(1);
		expect(radio.saidWith("raanar#1/2")).toEqual([]);
	});

	test("a ship that starts its next voyage during a talk can still be answered", () => {
		const { speaker } = RAANAR;
		const party = { ...speaker.party, id: "raanar#0/1" };
		reachable = {
			"raanar#0/1": target({ ...RAANAR, speaker: { ...speaker, party } }),
		};
		radio.pickOnPage("raanar#0/1", "hail");
		expect(pressed("raanar#0/2")).toEqual(pressed("raanar#0/1"));
		expect(pressed("raanar#0/2")).not.toEqual([]);
	});

	test("a person outside radio range, or not calling, has nothing to press", () => {
		reachable = { raanar: target(RAANAR, { distanceKm: HAIL_RANGE_KM }) };
		expect(pressed("raanar")).toEqual(["Hail"]);
		reachable = { raanar: target(RAANAR, { distanceKm: HAIL_RANGE_KM + 1 }) };
		calls(OTHER);
		expect(radio.pageRows("raanar")).toHaveLength(0);
		inFlight = false;
		expect(radio.pageRows("other")).toHaveLength(0);
		inFlight = true;
		radio.pickOnPage("raanar", "hail");
		expect(radio.radio.talk).toBeNull();
	});

	test("what one person said is not shown for another", () => {
		reachable = { raanar: target(RAANAR), other: target(OTHER) };
		radio.pickOnPage("raanar", "hail");
		radio.pickOnPage("raanar", "next");
		radio.pickOnPage("raanar", "end");
		expect(radio.saidWith("raanar")).toHaveLength(1);
		expect(radio.saidWith("other")).toEqual([]);
	});

	test("the page knows whether the radio is open, and names nobody on hold", () => {
		expect(radio.power).toBe("open");
		expect(radio.onHold).toBeNull();
		reachable = { raanar: target(RAANAR) };
		radio.pickOnPage("raanar", "hail");
		expect(radio.onHold).toBeNull();
	});

	test("the session keeps only its latest missed calls", () => {
		for (let i = 0; i < MISSED_KEPT + 3; i++) {
			calls(OTHER);
			radio.pickOnPage("other", "ignore");
		}
		expect(radio.missedCalls).toHaveLength(MISSED_KEPT);
	});

	test("a refusal is kept with the person who gave it", () => {
		reachable = { raanar: target(RAANAR, { busy: "transit" }) };
		radio.pickOnPage("raanar", "hail");
		expect(radio.saidWith("raanar").map((p) => p.lines[0].text)).toEqual([
			RAANAR.refusals.transit,
		]);
	});

	test("the session keeps eight conversations, and a missed call outlasts a later talk", () => {
		reachable = { raanar: target(RAANAR) };
		for (let i = 0; i < 10; i++) {
			radio.pickOnPage("raanar", "hail");
			radio.pickOnPage("raanar", "next");
			radio.pickOnPage("raanar", "end");
		}
		expect(radio.saidWith("raanar")).toHaveLength(8);
		calls(RAANAR);
		radio.pickOnPage("raanar", "ignore");
		radio.pickOnPage("raanar", "hail");
		expect(radio.radio.missed).toEqual([]);
		expect(radio.missedCalls.map((m) => m.party.name)).toEqual(["RAANAR"]);
	});

	test("nothing can be pressed without a radio, out of flight or during a warning", () => {
		reachable = { raanar: target(RAANAR) };
		fitted = false;
		expect([radio.power, pressed("raanar")]).toEqual(["none", []]);
		fitted = true;
		inFlight = false;
		expect([radio.power, pressed("raanar")]).toEqual(["closed", []]);
		inFlight = true;
		radio.pickOnPage("raanar", "hail");
		missile = true;
		radio.step(0);
		expect([radio.onHold, pressed("raanar")]).toEqual(["RAANAR, on hold", []]);
	});
});

test("news the pilot is told reaches the game with its speaker, and silence does not", () => {
	const report = {
		id: "r1",
		kind: "mayday",
		source: "QUERIOR",
		atS: 40,
		operands: { system: { text: "Lave", fact: 1 } },
	};
	own = { voyage: { text: "", fact: 1 } };
	reports = [report];
	const ask = () => {
		selected = target(RAANAR);
		radio.talk();
		radio.step(20);
		radio.choose("topic:freighter-news");
	};
	ask();
	const party = RAANAR.speaker.party.id;
	expect(heardReports).toEqual([[party, "r1"]]);
	radio.step(20);
	radio.choose("end");
	radio.step(20);
	ask();
	expect(heardReports).toHaveLength(1);
});
