import { describe, expect, test } from "bun:test";
import { applyHoldEvent, handOverEnvelope } from "../src/holdings";
import { agoWords, incidentPastLine } from "../src/incident-history";
import {
	deliveryDueS,
	INCIDENT_WRECK_S,
	retainedIncidents,
} from "../src/incident-time";
import {
	quoteShipmentClaim,
	type ShipmentPort,
	type ShipmentStep,
	shipmentHandoffs,
} from "../src/missing-shipment-handoff";
import {
	type MissingShipmentRow,
	parseMissingShipment,
	type RecoveryState,
} from "../src/missing-shipment-state";
import { memoryIncidentId } from "../src/missing-shipment-rows";
import { emptyRequests } from "../src/requests";
import {
	newCommanderRecord,
	parseSave,
	type SaveEnvelope,
	serializeSave,
} from "../src/save-envelope";
import {
	advanceTo,
	identifyMissingShipment,
	type WorldState,
} from "../src/world-state";
import { laterCase } from "./helpers/later-case";
import { incident, incidentIdOf } from "./helpers/shipment-incident";

/** https://github.com/jcfischer/seelite/issues/1664 */
const { record, binding, reserved, stationName } = incident(47, 2);
const LATE = binding.completedAtS + 60;
const pilot = { freeT: 5, jumpRangeLy: 7 };
const port = (stationId: string): ShipmentPort => ({
	galaxy: 0,
	system: record.index,
	stationId,
	hostile: false,
});
const refinery = port(binding.to);
const home = port(binding.from);

const save = (world: WorldState): SaveEnvelope => ({
	world,
	commander: newCommanderRecord("courier", { systemIndex: record.index }),
});
const reload = (e: SaveEnvelope) =>
	parseSave(JSON.parse(JSON.stringify(serializeSave(e))));
const rowOf = (e: SaveEnvelope) => e.world.galaxies[0].missingShipments[0];
const aboard = (items: (keyof MissingShipmentRow["items"])[]) => {
	const world = structuredClone(
		identifyMissingShipment(
			advanceTo(reserved, LATE),
			0,
			incidentIdOf(reserved),
			LATE,
			"visual identification",
		),
	);
	for (const item of items)
		world.galaxies[0].missingShipments[0].items[item].state = "held";
	return save(quoteShipmentClaim(world, 0, refinery, LATE, () => 20));
};
const act = (e: SaveEnvelope, item: ShipmentStep, at = refinery) =>
	reload(
		handOverEnvelope(e, {
			galaxy: 0,
			incidentId: incidentIdOf(e.world),
			item,
			port: at,
		}),
	);
const later = (e: SaveEnvelope, at: number) =>
	reload({ ...e, world: advanceTo(e.world, at) });
const jump = (e: SaveEnvelope) =>
	reload({
		...e,
		world: applyHoldEvent(
			{
				commander: e.commander.state,
				requests: emptyRequests(),
				ladders: e.commander.ladders,
				ladderPending: { combat: 0, systems: [] },
			},
			e.world,
			{
				kind: "arrival",
				galaxyIndex: 0,
				systemIndex: record.index + 1,
				fromSystemIndex: record.index,
				fuelLy: 1,
			},
		).world,
	});
const report = (e: SaveEnvelope, at: ShipmentPort | null = refinery) =>
	shipmentHandoffs(e.world, at, e.world.gameTime, pilot);
const items = (e: SaveEnvelope, at?: ShipmentPort | null) =>
	report(e, at)[0].actions.map((a) => a.item);

const all = aboard(["pod", "cargo", "recorder"]);
const name = rowOf(all).items.pod.name;
const recovered = act(act(all, "cargo"), "recorder");
const asked = act(recovered, "pod");
const HOME = stationName(binding.from);
const offer = `${name} asks for passage home to ${HOME}, taking 1 t of hold. No fare.`;
const pastAfter = (age: string) => [
	{
		incidentId: incidentIdOf(reserved),
		closedAtS: LATE,
		lines: [
			`Closed ${age}: the freighter was lost. You brought the survivor to safety, returned 1 t of ${binding.good} and handed in the flight recorder.`,
		],
		actions: [],
	},
];
const past = pastAfter("1 minute ago");

describe("a rescue with everything handed over", () => {
	test("keeps its full block until the last item is handed over", () => {
		expect(report(recovered)[0].closedAtS).toBeUndefined();
		expect(report(recovered)[0].lines).toHaveLength(3);
		expect(items(recovered)).toEqual(["pod"]);
	});

	test("shows only the passage request, with its answers at that dock", () => {
		expect(report(asked)).toEqual([
			{
				incidentId: incidentIdOf(reserved),
				title: "Passage home.",
				lines: [offer],
				actions: [
					expect.objectContaining({ item: "passage-accept" }),
					expect.objectContaining({ item: "passage-decline" }),
				],
			},
		]);
		for (const away of [null, home, { ...refinery, hostile: true }])
			expect(report(asked, away)[0]).toMatchObject({
				lines: [`${name} arrived safely at ${stationName(binding.to)}.`, offer],
				actions: [],
			});
	});

	test("becomes one past line when the request is declined", () => {
		const declined = act(asked, "passage-decline");
		expect(report(declined)).toEqual(past);
	});

	test("the line ages while nothing else in the world changes", () => {
		const { world } = act(asked, "passage-decline");
		const seenAt = (at: number) => shipmentHandoffs(world, null, at, pilot);
		expect(seenAt(LATE + 119)).toEqual(past);
		expect(seenAt(LATE + 120)).toEqual(pastAfter("2 minutes ago"));
		expect(seenAt(LATE + 3 * 86_400)).toEqual(pastAfter("3 days ago"));
	});

	test("the age is not saved: a later reload shows a later one", () => {
		const declined = act(asked, "passage-decline");
		const old = later(declined, LATE + 30 * 86_400);
		expect(rowOf(old)).toEqual(rowOf(declined));
		expect(report(old)).toEqual(pastAfter("30 days ago"));
	});

	test("becomes that line when the pilot leaves without an answer", () => {
		expect(report(later(asked, LATE + 86_400))[0].closedAtS).toBeUndefined();
		const left = jump(asked);
		expect(rowOf(left).rescue).toEqual({
			galaxy: 0,
			system: record.index,
			stationId: binding.to,
			unanswered: true,
		});
		expect(report(left)).toEqual(past);
		expect(items(left)).toEqual([]);
		expect(act(left, "passage-accept").world).toEqual(left.world);
		expect(jump(left).world.galaxies[0].missingShipments).toEqual(
			left.world.galaxies[0].missingShipments,
		);
	});

	test("keeps an accepted passage through a jump, until it ends", () => {
		const carried = jump(act(asked, "passage-accept"));
		expect(rowOf(carried).rescue?.unanswered).toBeUndefined();
		expect(report(carried, null)[0]).toMatchObject({
			title: "Passage home.",
			lines: [
				`${name} is aboard, taking 1 t. Dock at ${HOME} to take them home.`,
			],
		});
		expect(report(act(carried, "passage-arrive", home), home)).toEqual(past);
	});

	test("has no request to wait for when the survivor landed at home", () => {
		expect(report(act(recovered, "pod", home), home)).toEqual(past);
	});
});

test("leaving ends the request while other items are still aboard", () => {
	const left = jump(act(all, "pod"));
	expect(rowOf(left).rescue?.unanswered).toBe(true);
	expect(report(left)[0].lines.join()).not.toContain("asks for passage");
	expect(items(left)).toEqual([
		"cargo",
		"recorder",
		"cargo-release",
		"recording-copy",
	]);
	expect(report(act(act(left, "cargo"), "recorder"))).toEqual(past);
});

test("a jump without an open request leaves every incident as it was", () => {
	expect(rowOf(jump(all))).toEqual(rowOf(all));
	const declined = act(asked, "passage-decline");
	expect(rowOf(jump(declined))).toEqual(rowOf(declined));
});

test("an ended request no longer keeps the incident in the save", () => {
	const settled = (e: SaveEnvelope) => ({
		...rowOf(e),
		marketAppliedAtS: LATE,
	});
	const newer = { ...settled(jump(asked)), resolvedAtS: LATE + 1 };
	expect(retainedIncidents([settled(asked), newer], 1e6)).toHaveLength(2);
	expect(retainedIncidents([settled(jump(asked)), newer], 1e6)).toEqual([
		newer,
	]);
});

describe("an incident whose items were never all recovered", () => {
	const gone = binding.lossAtS + INCIDENT_WRECK_S;
	const closed = "Closed 1 minute ago: the freighter was lost.";

	test("closes when salvagers clear the wreck", () => {
		const pod = act(aboard(["pod"]), "pod", home);
		expect(report(later(pod, gone - 1))[0].closedAtS).toBeUndefined();
		expect(report(later(pod, gone))).toEqual([
			expect.objectContaining({
				closedAtS: gone,
				lines: [
					`${closed} You brought the survivor to safety. Salvagers took the rest.`,
				],
			}),
		]);
	});

	test("stays open while the pilot still holds something from it", () => {
		const held = later(aboard(["recorder"]), gone);
		expect(report(held)[0].closedAtS).toBeUndefined();
		expect(items(held)).toEqual(["recorder", "recording-copy"]);
		const done = act(held, "recorder");
		expect(report(done)[0].lines).toEqual([
			`${closed} You handed in the flight recorder. Salvagers took the rest.`,
		]);
		expect(later(done, gone + 1).world.galaxies).toEqual(done.world.galaxies);
	});

	test("keeps its own line when nothing was recovered", () => {
		expect(report(later(aboard([]), gone))[0]).toMatchObject({
			closedAtS: gone,
			lines: [
				"Closed 1 minute ago: salvagers cleared the wreck. Lost to incoming fire; attacker unidentified.",
			],
		});
	});
});

test.each([
	[-5, "1 minute ago"],
	[0, "1 minute ago"],
	[119, "1 minute ago"],
	[120, "2 minutes ago"],
	[3_599, "59 minutes ago"],
	[3_600, "1 hour ago"],
	[7_199, "1 hour ago"],
	[7_200, "2 hours ago"],
	[86_399, "23 hours ago"],
	[86_400, "1 day ago"],
	[172_799, "1 day ago"],
	[172_800, "2 days ago"],
])("an age of %p s reads %p", (ageS, words) => {
	expect(agoWords(ageS)).toBe(words);
});

describe("the past line's words for the tonne", () => {
	const handed = (
		title: MissingShipmentRow["items"]["cargo"]["title"],
		pod: RecoveryState = "handed-over",
	) => {
		const row = rowOf(asked);
		return incidentPastLine(
			{
				...row,
				items: {
					...row.items,
					pod: { ...row.items.pod, state: pod },
					cargo: { ...row.items.cargo, title },
				},
			},
			"ENERGE",
			LATE,
		);
	};
	const tonne = `1 t of ${binding.good}`;

	test.each([
		["released", `took ${tonne} as the captain's payment`],
		["salvage", `kept ${tonne} as salvage`],
		["stolen", `sold ${tonne} to a fence`],
	] as const)("%s", (title, words) => {
		expect(handed(title)).toBe(
			`Closed 1 minute ago: the freighter was lost. You brought the survivor to safety, ${words} and handed in the flight recorder.`,
		);
	});

	test("a rescue from before the timeline reads the same", () => {
		const { timeline: _none, ...old } = rowOf(asked);
		expect(incidentPastLine(old, "ENERGE", LATE)).toBe(past[0].lines[0]);
	});

	test("two outcomes are joined without a comma", () => {
		expect(handed(undefined, "wreck")).toContain(
			`You returned ${tonne} and handed in the flight recorder.`,
		);
	});
});

describe("a disabled freighter", () => {
	const it = laterCase(18);
	const at = (world: WorldState) =>
		shipmentHandoffs(world, null, world.gameTime, pilot);

	test("is open while help is under way and past once it arrives", () => {
		const helped = it.aided();
		const due = deliveryDueS(it.rowOf(helped))!;
		expect(at(advanceTo(helped, due - 1))[0].closedAtS).toBeUndefined();
		const arrived = at(reload(save(advanceTo(helped, due))).world);
		expect(arrived).toEqual([
			{
				incidentId: memoryIncidentId(it.rowOf(helped)),
				closedAtS: due,
				lines: [expect.stringMatching(/^Arrived 1 minute ago: /)],
				actions: [],
			},
		]);
	});

	test("is past once it is towed, and nothing if nobody heard of it", () => {
		const end = it.binding.lossAtS + INCIDENT_WRECK_S;
		expect(at(advanceTo(it.found, end))[0]).toMatchObject({
			closedAtS: end,
			lines: [expect.stringMatching(/^Closed 1 minute ago: .*towed home/)],
		});
		expect(at(advanceTo(it.lost, end))).toEqual([]);
	});
});

describe("the saved mark of an unanswered request", () => {
	const read = (e: SaveEnvelope, unanswered: unknown) => {
		const raw = JSON.parse(JSON.stringify(rowOf(e)));
		raw.rescue.unanswered = unanswered;
		return () => parseMissingShipment(raw, 47, 0, e.world.gameTime);
	};

	test("reads back, and an absent one is an open request", () => {
		expect(read(asked, true)().rescue?.unanswered).toBe(true);
		expect(read(asked, undefined)()).toEqual(rowOf(asked));
	});

	test.each([[false], [null], [1], ["true"], [[true]], [{}]])(
		"is refused as %p",
		(value) => {
			expect(read(asked, value)).toThrow("missing shipment");
		},
	);

	test("is refused beside an answer", () => {
		for (const answer of ["passage-accept", "passage-decline"] as const)
			expect(read(act(asked, answer), true)).toThrow("missing shipment");
	});
});
