import { expect } from "bun:test";
import { arcAction, type ArcCurrent } from "../../src/arc-journal";
import { generateGalaxy } from "../../src/galaxy";
import { fnv1a } from "../../src/rng";
import {
	emptyRequests,
	requestAction,
	type RequestsState,
} from "../../src/requests";
import { newCommanderRecord } from "../../src/save-envelope";
import { newWorld } from "../../src/world-state";
import { firstOffer } from "./job-board";

/** A courier offer at a real station of world 42's first galaxy. */
export const { offer } = firstOffer(generateGalaxy(42, 0).systems, "courier");

/** The request context at game time 20, docked where the action needs. */
export const ctx = (docked = offer.requester) => ({
	now: 20,
	docked,
	cargo: {},
	holdRoomT: 100,
	standing: "clean" as const,
	equipment: [],
});

/** A lead pointer at the offer's requester, observed at game time 20. */
export const lead: Extract<ArcCurrent, { kind: "lead" }> = {
	kind: "lead",
	requester: offer.requester,
	source: "Station report",
	observedAt: 20,
};

/** One successful request action on a copy of the offer keyed `id`. */
export const act = (state: RequestsState, action: string, id: string) => {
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

/** Accept, deliver and report the job keyed `id`. */
export const finish = (state: RequestsState, id: string) => {
	state = act(state, "accept", id);
	state = act(state, "deliver", id);
	return act(state, "report", id);
};

/** A journal whose reported job `id` opened an arc on the lead. */
export const opened = (
	state = finish(emptyRequests(), "origin"),
	id = "origin",
) => {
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

/** Accept the offer `offerId` and bind the arc `id` onto it. */
export const bindStep = (state: RequestsState, id: string, offerId: string) => {
	const result = arcAction(act(state, "accept", offerId), {
		kind: "advance",
		id,
		current: { kind: "step", offerId },
	});
	expect(result.ok).toBe(true);
	return result.state;
};

/** A world-42 save at game time 20 carrying `requests`. */
export const envelope = (requests: RequestsState) => {
	const world = newWorld(42);
	world.gameTime = 20;
	return { world, commander: { ...newCommanderRecord("courier"), requests } };
};

/** A body with its integrity recomputed. */
export const sealed = (body: Record<string, unknown>) => ({
	...body,
	integrity: fnv1a(JSON.stringify(body)),
});
