import { describe, expect, test } from "bun:test";
import {
	arcAction,
	liveArcNaming,
	liveArcNames,
	MAX_OPEN_ARCS,
	parseArcJournal,
	syncArcRequests,
	type ArcCurrent,
	type JournalArc,
} from "../src/arc-journal";
import { carrierKey } from "../src/carrier-key";
import {
	emptyRequests,
	parseRequests,
	requestsAfterLostHold,
	type RequestsState,
} from "../src/requests";
import {
	parseSave,
	serializeSave,
	SAVE_SCHEMA_VERSION,
} from "../src/save-envelope";
import {
	CommanderCatalog,
	memorySaveBackend,
	memorySlotLocks,
} from "../src/save-store";
import {
	act,
	bindStep,
	envelope,
	finish,
	lead,
	opened,
	sealed,
} from "./helpers/arc-journal";

const roundTrip = (state: RequestsState) => {
	const back = parseSave(serializeSave(envelope(state))).commander.requests;
	expect(back).toStrictEqual(state);
	return back;
};

test("only a live pursuit names its opening job, current step and finished steps", () => {
	const open: JournalArc = {
		status: "open",
		question: "Why?",
		answerPayoutCr: 250,
		finishedStepOfferIds: ["finished"],
		current: { kind: "step", offerId: "step" },
	};
	const dormant: JournalArc = { ...open, status: "dormant" };
	for (const arc of [open, dormant]) {
		const arcs = {
			receipt: {
				status: "answered",
				question: "Past?",
				answer: "Yes",
				stepCount: 1,
			},
			origin: arc,
		} satisfies RequestsState["arcsById"];
		for (const id of ["origin", "step", "finished"]) {
			expect(liveArcNaming(arcs, id)).toBe(arc);
			expect(liveArcNames(arcs, id)).toBe(true);
		}
		for (const id of ["receipt", "absent", "undefined"]) {
			expect(liveArcNaming(arcs, id)).toBeNull();
			expect(liveArcNames(arcs, id)).toBe(false);
		}
	}
	const leadArc: JournalArc = { ...open, current: lead };
	expect(liveArcNaming({ origin: leadArc }, "origin")).toBe(leadArc);
	expect(liveArcNaming({ origin: leadArc }, "finished")).toBe(leadArc);
	expect(liveArcNaming({ origin: leadArc }, "step")).toBeNull();
	expect(liveArcNaming({ origin: leadArc }, "undefined")).toBeNull();
	for (const status of ["answered", "dropped"] as const) {
		const receipt: JournalArc = {
			status,
			question: "Past?",
			answer: "dropped",
			stepCount: 1,
		};
		expect(liveArcNaming({ origin: receipt }, "origin")).toBeNull();
	}
});

test("settling a pursuit keeps an independent tracked job and clears only a carried cursor", () => {
	let state = opened();
	state = finish(state, "done");
	state = act(state, "accept", "running");
	for (const id of [null, "running", "done", "missing", "origin"]) {
		const tracked = { ...state, trackedRequestId: id };
		const result = arcAction(tracked, { kind: "drop", id: "origin" });
		expect(result.ok).toBe(true);
		expect(result.state.trackedRequestId).toBe(id === "running" ? id : null);
		expect(result.state.byId).toBe(state.byId);
		expect(result.state.arcsById.origin.status).toBe("dropped");
	}
	const tracked = { ...state, trackedRequestId: "origin" };
	const advanced = arcAction(tracked, {
		kind: "advance",
		id: "origin",
		current: lead,
	});
	expect(advanced.ok).toBe(true);
	expect(advanced.state.trackedRequestId).toBe("origin");
});

test("a legacy arc keeps absent optional fields absent when parsed", () => {
	const state = opened();
	const parsed = parseArcJournal(state.arcsById, state.byId, 20);
	expect(parsed).toStrictEqual(state.arcsById);
});

test("an unknown arc action cannot fall through to dropping the arc", () => {
	const state = opened();
	const before = structuredClone(state);
	const action = { kind: "unknown", id: "origin" } as unknown as Parameters<
		typeof arcAction
	>[1];
	expect(() => arcAction(state, action)).toThrow(
		"Unknown arc action: [object Object]",
	);
	expect(state).toStrictEqual(before);
});

test.each(["raiders-on-route", "unexplained-shortage"] as const)(
	"the journal preserves the %s question kind and named destination",
	(questionKind) => {
		const state = finish(emptyRequests(), "origin");
		const current = { ...lead, requesterName: "Port <North>" };
		const result = arcAction(state, {
			kind: "open",
			id: "origin",
			question: "Why?",
			answerPayoutCr: 250,
			questionKind,
			current,
		});
		expect(result.ok).toBe(true);
		expect(result.state.arcsById.origin).toEqual({
			status: "open",
			kind: questionKind,
			question: "Why?",
			answerPayoutCr: 250,
			finishedStepOfferIds: [],
			current,
		});
		roundTrip(result.state);
	},
);

test.each(["", " ", 4, null])(
	"the journal refuses invalid lead destination %j",
	(requesterName) => {
		expect(() =>
			parseArcJournal(
				{
					origin: {
						...opened().arcsById.origin,
						current: { ...lead, requesterName },
					},
				},
				opened().byId,
				20,
			),
		).toThrow("save: invalid arc journal: lead destination name must be text");
	},
);

test.each(["", "unknown", 4, null])(
	"the journal refuses invalid question kind %j",
	(kind) => {
		expect(() =>
			parseArcJournal(
				{ origin: { ...opened().arcsById.origin, kind } },
				opened().byId,
				20,
			),
		).toThrow("save: invalid arc journal: unknown arc question kind");
	},
);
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
	expect(SAVE_SCHEMA_VERSION).toBe(25);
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
		expect(stored).toMatchObject({ saveSchemaVersion: 25 });
		expect(parseSave(stored).commander.requests.arcsById).toEqual({});
	}
});

test("arc lead, bound step, cancellation, reacceptance and answer all round trip", () => {
	let state = bindStep(roundTrip(opened()), "origin", "step-1");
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
	state = bindStep(state, "origin", "step-2");
	state = act(state, "deliver", "step-2");
	state = act(state, "report", "step-2");
	const answer = arcAction(state, {
		kind: "answer",
		id: "origin",
		answer: "The route is supplied again.",
	});
	expect(answer.ok).toBe(true);
	expect(answer.payoutCr).toBe(250);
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
	expect(repeat.payoutCr).toBe(0);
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
	expect(refused.message).toMatch(/3.*pursuits/i);
	expect(refused.state).toBe(state);
	expect(JSON.stringify(state)).toBe(before);
	state = bindStep(state, "a", "step");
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
	let state = bindStep(opened(), "origin", "step");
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
	state = bindStep(state, "origin", "step");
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

const ARC = "save: invalid arc journal: ";
const journal = () => {
	let state = finish(emptyRequests(), "origin");
	state = finish(state, "done");
	state = finish(state, "done2");
	state = act(state, "accept", "acc");
	state = act(state, "accept", "cxl");
	state = act(state, "cancel", "cxl");
	return state;
};
type LiveArc = Extract<JournalArc, { current: ArcCurrent }>;
type ReceiptArc = Extract<JournalArc, { status: "answered" | "dropped" }>;
const liveBase = (): LiveArc => ({
	status: "open",
	question: "Why?",
	answerPayoutCr: 250,
	finishedStepOfferIds: [],
	current: structuredClone(lead),
});
const receiptBase = (): ReceiptArc => ({
	status: "answered",
	question: "Why?",
	answer: "Because.",
	stepCount: 2,
});
const liveArc = (patch: Record<string, unknown> = {}): LiveArc => ({
	...liveBase(),
	...patch,
});
const receipt = (patch: Record<string, unknown> = {}): ReceiptArc => ({
	...receiptBase(),
	...patch,
});
const parse = (arcs: unknown, byId = journal().byId) =>
	parseArcJournal(arcs, byId, 20);
const refusal = (arcs: unknown) => {
	try {
		parse(arcs);
	} catch (error) {
		return (error as Error).message;
	}
	return "accepted";
};

test("the journal fixture holds completed, accepted and cancelled requests", () => {
	const { byId } = journal();
	expect(byId.origin.status).toBe("completed");
	expect(byId.done.status).toBe("completed");
	expect(byId.acc.status).toBe("accepted");
	expect(byId.cxl.status).toBe("cancelled");
});

test("a valid journal parses to equal arcs, with zero bonus, zero steps and a clock-time lead", () => {
	const arcs: Record<string, JournalArc> = {
		origin: liveArc({
			answerPayoutCr: 0,
			finishedStepOfferIds: ["done", "done2"],
			current: { ...lead, observedAt: 0 },
		}),
		r: receipt({ stepCount: 0 }),
		d: {
			status: "dropped",
			question: "Gone?",
			answer: "dropped",
			stepCount: 1,
		},
	};
	expect(parse(arcs)).toEqual(arcs);
	expect(parse({})).toEqual({});
});

test("a parsed station keeps its galaxy index and canonical carrier key", () => {
	const requester = {
		galaxyIndex: 7,
		carrierKey: carrierKey(255, "station-trade"),
	};
	const parsed = parse({
		origin: liveArc({ current: { ...lead, requester } }),
	});
	expect(parsed.origin).toMatchObject({ current: { requester } });
});

test.each([
	["a string map", "journal", "expected an arc record or map"],
	["a number map", 5, "expected an arc record or map"],
	["an array map", [], "expected an arc record or map"],
	["a null map", null, "expected an arc record or map"],
	["a string arc", { origin: "arc" }, "expected an arc record or map"],
	["an array arc", { origin: [] }, "expected an arc record or map"],
	["an empty id", { "": receipt() }, "arc needs an id and question"],
	["a whitespace id", { " ": receipt() }, "arc needs an id and question"],
	[
		"an empty question",
		{ r: receipt({ question: "" }) },
		"arc needs an id and question",
	],
	[
		"a blank question",
		{ r: receipt({ question: "  " }) },
		"arc needs an id and question",
	],
	[
		"a numeric question",
		{ r: receipt({ question: 5 }) },
		"arc needs an id and question",
	],
	[
		"a missing question",
		{ r: { status: "answered", answer: "a", stepCount: 1 } },
		"arc needs an id and question",
	],
	[
		"a receipt with an extra field",
		{ r: { ...receipt(), extra: 1 } },
		"unexpected or missing arc fields",
	],
	[
		"a receipt with a renamed field",
		{ r: { status: "answered", question: "Why?", answer: "a", steps: 1 } },
		"unexpected or missing arc fields",
	],
	[
		"a receipt with a blank answer",
		{ r: receipt({ answer: " " }) },
		"receipt needs an answer and a whole step count",
	],
	[
		"a receipt with a numeric answer",
		{ r: receipt({ answer: 5 }) },
		"receipt needs an answer and a whole step count",
	],
	[
		"a receipt with a string step count",
		{ r: receipt({ stepCount: "2" }) },
		"receipt needs an answer and a whole step count",
	],
	[
		"a receipt with a fractional step count",
		{ r: receipt({ stepCount: 1.5 }) },
		"receipt needs an answer and a whole step count",
	],
	[
		"a receipt with a negative step count",
		{ r: receipt({ stepCount: -1 }) },
		"receipt needs an answer and a whole step count",
	],
	[
		"a receipt with an unsafe step count",
		{ r: receipt({ stepCount: 2 ** 53 }) },
		"receipt needs an answer and a whole step count",
	],
	[
		"a dropped receipt with an answer",
		{ r: receipt({ status: "dropped" }) },
		"dropped receipt must say dropped",
	],
	[
		"an unknown status",
		{ origin: liveArc({ status: "mystery" }) },
		"unknown arc status mystery",
	],
	[
		"a live arc with an extra field",
		{ origin: { ...liveArc(), extra: 1 } },
		"unexpected or missing arc fields",
	],
	[
		"a live arc with no request",
		{ nowhere: liveArc() },
		"arc id must name its reported opening job",
	],
	[
		"a live arc on an unreported job",
		{ acc: liveArc() },
		"arc id must name its reported opening job",
	],
	[
		"a negative bonus",
		{ origin: liveArc({ answerPayoutCr: -1 }) },
		"answer bonus must be finite and nonnegative",
	],
	[
		"an infinite bonus",
		{ origin: liveArc({ answerPayoutCr: Infinity }) },
		"answer bonus must be finite and nonnegative",
	],
	[
		"a string bonus",
		{ origin: liveArc({ answerPayoutCr: "5" }) },
		"answer bonus must be finite and nonnegative",
	],
	[
		"a string step list",
		{ origin: liveArc({ finishedStepOfferIds: "done" }) },
		"finished step ids must be a list",
	],
	[
		"an object step list",
		{ origin: liveArc({ finishedStepOfferIds: {} }) },
		"finished step ids must be a list",
	],
	[
		"a blank finished step",
		{ origin: liveArc({ finishedStepOfferIds: [""] }) },
		"finished step must name a distinct completed request in byId",
	],
	[
		"an absent finished step",
		{ origin: liveArc({ finishedStepOfferIds: ["absent"] }) },
		"finished step must name a distinct completed request in byId",
	],
	[
		"an unreported finished step",
		{ origin: liveArc({ finishedStepOfferIds: ["acc"] }) },
		"finished step must name a distinct completed request in byId",
	],
	[
		"a repeated finished step",
		{ origin: liveArc({ finishedStepOfferIds: ["done", "done"] }) },
		"finished step must name a distinct completed request in byId",
	],
	[
		"a string pointer",
		{ origin: liveArc({ current: "lead" }) },
		"expected an arc record or map",
	],
	[
		"an unknown pointer kind",
		{ origin: liveArc({ current: { ...lead, kind: "beacon" } }) },
		"unknown current arc pointer kind",
	],
	[
		"a step pointer with an extra field",
		{
			origin: liveArc({ current: { kind: "step", offerId: "acc", extra: 1 } }),
		},
		"unexpected or missing arc fields",
	],
	[
		"a blank step pointer",
		{ origin: liveArc({ current: { kind: "step", offerId: " " } }) },
		"current step is not in byId",
	],
	[
		"an absent step pointer",
		{ origin: liveArc({ current: { kind: "step", offerId: "absent" } }) },
		"current step is not in byId",
	],
	[
		"a finished step pointer",
		{
			origin: liveArc({
				finishedStepOfferIds: ["done"],
				current: { kind: "step", offerId: "done" },
			}),
		},
		"current step is already finished",
	],
	[
		"an open arc on a cancelled step",
		{ origin: liveArc({ current: { kind: "step", offerId: "cxl" } }) },
		"arc status disagrees with its current step",
	],
	[
		"a dormant arc on an accepted step",
		{
			origin: liveArc({
				status: "dormant",
				current: { kind: "step", offerId: "acc" },
			}),
		},
		"arc status disagrees with its current step",
	],
	[
		"a dormant arc on a lead",
		{ origin: liveArc({ status: "dormant" }) },
		"dormant arc needs a cancelled step",
	],
	[
		"a lead with an extra field",
		{ origin: liveArc({ current: { ...lead, extra: 1 } }) },
		"unexpected or missing arc fields",
	],
	[
		"a lead with a blank source",
		{ origin: liveArc({ current: { ...lead, source: " " } }) },
		"lead needs a source and an observation time within the game clock",
	],
	[
		"a lead with a string time",
		{ origin: liveArc({ current: { ...lead, observedAt: "1" } }) },
		"lead needs a source and an observation time within the game clock",
	],
	[
		"a lead with a NaN time",
		{ origin: liveArc({ current: { ...lead, observedAt: Number.NaN } }) },
		"lead needs a source and an observation time within the game clock",
	],
	[
		"a lead with a negative time",
		{ origin: liveArc({ current: { ...lead, observedAt: -1 } }) },
		"lead needs a source and an observation time within the game clock",
	],
	[
		"a lead from the future",
		{ origin: liveArc({ current: { ...lead, observedAt: 21 } }) },
		"lead needs a source and an observation time within the game clock",
	],
])("the arc parser refuses %s by reason", (_, arcs, reason) => {
	expect(refusal(arcs)).toBe(ARC + reason);
});

const MALFORMED = "malformed lead station reference";
test.each([
	["a string station", "0:station-trade", "expected an arc record or map"],
	[
		"a station with an extra field",
		{ galaxyIndex: 0, carrierKey: "3:station-trade", extra: 1 },
		"unexpected or missing arc fields",
	],
	[
		"a string galaxy",
		{ galaxyIndex: "0", carrierKey: "3:station-trade" },
		MALFORMED,
	],
	[
		"a fractional galaxy",
		{ galaxyIndex: 1.5, carrierKey: "3:station-trade" },
		MALFORMED,
	],
	[
		"a negative galaxy",
		{ galaxyIndex: -1, carrierKey: "3:station-trade" },
		MALFORMED,
	],
	[
		"galaxy eight",
		{ galaxyIndex: 8, carrierKey: "3:station-trade" },
		MALFORMED,
	],
	["a numeric key", { galaxyIndex: 0, carrierKey: 3 }, MALFORMED],
	[
		"a listed key",
		{ galaxyIndex: 0, carrierKey: ["3:station-trade"] },
		MALFORMED,
	],
	[
		"a key with no system",
		{ galaxyIndex: 0, carrierKey: "station-trade" },
		MALFORMED,
	],
	[
		"system 256",
		{ galaxyIndex: 0, carrierKey: "256:station-trade" },
		MALFORMED,
	],
	[
		"a zero-padded system",
		{ galaxyIndex: 0, carrierKey: "03:station-trade" },
		MALFORMED,
	],
	["a planet carrier", { galaxyIndex: 0, carrierKey: "3:planet-1" }, MALFORMED],
])("the arc parser refuses a lead naming %s", (_, requester, reason) => {
	expect(
		refusal({ origin: liveArc({ current: { ...lead, requester } }) }),
	).toBe(ARC + reason);
});

test("syncing a journal that needs no change returns the same state", () => {
	const state = bindStep(opened(), "origin", "step");
	expect(syncArcRequests(state)).toBe(state);
	const lone = opened();
	expect(syncArcRequests(lone)).toBe(lone);
});

test("syncing changes only the arcs whose bound step changed and keeps every other arc", () => {
	let state = finish(emptyRequests(), "a");
	state = finish(state, "b");
	state = act(state, "accept", "cxl");
	state = act(state, "cancel", "cxl");
	state = act(state, "accept", "acc");
	const crafted: RequestsState = {
		...state,
		arcsById: {
			a: liveArc({ current: { kind: "step", offerId: "cxl" } }),
			b: liveArc({ current: { kind: "step", offerId: "acc" } }),
			c: liveArc({ current: { kind: "step", offerId: "absent" } }),
			d: liveArc(),
			e: receipt(),
		},
	};
	const synced = syncArcRequests(crafted);
	expect(synced).not.toBe(crafted);
	expect(synced.arcsById).toEqual({
		...crafted.arcsById,
		a: {
			...liveArc({ current: { kind: "step", offerId: "cxl" } }),
			status: "dormant",
		},
	});
	expect(Object.keys(synced.arcsById)).toEqual(["a", "b", "c", "d", "e"]);
	expect(crafted.arcsById.a.status).toBe("open");
});

test("a lead arc ignores a request whose id is the word undefined", () => {
	let state = act(emptyRequests(), "accept", "undefined");
	state = act(state, "cancel", "undefined");
	const crafted: RequestsState = {
		...state,
		arcsById: { x: liveArc() },
	};
	expect(syncArcRequests(crafted)).toBe(crafted);
});

test("each successful arc action names itself", () => {
	let state = finish(emptyRequests(), "origin");
	const open = arcAction(state, {
		kind: "open",
		id: "origin",
		question: "Why?",
		answerPayoutCr: 40,
		current: lead,
	});
	expect([open.ok, open.message, open.payoutCr]).toEqual([
		true,
		"Pursuit opened.",
		0,
	]);
	state = act(open.state, "accept", "step");
	const advance = arcAction(state, {
		kind: "advance",
		id: "origin",
		current: { kind: "step", offerId: "step" },
	});
	expect([advance.ok, advance.message, advance.payoutCr]).toEqual([
		true,
		"Pursuit advanced.",
		0,
	]);
	expect(advance.state.arcsById.origin).toEqual({
		status: "open",
		question: "Why?",
		answerPayoutCr: 40,
		finishedStepOfferIds: [],
		current: { kind: "step", offerId: "step" },
	});
	state = finish(advance.state, "step2");
	const answered = arcAction(finish(state, "x"), {
		kind: "drop",
		id: "origin",
	});
	expect([answered.ok, answered.message, answered.payoutCr]).toEqual([
		true,
		"Pursuit given up.",
		0,
	]);
	expect(answered.state.arcsById.origin).toEqual({
		status: "dropped",
		question: "Why?",
		answer: "dropped",
		stepCount: 0,
	});
	const answer = arcAction(opened(), {
		kind: "answer",
		id: "origin",
		answer: " Found it. ",
	});
	expect([answer.ok, answer.message, answer.payoutCr]).toEqual([
		true,
		"Pursuit answered.",
		250,
	]);
	expect(answer.state.arcsById.origin).toMatchObject({
		answer: " Found it. ",
		stepCount: 0,
	});
});

test("arc refusals give their reason and pay nothing", () => {
	const state = opened();
	const cases: [Parameters<typeof arcAction>[1], string][] = [
		[
			{
				kind: "open",
				id: "origin",
				question: "Again?",
				answerPayoutCr: 1,
				current: lead,
			},
			"You are already walking this pursuit.",
		],
		[
			{ kind: "advance", id: "missing", current: lead },
			"Select an open pursuit first.",
		],
		[
			{ kind: "answer", id: "origin", answer: "" },
			"An open pursuit needs an answer.",
		],
		[
			{ kind: "answer", id: "origin", answer: "   " },
			"An open pursuit needs an answer.",
		],
		[
			{
				kind: "advance",
				id: "origin",
				current: { kind: "step", offerId: "absent" },
			},
			`${ARC}current step is not in byId`,
		],
		[
			{ kind: "advance", id: "origin", current: { ...lead, source: "" } },
			`${ARC}lead needs a source and an observation time within the game clock`,
		],
	];
	for (const [action, message] of cases) {
		const result = arcAction(state, action);
		expect(result).toEqual({ state, ok: false, message, payoutCr: 0 });
		expect(result.state).toBe(state);
	}
	const blank = arcAction(finish(emptyRequests(), "o"), {
		kind: "open",
		id: "o",
		question: " ",
		answerPayoutCr: 1,
		current: lead,
	});
	expect(blank.message).toBe(`${ARC}arc needs an id and question`);
});

test("a receipt cannot be continued and an unreported step blocks the arc", () => {
	let state = arcAction(opened(), { kind: "drop", id: "origin" }).state;
	for (const action of [
		{ kind: "advance", id: "origin", current: lead },
		{ kind: "drop", id: "origin" },
	] as const)
		expect(arcAction(state, action).message).toBe(
			"Select an open pursuit first.",
		);
	state = bindStep(opened(), "origin", "step");
	for (const action of [
		{ kind: "advance", id: "origin", current: lead },
		{ kind: "answer", id: "origin", answer: "Early" },
	] as const)
		expect(arcAction(state, action).message).toBe(
			"Report the current step before continuing this pursuit.",
		);
});

test("a fourth open arc is refused by the cap and a dropped slot admits it", () => {
	let state = emptyRequests();
	for (const id of ["a", "b", "c", "d"]) state = finish(state, id);
	for (const id of ["a", "b"]) state = opened(state, id);
	const third = arcAction(state, {
		kind: "open",
		id: "c",
		question: "Third?",
		answerPayoutCr: 1,
		current: lead,
	});
	expect(third.ok).toBe(true);
	const fourth = arcAction(third.state, {
		kind: "open",
		id: "d",
		question: "Fourth?",
		answerPayoutCr: 1,
		current: lead,
	});
	expect(fourth.message).toBe(
		`You already have ${MAX_OPEN_ARCS} pursuits. Answer or give one up first.`,
	);
	expect(MAX_OPEN_ARCS).toBe(3);
	const answered = arcAction(third.state, {
		kind: "answer",
		id: "a",
		answer: "Done",
	}).state;
	expect(
		arcAction(answered, {
			kind: "open",
			id: "d",
			question: "Fourth?",
			answerPayoutCr: 1,
			current: lead,
		}).ok,
	).toBe(true);
});

test("a dormant arc can be dropped but not answered or advanced, and reaccepting reopens it", () => {
	let state = bindStep(opened(), "origin", "step");
	state = act(state, "cancel", "step");
	expect(state.arcsById.origin.status).toBe("dormant");
	expect(
		arcAction(state, { kind: "answer", id: "origin", answer: "No" }).message,
	).toBe("Report the current step before continuing this pursuit.");
	const dropped = arcAction(state, { kind: "drop", id: "origin" });
	expect(dropped.ok).toBe(true);
	expect(dropped.state.arcsById.origin).toEqual({
		status: "dropped",
		question: "Why is the route short of supplies?",
		answer: "dropped",
		stepCount: 0,
	});
	const crafted: RequestsState = {
		...state,
		arcsById: { origin: { ...liveArc(), status: "dormant" } },
	};
	expect(
		arcAction(crafted, { kind: "answer", id: "origin", answer: "No" }),
	).toEqual({
		state: crafted,
		ok: false,
		message: "An open pursuit needs an answer.",
		payoutCr: 0,
	});
});

test("dropping an arc counts its finished steps, including a reported current step", () => {
	let state = bindStep(opened(), "origin", "s1");
	state = act(state, "deliver", "s1");
	state = act(state, "report", "s1");
	const dropped = arcAction(state, { kind: "drop", id: "origin" });
	expect(dropped.state.arcsById.origin).toMatchObject({
		status: "dropped",
		stepCount: 1,
	});
});

test("dropping an arc whose step vanished from the journal still leaves a receipt", () => {
	const state = opened();
	const crafted: RequestsState = {
		...state,
		arcsById: {
			origin: liveArc({ current: { kind: "step", offerId: "gone" } }),
		},
	};
	const dropped = arcAction(crafted, { kind: "drop", id: "origin" });
	expect(dropped.ok).toBe(true);
	expect(dropped.state.arcsById.origin).toEqual({
		status: "dropped",
		question: "Why?",
		answer: "dropped",
		stepCount: 0,
	});
});

describe("a follow-up record (node #1456)", () => {
	const tip: JournalArc = {
		status: "open",
		followUp: { family: "courier", buyer: "merchant" },
		question: "A tip",
		answerPayoutCr: 0,
		finishedStepOfferIds: [],
		current: {
			kind: "lead",
			requester: { galaxyIndex: 0, carrierKey: "1:station-trade" as never },
			source: "someone",
			observedAt: 1,
		},
	};

	test("loads without an opening job, only under a follow-up id and family", () => {
		expect(parseArcJournal({ "followup:a": tip }, {}, 10)).toEqual({
			"followup:a": tip,
		});
		for (const raw of [
			{ a: tip },
			{ "followup:a": { ...tip, followUp: { family: "bounty" } } },
			{ "followup:a": { ...tip, followUp: { family: "courier", buyer: "" } } },
			{
				"followup:a": {
					...tip,
					followUp: { family: "procurement", goodName: " " },
				},
			},
		])
			expect(() => parseArcJournal(raw, {}, 10)).toThrow("unknown follow-up");
		for (const followUp of [
			{ family: "courier", goodName: "Food" },
			{ family: "procurement", goodName: "Food", buyer: "merchant" },
		])
			expect(() =>
				parseArcJournal({ "followup:a": { ...tip, followUp } }, {}, 10),
			).toThrow("unexpected or missing arc fields");
	});

	test("only an untaken tip can be withdrawn", () => {
		const state = {
			...emptyRequests(),
			arcsById: {
				"followup:a": tip,
				plain: { ...tip, followUp: undefined },
				done: {
					status: "answered" as const,
					question: "q",
					answer: "a",
					stepCount: 0,
				},
				"followup:step": {
					...tip,
					current: { kind: "step" as const, offerId: "x" },
				},
			},
		};
		for (const id of ["missing", "plain", "done", "followup:step"])
			expect(arcAction(state, { kind: "withdraw", id })).toEqual({
				state,
				ok: false,
				message: "Only an untaken tip can be withdrawn.",
				payoutCr: 0,
			});
		const gone = arcAction(state, { kind: "withdraw", id: "followup:a" });
		expect(gone).toMatchObject({
			ok: true,
			payoutCr: 0,
			message: "Tip withdrawn.",
		});
		expect(Object.keys(gone.state.arcsById)).toEqual([
			"plain",
			"done",
			"followup:step",
		]);
	});
});
