import { lostAtS } from "./incident-attack";
import { findShipment } from "./missing-shipment-rows";
import { generateGalaxy } from "./galaxy";
import { type Ladder, type LadderRecord, rungsOf } from "./ladder";
import {
	bandFrom,
	beaconArea,
	type ShipmentLead,
	shipmentLeads,
} from "./missing-shipment-clues";
import { causeOf, type IncidentCause } from "./incident-cause";
import { type MissingShipmentRow } from "./missing-shipment-state";
import { anchorFor } from "./incident-resume";
import { makeSystem } from "./sim";
import { length } from "./vec3";
import type { WorldState } from "./world-state";

export const SHIPMENT_CAREER_RUNG = 1;
export const BEACON_INTERPRETATION_RATIO = 0.5;
export interface VisitedShipmentQuote {
	galaxy: number;
	system: number;
	stationId: string;
	source: string;
	atS: number;
	good: string;
	stock: number;
	buyCr: number;
}
export interface ShipmentInvestigationInput {
	world: WorldState;
	galaxy: number;
	system: number;
	stationId: string | null;
	ladders: LadderRecord;
	quotes: readonly VisitedShipmentQuote[];
	selected: ReadonlyMap<string, readonly Ladder[]>;
}
export interface ShipmentCareerAction {
	career: Ladder;
	label: string;
	enabled: boolean;
	reason: string;
	text?: string;
}
const LABELS: Record<Ladder, string> = {
	trade: "Compare supplier markets",
	exploration: "Interpret damaged beacon",
	combat: "Reconstruct attack direction",
};

const DAMAGE_READINGS: Record<IncidentCause, string> = {
	piracy:
		"Inconclusive: observed damage carries no recorded attack bearings. Attacker unidentified.",
	accident:
		"No attack to reconstruct: the hull is torn by a collision. No attacker recorded.",
	failure:
		"No attack to reconstruct: the hull is whole and its drive has failed.",
};

const originObservation = (row: MissingShipmentRow) =>
	row.observations.find((o) => o.channel === "report" || o.channel === "relay");

function actions(
	input: ShipmentInvestigationInput,
	row: MissingShipmentRow,
): ShipmentCareerAction[] {
	const { system, ladders } = input;
	const rungs = rungsOf(ladders);
	return (["trade", "exploration", "combat"] as const).map((career) => {
		let reason = "";
		if (rungs[career] < SHIPMENT_CAREER_RUNG)
			reason = `Requires banked ${career} rung ${SHIPMENT_CAREER_RUNG}.`;
		else if (system !== row.binding.system)
			reason = "Return to the incident system.";
		else if (career === "trade" && !originObservation(row))
			reason = "Obtain the refinery report first.";
		else if (
			career === "exploration" &&
			(row.identifiedAtS !== undefined ||
				!row.observations.some((o) => o.channel === "sweep"))
		)
			reason = "Requires an unresolved beacon sweep reading.";
		else if (career === "combat" && row.identifiedAtS === undefined)
			reason = "Approach and identify the wreck first.";
		return { career, label: LABELS[career], enabled: !reason, reason };
	});
}
function resultText(
	input: ShipmentInvestigationInput,
	row: MissingShipmentRow,
	career: Ladder,
): string {
	const { world, galaxy } = input;
	if (career === "combat") return DAMAGE_READINGS[causeOf(row)];
	if (career === "exploration")
		return "Damaged beacon interpreted: sweep uncertainty halved. Fly the area to identify its source.";
	const b = row.binding;
	const sys = makeSystem(
		generateGalaxy(world.seed, galaxy).systems[b.system],
		world.gameTime,
	);
	const origin = sys.bodies.find((body) => body.id === b.from)!.name;
	const observation = originObservation(row)!;
	const provenance = `source: ${observation.source}, ${Math.floor(world.gameTime - observation.atS)}s old`;
	const quote = input.quotes
		.filter(
			(q) =>
				q.galaxy === galaxy &&
				q.good === b.good &&
				q.stock > 0 &&
				q.atS <= world.gameTime,
		)
		.sort((a, b) => b.atS - a.atS)[0];
	if (!quote)
		return `${b.good}: shipment origin ${origin}, ${provenance}. No visited market quote; current stock unknown.`;
	const supplier = makeSystem(
		generateGalaxy(world.seed, galaxy).systems[quote.system],
		quote.atS,
	).bodies.find((body) => body.id === quote.stationId)!.name;
	return `${b.good}: shipment origin ${origin} (${provenance}). Last known supplier ${supplier}: ${quote.stock} t at ${quote.buyCr} Cr, source: ${quote.source}, ${Math.floor(world.gameTime - quote.atS)}s old. Current stock unknown.`;
}

/** The same banked-record gate is used by the report and its click handler. */
export function investigateShipment(
	input: ShipmentInvestigationInput,
	career: Ladder,
	incidentId: string,
): { text: string } | null {
	const report = shipmentReports(input).find(
		(r) => r.incidentId === incidentId,
	);
	if (!report?.actions.some((a) => a.career === career && a.enabled))
		return null;
	const row = findShipment(input.world.galaxies[input.galaxy], incidentId)!;
	return { text: resultText(input, row, career) };
}

export type ShipmentReport = ShipmentLead & {
	incidentId: string;
	actions: ShipmentCareerAction[];
};

/** Optional interpretations of earned information, never a discovery or a target. */
export function shipmentReports(
	input: ShipmentInvestigationInput,
): ShipmentReport[] {
	const { world, galaxy } = input;
	return shipmentLeads(world, galaxy, input, true).flatMap((lead) => {
		const row = findShipment(world.galaxies[galaxy], lead.incidentId)!;
		return row.resolvedAtS === undefined ? [reportOn(input, row, lead)] : [];
	});
}

function reportOn(
	input: ShipmentInvestigationInput,
	row: MissingShipmentRow,
	lead: ShipmentLead & { incidentId: string },
): ShipmentReport {
	const { world, galaxy } = input;
	const b = row.binding;
	const available = actions(input, row);
	// Stryker disable next-line ArrayDeclaration: a placeholder entry names no career, so it selects none
	const selected = input.selected.get(lead.incidentId) ?? [];
	for (const action of available)
		if (action.enabled && selected.includes(action.career))
			action.text = resultText(input, row, action.career);
	let band = lead.band;
	let region = lead.region;
	if (band && available.some((a) => a.career === "exploration" && a.text)) {
		const sys = makeSystem(
			generateGalaxy(world.seed, galaxy).systems[b.system],
			lostAtS(row),
		);
		const anchored = anchorFor(sys.bodies, row.loss!.pos, sys.contents.star.id);
		const km = length(anchored.offset);
		const width = (band.hiKm - band.loKm) * BEACON_INTERPRETATION_RATIO;
		// Stryker disable next-line EqualityOperator: either half contains a wreck exactly on their shared boundary. https://github.com/jcfischer/seelite/issues/1435
		const loKm = km < band.loKm + width ? band.loKm : band.hiKm - width;
		band = { loKm, hiKm: loKm + width };
		const anchor = sys.bodies.find(
			(body) => body.id === beaconArea(world, galaxy, b.system)!.anchorId,
		)!.name;
		region = `Interpreted beacon area, ${bandFrom(band, anchor)}`;
	}
	return { ...lead, band, region, actions: available };
}
