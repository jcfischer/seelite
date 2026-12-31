import { describe, expect, test } from "bun:test";
import { type SpeakerFacts, topicBook } from "../src/conversation";
import { VICINITY_KM } from "../src/docking";
import {
	AID_ANSWERS,
	callingLine,
	DEMAND_REPLIES,
	HULL_TRADES,
	missedCallLine,
	OFFER_AID,
	PILOT_VOICES,
	REQUEST_DOCKING,
	STATION_DOES,
	TOO_FAR_TO_DOCK,
	tradeOf,
	type VoiceId,
	voiced,
} from "../src/pilot-lines";
import { demandFacts } from "../src/raider-demand";
import { TRAFFIC_HULL_POOLS } from "../src/station-traffic";

const ship = { id: "x", type: "ship" as const, name: "RAANAR" };

describe("the authored lines", () => {
	test("each fits the glass once the names are in it", () => {
		for (const id of Object.keys(PILOT_VOICES) as VoiceId[]) {
			const { speaker, refusals } = voiced(id, { ...ship, does: "prospector" });
			for (const line of [
				...speaker.opening,
				speaker.goodbye,
				...Object.values(refusals),
			]) {
				expect(line.length).toBeLessThanOrEqual(90);
				expect(line).not.toMatch(/[{}]/);
			}
		}
	});

	test("the openings and goodbyes read as the spec's samples", () => {
		const heard = (hull: "freighter" | "patrol" | "miner" | "prospector") => {
			const { voice, does } = tradeOf(hull);
			const { speaker } = voiced(voice, { ...ship, does });
			return [...speaker.opening, speaker.goodbye];
		};
		expect(heard("freighter")).toEqual([
			"RAANAR, freighter. I'm on a schedule, so be quick.",
			"Right. RAANAR out.",
		]);
		expect(heard("patrol")).toEqual([
			"RAANAR, patrol. Go ahead.",
			"Patrol out.",
		]);
		expect(heard("miner")).toEqual([
			"Hello there. RAANAR, mining ship. It's nice to hear a voice.",
			"Good talking to you. Fly safe.",
		]);
		expect(heard("prospector")).toEqual([
			"RAANAR, prospector. What do you need?",
			"All right. RAANAR out.",
		]);
		const { speaker } = voiced("station", { ...ship, does: STATION_DOES });
		expect([...speaker.opening, speaker.goodbye]).toEqual([
			"RAANAR approach control. Go ahead.",
			"RAANAR out.",
		]);
	});

	test("every ship's voice has words for each refusal, and a person ashore only for being shot at", () => {
		const silent = Object.entries(PILOT_VOICES).flatMap(([id, voice]) =>
			(["attacked", "fight", "transit"] as const)
				.filter((refusal) => voice[refusal] === "")
				.map((refusal) => `${id}: ${refusal}`),
		);
		expect(silent).toEqual([
			"survivor: fight",
			"survivor: transit",
			"buyer: attacked",
			"buyer: fight",
			"buyer: transit",
			"station: attacked",
			"station: fight",
			"station: transit",
		]);
	});

	test("the hulls with no lines of their own borrow another trade's", () => {
		expect(
			(["courier", "tug", "interceptor", "explorer", "carrier"] as const).map(
				tradeOf,
			),
		).toEqual([
			{ voice: "freighter", does: "courier" },
			{ voice: "freighter", does: "tug" },
			{ voice: "patrol", does: "interceptor" },
			{ voice: "prospector", does: "explorer" },
			{ voice: "freighter", does: "carrier" },
		]);
		expect(STATION_DOES).toBe("approach control");
	});

	test("a party with no trade leaves none in the line", () => {
		expect(
			voiced("freighter", { ...ship, does: null }).speaker.opening[0],
		).toBe("RAANAR, . I'm on a schedule, so be quick.");
	});

	test("a refusal is the speaker's own, for each reason", () => {
		expect(voiced("miner", { ...ship, does: null }).refusals).toEqual({
			attacked: PILOT_VOICES.miner.attacked,
			fight: PILOT_VOICES.miner.fight,
			transit: PILOT_VOICES.miner.transit,
		});
		expect(voiced("tender", { ...ship, does: null }).speaker.kind).toBe(
			"raider",
		);
	});

	test("every hull that flies a route has a trade", () => {
		for (const hull of new Set(Object.values(TRAFFIC_HULL_POOLS).flat()))
			expect(`${hull}: ${hull in HULL_TRADES}`).toBe(`${hull}: true`);
	});
});

test("Request docking is a sound row, first at a station", () => {
	expect(topicBook([REQUEST_DOCKING]).rows).toEqual([REQUEST_DOCKING]);
	expect(REQUEST_DOCKING).toEqual({
		id: "request-docking",
		rank: 1,
		answer: [],
		speaker: "station",
		say: "Request docking",
		effect: { kind: "request-docking" },
	});
	expect(TOO_FAR_TO_DOCK).toContain(VICINITY_KM.toLocaleString("en-US"));
});

test("a waiting call is one line with the caller's name", () => {
	expect(callingLine({ name: "ARAN" })).toBe("ARAN is calling");
	expect(missedCallLine("ARAN")).toBe("Missed call from ARAN");
});

test("a demand has one row for each reply, offered only while it is made", () => {
	expect(
		DEMAND_REPLIES.map(({ id, rank, speaker, answer, effect }) => [
			id,
			rank,
			speaker,
			answer,
			effect?.kind,
		]),
	).toEqual([
		["demand-refuse", 1, "raider", [], "refuse-demand"],
		["demand-give", 2, "raider", [], "give-cargo"],
		["demand-bluff", 3, "raider", [], "bluff"],
	]);
	const quiet = { own: {}, record: {}, reports: [], found: new Set<string>() };
	const offered = (facts: SpeakerFacts) =>
		DEMAND_REPLIES.map(({ when }) => when!(facts));
	expect(offered(quiet)).toEqual([false, false, false]);
	expect(offered(demandFacts(null))).toEqual([true, true, true]);
});

test("the offer of help is one row, for a disabled ship, and its answers are these", () => {
	expect(OFFER_AID).toMatchObject({
		id: "offer-aid",
		speaker: "freighter",
		rank: 1,
		say: "Offer help with the repair",
		answer: [],
		effect: { kind: "offer-aid" },
	});
	const told = (own: SpeakerFacts["own"]) =>
		OFFER_AID.when?.({ own, record: {}, reports: [], found: new Set() });
	expect(told({})).toBe(false);
	expect(told({ disabled: { text: "RIDIA", fact: "x" } })).toBe(true);
	expect(AID_ANSWERS).toEqual({
		accepted: "Thank you. With your help we'll be under way in 20 minutes.",
		"under-way": "We have what we need. Thank you.",
		"out-of-reach": "You're too far out. Come alongside and match our speed.",
		nobody: "We don't need help. Thank you.",
	});
});
