import { accountOf, nativeGrams } from "./commodity-pools";
import { massFromNative } from "./exact-amount";
import { readDeficit } from "./deficits";
import { marketRow, commodity, shelfQuantity } from "./market";
import type { YardMaterial, YardRequirement } from "./yard-terms";
import { escapeHtml } from "./escape-html";
import { purchasableHullNamed } from "./hull";
import {
	canReserveFor,
	switchTicket,
	yardSpace,
	commanderHold,
	isYardActionType,
	type ConsoleInput,
	type HullOffer,
	type StationAction,
} from "./station-commerce";
import {
	type YardProject,
	planYardChange,
	awaitingCollection,
	yardDecision,
	yardDepositUnits,
	depositTicket,
	yardAddress,
	yardProjectAt,
	yardProjectText,
	yardUnits,
} from "./yard-custody";

function yardStock(input: ConsoleInput, good: YardMaterial) {
	const row = marketRow(
		commodity(good),
		input.economy,
		input.station,
		input.gameTimeMin,
	);
	const deficit = readDeficit(
		input.stockDeficits ?? input.deficits,
		input.stationKey,
		good,
		input.gameTimeMin,
	);
	return shelfQuantity(row.quantity, deficit, input.stockMovements?.[good]);
}
const button = (action: StationAction, label: string) =>
	`<button class="lc-station-action" type="button" data-live-station-action="${action.type}" data-live-station-name="${escapeHtml(JSON.stringify(action))}">${escapeHtml(label)}</button>`;

function projectMaterialRow(
	input: ConsoleInput,
	p: YardProject,
	c: YardRequirement,
): string[] {
	const deposited = yardUnits(p.deposited[c.good]);
	const outstanding = c.tonnes - deposited;
	const held = Number(
		(accountOf(input.commander).basis[c.good]?.heldMass ?? 0n) /
			massFromNative(1, nativeGrams(c.good)),
	);
	const limit = Math.min(held, outstanding);
	const controls = [
		`<p>${c.good} · Required ${c.tonnes} t · Deposited ${deposited} t · Eligible aboard ${held} t · Outstanding ${outstanding} t · Yard supply ${yardStock(input, c.good)} t</p>`,
	];
	if (limit > 0)
		for (const quantity of new Set([1, limit]))
			controls.push(
				button(
					{
						type: "yard-deposit",
						hull: p.hull,
						good: c.good,
						quantity,
						ticket: depositTicket(p, c.good),
					},
					`DEPOSIT ${quantity} t ${c.good} · ${p.hull.toUpperCase()}`,
				),
			);

	return controls;
}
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
	const controls: string[] = [];
	if (!p || !awaitingCollection(p))
		for (const offer of offers) {
			if (!canReserveFor(offer)) continue;
			const components = offer.manufacture?.components;
			if (!components) continue;
			if (p && p.hull !== offer.hull) {
				const hull = offer.hull;
				const name = hull.toUpperCase();
				const { rows } = planYardChange(p, hull, yardSpace(input));
				const preview =
					rows
						.map(
							({ good, keep, now, waiting }) =>
								`${good} · Keep ${keep} t · Return now ${now} t · Collect here ${waiting} t`,
						)
						.join("<br>") || "No deposits to move.";
				controls.push(
					`<details><summary>CHANGE TO ${name}</summary><p>${preview}</p>${button({ type: "yard-switch", hull, ticket: switchTicket(input, p, hull) }, `CONFIRM ${name}`)}</details>`,
				);
				continue;
			}
			if (!p)
				controls.push(
					button(
						{
							type: "yard-start",
							hull: offer.hull,
							yard: yardAddress(
								input.yardLocation.galaxyIndex,
								input.stationKey,
							),
						},
						`START PROJECT · ${offer.hull.toUpperCase()}`,
					),
				);
			for (const c of components) {
				if (p?.wholeTonnes) {
					controls.push(...projectMaterialRow(input, p, c));
					continue;
				}
				const quantity = yardDepositUnits(input.commander, p, c.good, c.tonnes);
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
	if (p?.status === "open" && !p.returnFrom)
		controls.push(
			`<details><summary>CANCEL PROJECT</summary><p>All deposits become available for collection here. No fee.</p>${button({ type: "yard-cancel", ticket: yardDecision(p, "cancel") }, "CONFIRM CANCELLATION")}</details>`,
		);
	if (p && awaitingCollection(p))
		controls.push(
			"<p>Collect returns here before changing the project, depositing or buying a hull.</p>",
		);
	if (p)
		for (const [good, share] of Object.entries(p.reclaimable)) {
			const quantity = Math.min(1, yardUnits(share));
			const hold = commanderHold(input.commander, input.entrustedT);
			if (hold.usedT + quantity > hold.capacityT) {
				controls.push(`<p>Make room for ${quantity} t ${good}.</p>`);
				continue;
			}
			controls.push(
				button(
					{
						type: "yard-reclaim",
						good,
						quantity,
						ticket: yardDecision(p, good),
					},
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
	if (!isYardActionType(type)) return null;
	try {
		const p = JSON.parse(name);
		if (p.type !== type) return null;
		if (type === "yard-switch") {
			const hull = purchasableHullNamed(p.hull);
			return hull && typeof p.ticket === "string"
				? { type, hull, ticket: p.ticket }
				: null;
		}
		if (type === "yard-cancel")
			return typeof p.ticket === "string" ? { type, ticket: p.ticket } : null;
		if (type === "yard-start") {
			const hull = purchasableHullNamed(p.hull);
			if (!hull || typeof p.yard !== "string") return null;
			return { type, hull, yard: p.yard };
		}
		if (
			typeof p.good !== "string" ||
			!Number.isFinite(p.quantity) ||
			p.quantity <= 0
		)
			return null;
		if (type === "yard-reclaim")
			return typeof p.ticket === "string"
				? { type, good: p.good, quantity: p.quantity, ticket: p.ticket }
				: null;
		const hull = purchasableHullNamed(p.hull);
		if (hull)
			return {
				type,
				hull,
				good: p.good,
				quantity: p.quantity,
				ticket: p.ticket,
			};
	} catch {}
	return null;
}
