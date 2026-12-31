import {
	INCIDENT_MEMORY_LIMIT,
	parseIncidentMemory,
	rememberIncident,
	recordingFact,
	type IncidentPromise,
} from "../src/incident-memory";
import { recordingOffer, recordingLines } from "../src/recording-market";
import { emptyPending } from "../src/ladder";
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
import { applyHoldEvent, handOverEnvelope } from "../src/holdings";
import {
	shipmentTransferRefusal,
	shipmentHandedOver,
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

const parsed = (
	raw: unknown,
	row: Parameters<typeof parseIncidentMemory>[1],
	now: number,
) => parseIncidentMemory(raw, row, now, 47);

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
	expect(report(closed).lines).toContain(
		"Local copy aboard. Identification damaged.",
	);
	expect(report(closed).actions.map((a) => a.item)).toContain(
		"recording-authority",
	);
	const sold = reload(press(closed, "recording-authority"));
	expect(press(sold, "recording-merchant")).toBe(sold);
	expect(report(press(sold, "recording-destroy")).closedAtS).toBeDefined();
});
test("the cockpit offers the exact quote, identifies the buyer and carries no attacker identity", () => {
	const s = aboard();
	const copy = press(s, "recording-copy");
	const m = row(copy).memory!;
	expect(m.facts).toEqual([
		{
			id: "recording",
			knower: "Pilot",
			source: "Flight recorder",
			subject: "incoming fire",
			atS: binding.lossAtS,
		},
	]);
	expect(recordingFact({ ...row(s), cause: "accident" }).subject).toBe(
		"collision",
	);
	expect(report(s).actions.map((a) => a.label)).toContain(
		"Copy flight recording",
	);
	expect(report(copy).actions.map((a) => a.label)).toEqual([
		"Submit flight recorder",
		`Sell copy to merchant · ${m.recordingCr!.toFixed(1)} Cr`,
		`Confirm exclusive sale to merchant · ${(2 * m.recordingCr!).toFixed(1)} Cr`,
		`Sell copy to authority · ${(Math.floor(m.recordingCr! * 5) / 10).toFixed(1)} Cr`,
		"Destroy local copy",
	]);
	expect(recordingLines(row(copy))).toEqual([
		"Local copy aboard. Identification damaged.",
	]);
	const sold = press(press(copy, "recording-authority"), "recording-merchant");
	expect(recordingLines(row(press(sold, "recording-destroy")))).toEqual([
		"Local copy destroyed.",
		...["Authority", "Merchant"].map(
			(b) =>
				`${b} received the recording at ${Math.round(copy.world.gameTime)} s · ${(Math.floor(m.recordingCr! * 5) / 10).toFixed(1)} Cr.`,
		),
	]);
	expect(
		recordingOffer(
			row(copy),
			"recording-merchant",
			binding.lossAtS + DERELICT_SALVAGER_S - 1,
		)?.receipt?.paidCr,
	).toBe(m.recordingCr);
});
test("only Holdings may move the copy, and only at the requester", () => {
	const s = aboard();
	const transfer = {
		item: "recording-copy",
		galaxy: 0,
		incidentId: incidentIdOf(s.world),
		port,
	} as const;
	const at = s.world.gameTime;
	expect(shipmentHandedOver(s.world, transfer, at, 20)).toBe(s.world);
	for (const wrong of [
		{ ...transfer, incidentId: "old" },
		{ ...transfer, port: { ...port, stationId: binding.from } },
	]) {
		expect(shipmentTransferRefusal(s.world, wrong, at)).toBe(
			"Visit the requesting refinery.",
		);
		expect(handOverEnvelope(s, wrong)).toBe(s);
	}
	const { state: commander, requests, ladders } = s.commander;
	const held = { commander, requests, ladders, ladderPending: emptyPending() };
	expect(
		applyHoldEvent(held, s.world, { kind: "shipment", transfer, at }).signals
			.message,
	).toBe("Copy flight recording");
	expect(
		applyHoldEvent(held, s.world, {
			kind: "shipment",
			transfer: { ...transfer, port: { ...port, hostile: true } },
			at,
		}).signals.message,
	).toBe("This port is hostile to you.");
});
test("only the originally dated observation and a positive market quote reload", () => {
	const s = press(aboard(), "recording-copy");
	const r = row(s),
		m = r.memory!;
	const parse = (data: unknown) => parsed(data, r, s.world.gameTime);
	for (const recordingCr of ["1", 0, 0.05, -1, Infinity])
		expect(() => parse({ ...m, recordingCr })).toThrow("incident memory");
	for (const field of [
		{ source: "Unknown" },
		{ knower: "Authority" },
		{ atS: s.world.gameTime },
	]) {
		expect(() => parse({ ...m, facts: [{ ...m.facts[0], ...field }] })).toThrow(
			"incident memory",
		);
	}
	expect(() => parse({ ...m, facts: [], copies: [] })).toThrow(
		"incident memory",
	);
	expect(() =>
		rememberIncident(s.world, 0, m.incidentId, {
			...m,
			recordingCr: m.recordingCr! + 1,
		}),
	).toThrow("incident memory");
	r.items.recorder.state = "wreck";
	expect(() => parse(m)).toThrow("incident memory");
});
test("old memory, unrelated copies and different observations stay independent", () => {
	const s = aboard();
	const r = row(s);
	const prior = {
		...recordingFact(r),
		id: "prior",
		knower: "merchant",
		subject: "Mayday",
	};
	r.memory = {
		incidentId: incidentIdOf(s.world),
		facts: [
			prior,
			{
				...prior,
				id: "earlier",
				subject: "incoming fire",
				atS: s.world.gameTime,
			},
		],
		copies: ["prior"],
		contacts: [],
		receipts: [
			{
				fact: "earlier",
				buyer: "authority",
				paidCr: 0,
				atS: s.world.gameTime,
				exclusive: true,
			},
		],
		promises: [],
	};
	expect(recordingLines(r)).toEqual([]);
	expect(parsed(r.memory, r, s.world.gameTime)).toEqual(r.memory);
	expect(recordingOffer(r, "recording-destroy", s.world.gameTime)).toBeNull();
	const copy = reload(press(s, "recording-copy"));
	const m = row(copy).memory!;
	expect(m.copies).toEqual(["prior", "recording"]);
	expect(
		recordingOffer(row(copy), "recording-merchant", s.world.gameTime)?.receipt
			?.paidCr,
	).toBe(m.recordingCr);
	expect(recordingLines(row(copy))).toHaveLength(1);
	expect(row(press(copy, "recording-destroy")).memory!.copies).toEqual([
		"prior",
	]);
});
test("a full or occupied memory refuses new entries without overwriting an earlier one", () => {
	const copy = press(aboard(), "recording-copy");
	const r = row(copy),
		m = r.memory!;
	const other = { ...m.facts[0], id: "other" };
	const original = { ...m, recordingCr: undefined, copies: [] };
	const canCopy = (facts: typeof m.facts) =>
		recordingOffer(
			{ ...r, memory: { ...original, facts } },
			"recording-copy",
			copy.world.gameTime,
		);
	expect(canCopy([other, ...m.facts])).toBeNull();
	const full = Array.from({ length: INCIDENT_MEMORY_LIMIT }, (_, i) => ({
		...other,
		id: String(i),
	}));
	expect(canCopy(full)).toBeNull();
	expect(canCopy(full.slice(1))).toBeTruthy();
	m.receipts = full.map((f) => ({
		fact: f.id,
		buyer: f.id,
		paidCr: 0,
		atS: copy.world.gameTime,
		exclusive: false,
	}));
	expect(
		recordingOffer(r, "recording-merchant", copy.world.gameTime),
	).toBeNull();
	m.receipts.pop();
	expect(
		recordingOffer(r, "recording-merchant", copy.world.gameTime),
	).toBeTruthy();
});
test("a conflicting promise or a surrendered exclusive copy stops a new sale", () => {
	const copy = press(aboard(), "recording-copy");
	const r = row(copy),
		m = r.memory!;
	const promise: IncidentPromise = {
		kind: "exclusive",
		id: "promise",
		subject: "recording",
		status: "pending",
		beneficiary: "authority",
		atS: copy.world.gameTime,
		destination: "home",
	};
	const canSell = (changes: Partial<IncidentPromise>) =>
		recordingOffer(
			{ ...r, memory: { ...m, promises: [{ ...promise, ...changes }] } },
			"recording-merchant",
			copy.world.gameTime,
		);
	expect(canSell({})).toBeNull();
	for (const changes of [
		{ kind: "passage" },
		{ status: "broken" },
		{ subject: "other" },
		{ beneficiary: "merchant" },
	] as const)
		expect(canSell(changes)).toBeTruthy();
	m.copies = [];
	m.receipts = [
		{
			buyer: "authority",
			fact: "recording",
			exclusive: true,
			atS: copy.world.gameTime,
			paidCr: 1,
		},
	];
	expect(press(copy, "recording-copy")).toBe(copy);
});
test("a buyer disappears immediately and sharing at zero does not touch the account", () => {
	const s = press(aboard(), "recording-copy");
	const event = {
		kind: "shipment" as const,
		at: s.world.gameTime,
		transfer: {
			item: "recording-merchant" as const,
			galaxy: 0,
			incidentId: incidentIdOf(s.world),
			port,
		},
	};
	const { state: commander, requests, ladders } = s.commander;
	const held = { commander, requests, ladders, ladderPending: emptyPending() };
	const sold = applyHoldEvent(held, s.world, event);
	expect(sold.signals.readied).toBe(true);
	expect(
		report({ ...s, world: sold.world }).actions.map((a) => a.item),
	).not.toContain("recording-merchant");
	const at = binding.lossAtS + DERELICT_SALVAGER_S * 20;
	const old = advanceTo(s.world, at);
	const shared = applyHoldEvent(held, old, {
		...event,
		at,
		transfer: { ...event.transfer, item: "share-merchant" },
	});
	expect(shared.world).not.toBe(old);
	expect(shared.holdings).toBe(held);
});
test("even stale local custody cannot pay when transfer refuses an exclusive receipt", () => {
	const copy = press(aboard(), "recording-copy");
	const m = row(copy).memory!;
	m.receipts.push({
		buyer: "authority",
		fact: "recording",
		exclusive: true,
		atS: copy.world.gameTime,
		paidCr: 1,
	});
	expect(() => reload(copy)).toThrow("incident memory");
	const { state: commander, requests, ladders } = copy.commander;
	const held = { commander, requests, ladders, ladderPending: emptyPending() };
	const result = applyHoldEvent(held, copy.world, {
		kind: "shipment",
		at: copy.world.gameTime,
		transfer: {
			item: "recording-merchant",
			galaxy: 0,
			incidentId: incidentIdOf(copy.world),
			port,
		},
	});
	expect(result.holdings).toBe(held);
	expect(result.world).toBe(copy.world);
	expect(result.signals.readied).toBe(false);
});
