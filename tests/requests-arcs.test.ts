import { describe, expect, test } from "bun:test";
import {
	arcAfterReport,
	arcsOnDock,
	leadsAt,
	messageText,
} from "../src/arc-play";
import type { JournalArc } from "../src/arc-journal";
import type { ArcWorld } from "../src/arcs";
import { carrierKey, systemIndexOfKey } from "../src/carrier-key";
import { recordTrade } from "../src/deficits";
import { DERELICT_SALVAGER_S } from "../src/derelict-slots";
import { marketStationOf } from "../src/market";
import { newCommander, transactAtStation } from "../src/station-commerce";
import { generateGalaxy } from "../src/galaxy";
import { HULL_SPECS, PLAYER_BASELINE_HULL } from "../src/hull";
import {
	bindJobs,
	canPostJobs,
	deliveryCandidates,
	type JobOffer,
	BOUNTY_EQUIPMENT,
	NO_EXCLUDED_STATION,
} from "../src/jobs";
import { bountyTargetOf } from "../src/pirate-relay";
import {
	emptyRequests,
	recordKill,
	type RequestsState,
	requestAction,
	settledAt,
} from "../src/requests";
import { generateContents } from "../src/system";
import { newWorld } from "../src/world-state";

const BASE = 0x5ee11e;
const JUMP = HULL_SPECS[PLAYER_BASELINE_HULL].tankLy;
const HOLD = HULL_SPECS[PLAYER_BASELINE_HULL].holdT;

const ref = (k: string) => ({ galaxyIndex: 0, carrierKey: k as never });

const build = (seed: number) => {
	const galaxy = generateGalaxy(seed, 0);
	const env = newWorld(seed).galaxies[0];
	const record = galaxy.systems[(seed - BASE) % galaxy.systems.length];
	const station = generateContents(record).stations.find(canPostJobs)!;
	const key = carrierKey(record.index, station.localCarrierId);
	const deficits = recordTrade({}, key, {
		goodName: "Food",
		units: 12,
		gameTimeMin: 0,
		holdT: 20,
	});
	const world = (state: RequestsState): ArcWorld => ({
		galaxyIndex: 0,
		systems: galaxy.systems,
		contentsOf: generateContents,
		deficits,
		gameTimeMin: 0,
		maxJump: JUMP,
		holdT: HOLD,
		bountyTargetOf: (r) => bountyTargetOf(r, generateContents(r), env, 0),
		settledAt: (k) => settledAt(state, ref(k)),
	});
	const siteOf = (k: string) => {
		const index = systemIndexOfKey(k as never);
		const rec = galaxy.systems.find((s) => s.index === index)!;
		const st = generateContents(rec).stations.find(
			(s) => carrierKey(rec.index, s.localCarrierId) === k,
		)!;
		return { record: rec, station: st };
	};
	const board = (state: RequestsState, k: string): JobOffer[] => {
		const site = siteOf(k);
		return bindJobs({
			galaxyIndex: 0,
			system: site.record,
			station: site.station,
			destinations: deliveryCandidates(
				galaxy.systems,
				site.record,
				generateContents,
				NO_EXCLUDED_STATION,
				JUMP,
			).filter(
				(d) => carrierKey(d.system.index, d.station.localCarrierId) !== k,
			),
			deficits,
			gameTimeMin: 0,
			settled: settledAt(state, ref(k)),
			bountyTarget: bountyTargetOf(
				site.record,
				generateContents(site.record),
				env,
				0,
			),
			salvageTargets: [],
			holdT: HOLD,
		});
	};
	return { record, station, key, world, siteOf, board };
};

type Built = ReturnType<typeof build>;
let clock = 100;
const ctxFor = (
	b: Built,
	state: RequestsState,
	at: string,
	extra: object = {},
) => ({
	now: ++clock,
	docked: ref(at),
	cargo: { Food: 40 },
	holdRoomT: 40,
	holdCapacityT: 40,
	standing: "clean" as const,
	equipment: [...BOUNTY_EQUIPMENT],
	arc: { world: b.world(state), site: b.siteOf(at) },
	...extra,
});

const act =
	(b: Built, state: RequestsState) =>
	(
		offers: JobOffer[],
		action: string,
		id: string,
		at: string,
		extra: object = {},
	) =>
		requestAction(state, offers, action, id, ctxFor(b, state, at, extra));

const fly = (
	b: Built,
	state: RequestsState,
	offer: JobOffer,
	arcStepFor?: string,
	compose = true,
) => {
	let r = act(b, state)(
		[offer],
		"accept",
		offer.id,
		offer.requester.carrierKey,
		{
			arcStepFor,
		},
	);
	expect(r.ok).toBe(true);
	if (offer.operand.kind === "target")
		r = {
			...r,
			state: recordKill(
				r.state,
				{ galaxyIndex: 0, carrierKey: offer.operand.carrierKey },
				++clock,
			),
		};
	else {
		r = act(b, r.state)([], "deliver", offer.id, offer.reportAt.carrierKey);
		expect(r.ok).toBe(true);
	}
	return act(b, r.state)(
		[],
		"report",
		offer.id,
		offer.reportAt.carrierKey,
		compose ? {} : { arc: undefined },
	);
};

const opened = (seed: number) => {
	const b = build(seed);
	const offer = b
		.board(emptyRequests(), b.key)
		.find((o) => o.family === "procurement");
	if (!offer) return null;
	const first = fly(b, emptyRequests(), offer);
	const arc = first.state.arcsById[offer.id];
	return arc && arc.status === "open" ? { b, offer, first } : null;
};

const SEEDS = Array.from({ length: 60 }, (_, i) => BASE + 6218014 - BASE + i);
const found = () => {
	for (const seed of SEEDS) {
		const o = opened(seed);
		if (o) return o;
	}
	throw new Error("no seed opened an arc");
};

const foundDocked = () => {
	for (const seed of SEEDS) {
		const o = opened(seed);
		if (!o) continue;
		const arc = o.first.state.arcsById[o.offer.id];
		if (arc.status !== "open" || arc.current.kind !== "lead") continue;
		const at = arc.current.requester.carrierKey;
		const docked = arcsOnDock(
			o.first.state,
			o.b.world(o.first.state),
			o.b.siteOf(at),
			++clock,
		);
		const step = docked.offers[0];
		if (step) return { ...o, at, docked, step };
	}
	throw new Error("no seed bound a step on docking");
};

test("a docking's message keeps an announcement only while its own pursuit has that step on the Board", () => {
	const step = (arcId: string, id: string) => ({
		arcId,
		offer: { id } as JobOffer,
	});
	const message = [
		{ text: "A is here.", step: { arcId: "a", offerId: "supply" } },
		{ text: "B went cold." },
		{ text: "C is here.", step: { arcId: "c", offerId: "bounty" } },
	];
	const A = step("a", "supply");
	const C = step("c", "bounty");
	expect(messageText(message)).toBe("A is here. B went cold. C is here.");
	expect(messageText(message, [C, A])).toBe(
		"A is here. B went cold. C is here.",
	);
	expect(messageText(message, [C])).toBe("B went cold. C is here.");
	expect(messageText(message, [step("a", "courier"), C])).toBe(
		"B went cold. C is here.",
	);
	expect(messageText(message, [step("c", "supply"), C])).toBe(
		"B went cold. C is here.",
	);
	expect(messageText(message, [])).toBe("B went cold.");
	expect(messageText("Paid 90 Cr.", [])).toBe("Paid 90 Cr.");
});

describe("arcs in play", () => {
	test("a lead does not mistake the job named undefined for its current step", () => {
		const { b, offer, first } = found();
		const arc = first.state.arcsById[offer.id];
		if (arc.status !== "open" || arc.current.kind !== "lead") throw new Error();
		const at = arc.current.requester.carrierKey;
		const state = {
			...first.state,
			arcsById: {
				[offer.id]: { ...arc, kind: "unexplained-shortage" as const },
			},
		};
		const namedUndefined = {
			...state,
			byId: {
				...state.byId,
				undefined: {
					...state.byId[offer.id],
					offerId: "undefined",
					terms: { ...offer, id: "undefined" },
				},
			},
		};
		expect(
			arcsOnDock(namedUndefined, b.world(namedUndefined), b.siteOf(at), 1000)
				.state.arcsById,
		).toEqual(
			arcsOnDock(state, b.world(state), b.siteOf(at), 1000).state.arcsById,
		);
		expect(
			arcsOnDock(namedUndefined, b.world(namedUndefined), b.siteOf(at), 1000)
				.offers,
		).toEqual(arcsOnDock(state, b.world(state), b.siteOf(at), 1000).offers);
		const ordinary = { ...offer, id: "second-report" };
		const result = fly(b, state, ordinary);
		expect(result.state.arcsById[offer.id]).toEqual(state.arcsById[offer.id]);
		expect(result.state.arcsById[ordinary.id].status).toBe("open");
	});
	test("a report composes from completed history even if its supplied world is stale", () => {
		const b = build(SEEDS[2]);
		let state = emptyRequests();
		const neighbours = deliveryCandidates(
			b.world(state).systems,
			b.record,
			generateContents,
			NO_EXCLUDED_STATION,
			JUMP,
		);
		const keys = new Set([
			b.key,
			...neighbours.map((d) =>
				carrierKey(d.system.index, d.station.localCarrierId),
			),
		]);
		for (const key of keys) {
			const courier = b.board(state, key).find((o) => o.family === "courier");
			if (courier) state = fly(b, state, courier, undefined, false).state;
		}
		const offer = b.board(state, b.key).find((o) => o.family === "procurement");
		if (!offer) throw new Error("fixture needs procurement work");
		const reported = fly(b, state, offer, undefined, false).state;
		const now = clock + 100;
		const expected = arcAfterReport(
			reported,
			offer.id,
			b.world(reported),
			b.siteOf(b.key),
			now,
		);
		const stale = arcAfterReport(
			reported,
			offer.id,
			{ ...b.world(reported), settledAt: () => ({}) },
			b.siteOf(b.key),
			now,
		);
		expect(stale.state.arcsById).not.toEqual(expected.state.arcsById);
		const ready: RequestsState = {
			...reported,
			byId: {
				...reported.byId,
				[offer.id]: {
					...reported.byId[offer.id],
					status: "ready-to-report",
					settledAt: null,
				},
			},
		};
		const actual = requestAction(ready, [], "report", offer.id, {
			...ctxFor(b, ready, b.key),
			now,
			arc: {
				world: { ...b.world(ready), settledAt: () => ({}) },
				site: b.siteOf(b.key),
			},
		});
		expect(actual.ok).toBe(true);
		expect(actual.state.arcsById).toEqual(expected.state.arcsById);
	});

	test("a reported Bounty names the target and the step's payment", () => {
		for (const seed of SEEDS) {
			const b = build(seed);
			const offer = b
				.board(emptyRequests(), b.key)
				.find((o) => o.family === "bounty");
			if (!offer || offer.operand.kind !== "target") continue;
			const result = fly(b, emptyRequests(), offer);
			expect(result.ok).toBe(true);
			expect(
				result.message.startsWith(
					`Paid ${offer.rewardCr} Cr for destroying the ${offer.operand.targetName}.`,
				),
			).toBe(true);
			return;
		}
		throw new Error("no bounty fixture");
	});
	test("a saved kind survives changed question text and a legacy question recovers its kind", () => {
		const { b, offer, at, docked } = foundDocked();
		const arc = docked.state.arcsById[offer.id];
		if (arc.status !== "open" || arc.current.kind !== "lead") throw new Error();
		const original = arcsOnDock(
			docked.state,
			b.world(docked.state),
			b.siteOf(at),
			1000,
		);
		const { kind: _, ...legacy } = arc;
		const legacyState = { ...docked.state, arcsById: { [offer.id]: legacy } };
		expect(
			arcsOnDock(legacyState, b.world(legacyState), b.siteOf(at), 1000).offers,
		).toEqual(original.offers);
		const renamed = {
			...docked.state,
			arcsById: {
				[offer.id]: {
					...arc,
					question:
						arc.kind === "raiders-on-route"
							? "Why is this question translated?"
							: "Who disrupted this route?",
				},
			},
		};
		expect(
			arcsOnDock(renamed, b.world(renamed), b.siteOf(at), 1000).offers,
		).toEqual(original.offers);
	});

	test("a missing or unfinished current step is not counted as a completed answer", () => {
		const { b, offer, first } = found();
		const arc = first.state.arcsById[offer.id];
		if (arc.status !== "open") throw new Error();
		for (const present of [false, true]) {
			const current = {
				...first.state.byId[offer.id],
				status: "accepted" as const,
			};
			const state = {
				...first.state,
				byId: { ...first.state.byId, ...(present ? { current } : {}) },
				arcsById: {
					[offer.id]: {
						...arc,
						kind: "unexplained-shortage" as const,
						current: { kind: "step" as const, offerId: "current" },
					},
				},
			};
			const result = arcAfterReport(
				state,
				"current",
				{
					...b.world(state),
					holdT: 0,
					deficits: {},
					bountyTargetOf: () => null,
				},
				b.siteOf(b.key),
				1000,
			);
			expect(result.state.arcsById[offer.id]).toEqual({
				status: "dropped",
				question: arc.question,
				answer: "dropped",
				stepCount: 0,
			});
		}
	});

	test("a dormant current step stays attached to its arc and does not open another one", () => {
		const { b, offer, first } = found();
		const arc = first.state.arcsById[offer.id];
		if (arc.status !== "open") throw new Error();
		const state = {
			...first.state,
			byId: {
				...first.state.byId,
				current: {
					...first.state.byId[offer.id],
					offerId: "current",
					terms: { ...offer, id: "current" },
				},
			},
			arcsById: {
				[offer.id]: {
					...arc,
					status: "dormant" as const,
					kind: "unexplained-shortage" as const,
					current: { kind: "step" as const, offerId: "current" },
				},
			},
		};
		expect(
			arcAfterReport(state, "current", b.world(state), b.siteOf(b.key), 1000),
		).toEqual({ state, message: null, answerCr: 0 });
	});

	test("an ordinary report beside another active step opens its own question", () => {
		const { b, offer, at, docked, step } = foundDocked();
		const accepted = act(b, docked.state)(
			[step.offer],
			"accept",
			step.offer.id,
			at,
			{ arcStepFor: offer.id },
		).state;
		const ordinary = { ...offer, id: "ordinary-report" };
		const result = fly(b, accepted, ordinary);
		expect(result.state.arcsById[offer.id]).toEqual(
			accepted.arcsById[offer.id],
		);
		expect(result.state.arcsById[ordinary.id].status).toBe("open");
	});

	test("an answered or dropped receipt does not participate in the next report", () => {
		const { b, offer, first } = found();
		for (const receipt of [
			{
				status: "answered",
				question: "Old question?",
				answer: "Yes",
				stepCount: 3,
			},
			{
				status: "dropped",
				question: "Old question?",
				answer: "dropped",
				stepCount: 0,
			},
		] satisfies JournalArc[]) {
			const state = { ...first.state, arcsById: { [offer.id]: receipt } };
			const ordinary = { ...offer, id: "new-report" };
			const result = fly(b, state, ordinary);
			expect(result.state.arcsById[offer.id]).toEqual(receipt);
			expect(result.state.arcsById[ordinary.id].status).toBe("open");
		}
	});
	test("arrival reroutes a missing requester, dates the replacement, and leaves a rejected replacement alone", () => {
		for (const seed of SEEDS) {
			const o = opened(seed);
			if (!o) continue;
			const { b, offer, first } = o;
			const arc = first.state.arcsById[offer.id];
			if (arc.status !== "open" || arc.current.kind !== "lead") continue;
			const at = arc.current.requester.carrierKey;
			if (at === b.key) continue;
			const world: ArcWorld = {
				...b.world(first.state),
				contentsOf: (record) => {
					const contents = generateContents(record);
					return {
						...contents,
						stations: contents.stations.filter(
							(station) =>
								carrierKey(record.index, station.localCarrierId) !== at,
						),
					};
				},
			};
			const moved = arcsOnDock(first.state, world, b.siteOf(at), 1000);
			const replacement = moved.state.arcsById[offer.id];
			if (replacement.status !== "open" || replacement.current.kind !== "lead")
				continue;
			expect(moved.offers).toEqual([]);
			expect(replacement.current.requester.carrierKey).not.toBe(at);
			expect(replacement.current.source).toBe(b.siteOf(at).station.name);
			expect(replacement.current.observedAt).toBe(1000);
			expect(messageText(moved.message!)).toBe(
				`Nothing here fits "${arc.question}" any more. Lead from ${b.siteOf(at).station.name}: ${replacement.current.requesterName} may have the next step. Dock there to see it.`,
			);
			const invalid = {
				...first.state,
				arcsById: { [offer.id]: { ...arc, question: "" } },
			};
			expect(arcsOnDock(invalid, world, b.siteOf(at), 1000)).toEqual({
				state: invalid,
				message: null,
				offers: [],
			});
			return;
		}
		throw new Error(
			"no live route rerouted after its next requester disappeared",
		);
	});

	test("reporting a middle step offers the next lead and refuses an invalid advance", () => {
		const { b, offer, at, docked, step } = foundDocked();
		const reported = fly(b, docked.state, step.offer, step.arcId, false).state;
		const arc = reported.arcsById[offer.id];
		if (arc.status !== "open") throw new Error();
		const result = arcAfterReport(
			reported,
			step.offer.id,
			b.world(reported),
			b.siteOf(step.offer.reportAt.carrierKey),
			2000,
		);
		const next = result.state.arcsById[offer.id];
		if (next.status !== "open" || next.current.kind !== "lead")
			throw new Error();
		expect(next.finishedStepOfferIds).toEqual([step.offer.id]);
		expect(next.current.observedAt).toBe(2000);
		expect(result.answerCr).toBe(0);
		expect(result.message).toMatch(/offered here|Lead from/);
		const invalid = {
			...reported,
			arcsById: { [offer.id]: { ...arc, question: "" } },
		};
		expect(
			arcAfterReport(
				invalid,
				step.offer.id,
				b.world(invalid),
				b.siteOf(at),
				2000,
			),
		).toEqual({ state: invalid, message: null, answerCr: 0 });
	});
	test("only an open lead in this galaxy at this requester binds on arrival", () => {
		const { b, offer, first } = found();
		const arc = first.state.arcsById[offer.id];
		if (arc.status !== "open" || arc.current.kind !== "lead") throw new Error();
		const at = arc.current.requester.carrierKey;
		expect(leadsAt(first.state, 0, at)).toEqual([
			[offer.id, { ...arc, current: arc.current }],
		]);
		expect(leadsAt(first.state, 1, at)).toEqual([]);
		expect(leadsAt(first.state, 0, carrierKey(999, "station-other"))).toEqual(
			[],
		);
		for (const row of [
			{ ...arc, status: "dormant" },
			{
				...arc,
				status: "dormant",
				current: { kind: "step", offerId: offer.id },
			},
			{ ...arc, current: { kind: "step", offerId: offer.id } },
			{ status: "answered", question: "Done", answer: "Yes", stepCount: 3 },
			{ status: "dropped", question: "Done", answer: "dropped", stepCount: 0 },
		] satisfies JournalArc[]) {
			const state = { ...first.state, arcsById: { [offer.id]: row } };
			expect(leadsAt(state, 0, at)).toEqual([]);
			expect(arcsOnDock(state, b.world(state), b.siteOf(at), 1000)).toEqual({
				state,
				message: null,
				offers: [],
			});
		}
	});

	test("an orphan lead and an orphan reported step leave the journal alone", () => {
		const { b, offer, first } = found();
		const arc = first.state.arcsById[offer.id];
		if (arc.status !== "open" || arc.current.kind !== "lead") throw new Error();
		const state = { ...first.state, byId: {} };
		expect(
			arcsOnDock(
				state,
				b.world(state),
				b.siteOf(arc.current.requester.carrierKey),
				1000,
			),
		).toEqual({ state, message: null, offers: [] });
		const stepState = {
			...state,
			arcsById: {
				[offer.id]: {
					...arc,
					current: { kind: "step" as const, offerId: "missing" },
				},
			},
		};
		expect(
			arcAfterReport(
				stepState,
				"missing",
				b.world(stepState),
				b.siteOf(b.key),
				1000,
			),
		).toEqual({ state: stepState, message: null, answerCr: 0 });
	});

	test("an arc step can only be accepted while its open lead names this requester", () => {
		const { b, offer, at, docked, step } = foundDocked();
		const arc = docked.state.arcsById[offer.id];
		if (arc.status !== "open" || arc.current.kind !== "lead") throw new Error();
		expect(messageText(docked.message!)).toBe(
			`${step.offer.title} is on this station's Board for "${arc.question}".`,
		);
		const rows: (JournalArc | undefined)[] = [
			undefined,
			{ ...arc, status: "dormant" },
			{ ...arc, current: { kind: "step", offerId: offer.id } },
			{
				...arc,
				current: {
					...arc.current,
					requester: ref(carrierKey(999, "station-other")),
				},
			},
		];
		for (const row of rows) {
			const state = {
				...docked.state,
				arcsById: row ? { [offer.id]: row } : {},
			};
			const refused = act(b, state)([step.offer], "accept", step.offer.id, at, {
				arcStepFor: offer.id,
			});
			expect(refused).toMatchObject({
				ok: false,
				state,
				rewardCr: 0,
				message: "This step is no longer on offer.",
			});
			expect(refused.state).toBe(state);
		}
		const invalid = {
			...docked.state,
			arcsById: { [offer.id]: { ...arc, question: "" } },
		};
		const refused = act(b, invalid)([step.offer], "accept", step.offer.id, at, {
			arcStepFor: offer.id,
		});
		expect(refused).toMatchObject({
			ok: false,
			state: invalid,
			message: "save: invalid arc journal: arc needs an id and question",
		});
	});

	test("dropping an arc reports success once, and later refuses the receipt", () => {
		const { b, offer, first } = found();
		const dropped = act(b, first.state)([], "drop-arc", offer.id, b.key);
		expect(dropped).toMatchObject({
			ok: true,
			message: "Pursuit given up. Nothing is paid for it.",
			rewardCr: 0,
		});
		const again = act(b, dropped.state)([], "drop-arc", offer.id, b.key);
		expect(again).toMatchObject({
			ok: false,
			state: dropped.state,
			message: "Select an open pursuit first.",
			rewardCr: 0,
		});
	});

	test("a report without a supported question, a duplicate opening or a full journal offers nothing", () => {
		const { b, offer, first } = found();
		const state = first.state;
		const none = { state, message: null, answerCr: 0 };
		expect(
			arcAfterReport(state, offer.id, b.world(state), b.siteOf(b.key), 1000),
		).toEqual(none);
		expect(
			arcAfterReport(
				state,
				"new",
				{
					...b.world(state),
					holdT: 0,
					deficits: {},
					bountyTargetOf: () => null,
				},
				b.siteOf(b.key),
				1000,
			),
		).toEqual(none);
		const crowded = {
			...state,
			arcsById: {
				...state.arcsById,
				second: state.arcsById[offer.id],
				third: state.arcsById[offer.id],
			},
		};
		expect(
			arcAfterReport(crowded, "new", b.world(crowded), b.siteOf(b.key), 1000),
		).toEqual({ ...none, state: crowded });
		const invalid = { ...state, arcsById: {} };
		expect(
			arcAfterReport(
				invalid,
				"missing-opening",
				b.world(invalid),
				b.siteOf(b.key),
				1000,
			),
		).toEqual({ ...none, state: invalid });
	});

	test("a trail that loses every route closes on arrival and says why", () => {
		const { b, offer, first } = found();
		const arc = first.state.arcsById[offer.id];
		if (arc.status !== "open" || arc.current.kind !== "lead") throw new Error();
		const at = arc.current.requester.carrierKey;
		const world = {
			...b.world(first.state),
			holdT: 0,
			deficits: {},
			bountyTargetOf: () => null,
		};
		const result = arcsOnDock(first.state, world, b.siteOf(at), 1000);
		expect(result).toEqual({
			state: {
				...first.state,
				arcsById: {
					[offer.id]: {
						status: "dropped",
						question: arc.question,
						answer: "dropped",
						stepCount: 0,
					},
				},
			},
			offers: [],
			message: [{ text: `The trail for "${arc.question}" went cold.` }],
		});
	});

	test("reporting a completed answer pays the pinned amount; a refused answer changes nothing", () => {
		const { b, offer, first } = found();
		const arc = first.state.arcsById[offer.id];
		if (arc.status !== "open") throw new Error();
		const answeredArc = {
			...arc,
			kind: "unexplained-shortage" as const,
			current: { kind: "step" as const, offerId: offer.id },
		};
		const state = { ...first.state, arcsById: { [offer.id]: answeredArc } };
		const result = arcAfterReport(
			state,
			offer.id,
			b.world(state),
			b.siteOf(b.key),
			1000,
		);
		expect(result).toEqual({
			state: {
				...state,
				arcsById: {
					[offer.id]: {
						status: "answered",
						question: arc.question,
						answer: `Answered: ${arc.question}`,
						stepCount: 1,
					},
				},
			},
			message: `Answered: ${arc.question} The answer pays ${arc.answerPayoutCr} Cr.`,
			answerCr: arc.answerPayoutCr,
		});
		const dormant = {
			...state,
			arcsById: { [offer.id]: { ...answeredArc, status: "dormant" as const } },
		};
		expect(
			arcAfterReport(
				dormant,
				offer.id,
				b.world(dormant),
				b.siteOf(b.key),
				1000,
			),
		).toEqual({ state: dormant, message: null, answerCr: 0 });
	});

	test("a report closes a cold trail and a rejected close leaves the journal unchanged", () => {
		const { b, offer, first } = found();
		const arc = first.state.arcsById[offer.id];
		if (arc.status !== "open") throw new Error();
		const cold = {
			...arc,
			kind: "raiders-on-route" as const,
			current: { kind: "step" as const, offerId: offer.id },
		};
		const state = { ...first.state, arcsById: { [offer.id]: cold } };
		const world = {
			...b.world(state),
			holdT: 0,
			deficits: {},
			bountyTargetOf: () => null,
		};
		const result = arcAfterReport(
			state,
			offer.id,
			world,
			b.siteOf(b.key),
			1000,
		);
		expect(result).toEqual({
			state: {
				...state,
				arcsById: {
					[offer.id]: {
						status: "dropped",
						question: arc.question,
						answer: "dropped",
						stepCount: 1,
					},
				},
			},
			answerCr: 0,
			message:
				"The trail went cold: no route reaches the answer from here. The pursuit is given up.",
		});
		const invalid = {
			...state,
			arcsById: { [offer.id]: { ...cold, question: "" } },
		};
		expect(
			arcAfterReport(invalid, offer.id, world, b.siteOf(b.key), 1000),
		).toEqual({ state: invalid, answerCr: 0, message: null });
	});

	test("a rejected lead replacement changes nothing and multiple dock messages keep their separator", () => {
		const { b, offer, first } = found();
		const arc = first.state.arcsById[offer.id];
		if (arc.status !== "open" || arc.current.kind !== "lead") throw new Error();
		const at = arc.current.requester.carrierKey;
		const invalid = {
			...first.state,
			arcsById: { [offer.id]: { ...arc, question: "" } },
		};
		const coldWorld = {
			...b.world(invalid),
			holdT: 0,
			deficits: {},
			bountyTargetOf: () => null,
		};
		expect(arcsOnDock(invalid, coldWorld, b.siteOf(at), 1000)).toEqual({
			state: invalid,
			message: null,
			offers: [],
		});
		const multiple = {
			...first.state,
			byId: { ...first.state.byId, other: first.state.byId[offer.id] },
			arcsById: {
				[offer.id]: arc,
				other: { ...arc, question: "Another trail?" },
			},
		};
		const result = arcsOnDock(multiple, coldWorld, b.siteOf(at), 1000);
		expect(messageText(result.message!)).toBe(
			`The trail for "${arc.question}" went cold. The trail for "Another trail?" went cold.`,
		);
	});
	test("a report offers a lead beside the payment and commits nothing", () => {
		const { b, offer, first } = found();
		const arc = first.state.arcsById[offer.id];
		expect(arc.status).toBe("open");
		if (arc.status !== "open") throw new Error();
		expect(arc.current.kind).toBe("lead");
		expect(first.rewardCr).toBe(offer.rewardCr);
		expect(first.message).toContain("Paid");
		expect(first.message).toContain(arc.question);
		if (arc.current.kind === "lead") {
			expect(arc.current.source).toBe(b.station.name);
			expect(first.state.byId[offer.id].settledAt).toBe(arc.current.observedAt);
			expect(first.message).toContain(
				`Lead from ${b.station.name}: ${arc.current.requesterName} may have the next step. Dock there to see it.`,
			);
		}
		expect(first.message).toContain("Reading it commits you to nothing.");
		expect(Object.keys(first.state.byId)).toEqual([offer.id]);
	});

	test("a plain market sale never advances an arc", () => {
		const { b, offer, first } = found();
		const before = JSON.stringify(first.state.arcsById);
		const stocked = {
			...newCommander(PLAYER_BASELINE_HULL),
			cargo: { Food: 12 },
		};
		const sold = transactAtStation({
			commander: stocked,
			deficits: {},
			station: marketStationOf(b.station, 1),
			stationKey: b.key,
			economy: 3,
			gameTimeMin: 1,
			displayTL: 8,
			entrustedT: 0,
			rungs: { combat: 0, trade: 0, exploration: 0 },
			hullReach: () => ({ ok: true, systems: 1 }),
			action: { type: "sell-commodity", commodity: "Food", quantity: 12 },
		});
		expect(sold.accepted).toBe(true);
		const elsewhere = Object.keys(first.state.byId)
			.map((id) => first.state.byId[id].terms.reportAt.carrierKey)
			.find((k) => k !== b.key);
		const site = b.siteOf(elsewhere ?? b.key);
		const after = arcsOnDock(
			first.state,
			{ ...b.world(first.state), deficits: sold.deficits },
			site,
			++clock,
		);
		const arc = first.state.arcsById[offer.id];
		if (arc.status !== "open" || arc.current.kind !== "lead") throw new Error();
		expect(JSON.stringify(after.state.arcsById)).toBe(before);
	});

	test("docking binds the step, and accepting it takes the arc past its lead", () => {
		const { b, offer, first } = found();
		const arc = first.state.arcsById[offer.id];
		if (arc.status !== "open" || arc.current.kind !== "lead") throw new Error();
		const at = arc.current.requester.carrierKey;
		const docked = arcsOnDock(
			first.state,
			b.world(first.state),
			b.siteOf(at),
			++clock,
		);
		const lead = docked.state.arcsById[offer.id];
		if (lead.status !== "open" || lead.current.kind !== "lead")
			throw new Error();
		if (docked.offers.length === 0) {
			expect(lead.current.requester.carrierKey).not.toBe(at);
			expect(lead.current.source).toBe(b.siteOf(at).station.name);
			return;
		}
		const step = docked.offers[0];
		expect(step.arcId).toBe(offer.id);
		const announcement = {
			text: `${step.offer.title} is on this station's Board for "${arc.question}".`,
			step: { arcId: offer.id, offerId: step.offer.id },
		};
		expect(docked.message).toEqual([announcement]);
		const taken = act(b, docked.state)(
			[step.offer],
			"accept",
			step.offer.id,
			at,
			{
				arcStepFor: step.arcId,
			},
		);
		expect(taken.ok).toBe(true);
		const now = taken.state.arcsById[offer.id];
		if (now.status !== "open") throw new Error();
		expect(now.current).toEqual({ kind: "step", offerId: step.offer.id });
	});

	test("cancelling the step makes the arc dormant; accepting again wakes it; drop pays nothing", () => {
		const { b, offer, at, docked, step } = foundDocked();
		let r = act(b, docked.state)([step.offer], "accept", step.offer.id, at, {
			arcStepFor: step.arcId,
		});
		r = act(b, r.state)([], "cancel", step.offer.id, at);
		expect(r.state.arcsById[offer.id].status).toBe("dormant");
		const again = act(b, r.state)([], "accept", step.offer.id, at);
		expect(again.state.arcsById[offer.id].status).toBe("open");
		const dropped = act(b, r.state)([], "drop-arc", offer.id, at);
		expect(dropped.ok).toBe(true);
		expect(dropped.rewardCr).toBe(0);
		expect(dropped.state.arcsById[offer.id].status).toBe("dropped");
	});

	test("the final report pays the step and the answer bonus once", () => {
		const { b, offer, first } = found();
		let state = first.state;
		let paidBonus = 0;
		let answered = false;
		let finalStep: JobOffer | null = null;
		const opening = first.state.arcsById[offer.id];
		if (opening.status !== "open") throw new Error();
		for (let guard = 0; guard < 10 && !answered; guard++) {
			const arc = state.arcsById[offer.id];
			if (arc.status !== "open" || arc.current.kind !== "lead") break;
			const at = arc.current.requester.carrierKey;
			const docked = arcsOnDock(state, b.world(state), b.siteOf(at), ++clock);
			state = docked.state;
			const step = docked.offers[0];
			if (!step) continue;
			const result = fly(b, state, step.offer, step.arcId);
			state = result.state;
			if (state.arcsById[offer.id].status === "answered") {
				answered = true;
				finalStep = step.offer;
				paidBonus = result.rewardCr - step.offer.rewardCr;
				expect(result.message).toContain(
					`Answered: ${opening.question} The answer pays ${opening.answerPayoutCr} Cr.`,
				);
			} else {
				const next = state.arcsById[offer.id];
				if (next.status !== "open" || next.current.kind !== "lead")
					throw new Error();
				expect(next.finishedStepOfferIds).toContain(step.offer.id);
				expect(result.message).toMatch(/offered here|Lead from/);
			}
		}
		expect(answered).toBe(true);
		const receipt = state.arcsById[offer.id];
		if (receipt.status !== "answered") throw new Error();
		expect(paidBonus).toBe(opening.answerPayoutCr);
		if (!finalStep) throw new Error();
		const again = act(b, state)(
			[],
			"report",
			finalStep.id,
			finalStep.reportAt.carrierKey,
		);
		expect(again.ok).toBe(false);
		expect(again.rewardCr).toBe(0);
	});

	test("three open arcs offer no new lead", () => {
		const { b, offer, first } = found();
		const arc = first.state.arcsById[offer.id];
		const request = first.state.byId[offer.id];
		const crowded: RequestsState = {
			...first.state,
			byId: { ...first.state.byId, x1: request, x2: request },
			arcsById: { ...first.state.arcsById, x1: arc, x2: arc },
		};
		const next = b
			.board(crowded, b.key)
			.find((o) => o.family === "procurement");
		if (!next) return;
		const result = fly(b, crowded, next);
		expect(result.state.arcsById[next.id]).toBeUndefined();
		expect(Object.keys(result.state.arcsById).length).toBe(3);
	});

	test("a lead whose step no longer fits is replaced with its own source and age", () => {
		const { b, offer, first } = found();
		const arc = first.state.arcsById[offer.id];
		if (arc.status !== "open" || arc.current.kind !== "lead") throw new Error();
		const at = arc.current.requester.carrierKey;
		const drifted = {
			...b.world(first.state),
			bountyTargetOf: () => null,
			deficits: {},
		};
		const docked = arcsOnDock(first.state, drifted, b.siteOf(at), 5000);
		const after = docked.state.arcsById[offer.id];
		if (docked.offers.length > 0) return;
		if (after.status === "open" && after.current.kind === "lead") {
			expect(after.current.observedAt).toBe(5000);
			expect(after.current.source).toBe(b.siteOf(at).station.name);
			expect(after.current.requester.carrierKey).not.toBe(at);
		} else expect(after.status).toBe("dropped");
		expect(docked.message).not.toBeNull();
	});

	test("a next requester that is the reporting station is offered on the spot", () => {
		const onTheSpot = SEEDS.map(opened).find((o) => {
			const arc = o?.first.state.arcsById[o.offer.id];
			return (
				o !== null &&
				arc?.status === "open" &&
				arc.current.kind === "lead" &&
				arc.current.requester.carrierKey === o.b.key
			);
		});
		if (!onTheSpot)
			throw new Error("no seed leads back to the reporting station");
		const docked = arcsOnDock(
			onTheSpot.first.state,
			onTheSpot.b.world(onTheSpot.first.state),
			onTheSpot.b.siteOf(onTheSpot.b.key),
			9000,
		);
		expect(docked.offers.length).toBe(1);
		expect(onTheSpot.first.message).toContain("offered here");
	});
});

describe("accepting a follow-up's job (node #1456)", () => {
	const b = build(BASE + 1);
	const offer = b
		.board(emptyRequests(), b.key)
		.find((o) => o.family === "courier")!;
	const accept = (followUp: "courier" | undefined, observedAt: number) => {
		const lead: JournalArc = {
			status: "open",
			...(followUp
				? { followUp: { family: followUp, buyer: "merchant" } }
				: {}),
			question: "A tip",
			answerPayoutCr: 0,
			finishedStepOfferIds: [],
			current: {
				kind: "lead",
				requester: offer.requester,
				source: "someone",
				observedAt,
			},
		};
		const state = { ...emptyRequests(), arcsById: { "followup:a": lead } };
		return requestAction(state, [offer], "accept", offer.id, {
			...ctxFor(b, state, b.key, { arcStepFor: "followup:a" }),
			now: DERELICT_SALVAGER_S + 10,
		});
	};

	test("a fresh tip and a stale tip is refused, an old ordinary lead is not called one", () => {
		expect(accept("courier", 11).ok).toBe(true);
		expect(accept(undefined, 0).message).not.toBe("This tip has gone stale.");
		expect(accept("courier", 10)).toMatchObject({
			ok: false,
			message: "This tip has gone stale.",
		});
	});
});
