import {
	type Party,
	type Speaker,
	type SpeakerFacts,
	shipPartyId,
} from "./conversation";
import { aidAnswer, disabledFreighter } from "./incident-aid";
import { lostFreighterId } from "./missing-shipment-wreck";
import { tradeOf, voiced } from "./pilot-lines";
import type { ScoopGear } from "./raider-wreck";
import type { System } from "./sim";
import type { Vec3 } from "./vec3";
import type { WorldState } from "./world-state";

interface StoppedFreighter {
	readonly contactId: ReturnType<typeof lostFreighterId>;
	readonly speaker: Speaker;
	readonly refusals: ReturnType<typeof voiced>["refusals"];
}

/** The crew of the disabled freighter here, once the pilot has found it. It is
 *  the ship it was before its drive failed, on the same voyage. */
export function stoppedFreighter(
	world: WorldState,
	system: System,
	at: number,
): StoppedFreighter | null {
	const found = disabledFreighter(world, system, at);
	if (!found) return null;
	const { hull, row } = found;
	const { index } = system.record;
	const { key, instance, voyage } = row.binding;
	const stopped = row.timeline!.aidAtS === undefined ? "disabled" : "repairing";
	return {
		contactId: lostFreighterId(index),
		...voiced(hull.damage === "under-way" ? "freighter" : stopped, {
			id: shipPartyId(key, instance, voyage),
			type: "ship",
			name: hull.name!,
			does: tradeOf("freighter").does,
		}),
	};
}

/** What the crew can answer from: that it can take help from this ship now. */
export function stoppedFreighterFacts(
	world: WorldState,
	system: System,
	party: Party,
	helper: {
		readonly ship: { pos: Vec3; vel: Vec3 };
		readonly gear: ScoopGear;
	},
	at: number,
): SpeakerFacts {
	const here = stoppedFreighter(world, system, at)?.speaker.party.id;
	const helps =
		here === party.id &&
		aidAnswer(world, system, helper.ship, helper.gear, at) === "accepted";
	return {
		own: helps ? { disabled: { text: party.name, fact: party.id } } : {},
		record: {},
		reports: [],
		found: new Set(),
	};
}
