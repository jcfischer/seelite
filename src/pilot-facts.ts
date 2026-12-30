import { type CarrierKey, carrierKey } from "./carrier-key";
import type { ManifestLine } from "./carrier-manifest";
import { carrierInstanceSeed } from "./carrier-standing";
import { chartedField } from "./asteroid-field";
import {
	cargoNamed,
	type Operand,
	type Operands,
	type Report,
	type SpeakerFacts,
	spokenSpan,
} from "./conversation";
import { DOMAIN } from "./domains";
import type { FreightDirection } from "./freight-plan";
import type { SystemRecord } from "./galaxy";
import type { Standing } from "./legal";
import { commodity } from "./market";
import { mix } from "./rng";
import type { Station, SystemContents } from "./system";
import { freightStockNow, type WorldState } from "./world-state";

const yes: Operand = { text: "", fact: 1 };
const named = (text: string): Operand => ({ text, fact: text });
const goodsWord = (good: string): Operand => ({
	text: good.toLowerCase(),
	fact: good,
});

/** Where a ship is going, by the name of the station, and when it is due. */
export interface Heading {
	readonly station: string;
	readonly dueAtS: number | null;
}

/** One carrier instance on one leg, which is what decides whether it answers. */
export interface CargoAnswer {
	readonly systemSeed: number;
	readonly key: CarrierKey;
	readonly instance: number;
	readonly voyage: number;
	readonly direction: FreightDirection;
	readonly manifest: readonly ManifestLine[];
}

/** What a ship says it carries: its main good, or nothing when it declines. An
 *  empty hold leaves the question out. */
export function cargoFacts(ship: CargoAnswer): Operands {
	const { systemSeed, key, instance, voyage, direction, manifest } = ship;
	if (manifest.length === 0) return {};
	const seed = mix(
		carrierInstanceSeed(systemSeed, key, instance, DOMAIN.CARGO_ANSWER),
		2 * voyage + (direction === "return" ? 1 : 0),
	);
	const good = cargoNamed(manifest, (name) => commodity(name).illegal, seed);
	return good === null ? { declines: yes } : { good: goodsWord(good) };
}

function headingFacts(heading: Heading | null, now: number): Operands {
	if (!heading) return {};
	const { station, dueAtS } = heading;
	const destination = named(station);
	if (dueAtS === null) return { destination };
	const minutes = Math.round((dueAtS - now) / 60);
	return {
		destination,
		time: { text: spokenSpan(60 * minutes), fact: station },
	};
}

/** What an ordinary pilot answers from: their own voyage, the public record
 *  and the reports they have received. */
export function pilotFacts(pilot: {
	readonly heading: Heading | null;
	readonly cargo: Operands;
	readonly standing: Standing;
	readonly rockNear: string | null;
	readonly reports: readonly Report[];
	readonly now: number;
}): SpeakerFacts {
	const { heading, cargo, standing, rockNear, reports, now } = pilot;
	return {
		own: { voyage: yes, ...headingFacts(heading, now), ...cargo },
		record: {
			[standing === "clean" ? "clean" : "wanted"]: yes,
			...(rockNear === null ? {} : { body: named(rockNear) }),
		},
		reports,
		found: new Set(),
	};
}

/** The station a system's charted field lies beside, which is public. */
export function chartedFieldHost(
	record: SystemRecord,
	contents: SystemContents,
): string | null {
	return chartedField(record, contents)?.hostId ?? null;
}

/** The good a station's own shelves are shortest of, while its market is open. */
export function stationShortage(
	world: WorldState,
	record: SystemRecord,
	station: Pick<Station, "localCarrierId">,
): string | null {
	const port = freightStockNow(world, record).ports[
		carrierKey(record.index, station.localCarrierId)
	];
	if (!port || port.shut) return null;
	const missing = Object.entries(port.goods)
		.map(([good, { baseline, stock }]) => ({ good, short: baseline - stock }))
		.filter(({ short }) => short >= 1)
		.sort((a, b) => b.short - a.short || a.good.localeCompare(b.good, "en"));
	return missing[0]?.good ?? null;
}

/** What a station's radio adds from its own market and its own loads. */
export function withStationFacts(
	heard: SpeakerFacts,
	station: {
		readonly shortage: string | null;
		readonly overdue: readonly Report[] | null;
	},
): SpeakerFacts {
	const { shortage, overdue } = station;
	return {
		...heard,
		own: {
			...heard.own,
			...(shortage === null ? {} : { good: goodsWord(shortage) }),
			...(overdue === null ? {} : { answersNews: yes }),
		},
		reports: [...heard.reports, ...(overdue ?? [])],
	};
}
