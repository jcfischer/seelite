import { arcAction, type JournalArc, MAX_OPEN_ARCS } from "./arc-journal";
import {
	type Arc,
	type ArcStep,
	type ArcWorld,
	answerFamilyOf,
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

function arcOf(state: RequestsState, id: string, journal: LiveArc): Arc | null {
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
		foreseen: [],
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
		? `${offer.title} is offered here, on this station's Requests tab.`
		: `Lead from ${site.station.name}: ${offer.requesterName} may have the next step. Dock there to see it.`;

const liveArcs = (state: RequestsState): [string, LiveArc][] =>
	Object.entries(state.arcsById).filter((e): e is [string, LiveArc] =>
		isLive(e[1]),
	);

/**
 * What a report does to the arcs. Reporting an arc's current step advances it
 * to the next lead, or pays the pinned answer reward once with the final step; reporting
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
	const step = liveArcs(state).find(
		([, a]) => a.current.kind === "step" && a.current.offerId === reportedId,
	);
	if (step) {
		const [arcId, journal] = step;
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
						message: `The trail went cold: ${next.reason}. The arc is closed.`,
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
	if (
		liveArcs(state).length >= MAX_OPEN_ARCS ||
		Object.hasOwn(state.arcsById, reportedId)
	)
		return none;
	const opened = openArc(world, site.record, site.station);
	if (!opened.ok) return none;
	const first = nextStep(opened.arc, world);
	if (first.kind !== "step") return none;
	const result = arcAction(state, {
		kind: "open",
		id: reportedId,
		question: opened.arc.question,
		answerPayoutCr: opened.arc.answerPayoutCr,
		questionKind: opened.arc.kind,
		current: leadOf(first.offer, site, now),
	});
	return result.ok
		? {
				state: result.state,
				message: `${opened.arc.question} ${leadSentence(first.offer, site)} Reading it commits you to nothing.`,
				answerCr: 0,
			}
		: none;
}

export interface ArcDockResult {
	state: RequestsState;
	message: string | null;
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
	const messages: string[] = [];
	let current = state;
	for (const [arcId, journal] of leadsAt(state, world.galaxyIndex, here)) {
		const arc = arcOf(current, arcId, journal);
		if (!arc) continue;
		const next = nextStep(arc, world);
		if (next.kind === "step" && next.offer.requester.carrierKey === here) {
			offers.push({ arcId, offer: next.offer });
			messages.push(
				`${next.offer.title} is on this station's Requests tab for "${journal.question}".`,
			);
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
				messages.push(
					`Nothing here fits "${journal.question}" any more. ${leadSentence(next.offer, site)}`,
				);
			}
			continue;
		}
		const dropped = arcAction(current, { kind: "drop", id: arcId });
		if (dropped.ok) {
			current = dropped.state;
			messages.push(`The trail for "${journal.question}" went cold.`);
		}
	}
	return {
		state: current,
		message: messages.length > 0 ? messages.join(" ") : null,
		offers,
	};
}
