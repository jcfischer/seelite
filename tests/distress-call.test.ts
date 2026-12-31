import { beforeEach, describe, expect, test } from "bun:test";
import { CommsControl, type CommsHost } from "../src/comms-control";
import {
	answer,
	CALL_WAIT_S,
	type Comms,
	choose,
	createComms,
	hangUp,
	lineReadS,
	nextLine,
	replies,
	ring,
	type TopicRow,
	topicBook,
	type World,
} from "../src/conversation";
import {
	BEACON_REPEAT_S,
	beaconCrew,
	beaconDue,
	callDue,
	called,
	distressCaller,
	distressPresence,
	isDistressCall,
} from "../src/distress-call";
import { lostFreighterId } from "../src/missing-shipment-wreck";
import { DISTRESS_LINES } from "../src/pilot-lines";
import { advanceTo, type WorldState } from "../src/world-state";
import {
	armed,
	begun,
	due,
	facts,
	incident,
	near,
	onset,
	record,
	reload,
	rowOf,
	sceneOf,
	step,
} from "./helpers/attack-steps";

/** https://github.com/jcfischer/seelite/issues/1451 */
const caller = distressCaller(rowOf(begun));
const { party } = caller.speaker;
const taken = step(begun, onset + 100, near);
const freed = incident.endAttack(
	facts(taken, onset + 100, { km: 1, scene: sceneOf(taken) }),
	"freed",
);
const lost = advanceTo(begun, due);

describe("the crew's call", () => {
	test("says the approved words and names nobody", () => {
		expect(DISTRESS_LINES).toEqual({
			name: "Unknown freighter",
			mayday:
				"Mayday. We're a freighter, and someone's shooting at us. Can anyone help?",
			follow: "Follow our beacon. Please hurry.",
			again: "We're still here. Please hurry.",
			safe: "They're gone. Thank you. We can make port from here.",
		});
		expect(party).toMatchObject({ name: "Unknown freighter", does: null });
	});

	test("is due once in the attack, also after a save", () => {
		expect(callDue(armed, record)).toBeNull();
		expect(callDue(begun, record)).toBe(rowOf(begun));
		expect(callDue(begun, { ...record, index: record.index + 1 })).toBeNull();
		const after = called(begun, rowOf(begun));
		expect(callDue(after, record)).toBeNull();
		expect(callDue(reload(after), record)).toBeNull();
		expect(rowOf(step(after, onset + 100, near)).attack!.called).toBe(true);
		expect(callDue(lost, record)).toBeNull();
		expect(callDue(freed, record)).toBeNull();
	});

	test.each<[string, unknown]>([
		["false", false],
		["null", null],
		["a number", 1],
		["a text", "true"],
		["a list", [true]],
	])("is refused in a save that marks it with %s", (_, mark) => {
		for (const world of [begun, taken, freed, lost]) {
			const saved = structuredClone(called(world, rowOf(world)));
			expect(reload(saved)).toEqual(saved);
			(rowOf(saved).attack as Record<string, unknown>).called = mark;
			expect(() => reload(saved)).toThrow();
		}
	});

	test("is refused in a save before the attack", () => {
		expect(() => reload(called(armed, rowOf(armed)))).toThrow();
	});
});

test("the beacon of a freighter under attack has a crew to hail", () => {
	const id = lostFreighterId(record.index);
	const crew = (world: WorldState, contact: string = id) =>
		beaconCrew(world, record, contact, () => false);
	expect(crew(begun)).toEqual(caller.speaker);
	expect(crew(begun, "2:station-trade")).toBeNull();
	for (const world of [armed, lost, freed]) expect(crew(world)).toBeNull();
	const none = begun.galaxies.map((env) => ({ ...env, missingShipments: [] }));
	expect(crew({ ...begun, galaxies: none })).toBeNull();
});

test("a crew the pilot has spoken with says it is still there", () => {
	const id = lostFreighterId(record.index);
	const { again } = DISTRESS_LINES;
	expect(beaconCrew(begun, record, id, (met) => met === party.id)).toEqual({
		...caller.speaker,
		opening: [again],
	});
});

test("the crew is asked what any freighter is, and remembers it", () => {
	const world: World = {
		nowS: 0,
		readS: 0,
		inFlight: true,
		warning: { sounded: false, missile: false },
		who: () => ({ distanceKm: 1, onScanner: true, firedOn: false }),
	};
	const facts = { own: {}, record: {}, reports: [], found: new Set<never>() };
	const row: TopicRow = {
		id: "cargo",
		speaker: "freighter",
		rank: 1,
		say: "What do you carry?",
		answer: ["Machinery."],
	};
	const heardOut = (comms: Comms) => nextLine(nextLine(nextLine(comms)));
	const topics = (comms: Comms) =>
		replies(comms, facts).map(({ topic }) => topic);
	const talking = (comms: Comms) =>
		heardOut(answer(ring(comms, caller, world).comms, party.id).comms);
	const first = talking(createComms(topicBook([row]), 0));
	expect(topics(first)).toEqual(["cargo", null]);
	const asked = heardOut(choose(first, "cargo", facts).comms);
	expect(topics(talking(hangUp(asked).comms))).toEqual([null]);
});

describe("where the caller is", () => {
	const seen = { km: 7, inSight: true, struck: false };
	const at = (world: WorldState, id = party.id) =>
		distressPresence(world.galaxies[0], id, seen);

	test("follows the ship's fate", () => {
		const here = { distanceKm: 7, onScanner: true, firedOn: false };
		expect(at(begun)).toEqual(here);
		expect(at(freed)).toEqual(here);
		expect(at(lost)).toBe("destroyed");
		expect(at(armed)).toBe("gone");
		expect(at(begun, `${party.id}9`)).toBe("destroyed");
	});

	test("is known by its own kind of id", () => {
		expect(isDistressCall(party.id)).toBe(true);
		expect(isDistressCall("2:freighter-00#0/3")).toBe(false);
	});
});

test("the beacon sounds again only while it is the target", () => {
	const last = 500;
	expect(beaconDue(last, last + BEACON_REPEAT_S, true)).toBe(true);
	expect(beaconDue(last, last + BEACON_REPEAT_S - 0.1, true)).toBe(false);
	expect(beaconDue(last, last + BEACON_REPEAT_S, false)).toBe(false);
	expect(BEACON_REPEAT_S).toBe(10);
});

describe("on the radio", () => {
	let now: number;
	let fitted: boolean;
	let tones: string[];
	let selected: string | null;
	let gone: boolean;
	let radio: CommsControl;
	const other = {
		...caller.speaker,
		party: { ...party, id: "other", name: "OTHER" },
	};
	const host: CommsHost = {
		gameTime: () => now,
		inFlight: () => true,
		fitted: () => fitted,
		onScreen: () => true,
		missileIncoming: () => false,
		who: () =>
			gone
				? "destroyed"
				: { distanceKm: 1e9, onScanner: false, firedOn: false },
		targetId: () => selected,
		target: () => null,
		reach: () => null,
		facts: () => ({ own: {}, record: {}, reports: [], found: new Set() }),
		requestDocking: () => "",
		offerAid: () => "",
		answerDemand: () => "",
		hearReport: () => {},
		shipSays: () => {},
		tone: (sound) => tones.push(sound ?? "message"),
	};
	const run = (seconds: number) => {
		for (let t = 0; t < seconds; t += 0.5) {
			now += 0.5;
			radio.step(0.5);
		}
	};
	beforeEach(() => {
		now = 100;
		fitted = true;
		tones = [];
		selected = null;
		gone = false;
		radio = new CommsControl(host);
		radio.step(0);
	});
	const line = () => radio.screen()?.line?.text;

	test("rings across the system with its own sound, and answers in two lines", () => {
		expect(radio.distress(caller, DISTRESS_LINES.mayday)).toBe(true);
		expect(tones).toEqual(["distress"]);
		expect(radio.screen()).toMatchObject({
			state: "call",
			name: "Unknown freighter",
			distance: "beyond scanner range",
		});
		radio.choose("answer");
		expect(line()).toBe(DISTRESS_LINES.mayday);
		run(lineReadS(DISTRESS_LINES.mayday) + 0.5);
		expect(line()).toBe(DISTRESS_LINES.follow);
		run(lineReadS(DISTRESS_LINES.follow) + 0.5);
		expect(radio.screen()!.rows.map((r) => r.say)).toEqual(["End the call"]);
	});

	test("is missed when nobody answers, and stops when the ship is lost", () => {
		radio.distress(caller, DISTRESS_LINES.mayday);
		run(CALL_WAIT_S + 0.5);
		expect(radio.missedCalls.map((m) => m.party.id)).toEqual([party.id]);
		radio.distress(caller, DISTRESS_LINES.mayday);
		radio.choose("answer");
		gone = true;
		run(0.5);
		expect(line()).toBe("The signal stopped.");
	});

	test("in another ship is read on the glass, whatever is selected next", () => {
		fitted = false;
		expect(radio.distress(caller, DISTRESS_LINES.mayday)).toBe(true);
		const text = `Unknown freighter: ${DISTRESS_LINES.mayday}`;
		expect(radio.shipNote).toBe(text);
		expect(tones).toEqual(["distress"]);
		expect(radio.screen()).toBeNull();
		selected = "beacon";
		run(1);
		expect(radio.shipNote).toBe(text);
		run(lineReadS(text));
		expect(radio.shipNote).toBeNull();
	});

	test("cannot ring in a full queue, and is not used up", () => {
		for (const id of ["a", "b", "c"])
			radio.ring({
				speaker: { ...other, party: { ...other.party, id } },
				reachKm: Number.POSITIVE_INFINITY,
			});
		expect(radio.distress(caller, DISTRESS_LINES.mayday)).toBe(false);
		expect(tones).toEqual(["message", "message", "message"]);
	});

	describe("the last word", () => {
		const { safe } = DISTRESS_LINES;

		test("comes in the open conversation", () => {
			radio.distress(caller, DISTRESS_LINES.mayday);
			radio.choose("answer");
			run(30);
			radio.transmit(party, safe);
			expect(line()).toBe(safe);
			expect(radio.screen()!.state).toBe("talk");
		});

		test("replaces a call that still waits", () => {
			radio.distress(caller, DISTRESS_LINES.mayday);
			radio.transmit(party, safe);
			expect(radio.radio.calls).toEqual([]);
			expect(radio.screen()).toMatchObject({
				state: "ended",
				line: { text: safe },
			});
			run(lineReadS(safe) + 0.5);
			expect(radio.screen()).toBeNull();
			expect(radio.missedCalls).toEqual([]);
		});

		test("leaves the other calls waiting", () => {
			radio.distress(caller, DISTRESS_LINES.mayday);
			radio.ring({ speaker: other, reachKm: Number.POSITIVE_INFINITY });
			radio.transmit(party, safe);
			expect(tones).toEqual(["distress", "message", "message"]);
			expect(radio.screen()).toMatchObject({
				state: "station",
				line: { by: "speaker", text: safe },
			});
			expect(radio.radio.calls.map((c) => c.speaker)).toEqual([other]);
		});

		test("passes over a conversation with somebody else", () => {
			radio.ring({ speaker: other, reachKm: Number.POSITIVE_INFINITY });
			radio.choose("answer");
			radio.transmit(party, safe);
			expect(radio.screen()).toMatchObject({
				state: "station",
				line: { text: safe },
			});
			run(lineReadS(safe) + 0.5);
			expect(radio.screen()).toMatchObject({ state: "talk", name: "OTHER" });
		});

		test("is read on the glass of another ship", () => {
			fitted = false;
			radio.transmit(party, safe);
			expect(radio.shipNote).toBe(`Unknown freighter: ${safe}`);
			expect(radio.screen()).toBeNull();
		});
	});
});
