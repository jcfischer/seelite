import { countDown } from "./helpers/shipment-incident";
import { describe, expect, test } from "bun:test";
import {
	adriftEndS,
	advanceIncident,
	deliveryDueS,
	INCIDENT_INTERVENTION_S,
	INCIDENT_WRECK_S,
	incidentPhaseAt,
	PASSAGE_DECLINED,
	PASSAGE_PROMISE,
	passageOpen,
	retainedIncidents,
	settledByExpiry,
	underWayAtS,
	wreckExpiresAtS,
	wreckGone,
} from "../src/incident-time";
import { recordDestinationReport } from "../src/missing-shipment-clues";
import { shipmentHandoffs } from "../src/missing-shipment-handoff";
import { openShipmentIn, withShipment } from "../src/missing-shipment-rows";
import {
	type MissingShipmentRow,
	restoreMissingShipmentCustody,
} from "../src/missing-shipment-state";
import { missingShipmentWreck } from "../src/missing-shipment-wreck";
import { makeSystem } from "../src/sim";
import { generateContents } from "../src/system";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import { generateGalaxy } from "../src/galaxy";
import {
	advanceTo,
	effectiveCarrier,
	identifyMissingShipment,
	newWorld,
	parseWorld,
	reserveMissingShipment,
	serializeWorld,
	shortageDueAtS,
	type WorldState,
} from "../src/world-state";

const galaxy = generateGalaxy(47, 0);
const record = galaxy.systems[2];
const roster = buildHaulerPlans(galaxy, 2, (i) =>
	generateContents(galaxy.systems[i]),
).map((p) => p.actor);
const reserved = reserveMissingShipment(newWorld(47), record, roster);
const binding = reserved.galaxies[0].missingShipments[0]!.binding;
const { lossAtS } = binding;
const due = shortageDueAtS(binding);
const decidedAt = lossAtS + INCIDENT_INTERVENTION_S;
const expiresAt = lossAtS + INCIDENT_WRECK_S;
const docked = { galaxy: 0, system: 2, stationId: binding.to };

const reload = (world: WorldState) =>
	parseWorld(JSON.parse(JSON.stringify(serializeWorld(world))));
const rowOf = (world: WorldState) => world.galaxies[0].missingShipments[0]!;
const heard = recordDestinationReport(
	advanceTo(reserved, due + 1),
	docked,
	due + 1,
);
const stepped = (world: WorldState, to: number, stepS: number) => {
	let at = world.gameTime;
	let current = world;
	while (at < to) {
		at = Math.min(to, at + stepS);
		current = advanceTo(current, at);
	}
	return current;
};
const port = { ...docked, hostile: false };
const report = (world: WorldState) =>
	shipmentHandoffs(world, port, world.gameTime);
const wreckAt = (world: WorldState) =>
	missingShipmentWreck(
		world,
		makeSystem(record, world.gameTime),
		world.gameTime,
	);
const withItems = (
	world: WorldState,
	states: Partial<Record<"pod" | "cargo" | "recorder", "held">>,
) => {
	const row = structuredClone(rowOf(world));
	row.identifiedAtS = world.gameTime;
	for (const [key, state] of Object.entries(states))
		row.items[key as "pod"].state = state!;
	return withShipment(world, 0, row);
};

test("reference trace of the original pirate case", () => {
	const at = [lossAtS - 1, lossAtS, decidedAt, expiresAt];
	const trace = at.map((t) => {
		const world = advanceTo(heard.gameTime > t ? reserved : heard, t);
		const row = rowOf(world);
		return {
			phase: incidentPhaseAt(row, t),
			cause: row.loss?.damage,
			timeline: row.timeline,
		};
	});
	expect(trace).toEqual([
		{ phase: "scheduled", cause: undefined, timeline: {} },
		{ phase: "intervention", cause: "pirate", timeline: {} },
		{
			phase: "adrift",
			cause: "pirate",
			timeline: { intervention: "none", outcome: "lost" },
		},
		{
			phase: "expired",
			cause: "pirate",
			timeline: {
				intervention: "none",
				outcome: "lost",
				expiredAtS: expiresAt,
			},
		},
	]);
	expect(binding.system).toBe(2);
});

describe("observation frequency", () => {
	const boundaries = [lossAtS, decidedAt, due, expiresAt];
	const times = boundaries.flatMap((t) => [t - 1, t, t + 1]);

	test("fine ticks, a long jump and a reload agree at each boundary", () => {
		for (const start of [reserved, heard])
			for (const t of times) {
				if (t < start.gameTime) continue;
				const jump = advanceTo(start, t);
				expect(stepped(start, t, 37)).toEqual(jump);
				expect(advanceTo(reload(start), t)).toEqual(jump);
				expect(reload(jump)).toEqual(jump);
				expect(advanceTo(reload(jump), t)).toEqual(jump);
			}
	});

	test("a saved prefix at each boundary ends the same", () => {
		const end = expiresAt + 100;
		const direct = advanceTo(heard, end);
		for (const t of times) {
			if (t < heard.gameTime) continue;
			expect(advanceTo(reload(advanceTo(heard, t)), end)).toEqual(direct);
		}
		expect(rowOf(direct).timeline!.expiredAtS).toBe(expiresAt);
	});

	test("a revisit after the deadline finds one loss and no wreck", () => {
		const away = advanceTo(heard, expiresAt + 3600);
		expect(reserveMissingShipment(reload(away), record, [])).toEqual(away);
		expect(wreckAt(away)).toBeNull();
		expect(openShipmentIn(away.galaxies[0], 2)).toBeUndefined();
		expect(
			effectiveCarrier(away.galaxies[0], binding.key, away.gameTime, away)
				.instanceOrdinal,
		).toBe(1);
	});
});

test("the wall clock and a repeated tick change nothing", () => {
	const world = advanceTo(heard, decidedAt);
	const real = Date.now;
	Date.now = () => real() + 10 * INCIDENT_WRECK_S * 1000;
	try {
		expect(advanceTo(world, world.gameTime)).toEqual(world);
		expect(advanceTo(reload(world), 0)).toEqual(world);
	} finally {
		Date.now = real;
	}
	expect(advanceIncident(rowOf(world), decidedAt)).toBe(rowOf(world));
});

describe("unclaimed wreck expiry", () => {
	test("salvagers take a heard wreck at the deadline and the report says so", () => {
		const before = advanceTo(heard, expiresAt - 1);
		expect(wreckAt(before)).not.toBeNull();
		expect(report(before)).toEqual([]);
		const after = reload(advanceTo(before, expiresAt));
		expect(rowOf(after).resolvedAtS).toBe(expiresAt);
		expect(wreckAt(after)).toBeNull();
		expect(report(after)[0].lines.at(-1)).toBe(
			"Closed 1 minute ago: the freighter was never found. Cause unknown.",
		);
		expect(report(after)[0].actions).toEqual([]);
		expect(after.galaxies[0].deficits).toEqual(before.galaxies[0].deficits);
		const late = identifyMissingShipment(
			after,
			0,
			report(after)[0].incidentId,
			expiresAt + 1,
			"visual identification",
		);
		expect(rowOf(late)).toEqual(rowOf(after));
	});

	test("an unheard wreck stays, even once it is heard late", () => {
		const unheard = advanceTo(reserved, expiresAt + 100);
		expect(incidentPhaseAt(rowOf(unheard), unheard.gameTime)).toBe("adrift");
		expect(wreckAt(unheard)).not.toBeNull();
		const late = advanceTo(
			recordDestinationReport(unheard, docked, unheard.gameTime),
			expiresAt + 200,
		);
		expect(rowOf(late).observations).toHaveLength(1);
		expect(rowOf(late).timeline!.expiredAtS).toBeUndefined();
		expect(wreckAt(late)).not.toBeNull();
	});

	test("a row saved before the timeline keeps its wreck", () => {
		const row = structuredClone(rowOf(heard));
		delete row.timeline;
		const legacy = advanceTo(
			reload(withShipment(heard, 0, row)),
			expiresAt + 100,
		);
		expect(rowOf(legacy).timeline).toBeUndefined();
		expect(rowOf(legacy).resolvedAtS).toBeUndefined();
		expect(wreckAt(legacy)).not.toBeNull();
	});

	test("held cargo and its promised reward are never aged away", () => {
		let world = withItems(advanceTo(heard, due + 2), { cargo: "held" });
		world = withShipment(world, 0, {
			...rowOf(world),
			claim: { rewardCr: 120 },
		});
		const later = reload(advanceTo(world, expiresAt + 10 * INCIDENT_WRECK_S));
		expect(rowOf(later).items.cargo.state).toBe("held");
		expect(rowOf(later).claim).toEqual({ rewardCr: 120 });
		expect(rowOf(later).resolvedAtS).toBeUndefined();
		expect(wreckAt(later)).toBeNull();
		expect(report(later)[0].actions.map((a) => a.item)).toEqual(["cargo"]);
		expect(report(later)[0].lines[0]).toBe(
			"Salvagers took the unclaimed wreck: pod lost.",
		);
	});

	test("a death that returns held items to an expired wreck closes the case", () => {
		const held = withItems(advanceTo(heard, due + 2), { recorder: "held" });
		const live = advanceTo(held, expiresAt + 5);
		const restored = restoreMissingShipmentCustody(
			live,
			advanceTo(heard, due + 2),
		);
		expect(rowOf(restored).items.recorder.state).toBe("wreck");
		expect(rowOf(restored).resolvedAtS).toBe(expiresAt);
		expect(rowOf(reload(restored))).toEqual(rowOf(restored));
	});

	test("a forged expiry or decision is refused", () => {
		const good = advanceTo(heard, expiresAt);
		const forge = (edit: (row: MissingShipmentRow) => void) => {
			const row = structuredClone(rowOf(good));
			edit(row);
			return () => reload(withShipment(good, 0, row));
		};
		expect(forge((r) => (r.timeline!.expiredAtS = expiresAt - 1))).toThrow();
		expect(forge((r) => (r.observations = []))).toThrow();
		const heardOnly = (atS: number) =>
			forge((r) => {
				for (const o of r.observations) o.atS = o.heardAtS = atS;
			});
		expect(heardOnly(expiresAt)).toThrow();
		expect(heardOnly(expiresAt - 1)).not.toThrow();
		expect(forge((r) => delete r.timeline!.intervention)).toThrow();
		expect(forge((r) => delete r.resolvedAtS)).toThrow();
		expect(forge(() => {})).not.toThrow();
	});
});

describe("the slot and retention", () => {
	const closed = advanceTo(heard, expiresAt);

	test("an open incident holds the slot and a settled one releases it", () => {
		const open = advanceTo(heard, decidedAt + 1000);
		expect(reserveMissingShipment(open, record, roster)).toBe(open);
		expect(reserveMissingShipment(closed, record, roster)).toBe(closed);
		const next = reload(
			reserveMissingShipment(countDown(closed), record, roster),
		);
		const rows = next.galaxies[0].missingShipments;
		expect(rows).toHaveLength(2);
		expect(rows[0]).toEqual(rowOf(closed));
		expect(rows[1].phase).toBe("lost");
		expect(rows[1].binding.lossAtS).toBeLessThan(expiresAt);
		expect(rows[1].binding.lossAtS).toBeGreaterThan(
			expiresAt - INCIDENT_WRECK_S,
		);
		expect(reserveMissingShipment(next, record, roster)).toBe(next);
	});

	test("only the latest completed case and obligations are kept", () => {
		const row = rowOf(closed);
		const done = (n: number, extra: Partial<MissingShipmentRow> = {}) => ({
			...row,
			resolvedAtS: n,
			marketAppliedAtS: n,
			...extra,
		});
		const owedShortage = done(1, { marketAppliedAtS: undefined });
		const owedPassage = done(2, {
			memory: {
				incidentId: "x",
				facts: [],
				copies: [],
				contacts: [],
				receipts: [],
				promises: [
					{
						id: "passage",
						kind: "passage" as const,
						subject: "s",
						beneficiary: "s",
						destination: "d",
						atS: 2,
						status: "pending" as const,
					},
				],
			},
		});
		const spent = done(3);
		const latest = done(4);
		expect(
			retainedIncidents([owedShortage, owedPassage, spent, latest], 9),
		).toEqual([owedShortage, owedPassage, latest]);
	});
});

describe("the rules on a single row", () => {
	const closed = advanceTo(heard, expiresAt);
	const gone = rowOf(closed);
	const open = rowOf(advanceTo(heard, decidedAt));

	test("the window and the passage ids are fixed", () => {
		expect(INCIDENT_INTERVENTION_S).toBe(120);
		expect(INCIDENT_WRECK_S).toBe(8 * 3600);
		expect([PASSAGE_PROMISE, PASSAGE_DECLINED]).toEqual([
			"passage",
			"passage-declined",
		]);
	});

	test("a hearing at the deadline is too late to expire the wreck", () => {
		const heardAt = (atS: number) => ({
			...open,
			observations: [{ source: "s", atS }],
		});
		expect(wreckExpiresAtS(heardAt(expiresAt - 1))).toBe(expiresAt);
		expect(wreckExpiresAtS(heardAt(expiresAt))).toBe(Number.POSITIVE_INFINITY);
		expect(wreckGone(heardAt(expiresAt), expiresAt + 1)).toBe(false);
	});

	test("an expired row stays as it is", () => {
		expect(wreckGone(gone, 0)).toBe(true);
		expect(advanceIncident(gone, expiresAt + 1)).toBe(gone);
		const unheard = { ...gone, observations: [] };
		expect(advanceIncident(unheard, expiresAt + 1)).toBe(unheard);
		const earlier = { ...gone, resolvedAtS: 1 };
		expect(settledByExpiry(earlier)).toBe(earlier);
		const legacy = { ...open, timeline: undefined };
		expect(settledByExpiry(legacy)).toBe(legacy);
		const scheduled = rowOf(reserved);
		expect(advanceIncident(scheduled, expiresAt)).toBe(scheduled);
	});

	test("a case closed by handover reads settled", () => {
		const settled = { ...open, resolvedAtS: decidedAt };
		expect(incidentPhaseAt(settled, decidedAt)).toBe("settled");
	});

	type Memory = Partial<NonNullable<MissingShipmentRow["memory"]>>;
	const memory = (over: Memory = {}) => ({
		incidentId: "x",
		facts: [],
		copies: [],
		contacts: [],
		receipts: [],
		promises: [],
		...over,
	});
	const promise = (
		id: string,
		kind: "passage" | "exclusive",
		status: "pending" | "settled" | "broken",
	) => ({
		id,
		kind,
		status,
		subject: "s",
		beneficiary: "b",
		destination: "d",
		atS: 1,
	});
	const fact = (id: string) => ({
		id,
		source: "s",
		atS: 1,
		knower: "k",
		subject: "s",
	});
	const done: MissingShipmentRow = {
		...gone,
		resolvedAtS: 1,
		marketAppliedAtS: 1,
	};
	const rescued = {
		...done,
		rescue: { galaxy: 0, system: 2, stationId: "s" },
	};

	test("a passage is open until it is promised or declined", () => {
		expect(passageOpen(done)).toBe(false);
		expect(passageOpen(rescued)).toBe(true);
		const passages: [Memory, boolean][] = [
			[{}, true],
			[{ promises: [promise("other", "exclusive", "broken")] }, true],
			[{ promises: [promise("passage", "passage", "settled")] }, false],
			[{ facts: [fact("other")] }, true],
			[{ facts: [fact("passage-declined")] }, false],
		];
		for (const [over, open] of passages)
			expect(passageOpen({ ...rescued, memory: memory(over) })).toBe(open);
	});

	test("each kind of obligation keeps an older case, and nothing else does", () => {
		const latest = { ...done, resolvedAtS: 9 };
		const kept = (row: MissingShipmentRow) =>
			retainedIncidents([row, latest], 9).includes(row);
		expect(kept(done)).toBe(false);
		expect(kept({ ...done, resolvedAtS: undefined })).toBe(true);
		expect(kept({ ...done, marketAppliedAtS: undefined })).toBe(true);
		expect(kept(rescued)).toBe(true);
		const obligations: [Memory, boolean][] = [
			[{}, false],
			[{ copies: ["f"] }, true],
			[{ promises: [promise("p", "passage", "pending")] }, true],
			[{ promises: [promise("p", "passage", "settled")] }, false],
			[{ promises: [promise("p", "passage", "broken")] }, false],
			[{ promises: [promise("p", "exclusive", "settled")] }, true],
			[{ promises: [promise("p", "exclusive", "broken")] }, false],
		];
		for (const [over, expected] of obligations)
			expect(kept({ ...done, memory: memory(over) })).toBe(expected);
	});

	test("the latest completion wins, and the later row on a tie", () => {
		const a = { ...done, resolvedAtS: 5 };
		const b = { ...done, resolvedAtS: 5 };
		const older = { ...done, resolvedAtS: 2 };
		expect(retainedIncidents([a, b], 9)[0]).toBe(b);
		expect(retainedIncidents([a, older], 9)).toEqual([a]);
		expect(retainedIncidents([older, a], 9)).toEqual([a]);
		const open = { ...done, resolvedAtS: undefined };
		expect(retainedIncidents([a, open], 9)).toEqual([a, open]);
		expect(retainedIncidents([open, a], 9)).toEqual([open, a]);
	});
});

describe("a disabled freighter's clock", () => {
	const row = (timeline: MissingShipmentRow["timeline"]) =>
		({
			...rowOf(heard),
			cause: "failure",
			timeline,
			resolvedAtS: undefined,
		}) as MissingShipmentRow;
	const waiting = row({});
	const aidAtS = lossAtS + 30;
	const helped = row({ intervention: "aid", aidAtS });

	test("help sets it moving after 20 minutes and in after one more", () => {
		expect(underWayAtS(waiting)).toBeUndefined();
		expect(deliveryDueS(waiting)).toBeUndefined();
		expect(underWayAtS(helped)).toBe(aidAtS + 1200);
		expect(deliveryDueS(helped)).toBe(aidAtS + 1260);
		expect(adriftEndS(waiting)).toBe(expiresAt);
		expect(adriftEndS(helped)).toBe(aidAtS + 1260);
	});

	test("its phases follow that clock", () => {
		const phases = (r: MissingShipmentRow, end: number) =>
			[lossAtS - 1, lossAtS, decidedAt, end - 1, end].map((at) =>
				incidentPhaseAt(r, at),
			);
		expect(phases(waiting, expiresAt)).toEqual([
			"scheduled",
			"intervention",
			"adrift",
			"adrift",
			"expired",
		]);
		expect(phases(helped, aidAtS + 1260)).toEqual([
			"scheduled",
			"recovering",
			"recovering",
			"recovering",
			"settled",
		]);
		expect(incidentPhaseAt(row(undefined), decidedAt)).toBe("adrift");
	});

	test("it ends once, towed or recovered, at the time that decided it", () => {
		for (const [open, end, intervention, outcome] of [
			[waiting, expiresAt, "none", "towed"],
			[helped, aidAtS + 1260, "aid", "recovered"],
		] as const) {
			expect(advanceIncident(open, end - 1)).toBe(open);
			const ended = advanceIncident(open, end);
			expect(ended).toEqual({
				...open,
				timeline: { ...open.timeline, intervention, outcome },
				resolvedAtS: end,
			});
			expect(advanceIncident(ended, end + 9999)).toBe(ended);
		}
	});
});
