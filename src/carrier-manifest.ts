import type { CarrierKey } from "./carrier-key";
import { carrierInstanceSeed } from "./carrier-standing";
import { DOMAIN } from "./domains";
import { cargoWeights, pickWeightedIndex } from "./raider-wreck";
import { mix, seededRand } from "./rng";

export const MANIFEST_LINES = { min: 1, max: 4 } as const;
/** The share of the hold a voyage fills, drawn per voyage in this range. */
export const MANIFEST_FILL = { min: 0.4, max: 1 } as const;

export interface ManifestLine {
	good: string;
	tonnes: number;
}

/** The legacy seeded hold for a voyage without a committed freight load. */
export function carrierManifest(
	systemSeed: number,
	key: CarrierKey,
	instanceOrdinal: number,
	voyageOrdinal: number,
	hold: { holdT: number; government: number },
): readonly ManifestLine[] {
	const rand = seededRand(
		mix(
			carrierInstanceSeed(
				systemSeed,
				key,
				instanceOrdinal,
				DOMAIN.CARRIER_MANIFEST,
			),
			voyageOrdinal,
		),
	);
	const holdT = Math.max(0, Math.floor(hold.holdT));
	const fill =
		MANIFEST_FILL.min + rand() * (MANIFEST_FILL.max - MANIFEST_FILL.min);
	const tonnes = Math.max(1, Math.min(holdT, Math.round(holdT * fill)));
	const span = MANIFEST_LINES.max - MANIFEST_LINES.min + 1;
	const drawn =
		MANIFEST_LINES.min + Math.min(span - 1, Math.floor(rand() * span));
	const count = Math.min(drawn, tonnes);

	const pool = cargoWeights(hold.government).filter((w) => w.weight > 0);
	const goods: string[] = [];
	for (let i = 0; i < count && pool.length > 0; i++) {
		const at = pickWeightedIndex(pool, rand);
		goods.push(pool[at].good.name);
		pool.splice(at, 1);
	}

	const shares = goods.map(() => rand() + 0.05);
	const shareTotal = shares.reduce((sum, s) => sum + s, 0);
	const spare = tonnes - goods.length;
	const split = shares.map((s) => 1 + Math.floor((spare * s) / shareTotal));
	split[0] += tonnes - split.reduce((sum, t) => sum + t, 0);
	return goods.map((good, i) => ({ good, tonnes: split[i] }));
}
