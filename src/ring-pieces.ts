import { iceFamilies, iceFamily, ringHeightfield } from "./ring-ice";
import { buildRockPieces, type RockPieces } from "./rock-pieces";
import type { RockHeightfield } from "./rock-heightfields";
const pieces: RockPieces[] = [];
export function ringPieces(rock: { shapeSeed: number }) {
	const k = iceFamily(rock);
	return (pieces[k] ??= buildRockPieces(ringHeightfield(rock), {
		label: "ring ice " + k,
	}));
}
export async function prebuildRingPieces(
	build: (k: number, h: RockHeightfield) => Promise<RockPieces>,
) {
	for (let k = 0; k < iceFamilies; k++) {
		if (pieces[k]) continue;
		const next = await build(k, ringHeightfield({ shapeSeed: k }));
		pieces[k] ??= next;
	}
}
