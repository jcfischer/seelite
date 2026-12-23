import { mix } from "./rng";

const geology = ["carbonaceous", "stony", "metallic"] as const;
export type Geology = (typeof geology)[number];

const thresholds: Record<Geology, readonly [number, number]> = {
	carbonaceous: [0.85, 0.98],
	stony: [0.15, 0.95],
	metallic: [0.05, 0.25],
};

export function fieldGeology(systemSeed: number, fieldSlot: number): Geology {
	return geology[mix(systemSeed, fieldSlot) % geology.length];
}

/** The triangular CDF of the two independent survey rolls preserves the field mix while making richer surveys more likely on metallic-looking rocks. */
export function rockGeology(
	dominant: Geology,
	oreRoll: number,
	gradeRoll: number,
): Geology {
	const sum = oreRoll + gradeRoll;
	// Stryker disable next-line EqualityOperator: both halves evaluate to exactly 0.5 at sum = 1
	const rank = sum < 1 ? (sum * sum) / 2 : 1 - (2 - sum) ** 2 / 2;
	const [carbon, stone] = thresholds[dominant];
	if (rank < carbon) return "carbonaceous";
	if (rank < stone) return "stony";
	return "metallic";
}
