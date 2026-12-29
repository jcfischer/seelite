import { escapeHtml } from "./escape-html";
import { purchasableHullNamed } from "./hull";
import type {
	ConsoleInput,
	HullOffer,
	StationAction,
} from "./station-commerce";
import { yardProjectAt, yardProjectText, yardUnits } from "./yard-custody";

export function yardControls(
	input: ConsoleInput,
	offers: readonly HullOffer[],
): string {
	if (!input.manufacture || !input.yardLocation) return "";
	const p = yardProjectAt(
		input.commander,
		input.yardLocation.galaxyIndex,
		input.stationKey,
	);
	const button = (action: StationAction, label: string) =>
		`<button class="lc-station-action" type="button" data-live-station-action="${action.type}" data-live-station-name="${escapeHtml(JSON.stringify(action))}">${escapeHtml(label)}</button>`;
	const controls: string[] = [];
	if (!p || p.status === "open")
		for (const offer of offers) {
			if (p && p.hull !== offer.hull) continue;
			if (
				!offer.accepted &&
				!["insufficient-credits", "hull-hold", "berth-occupied"].includes(
					offer.reason,
				)
			)
				continue;
			const components = offer.manufacture?.components;
			if (!components) continue;
			for (const c of components) {
				const quantity = Math.min(
					1,
					input.commander.cargo[c.good] ?? 0,
					c.tonnes - yardUnits(p?.deposited[c.good]),
				);
				if (quantity > 0)
					controls.push(
						button(
							{
								type: "yard-deposit",
								hull: offer.hull,
								good: c.good,
								quantity,
							},
							`DEPOSIT ${quantity} t ${c.good} · ${offer.hull.toUpperCase()}`,
						),
					);
			}
		}
	if (p?.status === "open")
		controls.push(
			button({ type: "yard-cancel" }, "CANCEL PROJECT · RETURN MATERIALS"),
		);
	if (p)
		for (const [good, share] of Object.entries(p.reclaimable)) {
			const quantity = Math.min(1, yardUnits(share));
			controls.push(
				button(
					{ type: "yard-reclaim", good, quantity },
					`RECLAIM ${quantity} t ${good}`,
				),
			);
		}
	return `<div data-live-yard-project><p>${p ? escapeHtml(yardProjectText(p)) : "Deposit materials toward one hull at this yard. Prices are confirmed at purchase."}</p>${controls.join("")}</div>`;
}
export function yardActionNamed(
	type: string,
	name: string,
): StationAction | null {
	try {
		const p = JSON.parse(name);
		if (p.type !== type) return null;
		if (type === "yard-cancel") return { type };
		if (
			typeof p.good !== "string" ||
			!Number.isFinite(p.quantity) ||
			p.quantity <= 0
		)
			return null;
		if (type === "yard-reclaim")
			return { type, good: p.good, quantity: p.quantity };
		const hull = purchasableHullNamed(p.hull);
		if (type === "yard-deposit" && hull)
			return { type, hull, good: p.good, quantity: p.quantity };
	} catch {}
	return null;
}
