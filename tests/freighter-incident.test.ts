import { describe, expect, test } from "bun:test";
import {
	type ClueFacts,
	FreighterIncident,
	type LeadFacts,
	type LossFacts,
} from "../src/freighter-incident";
import { emptyLadderRecord, threshold } from "../src/ladder";
import { makeModule } from "../src/loadout";
import { quoteShipmentClaim } from "../src/missing-shipment-handoff";
import type {
	ShipmentItem,
	ShipmentTransfer,
} from "../src/missing-shipment-handoff";
import type { SaveCommitOutcome } from "../src/save-store";
import { newCommander } from "../src/station-commerce";
import type { StationCommitOp } from "../src/station-commit";
import type { ConsoleMarketRow } from "../src/station-console";
import {
	departShipmentSystem,
	identifyMissingShipment,
	newWorld,
	type WorldState,
} from "../src/world-state";
import {
	binding,
	homes,
	ID,
	INCIDENT,
	otherStation,
	record,
	reserved,
	roster,
	SYSTEM,
} from "./helpers/incident-game";

const FAR = { x: 1e12, y: 0, z: 0 };
const { lost } = INCIDENT;
const relay = homes.find(
	(a) => a.vocation === "local" && a.key !== binding.key,
)!;
const foreignHauler = homes.find(
	(a) => a.vocation !== "local" && a.key !== binding.key,
)!;

type Answer = SaveCommitOutcome | Error | null;

function incidentWith(answer: Answer = "committed") {
	const said: string[] = [];
	const runs: { committer: string; op: StationCommitOp }[] = [];
	const state = { saving: false };
	const adopted: [ShipmentTransfer, number][] = [];
	const incident = new FreighterIncident(
		{
			isSaving: (committer) => committer === "handover" && state.saving,
			run: (committer, op) => {
				runs.push({ committer, op });
				if (answer === null) return null;
				return answer instanceof Error
					? Promise.reject(answer)
					: Promise.resolve(answer);
			},
		},
		{
			adopt: (transfer, atS) => adopted.push([transfer, atS]),
			say: (message) => said.push(message),
			repaint: () => said.push("(repaint)"),
		},
	);
	return { incident, said, runs, state, adopted };
}

const loss = (over: Partial<LossFacts> = {}): LossFacts => ({
	world: reserved,
	now: binding.lossAtS,
	record,
	shipPos: FAR,
	engaged: new Set(),
	displayed: new Set(),
	actors: roster,
	...over,
});

const clue = (over: Partial<ClueFacts> = {}): ClueFacts => ({
	world: lost,
	now: lost.gameTime,
	record,
	dock: { phase: "flying", stationId: null },
	inContact: new Set([relay.key]),
	homes,
	nameOf: (actor) => `NAMED ${actor.key}`,
	...over,
});

const port = (stationId: string, hostile = false) => ({
	galaxy: 0,
	system: SYSTEM,
	stationId,
	hostile,
});

const holding = (...items: ShipmentItem[]): WorldState => {
	const world = structuredClone(
		identifyMissingShipment(lost, 0, ID, lost.gameTime, "seen"),
	);
	for (const item of items)
		world.galaxies[0].missingShipments[0].items[item].state = "held";
	return world;
};

const berth = (world: WorldState, stationId: string | null = binding.to) => ({
	world,
	now: world.gameTime,
	port: stationId === null ? null : port(stationId),
	holdT: 20,
	pilot: {
		loadout: newCommander("courier").loadout,
		freeT: 0,
		jumpRangeLy: 7,
	},
});

const row = (world: WorldState | null | undefined) =>
	world?.galaxies[0].missingShipments[0];

describe("the incident clock", () => {
	test("has nothing to settle before the loss, between events, or after the last one", () => {
		const { incident } = incidentWith();
		expect(incident.advance(loss({ now: binding.lossAtS - 0.1 }))).toBeNull();
		const atLoss = incident.advance(loss())!;
		expect(row(atLoss)?.phase).toBe("lost");
		expect(
			incident.advance(loss({ world: atLoss, now: INCIDENT.due - 0.1 })),
		).toBeNull();
		const missed = incident.advance(
			loss({ world: atLoss, now: INCIDENT.due }),
		)!;
		expect(row(missed)?.marketAppliedAtS).toBe(INCIDENT.due);
		expect(
			incident.advance(loss({ world: missed, now: INCIDENT.due + 1 })),
		).toBeNull();
	});

	test("records the end of the intervention window when it comes", () => {
		const { incident } = incidentWith();
		const later = binding.lossAtS + 3600;
		const world = incident.advance(loss({ world: lost, now: later }))!;
		expect(row(world)?.timeline?.outcome).toBe("lost");
		expect(incident.advance(loss({ world, now: later }))).toBeNull();
	});

	test("settles a freed shortage at its missed arrival, with no incident left", () => {
		const { incident } = incidentWith();
		const world = departShipmentSystem(
			incident.advance(loss())!,
			0,
			SYSTEM + 1,
		);
		expect(world.galaxies[0].missingShipments).toEqual([]);
		expect(world.galaxies[0].freedShortages).toHaveLength(1);
		const at = (now: number) => incident.advance(loss({ world, now }));
		expect(at(INCIDENT.due - 0.1)).toBeNull();
		const settled = at(INCIDENT.due)!;
		expect(settled.galaxies[0].freedShortages).toEqual([]);
		expect(Object.keys(settled.galaxies[0].deficits)).toHaveLength(1);
		expect(
			incident.advance(loss({ world: settled, now: INCIDENT.due + 1 })),
		).toBeNull();
	});

	test("cancels a loss the pilot could see, and leaves the world it read alone", () => {
		const { incident } = incidentWith();
		const before = structuredClone(reserved);
		for (const over of [
			{ engaged: new Set([binding.key]) },
			{ displayed: new Set([binding.key]) },
			{ actors: [] },
		])
			expect(row(incident.worldAt(loss(over)))).toBeUndefined();
		expect(row(incident.worldAt(loss()))?.phase).toBe("lost");
		expect(reserved).toEqual(before);
	});
});

describe("who tells the pilot", () => {
	const { incident } = incidentWith();

	test("nobody, before the loss or once the wreck is identified", () => {
		expect(incident.hear(clue({ world: reserved, now: 0 }))).toBeNull();
		expect(incident.hear(clue({ world: holding() }))).toBeNull();
		expect(incident.hear(clue({ world: newWorld(47) }))).toBeNull();
	});

	test("a local carrier in contact, once and only in flight", () => {
		const heard = incident.hear(clue())!;
		expect(heard.hailed).toBe(true);
		expect(row(heard.world)?.observations[0].source).toEndWith(
			`refinery report, relayed by NAMED ${relay.key}`,
		);
		expect(incident.hear(clue({ world: heard.world }))).toBeNull();
		for (const phase of ["arriving", "launching"] as const)
			expect(
				incident.hear(clue({ dock: { phase, stationId: binding.to } })),
			).toBeNull();
		expect(incident.hear(clue({ inContact: new Set() }))).toBeNull();
	});

	test("not a hauler or a stranger, and then there is no hail", () => {
		for (const key of [foreignHauler.key, "9:station-trade/traffic-99"]) {
			const heard = incident.hear(
				clue({ inContact: new Set([key as typeof relay.key]) }),
			);
			expect(heard).toEqual({ world: lost, hailed: false });
		}
	});

	test("the refinery when docked there, without a hail", () => {
		const docked = (stationId: string, world = lost) =>
			clue({ world, dock: { phase: "docked", stationId } });
		expect(incident.hear(docked(otherStation))?.world).toBe(lost);
		const heard = incident.hear(docked(binding.to))!;
		expect(heard.hailed).toBe(false);
		expect(row(heard.world)?.observations[0].channel).toBe("report");
		expect(incident.hear(docked(binding.to, heard.world))).toBeNull();
		expect(incident.hear(clue({ world: heard.world }))?.hailed).toBe(true);
	});
});

describe("a step at a berth", () => {
	test("quotes the claimed cargo at the refinery, priced for the hold", () => {
		const { incident } = incidentWith();
		const world = holding("cargo");
		const at = berth(world);
		const { world: quoted, landing } = incident.settle(at);
		expect(landing).toBeNull();
		expect(quoted).toEqual(
			quoteShipmentClaim(world, 0, at.port!, at.now, () => 20),
		);
		expect(row(quoted)?.claim?.rewardCr).toBeGreaterThan(0);
		expect(incident.settle(berth(quoted!)).world).toBeNull();
	});

	test("has no quote without claimed cargo or a berth", () => {
		const { incident } = incidentWith();
		expect(incident.settle(berth(holding("recorder"))).world).toBeNull();
		expect(incident.settle(berth(holding("cargo"), null))).toEqual({
			world: null,
			landing: null,
		});
		const elsewhere = holding("cargo");
		expect(incident.settle(berth(elsewhere, otherStation)).world).toBe(
			elsewhere,
		);
	});

	test("lands a survivor once a visit, and again on the next", () => {
		const { incident, state } = incidentWith();
		const at = berth(holding("pod"), otherStation);
		state.saving = true;
		expect(incident.saving).toBe(true);
		expect(incident.settle(at).landing).toBeNull();
		state.saving = false;
		expect(incident.settle(at).landing).toEqual({
			galaxy: 0,
			incidentId: ID,
			item: "pod",
			port: at.port!,
		});
		expect(incident.settle(at).landing).toBeNull();
		incident.settle(berth(at.world, null));
		expect(incident.settle(at).landing?.item).toBe("pod");
	});
});

describe("a handover", () => {
	const transfer: ShipmentTransfer = {
		galaxy: 0,
		incidentId: ID,
		item: "recorder",
		port: port(binding.to),
	};
	const SAVING = "Saving the handover…";

	test.each([
		["committed", [SAVING, "(repaint)"]],
		[
			"failed",
			[
				SAVING,
				"Save failed. Nothing was handed over. Retry when ready.",
				"(repaint)",
			],
		],
		[
			"stale",
			[
				SAVING,
				"Save failed. Nothing was handed over. Retry when ready.",
				"(repaint)",
			],
		],
		[
			"uncertain",
			[
				SAVING,
				"The save has not answered yet. Nothing more is written until it does.",
				"(repaint)",
			],
		],
		[null, ["Saving is unavailable here; nothing was handed over."]],
		[
			new Error("Disk full."),
			[SAVING, "Disk full. Nothing was handed over.", "(repaint)"],
		],
	] as [Answer, string[]][])("answered %p says so", async (answer, lines) => {
		const { incident, said } = incidentWith(answer);
		await incident.handOver(transfer);
		expect(said).toEqual(lines);
	});

	test("adopts at the time the save committed", async () => {
		const { incident, runs, adopted } = incidentWith();
		await incident.handOver(transfer);
		expect(runs.map((r) => r.committer)).toEqual(["handover"]);
		expect(adopted).toEqual([]);
		runs[0].op.adopt({ world: { gameTime: 77 } } as never);
		expect(adopted).toEqual([[transfer, 77]]);
	});
});

describe("the Journal's handovers", () => {
	const steps = (incident: FreighterIncident, f: ReturnType<typeof berth>) =>
		incident.handoffs(f).flatMap((h) => h.actions.map((a) => a.item));

	test("are offered at the berth, but not while one is saving", () => {
		const { incident, state } = incidentWith();
		const at = berth(holding("pod", "recorder"));
		expect(steps(incident, at)).toEqual(["pod", "recorder"]);
		state.saving = true;
		expect(steps(incident, at)).toEqual([]);
	});

	test("start only when offered for that incident", () => {
		const { incident, runs, said } = incidentWith();
		const at = berth(holding("recorder"));
		expect(incident.pressHandoff("cargo", ID, at)).toBe(false);
		expect(incident.pressHandoff("recorder", "another", at)).toBe(false);
		expect(incident.pressHandoff("recorder", ID, { ...at, port: null })).toBe(
			false,
		);
		expect(runs).toEqual([]);
		expect(incident.pressHandoff("recorder", ID, at)).toBe(true);
		expect(runs).toHaveLength(1);
		expect(said).toEqual(["Saving the handover…"]);
	});

	test("move a survivor between pod and berth in flight", () => {
		const { incident, runs, adopted } = incidentWith();
		const flying = berth(holding("pod"), null);
		expect(incident.pressHandoff("berth-board", ID, flying)).toBe(false);
		const loadout = {
			...flying.pilot.loadout,
			u1: makeModule("rescue-berth", 1),
		};
		const fitted = { ...flying, pilot: { ...flying.pilot, loadout } };
		expect(incident.pressHandoff("berth-board", ID, fitted)).toBe(true);
		const aboard = holding("pod");
		row(aboard)!.items.pod.berth = "u1";
		const seated = { ...fitted, world: aboard };
		expect(incident.pressHandoff("berth-pod", ID, seated)).toBe(false);
		const roomy = { ...seated, pilot: { ...seated.pilot, freeT: 1 } };
		expect(incident.pressHandoff("berth-pod", ID, roomy)).toBe(true);
		expect(runs).toHaveLength(2);
		for (const { op } of runs) op.adopt({ world: { gameTime: 1 } } as never);
		expect(adopted.map(([transfer]) => transfer)).toStrictEqual([
			{ galaxy: 0, incidentId: ID, item: "berth-board" },
			{ galaxy: 0, incidentId: ID, item: "berth-pod" },
		]);
	});
});

describe("the Journal's report", () => {
	const reported = incidentWith().incident.hear(
		clue({ dock: { phase: "docked", stationId: binding.to } }),
	)!.world;
	const ladders = emptyLadderRecord();
	ladders.banked.trade = threshold("trade", 1);
	const lead = (over: Partial<LeadFacts> = {}): LeadFacts => ({
		world: reported,
		now: reported.gameTime,
		port: port(binding.to),
		record,
		ladders,
		marketOnScreen: [],
		...over,
	});
	const shelf = (over: Partial<ConsoleMarketRow> = {}) =>
		[
			{
				commodity: { name: binding.good },
				listed: true,
				buyCr: 40,
				quantity: 12,
				...over,
			},
			{
				commodity: { name: "another good" },
				listed: true,
				buyCr: 9,
				quantity: 9,
			},
		] as ConsoleMarketRow[];
	const tradeText = (incident: FreighterIncident, f: LeadFacts) =>
		incident.reports(f)[0].actions.find((a) => a.career === "trade")?.text;

	test("is kept until something it reads moves", () => {
		const { incident } = incidentWith();
		const second = Math.floor(reported.gameTime);
		const at = lead({ now: second });
		const first = incident.reports(at);
		expect(first).toHaveLength(1);
		expect(incident.reports({ ...at, now: second + 0.9 })).toBe(first);
		let last = first;
		for (const moved of [
			{ ...at, now: second + 1 },
			{ ...at, world: { ...reported } },
			{ ...at, port: null },
			{ ...at, ladders: emptyLadderRecord() },
			{ ...at, marketOnScreen: shelf() },
		]) {
			const next = incident.reports(moved);
			expect(next).not.toBe(last);
			expect(incident.reports(moved)).toBe(next);
			last = next;
		}
	});

	test("shows a reading once it is taken, and takes only what is offered", () => {
		const { incident } = incidentWith();
		expect(tradeText(incident, lead())).toBeUndefined();
		expect(incident.investigate("combat", ID, lead())).toBe(false);
		expect(incident.investigate("trade", "another", lead())).toBe(false);
		expect(tradeText(incident, lead())).toBeUndefined();
		expect(incident.investigate("trade", ID, lead())).toBe(true);
		const taken = incident.reports(lead());
		expect(incident.investigate("trade", ID, lead())).toBe(true);
		expect(incident.reports(lead())).toBe(taken);
		expect(tradeText(incident, lead())).toContain("No visited market quote");
	});

	test("remembers the last look at each market, away from it too", () => {
		const { incident } = incidentWith();
		incident.investigate("trade", ID, lead());
		incident.reports(lead({ marketOnScreen: shelf() }));
		const seen = "12 t at 40 Cr, source: own docked market";
		const away = lead({
			port: null,
			world: { ...reported, gameTime: reported.gameTime + 5 },
			now: reported.gameTime + 5,
			marketOnScreen: shelf({ buyCr: 1 }),
		});
		expect(tradeText(incident, away)).toContain(seen);
		incident.reports(
			lead({ marketOnScreen: shelf({ buyCr: 55, quantity: 3 }) }),
		);
		expect(tradeText(incident, lead())).toContain("3 t at 55 Cr");
	});

	test.each([{ listed: false }, { buyCr: undefined }, { quantity: undefined }])(
		"ignores a market row with %p",
		(over) => {
			const { incident } = incidentWith();
			incident.investigate("trade", ID, lead());
			const f = lead({ marketOnScreen: shelf(over).slice(0, 1) });
			const before = incident.reports(lead());
			expect(tradeText(incident, f)).toContain("No visited market quote");
			expect(incident.reports(f)).toBe(before);
		},
	);
});
