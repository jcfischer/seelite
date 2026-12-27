import { DERELICT_SALVAGER_S } from "../src/derelict-slots";
import {
	memorySaveBackend,
	memorySlotLocks,
	SaveStore,
} from "../src/save-store";
import { StationCommits } from "../src/station-commit";
import { salvageItemPrice } from "../src/jobs";
import { signedMoney } from "../src/exact-amount";
import { commanderHold } from "../src/station-commerce";
import { generateContents } from "../src/system";
import { expect, test } from "bun:test";
import { handOverEnvelope } from "../src/holdings";
import {
	ShipmentHandoverQueue,
	shipmentHandoffs,
	type ShipmentStep,
} from "../src/missing-shipment-handoff";
import {
	newCommanderRecord,
	parseSave,
	serializeSave,
	type SaveEnvelope,
} from "../src/save-envelope";
import { advanceTo, identifyMissingShipment } from "../src/world-state";
import { incident, incidentIdOf } from "./helpers/shipment-incident";

const { reserved, binding, record } = incident(47, 2);
const port = {
	galaxy: 0,
	system: binding.system,
	stationId: binding.to,
	hostile: false,
};
const row = (s: SaveEnvelope) => s.world.galaxies[0].missingShipments[0]!;
function aboard(): SaveEnvelope {
	const at = binding.lossAtS + 60;
	const lost = advanceTo(reserved, at);
	const save = {
		world: identifyMissingShipment(
			lost,
			0,
			incidentIdOf(lost),
			at,
			"visual identification",
		),
		commander: newCommanderRecord("courier", { systemIndex: binding.system }),
	};
	row(save).items.recorder.state = "held";
	return save;
}
const press = (s: SaveEnvelope, item: ShipmentStep) =>
	handOverEnvelope(s, {
		item,
		galaxy: 0,
		incidentId: incidentIdOf(s.world),
		port,
	});
const reload = (s: SaveEnvelope) => parseSave(serializeSave(s));
const report = (s: SaveEnvelope) =>
	shipmentHandoffs(s.world, port, s.world.gameTime)[0];
test("copy a damaged recorder without handing it in", () => {
	const s = aboard();
	expect(report(s).actions.map((a) => a.item)).toContain("recording-copy");
	const copy = reload(press(s, "recording-copy"));
	expect(row(copy).items.recorder.state).toBe("held");
	expect(row(copy).memory?.copies).toEqual(["recording"]);
	expect(report(copy).lines.join(" ")).toContain("incoming fire");
	expect(press(copy, "recording-copy")).toBe(copy);
});
test("two buyers pay for the same observed loss once each across a reload", () => {
	const copy = press(aboard(), "recording-copy");
	const base = row(copy).memory!.recordingCr!;
	const credits = copy.commander.state.credits;
	expect(base).toBe(
		salvageItemPrice(
			{
				system: record,
				station: generateContents(record).stations.find(
					(s) => s.id === binding.to,
				)!,
				holdT: commanderHold(copy.commander.state, 0).capacityT,
				gameTimeMin: copy.world.gameTime / 60,
				deficits: copy.world.galaxies[0].deficits,
			},
			{ kind: "good", id: binding.good, tonnes: 1 },
		),
	);
	const first = reload(press(copy, "recording-merchant"));
	expect(first.commander.state.credits).toBeCloseTo(credits + base, 8);
	const second = reload(press(first, "recording-authority"));
	const authority = Math.floor((base * 10) / 4) / 10;
	expect(authority).toBeGreaterThan(0);
	expect<bigint>(second.commander.state.accounting!.cash).toBe(
		signedMoney.fromNumber(credits) +
			signedMoney.fromNumber(base) +
			signedMoney.fromNumber(authority),
	);
	expect(second.commander.state.credits).toBeCloseTo(
		credits + base + authority,
		8,
	);
	expect(row(second).memory!.receipts.map((r) => [r.buyer, r.paidCr])).toEqual([
		["merchant", base],
		["authority", authority],
	]);
	expect(press(second, "recording-merchant")).toBe(second);
	expect(report(second).lines.join(" ")).toContain("Merchant");
	const erased = reload(press(second, "recording-destroy"));
	expect(row(erased).memory!.copies).toEqual([]);
	expect(row(erased).memory!.receipts).toEqual(row(second).memory!.receipts);
	const duplicate = reload(press(erased, "recording-copy"));
	expect(press(duplicate, "recording-authority")).toBe(duplicate);
});
test("a failed station save leaves cash, custody and knowledge unchanged", async () => {
	const start = press(aboard(), "recording-copy");
	let live = start;
	const backend = memorySaveBackend();
	const store = new SaveStore({
		backend,
		locks: memorySlotLocks(),
		schedule: () => () => {},
		slot: "recording",
		current: () => live,
	});
	const queue = new ShipmentHandoverQueue(
		new StationCommits({ saveStore: () => store, docked: () => true }),
	);
	const sell = () =>
		queue.write(
			{
				galaxy: 0,
				incidentId: incidentIdOf(start.world),
				item: "recording-merchant",
				port,
			},
			{
				apply: (s) => press(s, "recording-merchant"),
				adopt: (s) => {
					live = s;
				},
			},
		);
	backend.failNextWrite();
	expect(await sell()).toBe("failed");
	expect(live).toBe(start);
	expect(row(live).memory!.receipts).toEqual([]);
	expect(await sell()).toBe("committed");
	expect(row(live).memory!.receipts).toHaveLength(1);
});
test("the reference survives re-copying and decays by the age of the loss", () => {
	const copy = press(aboard(), "recording-copy");
	const erased = press(copy, "recording-destroy");
	const after = (n: number) => ({
		...erased,
		world: advanceTo(erased.world, binding.lossAtS + n * DERELICT_SALVAGER_S),
	});
	const day = press(after(1), "recording-copy");
	const base = row(copy).memory!.recordingCr!;
	expect(row(day).memory!.recordingCr).toBe(base);
	expect(row(press(day, "recording-merchant")).memory!.receipts[0].paidCr).toBe(
		Math.floor((base * 10) / 2) / 10,
	);
	const old = press(after(20), "recording-copy");
	expect(report(old).actions.map((a) => a.label)).toContain(
		"Share with merchant for free",
	);
	expect(press(old, "recording-merchant")).toBe(old);
	const free = reload(press(old, "share-merchant"));
	expect(free.commander.state.credits).toBe(old.commander.state.credits);
	expect(row(free).memory!.receipts[0].paidCr).toBe(0);
	expect(press(free, "recording-merchant")).toBe(free);
});
test("unpaid submission informs the merchant but leaves the pilot's copy and other witnesses", () => {
	const copy = press(aboard(), "recording-copy");
	const witness = {
		id: "sighting",
		knower: "Lena",
		source: "Bridge",
		subject: "Mayday",
		atS: binding.lossAtS,
	};
	row(copy).memory!.facts.push(witness);
	const submitted = reload(press(copy, "recorder"));
	expect(press(submitted, "recording-merchant")).toBe(submitted);
	expect(submitted.commander.state.credits).toBe(copy.commander.state.credits);
	const shared = press(submitted, "recording-authority");
	expect(row(shared).memory!.receipts[0].buyer).toBe("authority");
	const erased = reload(press(shared, "recording-destroy"));
	expect(row(erased).memory!.facts).toContainEqual(witness);
	expect(press(erased, "recording-copy")).toBe(erased);
});
test("a hostile port or prior knowledge refuses a sale", () => {
	const copy = press(aboard(), "recording-copy");
	expect(
		handOverEnvelope(copy, {
			galaxy: 0,
			incidentId: incidentIdOf(copy.world),
			port: { ...port, hostile: true },
			item: "recording-merchant",
		}),
	).toBe(copy);
	const m = row(copy).memory!;
	m.facts.push({ ...m.facts[0], id: "prior", knower: "authority" });
	expect(press(copy, "recording-authority")).toBe(copy);
});
test("a save cannot turn damaged evidence into the attacker's identity", () => {
	const copy = press(aboard(), "recording-copy");
	row(copy).memory!.facts[0].subject = "Pirate 99";
	expect(() => reload(copy)).toThrow("incident memory");
});
test("a copy survives closure and a free submission never erases or pays it twice", () => {
	const copy = press(aboard(), "recording-copy");
	const submitted = press(copy, "recorder");
	const closed = reload({
		...submitted,
		world: advanceTo(
			submitted.world,
			binding.lossAtS + DERELICT_SALVAGER_S + 1,
		),
	});
	expect(row(closed).resolvedAtS).toBeDefined();
	expect(report(closed).actions.map((a) => a.item)).toContain(
		"recording-authority",
	);
	const sold = reload(press(closed, "recording-authority"));
	expect(press(sold, "recording-merchant")).toBe(sold);
	expect(report(press(sold, "recording-destroy")).closedAtS).toBeDefined();
});
