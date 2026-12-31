import {
	arcAction,
	FOLLOW_UP_PREFIX,
	type FollowUp,
	followUpStale,
} from "./arc-journal";
import type { ArcPlay, DockSentence } from "./arc-play";
import { needElsewhere } from "./arcs";
import { systemIndexOfKey } from "./carrier-key";
import { DERELICT_SALVAGER_S } from "./derelict-slots";
import { targetAgeLabel } from "./display-contact";
import { cargoOf } from "./jobs";
import { attackedByPilot } from "./incident-attack";
import { memoryIncidentId } from "./missing-shipment-rows";
import type { MissingShipmentRow } from "./missing-shipment-state";
import { distrustedAt } from "./recording-promise";
import type { RequestsState } from "./requests";
import { stationAt } from "./shipment-port";
import type { WorldState } from "./world-state";

interface Introduction {
	id: string;
	from: () => string;
	stationId: string;
	atS: number;
	source: { family: "procurement" } | { family: "courier"; buyer: string };
	trusted: boolean;
}

const distrusts = (
	row: MissingShipmentRow,
	buyer: string,
	now: number,
): boolean =>
	row.memory!.promises.some(
		(p) => p.beneficiary === buyer && distrustedAt(p, now),
	);

function introductions(
	world: WorldState,
	row: MissingShipmentRow,
	now: number,
): Introduction[] {
	const m = row.memory;
	// Stryker disable next-line ArrayDeclaration: an entry that is no introduction has no trust, so it is skipped
	if (!m) return [];
	const { galaxy, system, from, to } = row.binding;
	const stationName = (id: string) =>
		stationAt(world.seed, galaxy, system, id).station!.name;
	const prefix = `${FOLLOW_UP_PREFIX}${memoryIncidentId(row)}:`;
	// Stryker disable next-line ArrayDeclaration: an entry that is no introduction has no trust, so it is skipped
	const out: Introduction[] = [];
	const met = m.facts.find((f) => f.id === "introduction");
	if (met)
		out.push({
			id: `${prefix}captain`,
			from: () => `${met.knower} at ${met.source}`,
			stationId: from,
			atS: met.atS,
			source: { family: "procurement" },
			trusted: !attackedByPilot(row),
		});
	const receipt =
		m.receipts.find((r) => !distrusts(row, r.buyer, now)) ?? m.receipts[0];
	if (receipt)
		out.push({
			id: `${prefix}buyer`,
			from: () => `the ${receipt.buyer} at ${stationName(to)}`,
			stationId: to,
			atS: receipt.atS,
			source: { family: "courier", buyer: receipt.buyer },
			trusted: !distrusts(row, receipt.buyer, now),
		});
	return out;
}

export interface FollowUpResult {
	state: RequestsState;
	message: DockSentence[] | null;
}

function withdrawnBySource(
	state: RequestsState,
	row: MissingShipmentRow,
	intro: Introduction,
	now: number,
): boolean {
	const { followUp } = state.arcsById[intro.id] as { followUp?: FollowUp };
	return followUp?.family === "courier"
		? distrusts(row, followUp.buyer, now)
		: !intro.trusted;
}

function openTip(
	state: RequestsState,
	{ world, site }: ArcPlay,
	intro: Introduction,
	now: number,
): { state: RequestsState; message: DockSentence } | null {
	const offer = needElsewhere(world, site.record.index, intro.source.family);
	if (!offer) return null;
	const system = world.systems.find(
		(s) => s.index === systemIndexOfKey(offer.requester.carrierKey),
	)!;
	const followUp: FollowUp =
		intro.source.family === "procurement"
			? { family: "procurement", goodName: cargoOf(offer)!.goodName }
			: intro.source;
	const need =
		followUp.family === "procurement"
			? `is short of ${followUp.goodName}`
			: "has a delivery waiting";
	const from = intro.from();
	const question = `A tip from ${from}: ${offer.requesterName} in ${system.name} ${need}.`;
	const left = targetAgeLabel(DERELICT_SALVAGER_S - (now - intro.atS));
	const opened = arcAction(state, {
		kind: "open",
		id: intro.id,
		question,
		answerPayoutCr: 0,
		followUp,
		current: {
			kind: "lead",
			requester: {
				galaxyIndex: offer.requester.galaxyIndex,
				carrierKey: offer.requester.carrierKey,
			},
			requesterName: `${offer.requesterName} (${system.name})`,
			source: from,
			observedAt: intro.atS,
		},
	});
	return {
		state: opened.state,
		message: {
			text: opened.ok
				? `${question} It is in your Journal for ${left} and commits you to nothing.`
				: `A tip from ${from} is waiting. ${opened.message}`,
		},
	};
}

/**
 * Closes untaken tips that went stale or lost their source's trust, then asks
 * whoever at this dock was introduced for one real need in another system.
 * Nothing is recorded without such a need, and a full journal records nothing.
 */
export function followUpsAt(
	state: RequestsState,
	world: WorldState,
	play: ArcPlay,
	now: number,
): FollowUpResult {
	const { world: arcWorld, site } = play;
	let current = state;
	const messages: DockSentence[] = [];
	const close = (id: string, answer: string) => {
		current = arcAction(current, { kind: "answer", id, answer }).state;
	};
	for (const [id, arc] of Object.entries(state.arcsById)) {
		// Stryker disable next-line ConditionalExpression: only a follow-up lead reaches the age test, whatever this says
		if ("current" in arc && arc.current.kind === "lead")
			if (arc.followUp && followUpStale(arc.current.observedAt, now))
				close(id, "Concluded: the tip went stale before you took it.");
	}
	for (const [galaxy, env] of world.galaxies.entries())
		for (const row of env.missingShipments)
			for (const intro of introductions(world, row, now)) {
				if (current.arcsById[intro.id]) {
					if (withdrawnBySource(current, row, intro, now))
						close(intro.id, "Concluded: the tip was withdrawn.");
					continue;
				}
				if (
					!intro.trusted ||
					followUpStale(intro.atS, now) ||
					galaxy !== arcWorld.galaxyIndex ||
					row.binding.system !== site.record.index ||
					intro.stationId !== site.station.id
				)
					continue;
				const opened = openTip(current, play, intro, now);
				if (!opened) continue;
				current = opened.state;
				messages.push(opened.message);
			}
	return {
		state: current,
		message: messages.length > 0 ? messages : null,
	};
}
