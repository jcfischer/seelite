import { HULL_SPECS, type HullId, PURCHASABLE_HULL_IDS } from "./hull";
import { money } from "./exact-amount";
import { type FittedModule, moduleRows } from "./loadout";
import { POLICY } from "./module-catalog";

export type YardMaterial = "Alloys" | "Machinery" | "Computers";
export interface YardRequirement {
	good: YardMaterial;
	tonnes: number;
}
export type YardItem = { hull: HullId } | { module: FittedModule };

export function yardBill(item: YardItem): readonly YardRequirement[] | null {
	if ("hull" in item) {
		if (!(PURCHASABLE_HULL_IDS as readonly HullId[]).includes(item.hull))
			return null;
		const alloys = Math.ceil(HULL_SPECS[item.hull].massT / 10);
		return [
			{ good: "Alloys", tonnes: alloys },
			{ good: "Machinery", tonnes: Math.ceil(alloys / 5) },
			{ good: "Computers", tonnes: 1 },
		];
	}
	const m = item.module;
	if (
		!moduleRows().some(
			(r) => r.kind === m.module && r.size === m.size && r.grade === m.grade,
		) ||
		m.variant
	)
		return null;
	return [
		{ good: "Alloys", tonnes: m.size },
		...(m.grade === "A" ? [{ good: "Computers" as const, tonnes: 1 }] : []),
	];
}

export interface YardQuote {
	listCr: number;
	resaleCr: number;
	allocationCr: number;
	serviceCr: number;
	labourCr: number;
	marginCr: number;
	payCr: number;
	narrowSpread: boolean;
	components: readonly (YardRequirement & {
		referenceCr: number;
		unitCr: readonly number[];
		suppliedT: number;
		missingT: number;
		missingCr: number;
	})[];
}

export function yardQuote(input: {
	bill: readonly YardRequirement[];
	listCr: number;
	resaleCr: number;
	referenceCr: Readonly<Record<YardMaterial, number>>;
	cargo: Readonly<Record<string, number>>;
}): YardQuote {
	const { bill, listCr, resaleCr, referenceCr, cargo } = input;
	const weights = bill.map(
		(r) =>
			money.fromNumber(Math.max(0, referenceCr[r.good])) * BigInt(r.tonnes),
	);
	const total = weights.reduce((a, b) => a + b, 0n);
	const room =
		money.fromNumber(Math.max(0, listCr)) -
		money.fromNumber(Math.max(0, resaleCr)) -
		money.fromNumber(POLICY.priceQuantumCr);
	const narrowSpread = listCr <= 0 || room < 0n;
	const budget = total < room ? total : room;
	const allocationCr = budget > 0n ? Number(budget / money.fromNumber(1)) : 0;
	const allocations = weights.map((weight) =>
		total ? Number((BigInt(allocationCr) * weight) / total) : 0,
	);
	let remainder = allocationCr - allocations.reduce((a, b) => a + b, 0);
	for (const [i, weight] of weights.entries()) {
		if (remainder > 0 && weight > 0n) {
			allocations[i]++;
			remainder--;
		}
	}
	const components = bill.map((r, i) => {
		const allocation = allocations[i];
		const unitCr = Array.from(
			{ length: r.tonnes },
			(_, n) =>
				Math.floor(allocation / r.tonnes) + Number(n < allocation % r.tonnes),
		);
		const held = cargo[r.good] ?? 0;
		const suppliedT =
			allocation > 0 && Number.isFinite(held)
				? Math.max(0, Math.min(r.tonnes, Math.floor(held)))
				: 0;
		return {
			...r,
			referenceCr: referenceCr[r.good],
			unitCr,
			suppliedT,
			missingT: r.tonnes - suppliedT,
			missingCr: unitCr.slice(suppliedT).reduce((a, b) => a + b, 0),
		};
	});
	const serviceCr = Math.max(0, listCr - allocationCr);
	const marginCr = Math.floor(serviceCr / 5);
	return {
		listCr,
		resaleCr,
		allocationCr,
		serviceCr,
		marginCr,
		labourCr: serviceCr - marginCr,
		payCr:
			Math.max(0, listCr) -
			components.reduce(
				(sum, c) =>
					sum + c.unitCr.slice(0, c.suppliedT).reduce((a, b) => a + b, 0),
				0,
			),
		narrowSpread,
		components,
	};
}

export const yardTermsText = (quote: YardQuote): string =>
	`${quote.components.map((c) => `${c.good}: ${c.suppliedT}/${c.tonnes} t supplied, ${c.missingT} t missing (${c.unitCr.join("/")} Cr/t; ${c.missingCr} Cr)`).join(" · ")} · Labour ${quote.labourCr} Cr · Margin ${quote.marginCr} Cr${quote.narrowSpread ? " · List price retained: narrow resale spread" : ""}`;
