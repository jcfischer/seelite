import { arcAction, followUpStale, type JournalArc } from "./arc-journal";
import {
	type ArcProgress,
	type ArcStep,
	type ArcWorld,
	answerFamilyOf,
	needAt,
	nextStep,
	openArc,
	questionKindOf,
} from "./arcs";
import { type CarrierKey, carrierKey } from "./carrier-key";
import type { SystemRecord } from "./galaxy";
import type { JobOffer } from "./jobs";
import type { RequestsState } from "./requests";
import type { Station } from "./system";

/** The station the pilot is docked at, as the composer needs it. */
export interface ArcSite {
	record: SystemRecord;
	station: Station;
}

/** What the composer is given to play an arc at a dock. */
export interface ArcPlay {
	world: ArcWorld;
	site: ArcSite;
}

export interface ArcStepOffer {
	arcId: string;
	offer: JobOffer;
}

export interface ArcPlayResult {
	state: RequestsState;
	message: string | null;
	answerCr: number;
}

type LiveArc = Extract<JournalArc, { current: unknown }>;

const isLive = (arc: JournalArc): arc is LiveArc =>
	arc.status === "open" || arc.status === "dormant";

const siteKey = (site: ArcSite): CarrierKey =>
	carrierKey(site.record.index, site.station.localCarrierId);

const stepOfTerms = (terms: JobOffer): ArcStep => ({
	offerId: terms.id,
	family: terms.family,
	requester: terms.requester,
	reportAt: terms.reportAt,
	payCr: terms.rewardCr,
	distanceLy: terms.distanceLy,
});

function arcOf(
	state: RequestsState,
	id: string,
	journal: LiveArc,
): ArcProgress | null {
	const opening = state.byId[id];
	if (!opening) return null;
	const ids = [...journal.finishedStepOfferIds];
	if (
		journal.current.kind === "step" &&
		state.byId[journal.current.offerId]?.status === "completed"
	)
		ids.push(journal.current.offerId);
	const kind = journal.kind ?? questionKindOf(journal.question);
	return {
		kind,
		question: journal.question,
		requester: {
			galaxyIndex: opening.terms.reportAt.galaxyIndex,
			carrierKey: opening.terms.reportAt.carrierKey,
		},
		requesterName: opening.terms.reportName,
		answerFamily: answerFamilyOf(kind),
		answerPayoutCr: journal.answerPayoutCr,
		taken: ids.map((offerId) => stepOfTerms(state.byId[offerId].terms)),
	};
}

const leadOf = (offer: JobOffer, site: ArcSite, now: number) => ({
	kind: "lead" as const,
	requester: {
		galaxyIndex: offer.requester.galaxyIndex,
		carrierKey: offer.requester.carrierKey,
	},
	requesterName: offer.requesterName,
	source: site.station.name,
	observedAt: now,
});

const leadSentence = (offer: JobOffer, site: ArcSite): string =>
	offer.requester.carrierKey === siteKey(site)
		? `${offer.title} is offered here, on this station's Board.`
		: `Lead from ${site.station.name}: ${offer.requesterName} may have the next step. Dock there to see it.`;

const liveArcs = (state: RequestsState): [string, LiveArc][] =>
	Object.entries(state.arcsById).filter((e): e is [string, LiveArc] =>
		isLive(e[1]),
	);

/**
 * What a report does to the arcs. Reporting an arc's current step advances it
 * to the next lead, or pays the pinned answer bonus once with the final step; reporting
 * any other job may open an arc, as a lead that commits nothing.
 */
export function arcAfterReport(
	state: RequestsState,
	reportedId: string,
	world: ArcWorld,
	site: ArcSite,
	now: number,
): ArcPlayResult {
	const none: ArcPlayResult = { state, message: null, answerCr: 0 };
	const step = liveArcs(state).find(([, a]) => {
		switch (a.current.kind) {
			case "step":
				return a.current.offerId === reportedId;
		}
		return false;
	});
	if (step) {
		const [arcId, journal] = step;
		if (journal.followUp) return concluded(state, arcId, reportedId);
		const arc = arcOf(state, arcId, journal);
		if (!arc) return none;
		const next = nextStep(arc, world);
		if (next.kind === "answer") {
			const done = arcAction(state, {
				kind: "answer",
				id: arcId,
				answer: next.text,
			});
			return done.ok
				? {
						state: done.state,
						message: `${next.text} The answer pays ${done.payoutCr} Cr.`,
						answerCr: done.payoutCr,
					}
				: none;
		}
		if (next.kind === "none") {
			const dropped = arcAction(state, { kind: "drop", id: arcId });
			return dropped.ok
				? {
						state: dropped.state,
						message: `The trail went cold: ${next.reason}. The pursuit is given up.`,
						answerCr: 0,
					}
				: none;
		}
		const advanced = arcAction(state, {
			kind: "advance",
			id: arcId,
			current: leadOf(next.offer, site, now),
		});
		return advanced.ok
			? {
					state: advanced.state,
					message: leadSentence(next.offer, site),
					answerCr: 0,
				}
			: none;
	}
	const opened = openArc(world, site.record, site.station);
	if (!opened.ok) return none;
	const result = arcAction(state, {
		kind: "open",
		id: reportedId,
		question: opened.arc.question,
		answerPayoutCr: opened.arc.answerPayoutCr,
		questionKind: opened.arc.kind,
		current: leadOf(opened.first, site, now),
	});
	return result.ok
		? {
				state: result.state,
				message: `${opened.arc.question} ${leadSentence(opened.first, site)} Reading it commits you to nothing.`,
				answerCr: 0,
			}
		: none;
}

function concluded(
	state: RequestsState,
	arcId: string,
	reportedId: string,
): ArcPlayResult {
	const { title, reportName } = state.byId[reportedId].terms;
	const answer = `Concluded: you reported ${title} at ${reportName}.`;
	const done = arcAction(state, { kind: "answer", id: arcId, answer });
	return done.ok
		? { state: done.state, message: answer, answerCr: 0 }
		: { state, message: null, answerCr: 0 };
}

/** One sentence of a docking's message, and the step it announces, if any. */
export interface DockSentence {
	text: string;
	step?: { arcId: string; offerId: string };
}

/** A press's sentence, or a docking's, whose announcements can go stale. */
export type RequestMessage = string | readonly DockSentence[];

/** The message as it reads with these steps on the Board; without a list, all of it. */
export const messageText = (
	message: RequestMessage,
	steps?: readonly ArcStepOffer[],
): string =>
	typeof message === "string"
		? message
		: message
				.filter(
					({ step }) =>
						!step ||
						!steps ||
						steps.some(
							({ arcId, offer }) =>
								arcId === step.arcId && offer.id === step.offerId,
						),
				)
				.map(({ text }) => text)
				.join(" ");

export interface ArcDockResult {
	state: RequestsState;
	message: DockSentence[] | null;
	offers: ArcStepOffer[];
}

/**
 * Binds every lead naming this station against the world as it is now. A lead
 * whose step still fits becomes an offer here; one that no longer fits is
 * replaced by a new lead with its own source and age, or closes the arc when
 * no route is left.
 */
export const leadsAt = (
	state: RequestsState,
	galaxyIndex: number,
	here: CarrierKey,
): [string, LiveArc & { current: { kind: "lead" } }][] =>
	liveArcs(state).filter(
		(e): e is [string, LiveArc & { current: { kind: "lead" } }] =>
			e[1].status === "open" &&
			e[1].current.kind === "lead" &&
			e[1].current.requester.carrierKey === here &&
			e[1].current.requester.galaxyIndex === galaxyIndex,
	);

export function arcsOnDock(
	state: RequestsState,
	world: ArcWorld,
	site: ArcSite,
	now: number,
): ArcDockResult {
	const here = siteKey(site);
	const offers: ArcStepOffer[] = [];
	const messages: DockSentence[] = [];
	let current = state;
	for (const [arcId, journal] of leadsAt(state, world.galaxyIndex, here)) {
		if (journal.followUp) {
			if (followUpStale(journal.current.observedAt, now)) continue;
			const offer = needAt(world, site.record, site.station, journal.followUp);
			if (offer) {
				offers.push({ arcId, offer });
				messages.push({
					text: `${offer.title} is on this station's Board. ${journal.question}`,
					step: { arcId, offerId: offer.id },
				});
				continue;
			}
			const withdrawn = arcAction(current, { kind: "withdraw", id: arcId });
			if (withdrawn.ok) {
				current = withdrawn.state;
				messages.push({
					text: `The need here is gone. ${journal.question} No longer true.`,
				});
			}
			continue;
		}
		const arc = arcOf(current, arcId, journal);
		if (!arc) continue;
		const next = nextStep(arc, world);
		if (next.kind === "step" && next.offer.requester.carrierKey === here) {
			offers.push({ arcId, offer: next.offer });
			messages.push({
				text: `${next.offer.title} is on this station's Board for "${journal.question}".`,
				step: { arcId, offerId: next.offer.id },
			});
			continue;
		}
		if (next.kind === "step") {
			const moved = arcAction(current, {
				kind: "advance",
				id: arcId,
				current: leadOf(next.offer, site, now),
			});
			if (moved.ok) {
				current = moved.state;
				messages.push({
					text: `Nothing here fits "${journal.question}" any more. ${leadSentence(next.offer, site)}`,
				});
			}
			continue;
		}
		const dropped = arcAction(current, { kind: "drop", id: arcId });
		if (dropped.ok) {
			current = dropped.state;
			messages.push({
				text: `The trail for "${journal.question}" went cold.`,
			});
		}
	}
	return {
		state: current,
		message: messages.length > 0 ? messages : null,
		offers,
	};
}
