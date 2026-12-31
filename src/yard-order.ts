import { purchasableHullNamed } from "./hull";
import { materialOrder } from "./module-order";
import type {
	ConsoleInput,
	HullOffer,
	StationAction,
} from "./station-commerce";
import {
	encodeYardProjects,
	yardUnits,
	type YardProject,
} from "./yard-custody";
import type { YardQuote } from "./yard-terms";

type Exchange = Pick<HullOffer, "hull" | "sold" | "tradeInCr">;
function hullTicket(
	input: ConsoleInput,
	exchange: Exchange,
	manufacture: YardQuote,
	project?: YardProject,
) {
	const { commander } = input;
	return JSON.stringify([
		input.yardLocation,
		input.stationKey,
		commander.hull,
		exchange.hull,
		commander.loadout,
		commander.recoveredFittings,
		commander.cargo,
		input.entrustedT,
		project && encodeYardProjects([project]),
		manufacture,
		exchange.tradeInCr,
		exchange.sold,
	]);
}

export function hullOrder(
	input: ConsoleInput,
	exchange: Exchange,
	manufacture: YardQuote,
	project?: YardProject,
) {
	const { stockTrades, shortages } = materialOrder(input, manufacture);
	const fromHold = manufacture.components.flatMap((c) => {
		const units = c.suppliedT - yardUnits(project?.deposited[c.good]);
		return units > 0 ? [units + " t " + c.good] : [];
	});
	return {
		stockTrades,
		shortages,
		fromHold,
		ticket: hullTicket(input, exchange, manufacture, project),
	};
}

export function encodeHullPress(offer: HullOffer, useHold: boolean) {
	return offer.ticket
		? JSON.stringify({ hull: offer.hull, ticket: offer.ticket, useHold })
		: offer.hull;
}

export function hullPressNamed(
	name: string,
): Extract<StationAction, { type: "buy-hull" }> | undefined {
	let payload;
	try {
		payload = JSON.parse(name);
	} catch {
		const plain = purchasableHullNamed(name);
		return plain ? { type: "buy-hull", hull: plain } : undefined;
	}
	const hull = purchasableHullNamed(payload?.hull);
	if (
		hull &&
		typeof payload.ticket === "string" &&
		typeof payload.useHold === "boolean"
	)
		return {
			type: "buy-hull",
			hull,
			ticket: payload.ticket,
			useHold: payload.useHold,
		};
}
