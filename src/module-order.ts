import type { FittedModule } from "./loadout";
import { readDeficit } from "./deficits";
import { commodity, marketRow, shelfQuantity } from "./market";
import { guaranteedModule } from "./module-stock";
import type { ConsoleInput } from "./station-commerce";
import type { YardQuote } from "./yard-terms";

export function moduleTicket(
	input: ConsoleInput,
	slot: string,
	module: FittedModule,
	terms: YardQuote,
	order = moduleOrder(input, module, terms),
) {
	return JSON.stringify([
		input.yardLocation,
		input.stationKey,
		slot,
		input.commander.recoveredFittings?.length,
		input.commander.loadout[slot],
		module.module,
		module.grade,
		module.size,
		terms.payCr,
		order.stockTrades,
		terms.components.map((c) => c.suppliedT),
	]);
}

export function moduleOrder(
	input: ConsoleInput,
	module: FittedModule,
	terms: YardQuote,
) {
	const reserve =
		guaranteedModule(module) ||
		(module.grade === "E" &&
			(module.module === "docking-computer" ||
				module.module === "long-range-scanner"));
	return materialOrder(input, terms, reserve);
}
export function materialOrder(
	input: ConsoleInput,
	terms: YardQuote,
	reserve = false,
) {
	const stockTrades = [];
	const shortages = [];
	for (const { good, missingT } of terms.components) {
		const base = marketRow(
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
		const available = shelfQuantity(
			base.quantity,
			deficit,
			input.stockMovements?.[good],
		);
		const taken = Math.min(missingT, available);
		if (taken)
			stockTrades.push({ station: input.stationKey, good, units: -taken });
		if (taken < missingT && !reserve)
			shortages.push(`${missingT - taken} t ${good}`);
	}
	return { stockTrades, shortages };
}
