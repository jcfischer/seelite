import { withShipment } from "../src/missing-shipment-rows";
import { laterCase } from "./helpers/later-case";
import { deliveryDueS, INCIDENT_WRECK_S } from "../src/incident-time";
import { incidentIdOf, countDown } from "./helpers/shipment-incident";
import { describe, expect, test } from "bun:test";
import { carrierKey } from "../src/carrier-key";
import { changeCash } from "../src/commodity-pools";
import { readDeficit } from "../src/deficits";
import { generateGalaxy } from "../src/galaxy";
import {
	adoptEffects,
	applyHoldEvent,
	handOverEnvelope,
	holdingsAfterDeath,
} from "../src/holdings";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import { SALVAGE_PAY_FACTOR, salvageItemPrice } from "../src/jobs";
import {
	quoteShipmentClaim,
	ShipmentHandoverQueue,
	type ShipmentItem,
	type ShipmentPort,
	shipmentHandoffs,
	shipmentTransferRefusal,
} from "../src/missing-shipment-handoff";
import { recordDestinationReport } from "../src/missing-shipment-clues";
import { custodyTonnesAboard } from "../src/missing-shipment-hold";
import type { MissingShipmentRow } from "../src/missing-shipment-state";
import { emptyRequests } from "../src/requests";
import {
	newCommanderRecord,
	parseSave,
	type SaveEnvelope,
	serializeSave,
} from "../src/save-envelope";
import {
	memorySaveBackend,
	memorySlotLocks,
	SaveStore,
} from "../src/save-store";
import { type StationCommitHost, StationCommits } from "../src/station-commit";
import { generateContents } from "../src/system";
import {
	advanceTo,
	applyTransition,
	identifyMissingShipment,
	newWorld,
	reserveMissingShipment,
	setLegalHeat,
	setLegalWitnesses,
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
const ID = incidentIdOf(reserved);
const contents = generateContents(record);
const HOLD_T = 20;
const items: ShipmentItem[] = ["pod", "cargo", "recorder"];

const port = (stationId: string, over: Partial<ShipmentPort> = {}) => ({
	galaxy: 0,
	system: record.index,
	stationId,
	hostile: false,
	...over,
});
const refinery = port(binding.to);
const elsewhere = port(
	contents.stations.find((s) => s.type !== "outpost" && s.id !== binding.to)!
		.id,
);
const refineryKey = carrierKey(
	record.index,
	contents.stations.find((s) => s.id === binding.to)!.localCarrierId,
);

function holding(at: number, held: ShipmentItem[] = items): WorldState {
	const found = identifyMissingShipment(
		advanceTo(reserved, at),
		0,
		incidentIdOf(advanceTo(reserved, at), 0),
		at,
		"visual identification",
	);
	const world = structuredClone(found);
	for (const item of held)
		world.galaxies[0].missingShipments[0]!.items[item].state = "held";
	return world;
}
const LATE = binding.completedAtS + 60;
const save = (world: WorldState): SaveEnvelope => ({
	world,
	commander: {
		...newCommanderRecord("courier", { systemIndex: record.index }),
		dockedAt: refineryKey,
	},
});
const reload = (envelope: SaveEnvelope) =>
	parseSave(JSON.parse(JSON.stringify(serializeSave(envelope))));
const quoted = (envelope: SaveEnvelope, at: ShipmentPort = refinery) => ({
	...envelope,
	world: quoteShipmentClaim(
		envelope.world,
		0,
		at,
		envelope.world.gameTime,
		() => HOLD_T,
	),
});
const give = (
	envelope: SaveEnvelope,
	item: ShipmentItem,
	at: ShipmentPort = refinery,
) =>
	handOverEnvelope(envelope, {
		galaxy: 0,
		incidentId: incidentIdOf(envelope.world),
		item,
		port: at,
	});
const rowOf = (envelope: SaveEnvelope): MissingShipmentRow =>
	envelope.world.galaxies[0].missingShipments[0]!;
const short = (envelope: SaveEnvelope) =>
	readDeficit(
		envelope.world.galaxies[0].deficits,
		refineryKey,
		binding.good,
		envelope.world.gameTime / 60,
	);
const report = (envelope: SaveEnvelope, at: ShipmentPort | null = refinery) =>
	shipmentHandoffs(envelope.world, at, envelope.world.gameTime)[0];

for (const order of [
	["pod", "cargo", "recorder"],
	["pod", "recorder", "cargo"],
	["cargo", "pod", "recorder"],
	["cargo", "recorder", "pod"],
	["recorder", "pod", "cargo"],
	["recorder", "cargo", "pod"],
] as ShipmentItem[][])
	test(`${order.join(", ")} resolves only once all three are handed over`, () => {
		let envelope = quoted(save(holding(LATE)));
		const credits = envelope.commander.state.credits;
		const reward = rowOf(envelope).claim!.rewardCr;
		for (const [index, item] of order.entries()) {
			expect(custodyTonnesAboard(emptyRequests(), envelope.world)).toBe(
				["pod", "cargo"].filter(
					(k) => !order.slice(0, index).includes(k as any),
				).length,
			);
			envelope = reload(
				give(envelope, item, item === "pod" ? elsewhere : refinery),
			);
			expect(rowOf(envelope).items[item].state).toBe("handed-over");
			expect(rowOf(envelope).resolvedAtS === undefined).toBe(index < 2);
		}
		expect(envelope.commander.state.credits).toBeCloseTo(credits + reward, 6);
		expect(envelope.commander.state.cargo).toEqual({});
		expect(envelope.commander.requests).toEqual(emptyRequests());
		expect(report(envelope).actions).toEqual([]);
		expect(report(envelope).closedAtS).toBe(LATE);
		for (const item of items) expect(give(envelope, item)).toBe(envelope);
		const later = advanceTo(envelope.world, LATE + 86_400);
		expect(reserveMissingShipment(later, record, roster)).toBe(later);
		const rows = reserveMissingShipment(countDown(later), record, roster)
			.galaxies[0].missingShipments;
		expect(rows).toHaveLength(2);
		expect(rows[0]).toEqual(rowOf(envelope));
	});

test("the report names the survivor, the port and only what was observed", () => {
	let envelope = save(holding(LATE, ["pod", "recorder"]));
	envelope = give(envelope, "pod", elsewhere);
	envelope = reload(give(envelope, "recorder"));
	const { lines } = report(envelope);
	const station = contents.stations.find((s) => s.id === elsewhere.stationId)!;
	expect(lines[0]).toBe(
		`${rowOf(envelope).items.pod.name} arrived safely at ${station.name}.`,
	);
	expect(lines[1]).toBe("Still at the wreck: cargo.");
	expect(lines[2]).toContain("incoming fire; identification damaged");
	expect(lines[2]).toContain("Not recorded: the attacker");
	expect(rowOf(envelope).resolvedAtS).toBeUndefined();
});

test("an item left behind can still be recovered and handed over later", () => {
	let envelope = save(holding(LATE, ["recorder"]));
	envelope = reload(give(envelope, "recorder"));
	rowOf(envelope).items.pod.state = "held";
	envelope = give(envelope, "pod");
	expect(rowOf(envelope).items.pod.state).toBe("handed-over");
	expect(rowOf(envelope).resolvedAtS).toBeUndefined();
});

describe("refusals move nothing", () => {
	const world = holding(LATE);
	const outpost = galaxy.systems
		.flatMap((s) =>
			generateContents(s).stations.map((station) => ({ s, station })),
		)
		.find(({ station }) => station.type === "outpost")!;

	test("cargo and recorder only go to the requesting refinery", () => {
		const envelope = quoted(save(world));
		for (const item of ["cargo", "recorder"] as const) {
			expect(give(envelope, item, elsewhere)).toBe(envelope);
			expect(give(envelope, item, { ...refinery, galaxy: 1 })).toBe(envelope);
		}
		expect(report(envelope, elsewhere).actions.map((a) => a.item)).toEqual([
			"pod",
		]);
		expect(report(envelope, null).actions).toEqual([]);
		expect(quoted(save(world), elsewhere).world).toBe(world);
	});

	test("no rescue at a raider outpost", () => {
		const at = port(outpost.station.id, { system: outpost.s.index });
		const envelope = save(world);
		expect(give(envelope, "pod", at)).toBe(envelope);
	});

	test("no rescue while the docking protocol is hostile", () => {
		const envelope = save(world);
		expect(give(envelope, "pod", { ...refinery, hostile: true })).toBe(
			envelope,
		);
	});

	test("no rescue at a port that witnessed the pilot's offence", () => {
		const wanted = setLegalWitnesses(
			setLegalHeat(world, 0, 100, LATE),
			0,
			[refineryKey],
			LATE,
		);
		const envelope = save(wanted);
		for (const item of items) expect(give(envelope, item)).toBe(envelope);
		expect(
			shipmentTransferRefusal(
				wanted,
				{ galaxy: 0, incidentId: ID, item: "pod", port: refinery },
				LATE,
			),
		).toBe("This port is hostile to you.");
	});

	test("cargo is not paid before its reward is posted", () => {
		const envelope = save(world);
		expect(give(envelope, "cargo")).toBe(envelope);
	});
});

test("the reward is ordinary salvage pricing, quoted once and saved", () => {
	const envelope = save(holding(LATE));
	const station = contents.stations.find((s) => s.id === binding.to)!;
	const priced = quoted(envelope);
	expect(rowOf(priced).claim!.rewardCr).toBe(
		SALVAGE_PAY_FACTOR *
			salvageItemPrice(
				{
					station,
					system: record,
					deficits: envelope.world.galaxies[0].deficits,
					gameTimeMin: LATE / 60,
					holdT: HOLD_T,
				},
				{ kind: "good", id: binding.good, tonnes: 1 },
			),
	);
	const later = reload(priced);
	later.world = advanceTo(later.world, LATE + 7200);
	expect(quoted(later).world).toBe(later.world);
	expect(give(later, "cargo").commander.state.credits).toBeCloseTo(
		later.commander.state.credits + rowOf(priced).claim!.rewardCr,
		6,
	);
});

describe("the shortage", () => {
	test("falls by one tonne, once", () => {
		const envelope = quoted(save(holding(LATE)));
		const before = short(envelope);
		expect(before).toBeGreaterThan(1);
		const after = give(envelope, "cargo");
		expect(short(after)).toBeCloseTo(before - 1, 6);
		expect(short(give(after, "cargo"))).toBeCloseTo(before - 1, 6);
	});

	test("is untouched by the survivor and the recorder", () => {
		const envelope = quoted(save(holding(LATE)));
		for (const item of ["pod", "recorder"] as const)
			expect(give(envelope, item).world.galaxies[0].deficits).toBe(
				envelope.world.galaxies[0].deficits,
			);
	});

	test("that already recovered gets no surplus", () => {
		const envelope = quoted(save(holding(LATE + 86_400)));
		expect(short(envelope)).toBe(0);
		const after = give(envelope, "cargo");
		expect(after.world.galaxies[0].deficits).toBe(
			envelope.world.galaxies[0].deficits,
		);
		expect(rowOf(after).items.cargo.state).toBe("handed-over");
	});

	test("not yet applied lands one tonne short", () => {
		const early = binding.lossAtS;
		expect(early).toBeLessThan(binding.arrivalAtS);
		const envelope = quoted(save(holding(early)));
		expect(rowOf(envelope).marketAppliedAtS).toBeUndefined();
		const returned = give(envelope, "cargo");
		const settled = {
			...returned,
			world: advanceTo(returned.world, binding.arrivalAtS),
		};
		const untouched = {
			...envelope,
			world: advanceTo(envelope.world, binding.arrivalAtS),
		};
		expect(short(settled)).toBeCloseTo(short(untouched) - 1, 6);
	});
});

describe("the durable commit", () => {
	const harness = () => {
		let live = quoted(save(holding(LATE)));
		const backend = memorySaveBackend();
		const store = new SaveStore({
			backend,
			locks: memorySlotLocks(),
			schedule: () => () => {},
			slot: "handoff",
			current: () => live,
		});
		const commit = (item: ShipmentItem, txSeq = live.commander.txSeq) =>
			store.commit({
				txSeq,
				checkpoint: true,
				apply: (envelope) => give(envelope, item),
				adopt: (committed) => {
					live = committed;
				},
			});
		return {
			backend,
			commit,
			get live() {
				return live;
			},
		};
	};

	test("a failed save moves nothing and a retry pays once", async () => {
		const h = harness();
		const before = h.live;
		h.backend.failNextWrite();
		expect(await h.commit("cargo")).toBe("failed");
		expect(h.live).toBe(before);
		expect(await h.commit("cargo")).toBe("committed");
		const credits = h.live.commander.state.credits;
		expect(credits).toBeCloseTo(
			before.commander.state.credits + rowOf(before).claim!.rewardCr,
			6,
		);
		expect(await h.commit("cargo", before.commander.txSeq)).toBe("stale");
		expect(h.live.commander.state.credits).toBe(credits);
		const stored = parseSave((await h.backend.raw("handoff", "lastDocked"))!);
		expect(stored.commander.state.credits).toBe(credits);
		expect(rowOf(stored).items.cargo.state).toBe("handed-over");
	});

	test("death keeps committed handovers and reverts the rest to the launch", () => {
		const docked = quoted(save(holding(LATE, ["pod", "cargo"])));
		const launch = give(docked, "cargo");
		const dying = structuredClone(launch);
		rowOf(dying).items.recorder.state = "held";
		const restored = holdingsAfterDeath(
			launch.commander,
			dying,
			"destroyed",
			undefined,
			launch.world,
		);
		const row = restored.world.galaxies[0].missingShipments[0]!;
		expect(row.items.cargo.state).toBe("handed-over");
		expect(row.items.pod.state).toBe("held");
		expect(row.items.recorder.state).toBe("wreck");
		expect(row.claim).toEqual(rowOf(docked).claim!);
		expect(reload(restored).world.galaxies[0].missingShipments[0]).toEqual(row);
	});
});

describe("the automatic rescue", () => {
	const other = generateGalaxy(47, 1);
	const reserveOther = (world: WorldState): WorldState => {
		for (const system of other.systems) {
			const actors = buildHaulerPlans(other, system.index, (i) =>
				generateContents(other.systems[i]),
			).map((p) => p.actor);
			const next = reserveMissingShipment(world, system, actors);
			if (next !== world) return next;
		}
		throw new Error("no freighter to lose in galaxy 1");
	};
	const both = reserveOther(reserved);
	const BOTH_LOST =
		Math.max(
			binding.completedAtS,
			both.galaxies[1].missingShipments[0]!.binding.completedAtS,
		) + 60;
	const twoIncidents = (): WorldState => {
		let world = advanceTo(both, BOTH_LOST);
		for (const galaxyIndex of [0, 1])
			world = identifyMissingShipment(
				world,
				galaxyIndex,
				incidentIdOf(world, galaxyIndex),
				BOTH_LOST,
				"visual identification",
			);
		world = structuredClone(world);
		for (const env of world.galaxies.slice(0, 2))
			env.missingShipments[0]!.items.pod.state = "held";
		return world;
	};

	const queueOver = (
		store: ReturnType<StationCommitHost["saveStore"]>,
	): ShipmentHandoverQueue =>
		new ShipmentHandoverQueue(
			new StationCommits({ saveStore: () => store, docked: () => true }),
		);

	const visit = () => {
		let live = save(twoIncidents());
		const backend = memorySaveBackend();
		const store = new SaveStore({
			backend,
			locks: memorySlotLocks(),
			schedule: () => () => {},
			slot: "rescue",
			current: () => live,
		});
		const commits = new StationCommits({
			saveStore: () => store,
			docked: () => true,
		});
		const queue = new ShipmentHandoverQueue(commits);
		const writes: { galaxy: number; done: Promise<unknown> }[] = [];
		const frame = (
			at: ShipmentPort | null = elsewhere,
			txSeq = live.commander.txSeq,
		) => {
			const rescue = queue.nextRescue(live.world, at, BOTH_LOST);
			if (!rescue) return;
			commits.txSeq = txSeq;
			const done = queue.write(rescue, {
				apply: (envelope) => handOverEnvelope(envelope, rescue),
				adopt: (committed) => {
					live = committed;
				},
			})!;
			writes.push({ galaxy: rescue.galaxy, done });
		};
		const pods = () =>
			live.world.galaxies
				.slice(0, 2)
				.map((env) => env.missingShipments[0]!.items.pod.state);
		return { backend, commits, queue, writes, frame, pods };
	};

	test("lands every survivor aboard, one save at a time", async () => {
		const v = visit();
		v.frame();
		v.frame();
		expect(v.writes.map((w) => w.galaxy)).toEqual([0]);
		expect(v.queue.saving).toBe(true);
		expect(await v.writes[0].done).toBe("committed");
		expect(v.queue.saving).toBe(false);
		v.frame();
		expect(v.writes.map((w) => w.galaxy)).toEqual([0, 1]);
		expect(await v.writes[1].done).toBe("committed");
		v.frame();
		expect(v.writes).toHaveLength(2);
		expect(v.pods()).toEqual(["handed-over", "handed-over"]);
	});

	test("a failed save waits for the next visit, but the other pod is still tried", async () => {
		const v = visit();
		v.backend.failNextWrite();
		v.frame();
		expect(await v.writes[0].done).toBe("failed");
		v.frame();
		expect(await v.writes[1].done).toBe("committed");
		v.frame();
		expect(v.writes.map((w) => w.galaxy)).toEqual([0, 1]);
		expect(v.pods()).toEqual(["held", "handed-over"]);
		v.frame(null);
		v.frame();
		expect(await v.writes[2].done).toBe("committed");
		expect(v.pods()).toEqual(["handed-over", "handed-over"]);
	});

	test("a stale save is tried again in the same visit", async () => {
		const v = visit();
		v.frame(elsewhere, 99);
		expect(await v.writes[0].done).toBe("stale");
		v.frame();
		expect(v.writes.map((w) => w.galaxy)).toEqual([0, 0]);
		expect(await v.writes[1].done).toBe("committed");
	});

	test("a stale recorder save does not reopen a failed rescue", async () => {
		const v = visit();
		v.backend.failNextWrite();
		v.frame();
		expect(await v.writes[0].done).toBe("failed");
		v.commits.txSeq = 99;
		expect(
			await v.queue.write(
				{ galaxy: 0, incidentId: ID, item: "recorder", port: elsewhere },
				{ apply: (envelope) => envelope, adopt() {} },
			),
		).toBe("stale");
		v.frame();
		v.frame();
		expect(v.writes.map((w) => w.galaxy)).toEqual([0, 1]);
		await v.writes[1].done;
	});

	test("a save that throws frees the queue", async () => {
		const queue = queueOver({
			commit: () => Promise.reject(new Error("retired")),
			commitUnsettled: false,
		});
		const transfer = queue.nextRescue(twoIncidents(), elsewhere, BOTH_LOST)!;
		await expect(
			queue.write(transfer, { apply: (envelope) => envelope, adopt() {} }),
		).rejects.toThrow("retired");
		expect(queue.saving).toBe(false);
	});

	test("a game that cannot save writes nothing and stays free", () => {
		const queue = queueOver(null);
		const transfer = queue.nextRescue(twoIncidents(), elsewhere, BOTH_LOST)!;
		expect(
			queue.write(transfer, { apply: (envelope) => envelope, adopt() {} }),
		).toBeNull();
		expect(queue.saving).toBe(false);
	});

	test("a hostile port is offered nobody", () => {
		const queue = queueOver(null);
		const hostile = { ...elsewhere, hostile: true };
		expect(queue.nextRescue(twoIncidents(), hostile, BOTH_LOST)).toBeNull();
	});
});

test("a handover is a Holdings act that pays, and a refusal moves nothing", () => {
	const envelope = quoted(save(holding(LATE)));
	const holdings = {
		commander: envelope.commander.state,
		requests: envelope.commander.requests,
		ladders: envelope.commander.ladders,
		ladderPending: { combat: 0, systems: [] },
	};
	const event = (at: ShipmentPort) => ({
		kind: "shipment" as const,
		transfer: {
			galaxy: 0,
			incidentId: ID,
			item: "cargo" as const,
			port: at,
		},
		at: LATE,
	});
	const paid = applyHoldEvent(holdings, envelope.world, event(refinery));
	expect(paid.holdings.commander.credits).toBeCloseTo(
		holdings.commander.credits + rowOf(envelope).claim!.rewardCr,
		6,
	);
	expect(paid.kind).toBe("shipment");
	expect(paid.signals).toEqual({
		hullChanged: null,
		message: "Handover saved. The report records the outcome.",
		readied: true,
	});
	const before = { holdings, world: envelope.world };
	expect(adoptEffects("shipment", before, paid)).toEqual({
		save: true,
		consoleRevision: true,
		requestRevision: true,
		redraw: true,
	});
	expect(adoptEffects("shipment", before, before)).toEqual({
		save: false,
		consoleRevision: false,
		requestRevision: true,
		redraw: true,
	});
	const refused = applyHoldEvent(holdings, envelope.world, event(elsewhere));
	expect(refused.holdings).toBe(holdings);
	expect(refused.world).toBe(envelope.world);
	expect(refused.signals.message).toBe(
		"Only the refinery that reported the loss can take this.",
	);
});

describe("the report's exact words", () => {
	const to = contents.stations.find((s) => s.id === binding.to)!.name;
	const good = binding.good;
	const pod = () =>
		holding(LATE).galaxies[0].missingShipments[0]!.items.pod.name;
	const observed = `Observed: lost at ${binding.lossAtS.toFixed(0)} s to incoming fire; identification damaged. Not recorded: the attacker or the bearing of the attack.`;

	test("held items name what to do with each", () => {
		const envelope = quoted(save(holding(LATE)));
		const reward = rowOf(envelope).claim!.rewardCr.toFixed(2);
		expect(report(envelope)).toEqual({
			incidentId: `0:${binding.key}:${binding.instance}:${binding.voyage}`,
			lines: [
				`${pod()} is aboard in a sealed pod. Dock at a lawful, operational station to land them.`,
				`1 t of claimed ${good} is aboard. Return it to ${to}. Salvage reward: ${reward} Cr`,
				`The flight recorder is aboard. Submit it to ${to}.`,
			],
			actions: (
				[
					["pod", "Transfer survivor"],
					["cargo", `Return claimed ${good}`],
					["recorder", "Submit flight recorder"],
					["recording-copy", "Copy flight recording"],
				] as const
			).map(([item, label]) => ({
				item,
				galaxy: 0,
				incidentId: `0:${binding.key}:${binding.instance}:${binding.voyage}`,
				label,
			})),
		});
		expect(report(save(holding(LATE))).lines[1]).toBe(
			`1 t of claimed ${good} is aboard. Return it to ${to}.`,
		);
	});

	test("handed items record the outcome while one is left", () => {
		const start = quoted(save(holding(LATE)));
		const reward = rowOf(start).claim!.rewardCr.toFixed(2);
		const handed = give(give(start, "pod"), "cargo");
		expect(report(handed).lines).toEqual([
			`${pod()} arrived safely at ${to}.`,
			`1 t of ${good} returned to ${to}. Salvage reward: ${reward} Cr, paid.`,
			`The flight recorder is aboard. Submit it to ${to}.`,
		]);
		expect(report(give(start, "recorder")).lines[2]).toBe(
			`Flight recorder submitted to ${to}. ${observed}`,
		);
		delete rowOf(handed).claim;
		delete rowOf(handed).rescue;
		expect(report(handed).lines.slice(0, 2)).toEqual([
			`${pod()} arrived safely.`,
			`1 t of ${good} returned to ${to}.`,
		]);
	});

	test("one recovered item lists the two still at the wreck", () => {
		expect(report(save(holding(LATE, ["recorder"]))).lines).toEqual([
			"Still at the wreck: pod.",
			"Still at the wreck: cargo.",
			`The flight recorder is aboard. Submit it to ${to}.`,
		]);
	});

	test("nothing recovered, or no incident, is no report", () => {
		expect(shipmentHandoffs(holding(LATE, []), refinery, LATE)).toEqual([]);
		expect(shipmentHandoffs(newWorld(47), refinery, LATE)).toEqual([]);
	});

	test("each refusal says why", () => {
		const world = holding(LATE);
		const why = (
			item: ShipmentItem,
			at: ShipmentPort,
			from: WorldState = world,
			galaxyIndex = 0,
		) =>
			shipmentTransferRefusal(
				from,
				{
					galaxy: galaxyIndex,
					incidentId: incidentIdOf(world, galaxyIndex),
					item,
					port: at,
				},
				LATE,
			);
		const notRequester =
			"Only the refinery that reported the loss can take this.";
		expect(why("pod", refinery, world, 1)).toBe("That item is not aboard.");
		expect(why("pod", refinery, holding(LATE, []))).toBe(
			"That item is not aboard.",
		);
		expect(why("cargo", { ...refinery, galaxy: 1 })).toBe(notRequester);
		expect(why("cargo", { ...refinery, system: 3 })).toBe(notRequester);
		expect(why("recorder", elsewhere)).toBe(notRequester);
		expect(why("cargo", refinery)).toBe(
			"The refinery has not posted its salvage reward yet.",
		);
		expect(why("recorder", refinery)).toBeNull();
		expect(why("pod", port("no-such-station"))).toBe(
			"This is not a lawful port.",
		);
		expect(why("pod", { ...refinery, hostile: true })).toBe(
			"This port is hostile to you.",
		);
		const wrecked = applyTransition(world, 0, refineryKey, {
			kind: "destroy",
			occurredAt: LATE,
			cause: { causeKind: "pirate-weapons", actorId: "x", playerRole: "none" },
		});
		expect(why("pod", refinery, wrecked)).toBe("This port is not operational.");
	});

	test("no claim is posted while the tonne is still at the wreck", () => {
		const world = structuredClone(holding(LATE));
		world.galaxies[0].missingShipments[0]!.items.cargo.state = "wreck";
		expect(quoteShipmentClaim(world, 0, refinery, LATE, () => HOLD_T)).toBe(
			world,
		);
	});

	test("a claim is not posted without an incident", () => {
		const world = holding(LATE);
		expect(quoteShipmentClaim(world, 1, refinery, LATE, () => HOLD_T)).toBe(
			world,
		);
	});
});

describe("the shortage's edges", () => {
	test("a pilot's own purchases are left alone before the loss lands", () => {
		const envelope = quoted(save(holding(binding.lossAtS)));
		envelope.world.galaxies[0].deficits = {
			[refineryKey]: {
				goods: { [binding.good]: 5 },
				updatedAt: binding.lossAtS / 60,
			},
		};
		expect(give(envelope, "cargo").world.galaxies[0].deficits).toBe(
			envelope.world.galaxies[0].deficits,
		);
	});

	test("a market with no memory is not written", () => {
		const envelope = quoted(save(holding(LATE)));
		envelope.world.galaxies[0].deficits = {};
		expect(give(envelope, "cargo").world.galaxies[0].deficits).toBe(
			envelope.world.galaxies[0].deficits,
		);
	});

	test("a mark stamped later than the handover keeps its time", () => {
		const envelope = quoted(save(holding(LATE)));
		const later = LATE / 60 + 1;
		envelope.world.galaxies[0].deficits[refineryKey].updatedAt = later;
		expect(
			give(envelope, "cargo").world.galaxies[0].deficits[refineryKey].updatedAt,
		).toBe(later);
	});

	test("a commander with an account banks the reward from that account", () => {
		const envelope = quoted(save(holding(LATE)));
		envelope.commander.state = changeCash(envelope.commander.state, 500, 500);
		const reward = rowOf(envelope).claim!.rewardCr;
		expect(give(envelope, "cargo").commander.ladders.banked.trade).toBeCloseTo(
			500 + reward,
			6,
		);
	});

	test("a commander without one keeps the trade already banked", () => {
		const envelope = quoted(save(holding(LATE)));
		delete envelope.commander.state.accounting;
		envelope.commander.ladders.banked.trade = 1000;
		const reward = rowOf(envelope).claim!.rewardCr;
		expect(give(envelope, "cargo").commander.ladders.banked.trade).toBeCloseTo(
			1000 + reward,
			6,
		);
	});
});

describe("the passage home through the handover seam", () => {
	const home = port(binding.from);
	const away = galaxy.systems
		.filter((s) => s.index !== record.index)
		.flatMap((s) =>
			generateContents(s)
				.stations.filter((station) => station.type !== "outpost")
				.map((station) => port(station.id, { system: s.index })),
		)[0];
	const safe = port(
		contents.stations.find(
			(s) => s.type !== "outpost" && s.id !== binding.from,
		)!.id,
	);
	const name = reserved.galaxies[0].missingShipments[0]!.items.pod.name;
	const homeName = contents.stations.find((s) => s.id === binding.from)!.name;
	const landed = () =>
		handOverEnvelope(save(holding(LATE, ["pod"])), {
			galaxy: 0,
			incidentId: ID,
			item: "pod",
			port: safe,
		});
	const press = (
		envelope: SaveEnvelope,
		item:
			| "passage-accept"
			| "passage-decline"
			| "passage-end"
			| "passage-arrive",
		at: ShipmentPort,
		cargo?: number,
	) =>
		applyHoldEvent(
			{
				commander: {
					...envelope.commander.state,
					...(cargo === undefined ? {} : { cargo: { Food: cargo } }),
				},
				requests: envelope.commander.requests,
				ladders: envelope.commander.ladders,
				ladderPending: { combat: 0, systems: [] },
			},
			envelope.world,
			{
				kind: "shipment",
				transfer: { galaxy: 0, incidentId: ID, item, port: at },
				at: LATE,
			},
		);
	const after = (envelope: SaveEnvelope, world: WorldState) => ({
		...envelope,
		world,
	});
	const labels = (envelope: SaveEnvelope, at: ShipmentPort) =>
		shipmentHandoffs(envelope.world, at, LATE, {
			freeT: 5,
			jumpRangeLy: 1000,
		})[0].actions.map((a) => a.label);

	test("each step is labelled, saved and answered", () => {
		const start = landed();
		expect(labels(start, safe)).toEqual([
			"Offer passage home",
			"Decline passage",
		]);
		expect(press(start, "passage-decline", safe).signals.message).toBe(
			`${name} stays safe ashore.`,
		);
		const accepted = press(start, "passage-accept", safe);
		expect(accepted.signals.message).toBe(`${name} is aboard for ${homeName}.`);
		const aboard = after(start, accepted.world);
		expect(custodyTonnesAboard(emptyRequests(), aboard.world)).toBe(1);
		expect(labels(aboard, away)).toEqual(["End passage here"]);
		expect(press(aboard, "passage-end", away).signals.message).toBe(
			`${name} went ashore here. The passage is over.`,
		);
		expect(press(aboard, "passage-arrive", home).signals.message).toBe(
			`${name} is home and has given you a personal introduction.`,
		);
	});

	test("the pilot's free hold decides the accept", () => {
		const start = landed();
		const capacity = 20;
		const refused = press(start, "passage-accept", safe, capacity);
		expect(refused.world).toBe(start.world);
		expect(refused.signals.message).toBe(
			`Hold full: ${name} needs 1 t of free hold.`,
		);
		expect(press(start, "passage-accept", safe, capacity - 1).world).not.toBe(
			start.world,
		);
	});

	test("another pending promise is not a passenger", () => {
		const start = landed();
		const row = rowOf(start);
		row.memory = {
			incidentId: `0:${binding.key}:${binding.instance}:${binding.voyage}`,
			facts: [],
			copies: [],
			contacts: [],
			receipts: [],
			promises: [
				{
					id: "only",
					kind: "exclusive",
					subject: "x",
					beneficiary: "y",
					destination: "z",
					atS: LATE,
					status: "pending",
				},
			],
		};
		expect(custodyTonnesAboard(emptyRequests(), start.world)).toBe(0);
	});
});

test("a recovered wreck shows the passage request alone", () => {
	const items: ShipmentItem[] = ["cargo", "recorder", "pod"];
	const { world } = items.reduce(
		(envelope, item) => give(envelope, item),
		quoted(save(holding(LATE))),
	);
	const pilot = { freeT: 5, jumpRangeLy: 7 };
	expect(shipmentHandoffs(world, refinery, LATE, pilot)[0]).toMatchObject({
		title: "Passage home.",
		lines: [expect.stringContaining("asks for passage home")],
	});
});

test("salvaged items read as lost while another is still aboard", () => {
	const envelope = save(holding(LATE, ["pod"]));
	const lines = (row: MissingShipmentRow) =>
		report({
			...envelope,
			world: withShipment(envelope.world, 0, row),
		}).lines;
	const row = rowOf(envelope);
	const expired = { ...row, timeline: { expiredAtS: LATE } };
	expect(lines(expired).slice(1)).toEqual([
		"Salvagers took the unclaimed wreck: cargo lost.",
		"Salvagers took the unclaimed wreck: recorder lost.",
		`Closed at ${Math.round(LATE)} s: salvagers cleared the wreck. Lost to incoming fire; attacker unidentified.`,
	]);
	expect(lines({ ...row, timeline: undefined }).slice(1)).toEqual([
		"Still at the wreck: cargo.",
		"Still at the wreck: recorder.",
	]);
});

describe("the Journal on a later case", () => {
	const linesOf = (world: WorldState) =>
		shipmentHandoffs(world, null, world.gameTime);
	const refineryNameOf = (it: ReturnType<typeof laterCase>) =>
		generateContents(it.record).stations.find((s) => s.id === it.binding.to)!
			.name;
	const heardOf = (it: ReturnType<typeof laterCase>, world: WorldState) => {
		const { system, to, galaxy } = it.binding;
		const at = Math.max(world.gameTime, shortageDueAtS(it.binding) + 1);
		return recordDestinationReport(
			advanceTo(world, at),
			{ galaxy, system, stationId: to },
			at,
		);
	};

	test("says when help was given, when it is due, and when it arrived", () => {
		const it = laterCase(18);
		const world = it.aided();
		const due = deliveryDueS(it.rowOf(world))!;
		const open = linesOf(world);
		expect(open).toHaveLength(1);
		expect(open[0]).toMatchObject({
			title: "Disabled freighter.",
			actions: [],
		});
		expect(open[0].lines).toEqual([
			`You helped the disabled freighter at ${Math.round(world.gameTime)} s. It is due at ENERGE at ${Math.round(due)} s.`,
		]);
		expect(linesOf(advanceTo(world, due))[0].lines).toEqual([
			"Arrived 1 minute ago: the freighter you helped delivered 13 t of Food to ENERGE.",
		]);
	});

	test("says nothing of a disabled ship while it waits, then that it was towed", () => {
		const it = laterCase(18);
		expect(linesOf(it.found)).toEqual([]);
		const end = it.binding.lossAtS + INCIDENT_WRECK_S;
		expect(linesOf(advanceTo(it.lost, end + 1))).toEqual([]);
		expect(linesOf(advanceTo(it.found, end + 1))[0].lines).toEqual([
			"Closed 1 minute ago: the freighter was found disabled and towed home. Its crew is safe; its cargo was not delivered.",
		]);
	});

	test("a crash recorder names no attacker once it is handed in", () => {
		const it = laterCase(24);
		const world = structuredClone(it.found);
		it.rowOf(world).items.recorder.state = "handed-over";
		expect(linesOf(heardOf(it, world))[0].lines).toContain(
			`Flight recorder submitted to ${refineryNameOf(it)}. Observed: lost at ${it.binding.lossAtS.toFixed(0)} s in a collision; identification damaged. No attacker is recorded.`,
		);
	});

	test("names a collision only to a pilot who saw the hull", () => {
		const it = laterCase(24);
		const end = it.binding.lossAtS + INCIDENT_WRECK_S;
		const last = (world: WorldState) =>
			linesOf(advanceTo(heardOf(it, world), end + 1))[0].lines;
		expect(last(it.found)).toContain(
			"Closed 1 minute ago: salvagers cleared the wreck. Lost in a collision; no attacker recorded.",
		);
		expect(last(it.lost)).toContain(
			"Closed 1 minute ago: the freighter was never found. Cause unknown.",
		);
	});
});
