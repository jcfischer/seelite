import {
	arcAction,
	FOLLOW_UP_PREFIX,
	type FollowUpFamily,
	followUpStale,
} from "./arc-journal";
import type { ArcPlay, DockSentence } from "./arc-play";
import { needElsewhere } from "./arcs";
import { systemIndexOfKey } from "./carrier-key";
import { DERELICT_SALVAGER_S } from "./derelict-slots";
import { cargoOf } from "./jobs";
import { memoryIncidentId } from "./missing-shipment-rows";
import type { MissingShipmentRow } from "./missing-shipment-state";
import { distrustedAt } from "./recording-promise";
import type { RequestsState } from "./requests";
import { stationAt } from "./shipment-port";
import type { WorldState } from "./world-state";

const HOURS = DERELICT_SALVAGER_S / 3600;

interface Introduction {
	id: string;
	from: string;
	stationId: string;
	atS: number;
	family: FollowUpFamily;
	trusted: boolean;
}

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
			id: `${prefix}contact`,
			from: `${met.knower} at ${met.source}`,
			stationId: from,
			atS: met.atS,
			family: "procurement",
			trusted: !row.attack?.byPilot,
		});
	const distrusts = (buyer: string) =>
		m.promises.some((p) => p.beneficiary === buyer && distrustedAt(p, now));
	const receipt = m.receipts.find((r) => !distrusts(r.buyer)) ?? m.receipts[0];
	if (receipt)
		out.push({
			id: `${prefix}buyer`,
			from: `the ${receipt.buyer} at ${stationName(to)}`,
			stationId: to,
			atS: receipt.atS,
			family: "courier",
			trusted: !distrusts(receipt.buyer),
		});
	return out;
}

export interface FollowUpResult {
	state: RequestsState;
	message: DockSentence[] | null;
}

/**
 * Closes untaken tips that went stale or lost their source's trust, then asks
 * whoever at this dock was introduced for one real need in another system.
 * Nothing is recorded without such a need, and a full journal records nothing.
 */
export function followUpsAt(
	state: RequestsState,
	world: WorldState,
	{ world: arcWorld, site }: ArcPlay,
	now: number,
): FollowUpResult {
	let current = state;
	const messages: DockSentence[] = [];
	const close = (id: string, answer: string) => {
		current = arcAction(current, { kind: "answer", id, answer }).state;
	};
	// Stryker disable next-line ConditionalExpression: only a lead carries an observation time, so nothing else is ever stale
	for (const [id, arc] of Object.entries(state.arcsById))
		if ("current" in arc && arc.current.kind === "lead")
			if (arc.followUp && followUpStale(arc.current.observedAt, now))
				close(id, "Concluded: the tip went stale before you took it.");
	for (const [galaxy, env] of world.galaxies.entries())
		for (const row of env.missingShipments)
			for (const intro of introductions(world, row, now)) {
				if (current.arcsById[intro.id]) {
					if (!intro.trusted)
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
				const offer = needElsewhere(arcWorld, site.record.index, intro.family);
				if (!offer) continue;
				const system = arcWorld.systems.find(
					(s) => s.index === systemIndexOfKey(offer.requester.carrierKey),
				)!;
				const need =
					intro.family === "procurement"
						? `is short of ${cargoOf(offer)!.goodName}`
						: "has a delivery waiting";
				const question = `A tip from ${intro.from}: ${offer.requesterName} in ${system.name} ${need}.`;
				const opened = arcAction(current, {
					kind: "open",
					id: intro.id,
					question,
					answerPayoutCr: 0,
					followUp: intro.family,
					current: {
						kind: "lead",
						requester: {
							galaxyIndex: offer.requester.galaxyIndex,
							carrierKey: offer.requester.carrierKey,
						},
						requesterName: `${offer.requesterName} (${system.name})`,
						source: intro.from,
						observedAt: intro.atS,
					},
				});
				current = opened.state;
				messages.push({
					text: opened.ok
						? `${question} It is in your Journal for ${HOURS} h and commits you to nothing.`
						: `A tip from ${intro.from} is waiting. ${opened.message}`,
				});
			}
	return {
		state: current,
		message: messages.length > 0 ? messages : null,
	};
}
