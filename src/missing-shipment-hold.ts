import type { WorldState } from "./world-state";

/** Custody stays on the incident; these are projections, never a second inventory. */
export function shipmentHeldItems(world?: WorldState) {
	// Stryker disable next-line ArrayDeclaration: an absent world and a placeholder without an incident both flatten to no held items. https://github.com/jcfischer/seelite/issues/1436
	return (world?.galaxies ?? []).flatMap(({ missingShipment: r }) => {
		if (!r) return [];
		return [
			{
				held: r.items.pod.state === "held",
				label: `Sealed survivor pod — ${r.items.pod.name}`,
				tonnes: 1,
			},
			{
				held: r.items.cargo.state === "held",
				label: `Claimed ${r.binding.good}`,
				tonnes: 1,
			},
			{
				held: r.items.recorder.state === "held",
				label: `Flight recorder — loss ${r.binding.lossAtS.toFixed(0)} s; incoming fire; identification damaged`,
				tonnes: 0,
			},
		].filter((i) => i.held);
	});
}

export const shipmentHeldTonnes = (world?: WorldState) =>
	shipmentHeldItems(world).reduce((sum, i) => sum + i.tonnes, 0);
