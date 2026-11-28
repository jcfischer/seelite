import { expect, test } from "bun:test";
import { arcAction, type ArcCurrent } from "../src/arc-journal";
import { carrierKey } from "../src/carrier-key";
import { generateGalaxy } from "../src/galaxy";
import { fnv1a } from "../src/rng";
import {
	emptyRequests,
	parseRequests,
	requestAction,
	requestsAfterLostHold,
	type RequestsState,
} from "../src/requests";
import {
	newCommanderRecord,
	parseSave,
	serializeSave,
	SAVE_SCHEMA_VERSION,
} from "../src/save-envelope";
import {
	CommanderCatalog,
	memorySaveBackend,
	memorySlotLocks,
} from "../src/save-store";
import { newWorld } from "../src/world-state";
import { firstOffer } from "./helpers/job-board";

const { offer } = firstOffer(generateGalaxy(42, 0).systems, "courier");
const ctx = (docked = offer.requester) => ({
	now: 20,
	docked,
	cargo: {},
	holdRoomT: 100,
	standing: "clean" as const,
	equipment: [],
});
const lead: ArcCurrent = {
	kind: "lead",
	requester: offer.requester,
	source: "Station report",
	observedAt: 20,
};
const act = (state: RequestsState, action: string, id: string) => {
	const terms = state.byId[id]?.terms ?? { ...offer, id };
	const result = requestAction(
		state,
		[terms],
		action,
		id,
		ctx(
			action === "deliver" || action === "report"
				? terms.reportAt
				: terms.requester,
		),
	);
	expect(result.ok).toBe(true);
	return result.state;
};
const finish = (state: RequestsState, id: string) => {
	state = act(state, "accept", id);
	state = act(state, "deliver", id);
	return act(state, "report", id);
};
const opened = (state = finish(emptyRequests(), "origin"), id = "origin") => {
	const result = arcAction(state, {
		kind: "open",
		id,
		question: "Why is the route short of supplies?",
		answerPayoutCr: 250,
		current: lead,
	});
	expect(result.ok).toBe(true);
	return result.state;
};
const envelope = (requests: RequestsState) => {
	const world = newWorld(42);
	world.gameTime = 20;
	return { world, commander: { ...newCommanderRecord("courier"), requests } };
};
const roundTrip = (state: RequestsState) => {
	const back = parseSave(serializeSave(envelope(state))).commander.requests;
	expect(back).toEqual(state);
	return back;
};
const sealed = (body: Record<string, unknown>) => ({
	...body,
	integrity: fnv1a(JSON.stringify(body)),
});
const v22 = () => {
	const raw = JSON.parse(
		JSON.stringify(serializeSave(envelope(finish(emptyRequests(), "origin")))),
	);
	const { integrity: _, ...body } = raw;
	body.saveSchemaVersion = 22;
	delete body.commander.requests.arcsById;
	return sealed(body);
};

test("v22 journal gains only an empty arc map, without mutating source bytes", () => {
	const raw = v22();
	const before = JSON.stringify(raw);
	const loaded = parseSave(raw);
	const { arcsById, ...rest } = loaded.commander.requests;
	expect(SAVE_SCHEMA_VERSION).toBe(23);
	expect(arcsById).toEqual({});
	expect(rest).toEqual(JSON.parse(before).commander.requests);
	expect(JSON.stringify(raw)).toBe(before);
	expect(loaded.world).toEqual(
		parseSave(serializeSave(envelope(finish(emptyRequests(), "origin")))).world,
	);
});

test("boot migration retains both v22 records on failed commit, then writes v23 atomically", async () => {
	const backend = memorySaveBackend();
	const raw = v22();
	await backend.write("arc", "live", raw);
	await backend.write("arc", "lastDocked", raw);
	const before = JSON.stringify(await backend.read("arc", "live"));
	const catalog = new CommanderCatalog({ backend, locks: memorySlotLocks() });
	backend.failNextWrite();
	await expect(catalog.prepareForBoot("arc")).rejects.toThrow(
		/original records retained/,
	);
	expect(JSON.stringify(await backend.read("arc", "live"))).toBe(before);
	expect(JSON.stringify(await backend.read("arc", "lastDocked"))).toBe(before);
	await catalog.prepareForBoot("arc");
	for (const kind of ["live", "lastDocked"] as const) {
		const stored = await backend.read("arc", kind);
		expect(stored).toMatchObject({ saveSchemaVersion: 23 });
		expect(parseSave(stored).commander.requests.arcsById).toEqual({});
	}
});

test("arc lead, bound step, cancellation, reacceptance and answer all round trip", () => {
	let state = roundTrip(opened());
	state = act(state, "accept", "step-1");
	state = arcAction(state, {
		kind: "advance",
		id: "origin",
		current: { kind: "step", offerId: "step-1" },
	}).state;
	state = roundTrip(state);
	state = roundTrip(act(state, "cancel", "step-1"));
	expect(state.arcsById.origin.status).toBe("dormant");
	state = roundTrip(act(state, "return-entrusted", "step-1"));
	state = roundTrip(act(state, "accept", "step-1"));
	expect(state.arcsById.origin.status).toBe("open");
	state = act(state, "deliver", "step-1");
	state = roundTrip(act(state, "report", "step-1"));
	state = arcAction(state, {
		kind: "advance",
		id: "origin",
		current: lead,
	}).state;
	state = roundTrip(state);
	expect(state.arcsById.origin).toMatchObject({
		finishedStepOfferIds: ["step-1"],
		answerPayoutCr: 250,
	});
	state = act(state, "accept", "step-2");
	state = arcAction(state, {
		kind: "advance",
		id: "origin",
		current: { kind: "step", offerId: "step-2" },
	}).state;
	state = act(state, "deliver", "step-2");
	state = act(state, "report", "step-2");
	const answer = arcAction(state, {
		kind: "answer",
		id: "origin",
		answer: "The route is supplied again.",
	});
	expect(answer.ok).toBe(true);
	expect(answer.rewardCr).toBe(250);
	state = roundTrip(answer.state);
	expect(state.arcsById.origin).toEqual({
		status: "answered",
		question: "Why is the route short of supplies?",
		answer: "The route is supplied again.",
		stepCount: 2,
	});
	const repeat = arcAction(state, {
		kind: "answer",
		id: "origin",
		answer: "Again",
	});
	expect(repeat.ok).toBe(false);
	expect(repeat.rewardCr).toBe(0);
	expect(repeat.state).toBe(state);
});

test("three unresolved arcs refuse a fourth atomically; drop leaves only a receipt and releases its slot", () => {
	let state = emptyRequests();
	for (const id of ["a", "b", "c", "d"]) state = finish(state, id);
	for (const id of ["a", "b", "c"]) state = opened(state, id);
	const before = JSON.stringify(state);
	const refused = arcAction(state, {
		kind: "open",
		id: "d",
		question: "Fourth?",
		answerPayoutCr: 99,
		current: lead,
	});
	expect(refused.ok).toBe(false);
	expect(refused.message).toMatch(/3.*arcs/i);
	expect(refused.state).toBe(state);
	expect(JSON.stringify(state)).toBe(before);
	state = act(state, "accept", "step");
	state = arcAction(state, {
		kind: "advance",
		id: "a",
		current: { kind: "step", offerId: "step" },
	}).state;
	state = roundTrip(act(state, "cancel", "step"));
	expect(
		arcAction(state, {
			kind: "open",
			id: "d",
			question: "Fourth?",
			answerPayoutCr: 99,
			current: lead,
		}).ok,
	).toBe(false);
	state = roundTrip(arcAction(state, { kind: "drop", id: "a" }).state);
	expect(state.arcsById.a).toEqual({
		status: "dropped",
		question: "Why is the route short of supplies?",
		answer: "dropped",
		stepCount: 0,
	});
	expect(
		arcAction(state, {
			kind: "open",
			id: "d",
			question: "Fourth?",
			answerPayoutCr: 99,
			current: lead,
		}).ok,
	).toBe(true);
});

test.each([
	["missing step", { kind: "step", offerId: "absent" }],
	[
		"bad station",
		{ ...lead, requester: { galaxyIndex: 0, carrierKey: "bad" } },
	],
	[
		"out of bounds system",
		{
			...lead,
			requester: {
				galaxyIndex: 0,
				carrierKey: carrierKey(999, "station-trade"),
			},
		},
	],
	["future lead", { ...lead, observedAt: 21 }],
])("load refuses %s and preserves stored source", async (_, current) => {
	const raw = JSON.parse(JSON.stringify(serializeSave(envelope(opened()))));
	raw.commander.requests.arcsById.origin.current = current;
	const { integrity: _hash, ...body } = raw;
	const broken = sealed(body);
	const backend = memorySaveBackend();
	await backend.write("bad", "live", broken);
	const before = JSON.stringify(broken);
	const catalog = new CommanderCatalog({ backend, locks: memorySlotLocks() });
	expect(() => parseSave(broken)).toThrow(/arc|station/i);
	await expect(
		catalog.prepareForBoot("bad").then((value) => parseSave(value)),
	).rejects.toThrow();
	expect(JSON.stringify(await backend.read("bad", "live"))).toBe(before);
	expect(JSON.stringify(broken)).toBe(before);
});

test.each([
	"unknown-status",
	"missing-finished-step",
	"missing-map",
	"receipt-with-live-data",
])("strict arc parser rejects %s", (fault) => {
	const raw = JSON.parse(JSON.stringify(opened()));
	if (fault === "unknown-status") raw.arcsById.origin.status = "mystery";
	if (fault === "missing-finished-step")
		raw.arcsById.origin.finishedStepOfferIds = ["absent"];
	if (fault === "missing-map") delete raw.arcsById;
	if (fault === "receipt-with-live-data")
		raw.arcsById.origin = {
			...raw.arcsById.origin,
			status: "answered",
			answer: "Done",
			stepCount: 1,
		};
	expect(() => parseRequests(raw, 20)).toThrow(/arc/i);
});

test("strict arc parser rejects excess-cap with otherwise valid opening jobs", () => {
	let state = emptyRequests();
	for (const id of ["a", "b", "c", "d"]) state = finish(state, id);
	for (const id of ["a", "b", "c"]) state = opened(state, id);
	expect(parseRequests(state, 20)).toEqual(state);
	const overCap = {
		...state,
		arcsById: { ...state.arcsById, d: structuredClone(state.arcsById.a) },
	};
	expect(() => parseRequests(overCap, 20)).toThrow(
		"save: invalid arc journal: more than 3 unresolved arcs",
	);
});

test("unknown arc status and nonexistent lead station refuse the envelope without changing stored bytes", async () => {
	for (const fault of ["status", "station"]) {
		const raw = JSON.parse(JSON.stringify(serializeSave(envelope(opened()))));
		if (fault === "status")
			raw.commander.requests.arcsById.origin.status = "unknown";
		else
			raw.commander.requests.arcsById.origin.current.requester = {
				galaxyIndex: 0,
				carrierKey: "0:station-missing",
			};
		const { integrity: _, ...body } = raw;
		const broken = sealed(body);
		const backend = memorySaveBackend();
		await backend.write("arc", "live", broken);
		const original = JSON.stringify(await backend.read("arc", "live"));
		const catalog = new CommanderCatalog({ backend, locks: memorySlotLocks() });
		expect(() => catalog.parseRecord(broken)).toThrow(/arc/i);
		expect(JSON.stringify(await backend.read("arc", "live"))).toBe(original);
	}
});

test("losing the current step's cargo makes the arc dormant and can be saved", () => {
	let state = opened();
	state = act(state, "accept", "step");
	state = arcAction(state, {
		kind: "advance",
		id: "origin",
		current: { kind: "step", offerId: "step" },
	}).state;
	state = roundTrip(requestsAfterLostHold(state).state);
	expect(state.arcsById.origin.status).toBe("dormant");
	state = roundTrip(act(state, "accept", "step"));
	expect(state.arcsById.origin.status).toBe("open");
});

test("refused arc transitions leave their input untouched", () => {
	let state = opened();
	const duplicate = arcAction(state, {
		kind: "open",
		id: "origin",
		question: "Again?",
		answerPayoutCr: 1,
		current: lead,
	});
	expect(duplicate.ok).toBe(false);
	expect(duplicate.state).toBe(state);
	state = act(state, "accept", "step");
	state = arcAction(state, {
		kind: "advance",
		id: "origin",
		current: { kind: "step", offerId: "step" },
	}).state;
	const before = JSON.stringify(state);
	for (const action of [
		{ kind: "advance", id: "origin", current: lead },
		{ kind: "answer", id: "origin", answer: "Premature" },
	] as const) {
		const result = arcAction(state, action);
		expect(result.ok).toBe(false);
		expect(result.state).toBe(state);
		expect(JSON.stringify(state)).toBe(before);
	}
});

test("a legacy journal carrying arcsById is refused rather than overwritten", () => {
	const raw = JSON.parse(JSON.stringify(v22()));
	raw.commander.requests.arcsById = {};
	const { integrity: _, ...body } = raw;
	expect(() => parseSave(sealed(body))).toThrow(/legacy.*arcsById/);
});
