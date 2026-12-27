import type { Caller, Party, Presence, Speaker } from "./conversation";
import type { SystemRecord } from "./galaxy";
import {
	memoryIncidentId,
	openShipmentIn,
	withShipment,
} from "./missing-shipment-rows";
import type { MissingShipmentRow } from "./missing-shipment-state";
import { lostFreighterId } from "./missing-shipment-wreck";
import { DISTRESS_LINES } from "./pilot-lines";
import type { GalaxyEnvelope, WorldState } from "./world-state";

/** How often a selected distress beacon sounds, game seconds. */
export const BEACON_REPEAT_S = 10;

const CALLER = "distress:";

/** Whether this party is a freighter that called for help. */
export const isDistressCall = (partyId: string): boolean =>
	partyId.startsWith(CALLER);

const distressId = (row: MissingShipmentRow) =>
	`${CALLER}${memoryIncidentId(row)}`;

/** The attack in this system whose crew has yet to call the pilot. */
export function callDue(
	world: WorldState,
	{ galaxy, index }: Pick<SystemRecord, "galaxy" | "index">,
): MissingShipmentRow | null {
	const row = openShipmentIn(world.galaxies[galaxy], index);
	return row?.phase === "attacked" && !row.attack!.called ? row : null;
}

/** `world` once the crew has called, which it does once in an attack. */
export const called = (
	world: WorldState,
	row: MissingShipmentRow,
): WorldState =>
	withShipment(world, row.binding.galaxy, {
		...row,
		attack: { ...row.attack, called: true },
	});

/** The crew as it introduces itself. Its radio carries across the system. */
export function distressCaller(row: MissingShipmentRow): Caller {
	const party: Party = {
		id: distressId(row),
		type: "ship",
		name: DISTRESS_LINES.name,
		does: null,
	};
	const { mayday, follow } = DISTRESS_LINES;
	return {
		speaker: {
			party,
			kind: "freighter",
			opening: [mayday, follow],
			goodbye: follow,
		},
		reachKm: Number.POSITIVE_INFINITY,
	};
}

/** What the pilot hails when it hails the beacon of a freighter under attack.
 *  A crew it has already spoken with says only that it is still there. */
export function beaconCrew(
	world: WorldState,
	{ galaxy, index }: Pick<SystemRecord, "galaxy" | "index">,
	contactId: string,
	spokenWith: (partyId: string) => boolean,
): Speaker | null {
	const row = openShipmentIn(world.galaxies[galaxy], index);
	if (row?.phase !== "attacked" || contactId !== lostFreighterId(index))
		return null;
	const { speaker } = distressCaller(row);
	return spokenWith(speaker.party.id)
		? { ...speaker, opening: [DISTRESS_LINES.again] }
		: speaker;
}

/** Where a caller is now, from its incident and what the pilot can see of it. */
export function distressPresence(
	{ missingShipments }: Pick<GalaxyEnvelope, "missingShipments">,
	partyId: string,
	{ km, inSight, struck }: { km: number; inSight: boolean; struck: boolean },
): Presence {
	const row = missingShipments.find((r) => distressId(r) === partyId);
	if (row?.phase === "scheduled") return "gone";
	if (!row || row.phase === "lost") return "destroyed";
	return { distanceKm: km, onScanner: inSight, firedOn: struck };
}

/** Whether a beacon that last sounded at `lastAtS` sounds again. */
export const beaconDue = (
	lastAtS: number,
	nowS: number,
	selected: boolean,
): boolean => selected && nowS - lastAtS >= BEACON_REPEAT_S;
