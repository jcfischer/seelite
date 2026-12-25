import { DOMAIN } from "./domains";
import { freighterCapacityT } from "./freighter-voyages";
import { COMMODITIES } from "./market";
import type { MissingShipmentRow } from "./missing-shipment-state";
import { RAIDER_LEG_CHANCE, raiderLegChance } from "./raider-slots";
import { carrierInstanceSeed } from "./carrier-standing";
import { mix, seededRand } from "./rng";

/** Why a freighter was lost. https://github.com/jcfischer/seelite/issues/1443 */
export type IncidentCause = "piracy" | "accident" | "failure";

/** The causes a row stores. Piracy is stored as no cause, as it was before there were others. */
export const STORED_CAUSES = ["accident", "failure"] as const;
export type StoredCause = (typeof STORED_CAUSES)[number];

type Binding = MissingShipmentRow["binding"];

export const causeOf = (
	row: Pick<MissingShipmentRow, "cause">,
): IncidentCause => row.cause ?? "piracy";

const share = (value: number) => Math.min(1, Math.max(0, value));

const routeRisk = (government: number) =>
	share(
		(raiderLegChance(government) - RAIDER_LEG_CHANCE.corporate) /
			(RAIDER_LEG_CHANCE.anarchy - RAIDER_LEG_CHANCE.corporate),
	);

function cargoValue({ good, tonnes, systemSeed, key, instance }: Binding) {
	const legal = COMMODITIES.filter((c) => c.unit === "t" && !c.illegal);
	const price = legal.find((c) => c.name === good)?.basePrice ?? 0;
	const dearest = Math.max(...legal.map((c) => c.basePrice));
	const holdT = freighterCapacityT(systemSeed, key, instance, "freighter");
	return share((price * tonnes) / (dearest * holdT));
}

/** Accident and failure weigh one each. Piracy weighs one, and up to one more
 *  each for the danger of the route and the value of the cargo. */
export const incidentCauseWeights = (
	binding: Binding,
	government: number,
): Record<IncidentCause, number> => ({
	piracy: 1 + routeRisk(government) + cargoValue(binding),
	accident: 1,
	failure: 1,
});

/** The one draw of a voyage: the same for every time it is asked for. */
export function drawIncidentCause(
	seed: number,
	binding: Binding,
	government: number,
): IncidentCause {
	const { systemSeed, key, instance, voyage } = binding;
	const ship = carrierInstanceSeed(
		systemSeed,
		key,
		instance,
		DOMAIN.SHIPMENT_CAUSE,
	);
	const weights = incidentCauseWeights(binding, government);
	const total = weights.piracy + weights.accident + weights.failure;
	const at = seededRand(mix(mix(ship, seed), voyage))() * total;
	// Stryker disable next-line EqualityOperator: a draw of exactly the bound is one value in 2^32
	if (at < weights.accident) return "accident";
	// Stryker disable next-line EqualityOperator: a draw of exactly the bound is one value in 2^32
	return at < weights.accident + weights.failure ? "failure" : "piracy";
}
