import { applyHoldEvent, type Holdings } from "../../src/holdings";
import { PLAYER_BASELINE_HULL } from "../../src/hull";
import type { AidAnswer } from "../../src/incident-aid";
import { emptyLadderRecord, emptyPending } from "../../src/ladder";
import type { ScoopGear } from "../../src/raider-wreck";
import { emptyRequests } from "../../src/requests";
import type { System } from "../../src/sim";
import { newCommander } from "../../src/station-commerce";
import type { Vec3 } from "../../src/vec3";
import type { WorldState } from "../../src/world-state";

const holdings: Holdings = {
	commander: newCommander(PLAYER_BASELINE_HULL),
	requests: emptyRequests(),
	ladders: emptyLadderRecord(),
	ladderPending: emptyPending(),
};

/** A new pilot's offer of help, through the hold event the game uses. */
export function offerAid(
	world: WorldState,
	system: System,
	ship: { pos: Vec3; vel: Vec3 },
	gear: ScoopGear,
	at: number,
): { world: WorldState; answer: AidAnswer } {
	const event = { kind: "incident-aid" as const, system, ship, gear, at };
	const out = applyHoldEvent(holdings, world, event);
	if (out.holdings !== holdings) throw new Error("an offer moved a holding");
	return { world: out.world, answer: out.signals.aid! };
}
