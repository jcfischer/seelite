import { describe, expect, test } from "bun:test";
import { carrierKey } from "../src/carrier-key";
import { readDeficit } from "../src/deficits";
import { generateGalaxy } from "../src/galaxy";
import { holdingsAfterDeath } from "../src/holdings";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import { SALVAGE_PAY_FACTOR, salvageItemPrice } from "../src/jobs";
import {
	handOverEnvelope,
	quoteShipmentClaim,
	type ShipmentItem,
	type ShipmentPort,
	shipmentHandoffs,
	shipmentTransferRefusal,
} from "../src/missing-shipment-handoff";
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
import { generateContents } from "../src/system";
import {
	advanceTo,
	identifyMissingShipment,
	newWorld,
	reserveMissingShipment,
	setLegalHeat,
	setLegalWitnesses,
	type WorldState,
} from "../src/world-state";

const galaxy = generateGalaxy(47, 0);
const record = galaxy.systems[2];
const roster = buildHaulerPlans(galaxy, 2, (i) =>
	generateContents(galaxy.systems[i]),
).map((p) => p.actor);
const reserved = reserveMissingShipment(newWorld(47), record, roster);
const binding = reserved.galaxies[0].missingShipment!.binding;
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
		at,
		"visual identification",
	);
	const world = structuredClone(found);
	for (const item of held)
		world.galaxies[0].missingShipment!.items[item].state = "held";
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
		HOLD_T,
	),
});
const give = (
	envelope: SaveEnvelope,
	item: ShipmentItem,
	at: ShipmentPort = refinery,
) => handOverEnvelope(envelope, { galaxy: 0, item, port: at }, HOLD_T);
const rowOf = (envelope: SaveEnvelope): MissingShipmentRow =>
	envelope.world.galaxies[0].missingShipment!;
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
		expect(report(envelope).lines.at(-1)).toContain("closed");
		for (const item of items) expect(give(envelope, item)).toBe(envelope);
		const later = advanceTo(envelope.world, LATE + 86_400);
		expect(reserveMissingShipment(later, record, roster)).toBe(later);
		expect(later.galaxies[0].missingShipment).toEqual(rowOf(envelope));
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
				{ galaxy: 0, item: "pod", port: refinery },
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
		const launch = quoted(save(holding(LATE)));
		const dying = give(give(launch, "cargo"), "pod");
		const restored = holdingsAfterDeath(
			dying.commander,
			dying,
			"destroyed",
			undefined,
			launch.world,
		);
		const row = restored.world.galaxies[0].missingShipment!;
		expect(row.items.cargo.state).toBe("handed-over");
		expect(row.items.pod.state).toBe("handed-over");
		expect(row.items.recorder.state).toBe("held");
		expect(row.claim).toEqual(rowOf(launch).claim!);
		expect(reload(restored).world.galaxies[0].missingShipment).toEqual(row);
	});
});
