import { describe, expect, test } from "bun:test";
import type { TalkPart } from "../src/comms-control";
import { CommsPage, type NearPerson, peopleGroups } from "../src/comms-page";
import {
	HAIL_RANGE_KM,
	type MissedCall,
	type Party,
	shipPartyId,
	type WaitingCall,
} from "../src/conversation";
import type { CarrierKey } from "../src/carrier-key";
import { metPeople } from "../src/people-met";
import { voiced } from "../src/pilot-lines";

const ship = (name: string): Party => ({
	id: name.toLowerCase(),
	type: "ship",
	name,
	does: "freighter",
});
const station = (name: string): Party => ({
	...ship(name),
	type: "station",
	does: "approach control",
});
const near = (party: Party, distanceKm: number): NearPerson => ({
	party,
	distanceKm,
});
const call = (party: Party, waitS = 30): WaitingCall => ({
	speaker: voiced("freighter", party).speaker,
	reachKm: HAIL_RANGE_KM,
	waitS,
});
const missed = (party: Party, atS: number): MissedCall => ({ party, atS });
const met = (party: Party, atS: number) => ({ party, atS, parts: [] });

const nobody = { calls: [], near: [], missed: [], met: [], talking: null };
const ARAN = ship("ARAN");
const LEESTI = ship("LEESTI");
const ZAON = ship("ZAON");
const QUERIOR = station("QUERIOR");
const DISO = station("DISO");

const shape = (given: Partial<Parameters<typeof peopleGroups>[0]>) =>
	peopleGroups({ ...nobody, ...given }).map(
		({ title, rows }) => `${title}: ${rows.map((r) => r.party.name).join(" ")}`,
	);

describe("the people of the Comms page", () => {
	test("four groups stand in the approved order, and an empty one is left out", () => {
		expect(
			shape({
				met: [met(ship("OLD"), 5)],
				missed: [missed(ZAON, 9)],
				near: [near(LEESTI, 40)],
				calls: [call(ARAN)],
			}),
		).toEqual([
			"Calling you: ARAN",
			"In range: LEESTI",
			"Missed: ZAON",
			"You have met: OLD",
		]);
		expect(shape({})).toEqual([]);
	});

	test("a person has one row, in the first group that fits", () => {
		expect(
			shape({
				calls: [call(ARAN)],
				near: [near(ARAN, 5), near(ZAON, 9)],
				missed: [missed(ARAN, 1), missed(ZAON, 2)],
				met: [met(ZAON, 1), met(ARAN, 1)],
			}),
		).toEqual(["Calling you: ARAN", "In range: ZAON"]);
	});

	test("a ship on its next voyage is still the same person", () => {
		const on = (instance: number, voyage: number): Party => ({
			...ARAN,
			id: shipPartyId(
				"58:station-trade/traffic-00" as CarrierKey,
				instance,
				voyage,
			),
		});
		const [range, ...rest] = peopleGroups({
			...nobody,
			near: [near(on(0, 4), 5)],
			missed: [missed(on(0, 3), 1), missed(on(0, 2), 2)],
		});
		expect(range.rows.map((r) => [r.party.id, r.missed])).toEqual([
			[on(0, 4).id, true],
		]);
		expect(rest).toEqual([]);
		expect(
			shape({ near: [near(on(1, 4), 5)], missed: [missed(on(0, 3), 1)] }),
		).toEqual(["In range: ARAN", "Missed: ARAN"]);
	});

	test("in range puts stations first and then the nearest ship", () => {
		expect(
			shape({
				near: [
					near(ARAN, 900),
					near(DISO, 80_000),
					near(LEESTI, 6),
					near(QUERIOR, 4_000),
				],
			}),
		).toEqual(["In range: QUERIOR DISO LEESTI ARAN"]);
	});

	test("nobody beyond radio range is listed, except the one being spoken to", () => {
		const far = [near(QUERIOR, HAIL_RANGE_KM + 1), near(ARAN, HAIL_RANGE_KM)];
		expect(shape({ near: far })).toEqual(["In range: ARAN"]);
		expect(shape({ near: far, talking: QUERIOR })).toEqual([
			"In range: QUERIOR ARAN",
		]);
	});

	test("a missed caller who is still in range says so in their row", () => {
		const [group] = peopleGroups({
			...nobody,
			near: [near(ARAN, 5), near(ZAON, 9)],
			missed: [missed(ZAON, 2)],
		});
		expect(group.rows.map((r) => r.missed)).toEqual([false, true]);
	});

	test("a caller the scanner cannot see has no distance", () => {
		const [group] = peopleGroups({
			...nobody,
			calls: [call(ARAN, 12), call(ZAON, 40)],
			near: [near(ZAON, 9)],
		});
		expect(group.rows.map((r) => [r.distance, r.waitS])).toEqual([
			["beyond scanner range", 12],
			[9, 40],
		]);
	});

	test("the latest missed call and the latest meeting come first", () => {
		expect(
			shape({
				missed: [missed(ARAN, 1), missed(ZAON, 2)],
				met: [met(LEESTI, 3), met(DISO, 4)],
			}),
		).toEqual(["Missed: ZAON ARAN", "You have met: DISO LEESTI"]);
	});
});

const pageWith = (over: {
	near?: NearPerson[];
	calls?: WaitingCall[];
	missedCalls?: MissedCall[];
	power?: "none" | "closed" | "open";
	target?: string | null;
	events?: { at: number; text: string }[];
}) => {
	const radio = {
		calls: over.calls ?? [],
		missed: [] as MissedCall[],
		talk: null as { speaker: { party: Party } } | null,
	};
	const picked: string[] = [];
	const page = new CommsPage(
		{
			radio,
			missedCalls: over.missedCalls ?? [],
			power: over.power ?? "open",
			onHold: null,
			saidWith: (): readonly TalkPart[] => [],
			pageRows: () => [{ id: "hail", say: "Hail" }],
			pickOnPage: (who, id) => picked.push(`${who} ${id}`),
		},
		{
			near: () => over.near ?? [],
			met: () => [],
			target: () => over.target ?? null,
			events: () => over.events ?? [],
		},
	);
	return { page, radio, picked };
};

describe("the page", () => {
	test("a caller the scanner cannot see keeps a row once answered", () => {
		const { page, radio } = pageWith({ near: [near(LEESTI, 5)] });
		radio.talk = { speaker: { party: ZAON } };
		const { person, groups } = page.read();
		expect(person?.party).toBe(ZAON);
		expect(person?.distance).toBe("beyond scanner range");
		expect(groups.map((g) => g.rows.map((r) => r.party.name))).toEqual([
			["LEESTI", "ZAON"],
		]);
	});

	test("choosing a person shows them, and their reply goes to them", () => {
		const { page, picked } = pageWith({ near: [near(ARAN, 5), near(ZAON, 9)] });
		expect(page.read().person?.party.name).toBe("ARAN");
		page.press("person", "zaon");
		expect(page.read().person?.party.name).toBe("ZAON");
		page.press("reply", "hail");
		expect(picked).toEqual(["zaon hail"]);
	});

	test("it opens on a caller, then on the selected target", () => {
		const people = [near(ARAN, 5), near(ZAON, 9)];
		expect(
			pageWith({ near: people, target: "zaon" }).page.read().person?.party.name,
		).toBe("ZAON");
		expect(
			pageWith({
				near: people,
				target: "zaon",
				calls: [call(LEESTI)],
			}).page.read().person?.party.name,
		).toBe("LEESTI");
	});

	test("a conversation that opens is shown, and stays shown when it ends", () => {
		const { page, radio } = pageWith({ near: [near(ARAN, 5), near(ZAON, 9)] });
		page.press("person", "aran");
		radio.talk = { speaker: { party: ZAON } };
		expect(page.read().person?.party.name).toBe("ZAON");
		radio.talk = null;
		expect(page.read().person?.party.name).toBe("ZAON");
	});

	test("a cabin with no radio says so and offers nothing to press", () => {
		const { page } = pageWith({ near: [near(ARAN, 5)], power: "none" });
		expect(page.read().person).toMatchObject({
			note: "This cabin has no screen for calls.",
			replies: [],
		});
	});

	test("events are newest first, with a missed call among them and none cut", () => {
		const { page } = pageWith({
			events: Array.from({ length: 9 }, (_, i) => ({
				at: i * 60,
				text: `event ${i}`,
			})),
			missedCalls: [missed(ARAN, 90)],
		});
		expect(page.read().events).toEqual([]);
		page.press("view", "Events");
		const { events } = page.read();
		expect(events.length).toBe(10);
		expect(events[0].text).toBe("event 8");
		expect(events.at(-1)?.text).toBe("event 0");
		expect(events.at(-3)).toEqual({ at: 90, text: "Missed call from ARAN" });
	});
});

test("a rescued survivor is met by the ship they came from, with what is remembered", () => {
	const row = {
		binding: { galaxy: 0, key: "2:station-trade/tr-1", instance: 0, voyage: 4 },
		memory: {
			incidentId: "x",
			facts: [
				{
					id: "passage-request",
					source: "DISO",
					atS: 100,
					knower: "Freighter survivor",
					subject: "asked for passage home to QUERIOR",
				},
				{
					id: "cause",
					source: "wreck",
					atS: 90,
					knower: "you",
					subject: "the reactor failed",
				},
			],
			copies: [],
			contacts: [
				{ name: "Freighter survivor", fact: "passage-request", atS: 100 },
			],
			promises: [
				{
					id: "passage",
					kind: "passage",
					subject: "Freighter survivor",
					beneficiary: "Freighter survivor",
					destination: "QUERIOR",
					atS: 100,
					status: "settled",
				},
			],
			receipts: [],
		},
	};
	const people = metPeople(
		[row, { binding: row.binding }] as never,
		() => "RAANAR",
	);
	expect(people).toHaveLength(1);
	expect(people[0].party.name).toBe("Survivor of the RAANAR");
	expect(people[0].parts.flatMap((p) => p.lines.map((l) => l.text))).toEqual([
		"Asked for passage home to QUERIOR.",
		"Passage to QUERIOR: settled.",
	]);
});
