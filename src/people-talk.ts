import {
	FOLLOW_UP_PREFIX,
	followUpStale,
	type JournalArc,
} from "./arc-journal";
import { type CarrierKey, carrierKey, systemIndexOfKey } from "./carrier-key";
import {
	type Operand,
	type Operands,
	type Party,
	type Report,
	type SpeakerFacts,
	spokenSpan,
} from "./conversation";
import { rememberContact } from "./incident-memory";
import {
	type BuyerRole,
	buyerId,
	type Deal,
	dealsIn,
	type KnownPerson,
	type Place,
	personIn,
	type Survivor,
	survivorIn,
	writePerson,
} from "./known-people";
import { incidentOfSurvivor } from "./known-people-save";
import { type Remark, remarkOf, unspoken, withRemark } from "./meeting";
import { findShipment, memoryIncidentId } from "./missing-shipment-rows";
import type { MissingShipmentRow } from "./missing-shipment-state";
import {
	BUYER_LINES,
	PAGE_WORDS,
	PILOT_VOICES,
	STATION_DOES,
	STATION_THANKS,
	SURVIVOR_LINES,
	voiced,
} from "./pilot-lines";
import type { RequestsState } from "./requests";
import { stationAt, stationOfCarrier } from "./shipment-port";
import { advanceTo, type GalaxyEnvelope, type WorldState } from "./world-state";

/** Somebody the pilot has met, wherever they are now. A `place` of `aboard` is
 *  the pilot's own ship, and null is a place nobody wrote down. */
export interface Remembered {
	readonly party: Party;
	readonly galaxy: number;
	readonly atS: number;
	readonly place: Place | "aboard" | null;
	readonly opening: readonly [string, ...string[]];
	readonly refuses: boolean;
	readonly facts: SpeakerFacts;
	readonly remarks: readonly Remark[];
	readonly row: MissingShipmentRow | null;
}

/** What the game's own state says about the people it remembers. */
export interface Memories {
	readonly world: WorldState;
	readonly requests: Pick<RequestsState, "arcsById">;
	readonly now: number;
	readonly shipName: (ship: {
		galaxy: number;
		key: CarrierKey;
		instance: number;
	}) => string;
}

const yes: Operand = { text: "", fact: 1 };
const word = (text: string): Operand => ({ text, fact: text });

const factsOf = (own: Operands, tip: Report | null): SpeakerFacts => ({
	own,
	record: {},
	reports: tip ? [tip] : [],
	found: new Set(),
});

const tipId = (incidentId: string, from: "captain" | "buyer") =>
	`${FOLLOW_UP_PREFIX}${incidentId}:${from}`;

const leadOf = (arc: JournalArc | undefined) => {
	if (!arc || !("current" in arc)) return null;
	const { current, followUp } = arc;
	return current.kind === "lead" ? { ...current, followUp } : null;
};

const listOf = ({ knownPeople }: GalaxyEnvelope) => knownPeople ?? [];

function openTip(
	{ requests, now }: Memories,
	id: string,
	buyer?: BuyerRole,
): Report | null {
	const lead = leadOf(requests.arcsById[id]);
	if (!lead) return null;
	const { followUp, requesterName, observedAt } = lead;
	if (!followUp || !requesterName || followUpStale(observedAt, now))
		return null;
	if (followUp.family === "courier" && followUp.buyer !== buyer) return null;
	return {
		id,
		source: requesterName,
		atS: observedAt,
		operands:
			followUp.family === "procurement"
				? { good: word(followUp.goodName.toLowerCase()) }
				: {},
	};
}

const filled = (line: string, words: Readonly<Record<string, string>>) =>
	line.replace(/\{(\w+)\}/g, (_, name: string) => words[name]);

function survivorOpening(
	{ how, thanked, lastAtS, remarks }: Survivor,
	words: Readonly<Record<string, string>>,
	tipDropped: boolean,
): readonly [string, ...string[]] {
	const say = (line: string) => filled(line, words);
	if (how === "attacked") return [PILOT_VOICES.survivor.attacked];
	if (how === "aboard") return [say(SURVIVOR_LINES.promised)];
	if (how === "broken") return [say(SURVIVOR_LINES.broken)];
	const declined =
		tipDropped &&
		remarks.some((r) => r.topic === "tip-declined" && unspoken(r.atS, lastAtS))
			? [SURVIVOR_LINES.tipDeclined]
			: [];
	const thanks =
		how === "home" ? SURVIVOR_LINES.broughtHome : SURVIVOR_LINES.ashore;
	if (!thanked) return [say(thanks), ...declined];
	return [declined[0] ?? SURVIVOR_LINES.again];
}

function survivorFacts(
	m: Memories,
	s: Survivor,
	row: MissingShipmentRow | null,
): SpeakerFacts {
	const id = tipId(s.incidentId, "captain");
	const tip = openTip(m, id);
	const introduced = row?.memory?.facts.find((f) => f.id === "introduction");
	const mayHear =
		introduced !== undefined &&
		!followUpStale(introduced.atS, m.now) &&
		m.requests.arcsById[id] === undefined;
	return factsOf(
		{
			...(s.how === "home" ? { home: yes } : {}),
			...(s.how === "ashore" || s.how === "broken" ? { ashore: yes } : {}),
			...(mayHear ? { listening: yes } : {}),
		},
		tip,
	);
}

function survivorTalk(
	m: Memories,
	s: Survivor,
	row: MissingShipmentRow | null,
): Remembered {
	const parts = s.incidentId.split(":");
	const galaxy = Number(parts[0]);
	const ship = m.shipName({
		galaxy,
		key: parts.slice(1, -2).join(":") as CarrierKey,
		instance: Number(parts.at(-2)),
	});
	const { system, from } = row?.binding ?? {};
	const home = row && {
		home: stationAt(m.world.seed, galaxy, system!, from!).station!.name,
	};
	return {
		party: {
			id: s.id,
			type: "person",
			name: `${PAGE_WORDS.survivorOf} ${ship}`,
			does: null,
		},
		galaxy,
		atS: s.lastAtS ?? s.metAtS,
		place: s.aboard ? "aboard" : s.place,
		opening: survivorOpening(
			s,
			{ ship, ...home },
			m.requests.arcsById[tipId(s.incidentId, "captain")]?.status === "dropped",
		),
		refuses: s.how === "attacked",
		facts: survivorFacts(m, s, row),
		remarks: s.remarks,
		row,
	};
}

const latest = <T extends { readonly atS: number }>(rows: readonly T[]) =>
	rows.reduce<T | undefined>(
		(best, row) => (best && best.atS > row.atS ? best : row),
		undefined,
	);

function buyerOpening(
	role: BuyerRole,
	deals: readonly Deal[],
	now: number,
): readonly [string, ...string[]] {
	if (role === "authority") return [BUYER_LINES.onFile];
	const broken = deals.find(({ how }) => how === "broken");
	if (broken)
		return [
			filled(BUYER_LINES.broken, { buyer: broken.other! }),
			BUYER_LINES.noTips,
		];
	const bound = latest(deals.filter(({ how }) => how === "binding"));
	if (bound)
		return [
			filled(BUYER_LINES.binding, { time: spokenSpan(bound.untilS! - now) }),
		];
	const { how } = latest(deals)!;
	return [BUYER_LINES[how as "sold" | "shared" | "kept" | "forgiven"]];
}

interface Counter {
	readonly place: Place;
	readonly role: BuyerRole;
	readonly deals: readonly Deal[];
	readonly known?: KnownPerson;
	readonly rows: readonly MissingShipmentRow[];
}

function buyerTalk(m: Memories, id: string, at: Counter): Remembered {
	const { place, role, deals, rows } = at;
	const { system, stationId, galaxy } = place;
	const { station } = stationAt(m.world.seed, galaxy, system, stationId);
	const distrusts = deals.some(({ how }) => how === "broken");
	const [tip = null] = distrusts
		? []
		: rows.flatMap(
				(row) => openTip(m, tipId(memoryIncidentId(row), "buyer"), role) ?? [],
			);
	return {
		party: { id, type: "person", name: station!.name, does: role },
		galaxy,
		atS: Math.max(latest(deals)!.atS, at.known?.lastAtS ?? 0),
		place,
		opening: buyerOpening(role, deals, m.now),
		refuses: false,
		facts: factsOf({}, tip),
		remarks: at.known?.remarks ?? [],
		row: rows.at(-1) ?? null,
	};
}

const keyAt = (seed: number, { galaxy, system, stationId }: Place) =>
	carrierKey(
		system,
		stationAt(seed, galaxy, system, stationId).station!.localCarrierId,
	);

function buyersIn(m: Memories, galaxy: number): Remembered[] {
	const env = m.world.galaxies[galaxy];
	const counters = new Map<string, Counter>();
	for (const known of listOf(env)) {
		const { id, dealt } = known;
		if (!dealt) continue;
		const at = id.lastIndexOf("/");
		const key = id.slice(0, at) as CarrierKey;
		const role = id.slice(at + 1) as BuyerRole;
		const { id: stationId } = stationOfCarrier(m.world.seed, galaxy, key)!;
		counters.set(id, {
			place: { galaxy, system: systemIndexOfKey(key), stationId },
			role,
			deals: [{ role, ...dealt }],
			known,
			rows: [],
		});
	}
	for (const row of env.missingShipments) {
		const { system, to } = row.binding;
		const place = { galaxy, system, stationId: to };
		for (const deal of dealsIn(row.memory, m.now)) {
			const id = buyerId(keyAt(m.world.seed, place), deal.role);
			const before = counters.get(id);
			counters.set(
				id,
				before
					? {
							...before,
							deals: [...before.deals, deal],
							rows: [...before.rows, row],
						}
					: { place, role: deal.role, deals: [deal], rows: [row] },
			);
		}
	}
	return [...counters].map(([id, at]) => buyerTalk(m, id, at));
}

function survivorsIn(m: Memories, galaxy: number): Remembered[] {
	const env = m.world.galaxies[galaxy];
	const inIncidents = env.missingShipments.flatMap((row) => {
		const s = survivorIn(row);
		return s ? [survivorTalk(m, s, row)] : [];
	});
	const inList = listOf(env).flatMap((person) => {
		const { id, rescued, lastAtS, remarks } = person;
		if (!rescued) return [];
		const { how, place = null, thanked = false } = rescued;
		const s = {
			id,
			incidentId: incidentOfSurvivor(id)!,
			how,
			aboard: false,
			place,
			thanked,
			lastAtS,
			metAtS: lastAtS,
			remarks,
		};
		return [survivorTalk(m, s, null)];
	});
	return [...inIncidents, ...inList];
}

/** Everybody remembered in one galaxy, each once. */
export const rememberedIn = (m: Memories, galaxy: number): Remembered[] => [
	...survivorsIn(m, galaxy),
	...buyersIn(m, galaxy),
];

/** The stations one galaxy remembers something of. */
export const stationsMet = (
	{ world }: Pick<Memories, "world">,
	galaxy: number,
): Pick<Remembered, "party" | "atS" | "remarks" | "row">[] =>
	listOf(world.galaxies[galaxy]).flatMap((person) => {
		const { id, rescued, dealt, lastAtS, remarks } = person;
		if (rescued || dealt) return [];
		const { name } = stationOfCarrier(world.seed, galaxy, id as CarrierKey)!;
		return [
			{
				party: { id, type: "station" as const, name, does: STATION_DOES },
				atS: lastAtS,
				remarks,
				row: null,
			},
		];
	});

/** Everybody the pilot could reach by radio in this system, or aboard. */
export const rememberedHere = (
	m: Memories,
	here: { readonly galaxy: number; readonly system: number },
): Remembered[] =>
	m.world.galaxies
		.flatMap((_, galaxy) => rememberedIn(m, galaxy))
		.filter(
			({ place }) =>
				place === "aboard" ||
				(place?.galaxy === here.galaxy && place.system === here.system),
		);

/** The words this person opens and closes with, and how they refuse. */
export function personVoice({ party, opening }: Remembered) {
	const { speaker, refusals } = voiced(
		party.does === null ? "survivor" : "buyer",
		party,
	);
	return { speaker: { ...speaker, opening }, refusals };
}

/** Approach control's words. It opens with thanks for the latest thing the
 *  pilot did there that the two have not spoken about. */
export function stationVoice(
	world: WorldState,
	galaxy: number,
	party: Party,
): ReturnType<typeof voiced> {
	const voice = voiced("station", party);
	const known = personIn(world.galaxies[galaxy], party.id);
	if (!known) return voice;
	const thanks = latest(
		known.remarks.filter((r) => unspoken(r.atS, known.lastAtS)),
	);
	if (!thanks || !(thanks.topic in STATION_THANKS)) return voice;
	const line = STATION_THANKS[thanks.topic as keyof typeof STATION_THANKS];
	const opening = filled(line, {
		name: party.name,
		does: party.does!,
		...(thanks.good ? { good: thanks.good.toLowerCase() } : {}),
	});
	return {
		...voice,
		speaker: { ...voice.speaker, opening: [opening] as const },
	};
}

const knowsParty = (
	world: WorldState,
	here: number,
	partyId: string,
): boolean => {
	const galaxy = galaxyOfSurvivor(partyId) ?? here;
	return (
		survivorRow(world, partyId) !== null ||
		personIn(world.galaxies[galaxy], partyId) !== undefined
	);
};

const galaxyOfSurvivor = (id: string): number | null => {
	const incident = incidentOfSurvivor(id);
	return incident === null ? null : Number.parseInt(incident, 10);
};

const survivorRow = (world: WorldState, id: string) => {
	const galaxy = galaxyOfSurvivor(id);
	if (galaxy === null) return null;
	const row = world.galaxies[galaxy].missingShipments.find(
		(each) => survivorIn(each)?.id === id,
	);
	return row ? { galaxy, row } : null;
};

/** `world` once a conversation with this party has begun. A party nobody
 *  remembers leaves it as it is. */
export function rememberTalk(
	world: WorldState,
	here: number,
	partyId: string,
	at: number,
): WorldState {
	if (!knowsParty(world, here, partyId)) return world;
	const galaxy = galaxyOfSurvivor(partyId) ?? here;
	const known = personIn(world.galaxies[galaxy], partyId);
	const now = advanceTo(world, at);
	const lastAtS = now.gameTime;
	const met = survivorRow(now, partyId);
	if (met) return rememberContact(now, met.galaxy, met.row, { lastAtS });
	return writePerson(now, galaxy, {
		...known!,
		lastAtS,
		...(known!.rescued
			? { rescued: { ...known!.rescued, thanked: true } }
			: {}),
	});
}

/** `world` once the pilot has turned down a tip that `id` left in the Journal.
 *  Only a rescued captain remembers it, and an open tip keeps their incident. */
export function rememberDeclinedTip(
	world: WorldState,
	journal: Record<"before" | "after", Pick<RequestsState, "arcsById">>,
	id: string,
	at: number,
): WorldState {
	if (
		!leadOf(journal.before.arcsById[id]) ||
		journal.after.arcsById[id]?.status !== "dropped"
	)
		return world;
	const incidentId = id.slice(FOLLOW_UP_PREFIX.length, id.lastIndexOf(":"));
	if (id !== tipId(incidentId, "captain")) return world;
	const now = advanceTo(world, at);
	const refusal = remarkOf("tip-declined", now.gameTime);
	const galaxy = Number.parseInt(incidentId, 10);
	const row = findShipment(now.galaxies[galaxy], incidentId);
	const survivor = row && survivorIn(row);
	return survivor
		? rememberContact(now, galaxy, row, {
				remarks: withRemark(survivor.remarks, refusal),
			})
		: world;
}
