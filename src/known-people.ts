import { type CarrierKey, carrierKey } from "./carrier-key";
import { PEOPLE_KEPT } from "./conversation";
import { generateGalaxy } from "./galaxy";
import type { IncidentMemory, IncidentPromise } from "./incident-memory";
import { retainedIncidents } from "./incident-time";
import { type Meeting, type Remark, unspoken, withRemark } from "./meeting";
import { attackedByPilot, stoppedAtS } from "./incident-attack";
import { memoryIncidentId } from "./missing-shipment-rows";
import type { MissingShipmentRow } from "./missing-shipment-state";
import { distrustedAt, exclusiveUntilS } from "./recording-promise";
import { generateContents } from "./system";
import type { GalaxyEnvelope, WorldState } from "./world-state";

/** A station somebody is at. */
export interface Place {
	galaxy: number;
	system: number;
	stationId: string;
}

export const BUYER_ROLES = ["merchant", "authority"] as const;
export type BuyerRole = (typeof BUYER_ROLES)[number];

export const RESCUES = ["home", "ashore", "broken", "attacked"] as const;
export const DEALS = ["sold", "shared", "kept", "forgiven"] as const;

type RescueEnd = (typeof RESCUES)[number];
type DealEnd = (typeof DEALS)[number];

/** Somebody a galaxy remembers outside its incidents: a station by its key, a
 *  buyer by the station's key and role, a survivor by incident and name. */
export interface KnownPerson extends Meeting {
	id: string;
	rescued?: { how: RescueEnd; place?: Place; thanked?: true };
	dealt?: { how: DealEnd; atS: number };
}

/** A rescued survivor, from an incident or from the list. */
export interface Survivor {
	readonly id: string;
	readonly incidentId: string;
	readonly how: RescueEnd | "aboard";
	readonly place: Place | null;
	readonly thanked: boolean;
	readonly lastAtS: number | undefined;
	readonly metAtS: number;
	readonly remarks: readonly Remark[];
}

/** One recording a buyer has, as that buyer knows it. */
export interface Deal {
	readonly role: BuyerRole;
	readonly atS: number;
	readonly how: DealEnd | "binding" | "broken";
	readonly untilS?: number;
	readonly other?: string;
}

const samePlace = (a: Place, b: Place) =>
	a.galaxy === b.galaxy && a.system === b.system && a.stationId === b.stationId;

export const survivorId = (incidentId: string, name: string): string =>
	`${incidentId}/${name}`;

/** The survivor of this incident, once they are out of their pod. */
export function survivorIn(row: MissingShipmentRow): Survivor | null {
	const { binding, items, memory, rescue } = row;
	if (items.pod.state !== "handed-over") return null;
	const { name } = items.pod;
	const incidentId = memoryIncidentId(row);
	const contact = memory?.contacts.find((c) => c.name === name);
	const passage = memory?.promises.find(
		(p) => p.kind === "passage" && p.subject === name,
	);
	const { galaxy, system, from } = binding;
	const home = { galaxy, system, stationId: from };
	const landed: Place | null = rescue
		? {
				galaxy: rescue.galaxy,
				system: rescue.system,
				stationId: rescue.stationId,
			}
		: null;
	const ends = {
		pending: { how: "aboard", place: null },
		settled: { how: "home", place: home },
		broken: { how: "broken", place: contact?.ashore ?? null },
	} as const;
	const { how, place } = passage
		? ends[passage.status]
		: {
				how: landed && samePlace(landed, home) ? "home" : "ashore",
				place: landed,
			};
	const homeAtS = memory?.facts.find((f) => f.id === "introduction")?.atS;
	const lastAtS = contact?.lastAtS;
	return {
		id: survivorId(incidentId, name),
		incidentId,
		how: attackedByPilot(row) ? "attacked" : (how as Survivor["how"]),
		place,
		thanked: !unspoken(homeAtS ?? Number.NEGATIVE_INFINITY, lastAtS),
		lastAtS,
		metAtS: contact?.atS ?? stoppedAtS(row),
		remarks: contact?.remarks ?? [],
	};
}

const isRole = (buyer: string): buyer is BuyerRole =>
	(BUYER_ROLES as readonly string[]).includes(buyer);

function dealEnd(
	promise: IncidentPromise | undefined,
	paidCr: number,
	now: number,
): Pick<Deal, "how" | "untilS" | "other"> {
	if (!promise) return { how: paidCr > 0 ? "sold" : "shared" };
	const { breach } = promise;
	if (distrustedAt(promise, now))
		return { how: "broken", other: breach!.buyer };
	if (breach?.heardAtS !== undefined) return { how: "forgiven" };
	const untilS = exclusiveUntilS(promise);
	return now < untilS ? { how: "binding", untilS } : { how: "kept" };
}

/** Every recording that changed hands here, as its buyer sees it at `now`. An
 *  unheard breach reads as a promise kept, because the buyer knows no better. */
export const dealsIn = (
	memory: IncidentMemory | undefined,
	now: number,
): Deal[] =>
	memory === undefined
		? []
		: memory.receipts.flatMap(({ fact, buyer, atS, paidCr }) => {
				if (!isRole(buyer)) return [];
				const promise = memory.promises.find(
					(p) =>
						p.kind === "exclusive" &&
						p.subject === fact &&
						p.beneficiary === buyer,
				);
				return [{ role: buyer, atS, ...dealEnd(promise, paidCr, now) }];
			});

export const stationOfKey = (
	seed: number,
	galaxy: number,
	system: number,
	matches: (s: { id: string; localCarrierId: string }) => boolean,
) => {
	const record = generateGalaxy(seed, galaxy).systems[system];
	return record && generateContents(record).stations.find(matches);
};

/** The key of the station a voyage was bound for. */
export const refineryKey = (
	seed: number,
	{ galaxy, system, to }: MissingShipmentRow["binding"],
): CarrierKey =>
	carrierKey(
		system,
		stationOfKey(seed, galaxy, system, (s) => s.id === to)!.localCarrierId,
	);

export const buyerId = (station: string, role: BuyerRole): string =>
	`${station}/${role}`;

const longestAgo = (people: readonly KnownPerson[]): KnownPerson =>
	people.reduce((a, b) => (b.lastAtS < a.lastAtS ? b : a));

const isPlainStation = ({ rescued, dealt }: KnownPerson) => !rescued && !dealt;

/**
 * `people` with `person` in place of their earlier row. At the limit the station
 * met longest ago goes, and after the stations the person met longest ago.
 * Nobody here can be owed anything: an outstanding promise, or an introduction
 * that can still bring a tip, keeps its incident.
 */
export function withPerson(
	people: readonly KnownPerson[],
	person: KnownPerson,
): KnownPerson[] {
	const others = people.filter(({ id }) => id !== person.id);
	if (others.length < PEOPLE_KEPT) return [...others, person];
	const stations = others.filter(isPlainStation);
	const gone = longestAgo(stations.length ? stations : others);
	return [...others.filter((other) => other !== gone), person];
}

function leftBehind(
	seed: number,
	row: MissingShipmentRow,
	now: number,
): KnownPerson[] {
	const survivor = survivorIn(row);
	const buyers = dealsIn(row.memory, now).map(({ role, atS, how }) => ({
		id: buyerId(refineryKey(seed, row.binding), role),
		lastAtS: atS,
		remarks: [],
		dealt: { how: how as DealEnd, atS },
	}));
	if (!survivor) return buyers;
	const { id, how, place, thanked, lastAtS, metAtS, remarks } = survivor;
	const rescued: KnownPerson = {
		id,
		lastAtS: lastAtS ?? metAtS,
		remarks: [...remarks],
		rescued: {
			how: how as RescueEnd,
			...(place ? { place } : {}),
			...(thanked ? { thanked } : {}),
		},
	};
	return [rescued, ...buyers];
}

const laterDeal = (a: KnownPerson, b: KnownPerson): KnownPerson => ({
	...(a.dealt!.atS > b.dealt!.atS ? a : b),
	lastAtS: Math.max(a.lastAtS, b.lastAtS),
});

/** What a galaxy keeps of its incidents when it takes a new one. The people of
 *  every incident it lets go move to its list. */
export function settledIncidents(
	seed: number,
	env: GalaxyEnvelope,
	now: number,
): Pick<GalaxyEnvelope, "missingShipments" | "knownPeople"> {
	const kept = retainedIncidents(env.missingShipments, now);
	const people = env.missingShipments
		.filter((row) => !kept.includes(row))
		.flatMap((row) => leftBehind(seed, row, now))
		.reduce<readonly KnownPerson[]>((known, person) => {
			const before = known.find(({ id }) => id === person.id);
			return withPerson(
				known,
				before?.dealt ? laterDeal(before, person) : person,
			);
		}, env.knownPeople ?? []);
	return {
		missingShipments: kept,
		...(people.length ? { knownPeople: [...people] } : {}),
	};
}

export const personIn = (env: GalaxyEnvelope, id: string) =>
	env.knownPeople?.find((person) => person.id === id);

export function writePerson(
	world: WorldState,
	galaxy: number,
	person: KnownPerson,
): WorldState {
	const galaxies = [...world.galaxies];
	const env = galaxies[galaxy];
	galaxies[galaxy] = {
		...env,
		knownPeople: withPerson(env.knownPeople ?? [], person),
	};
	return { ...world, galaxies };
}

/** `world` once the station `id` remembers this. */
export function stationRemembers(
	world: WorldState,
	galaxy: number,
	id: CarrierKey,
	remark: Remark,
): WorldState {
	const known = personIn(world.galaxies[galaxy], id);
	return writePerson(world, galaxy, {
		id,
		lastAtS: known?.lastAtS ?? remark.atS,
		remarks: withRemark(known?.remarks ?? [], remark),
	});
}
