import type { CarrierKey } from "./carrier-key";
import type { SystemRecord } from "./galaxy";
import { isTrap } from "./false-beacon";
import { attackedPos } from "./incident-attack-place";
import { openShipmentIn, withShipment } from "./missing-shipment-rows";
import { lossRecord } from "./missing-shipment-state";
import type { Vec3 } from "./vec3";
import type { WorldState } from "./world-state";

/** A freighter the pilot has just destroyed. */
export interface Shot {
	key: CarrierKey;
	instance: number;
	pos: Vec3;
}

/** What a pilot's kill leaves of an incident: the wreck a pirate's would, and
 *  the good of the tonne tethered to it. `world` and null for any other ship.
 *  The carrier's own transition is already written.
 *  https://github.com/jcfischer/seelite/issues/1451 */
export function shotDown(
	world: WorldState,
	{ galaxy, index }: Pick<SystemRecord, "galaxy" | "index">,
	{ key, instance, pos }: Shot,
): { world: WorldState; good: string | null } {
	const { gameTime: endedAtS, seed } = world;
	const found = openShipmentIn(world.galaxies[galaxy], index);
	const flown =
		found?.attack &&
		!isTrap(found) &&
		found.binding.key === key &&
		found.binding.instance === instance &&
		(found.phase === "attacked" ||
			(found.phase === "scheduled" && found.binding.departureAtS <= endedAtS));
	if (!flown) return { world, good: null };
	const { clock: _over, ...row } = found;
	const lost = withShipment(world, galaxy, {
		...row,
		phase: "lost",
		attack: { ...row.attack, endedAtS, byPilot: true },
		loss: {
			pos: row.phase === "attacked" ? attackedPos(seed, row, endedAtS) : pos,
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
