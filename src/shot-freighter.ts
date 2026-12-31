import type { CarrierKey } from "./carrier-key";
import type { SystemRecord } from "./galaxy";
import { isTrap } from "./false-beacon";
import { attackedPos } from "./incident-attack-place";
import { openShipmentIn, withShipment } from "./missing-shipment-rows";
import { lossRecord } from "./missing-shipment-state";
import type { Vec3 } from "./vec3";
import type { WorldState } from "./world-state";

type Place = Pick<SystemRecord, "galaxy" | "index">;

/** The ship the pilot has just hit. */
export interface Struck {
	key: CarrierKey;
	instance: number;
}

/** A freighter the pilot has just destroyed. */
export interface Shot extends Struck {
	pos: Vec3;
}

/** The incident whose freighter this is, while that freighter flies. */
function flownIn(
	world: WorldState,
	{ galaxy, index }: Place,
	{ key, instance }: Struck,
) {
	const row = openShipmentIn(world.galaxies[galaxy], index);
	return row &&
		!isTrap(row) &&
		row.binding.key === key &&
		row.binding.instance === instance &&
		(row.phase === "attacked" ||
			(row.phase === "scheduled" && row.binding.departureAtS <= world.gameTime))
		? row
		: null;
}

/** An incident remembers that the pilot hit its freighter. The same `world`
 *  for any other ship, and when it is remembered already.
 *  https://github.com/jcfischer/seelite/issues/1578 */
export function shotAt(
	world: WorldState,
	place: Place,
	struck: Struck,
): WorldState {
	const row = flownIn(world, place, struck);
	return !row || row.struckByPilot
		? world
		: withShipment(world, place.galaxy, { ...row, struckByPilot: true });
}

/** What a pilot's kill leaves of an incident: the wreck a pirate's would, and
 *  the good of the tonne tethered to it. `world` and null for any other ship.
 *  The carrier's own transition is already written.
 *  https://github.com/jcfischer/seelite/issues/1451 */
export function shotDown(
	world: WorldState,
	place: Place,
	shot: Shot,
): { world: WorldState; good: string | null } {
	const { gameTime: endedAtS, seed } = world;
	const found = flownIn(world, place, shot);
	if (!found?.attack) return { world, good: null };
	const { clock: _over, ...row } = found;
	const lost = withShipment(world, place.galaxy, {
		...row,
		phase: "lost",
		attack: { ...row.attack, endedAtS, byPilot: true },
		loss: {
			pos:
				row.phase === "attacked" ? attackedPos(seed, row, endedAtS) : shot.pos,
			...lossRecord(undefined),
		},
	});
	return { world: lost, good: row.binding.good };
}

/** The hold as it drifts free, less the tonne still tethered to the wreck. */
export const withoutWreckTonne = <
	Line extends { readonly good: string; readonly tonnes: number },
>(
	manifest: readonly Line[],
	good: string | null,
): Line[] =>
	manifest
		.map((line) =>
			line.good === good ? { ...line, tonnes: line.tonnes - 1 } : line,
		)
		.filter(({ tonnes }) => tonnes > 0);
