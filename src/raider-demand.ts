import {
	type DemandReply,
	RAIDER_DEMAND_MIN_T,
	type SpeakerFacts,
} from "./conversation";
import { type EarshotStation, stationsInEarshot } from "./distress";
import type { HullId } from "./hull";
import { commodity } from "./market";
import { DEMAND_ANSWERS, tradeOf } from "./pilot-lines";
import type { Vec3 } from "./vec3";

/** A lot of the pilot's own cargo. */
export interface OwnedLot {
	readonly good: string;
	readonly tonnes: number;
}

/** The lot a raider is offered: the largest one the pilot owns and has aboard,
 *  if it is worth taking (T37). `cargo` holds no job's entrusted goods. */
export function demandedLot(
	cargo: Readonly<Record<string, number>>,
): OwnedLot | null {
	const [largest] = Object.entries(cargo)
		.filter(([good]) => commodity(good).unit === "t")
		.map(([good, tonnes]) => ({ good, tonnes }))
		.sort((a, b) => b.tonnes - a.tonnes || a.good.localeCompare(b.good));
	return largest && largest.tonnes >= RAIDER_DEMAND_MIN_T ? largest : null;
}

/** What the pilot's replies to a demand are made from. */
export const demandFacts = (lot: OwnedLot | null): SpeakerFacts => ({
	own: {
		demand: { text: "", fact: 1 },
		...(lot && {
			tonnes: {
				text: String(Math.round(lot.tonnes * 10) / 10),
				fact: lot.tonnes,
			},
			good: { text: lot.good.toLowerCase(), fact: lot.good },
		}),
	},
	record: {},
	reports: [],
	found: new Set(),
});

/** Who could come to the pilot's help, as the raider sees it. */
export interface HelpNear {
	readonly onScanner: readonly HullId[];
	readonly stations: readonly EarshotStation[];
	readonly from: Vec3;
}

const helpIsNear = ({ onScanner, stations, from }: HelpNear): boolean =>
	onScanner.some((hull) => tradeOf(hull).voice === "patrol") ||
	stationsInEarshot(stations, from).length > 0;

/** What the raider says to a reply, and whether it lets the pilot go. */
export function demandAnswer(
	reply: DemandReply["kind"],
	help: HelpNear,
): { readonly line: string; readonly letsGo: boolean } {
	if (reply === "refuse-demand")
		return { line: DEMAND_ANSWERS.refused, letsGo: false };
	if (reply === "give-cargo")
		return { line: DEMAND_ANSWERS.given, letsGo: true };
	return helpIsNear(help)
		? { line: DEMAND_ANSWERS.believed, letsGo: true }
		: { line: DEMAND_ANSWERS.caught, letsGo: false };
}
