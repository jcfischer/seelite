import { describe, expect, test } from "bun:test";
import { arcsOnDock } from "../src/arc-play";
import type { ArcWorld } from "../src/arcs";
import { carrierKey, systemIndexOfKey } from "../src/carrier-key";
import { recordTrade } from "../src/deficits";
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
	return act(b, r.state)([], "report", offer.id, offer.reportAt.carrierKey);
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

describe("arcs in play", () => {
	test("a report offers a lead beside the payment and commits nothing", () => {
		const { offer, first } = found();
		const arc = first.state.arcsById[offer.id];
		expect(arc.status).toBe("open");
		if (arc.status !== "open") throw new Error();
		expect(arc.current.kind).toBe("lead");
		expect(first.rewardCr).toBe(offer.rewardCr);
		expect(first.message).toContain("Paid");
		expect(first.message).toContain(arc.question);
		if (arc.current.kind === "lead") {
			expect(arc.current.source.length).toBeGreaterThan(0);
			expect(arc.current.observedAt).toBeGreaterThan(0);
		}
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
				paidBonus = result.rewardCr - step.offer.rewardCr;
			}
		}
		expect(answered).toBe(true);
		const receipt = state.arcsById[offer.id];
		if (receipt.status !== "answered") throw new Error();
		expect(paidBonus).toBeGreaterThan(0);
		const again = act(b, state)(
			[],
			"report",
			offer.id,
			offer.reportAt.carrierKey,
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
