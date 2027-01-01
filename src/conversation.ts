import type { CarrierKey } from "./carrier-key";
import { seededRand } from "./rng";

/** How far a hail carries, km. `docs/specs/communications.md` T2; the values below are its §13. */
export const HAIL_RANGE_KM = 1_000_000;
/** Beyond this an open conversation is lost, km (T7). */
export const CALL_LOST_KM = 1_200_000;
/** How long a caller waits, game seconds (T4). */
export const CALL_WAIT_S = 45;
/** How many calls wait at once (T6). */
export const CALLS_WAITING = 3;
/** How many topics are offered at once (T9). No layout may depend on it. */
export const REPLIES_SHOWN = 5;
/** The shortest time a line stays, wall-clock seconds (T39). */
export const LINE_MIN_S = 3;
/** Reading time for each character, wall-clock seconds (T39). */
export const LINE_S_PER_CHAR = 0.06;
/** How long a conversation stays on hold after a warning last sounded, game seconds (T28). */
export const WARNING_HOLD_S = 4;
/** The share of honest ships that will not name their cargo (T16). */
export const CARGO_DECLINE_SHARE = 0.25;
/** The share of raiders that ask for cargo before they try for a lock (T37). */
export const RAIDER_DEMAND_SHARE = 0.5;
/** How long a raider waits for an answer, game seconds (T37). */
export const RAIDER_DEMAND_WAIT_S = 12;
/** The smallest lot a raider is offered, tonnes (T37). */
export const RAIDER_DEMAND_MIN_T = 5;
/** How many ordinary ships keep what they were asked, for the session (T13). */
export const SHIPS_KEPT = 16;
/** How many missed callers are kept, one row for each. */
export const MISSED_KEPT = 16;

/** How many finished conversations the session keeps (T42). */
export const TALKS_KEPT = 8;
/** How many lines of each are kept (T42). */
export const LINES_KEPT = 60;
/** How many people a galaxy remembers outside its incidents (T23). */
export const PEOPLE_KEPT = 64;
/** How many remarks one person keeps (T23). */
export const REMARKS_KEPT = 8;
/** What the pilot reads when the radio cannot be used yet (T3). */
export const RADIO_CLOSED = "Radio is closed until you are in flight.";

const SAY_MAX = 40;
const LINE_MAX = 90;
const ASK_ABOUT = "Ask about:";

/** A kind of speaker that authored rows are written for. */
export type SpeakerKind =
	| "freighter"
	| "patrol"
	| "miner"
	| "prospector"
	| "raider"
	| "station"
	| "survivor"
	| "merchant";

/** Something in the hold or the Journal that a topic can be about (T12). */
export type SubjectId = string;

/** Who the other party is. An ordinary ship's `id` comes from `shipPartyId`; a station's is its `CarrierKey`. */
export interface Party {
	readonly id: string;
	readonly type: "ship" | "station" | "person";
	readonly name: string;
	readonly does: string | null;
}

/** The other party, with the first and last words the game chose for them. */
export interface Speaker {
	readonly party: Party;
	readonly kind: SpeakerKind;
	readonly opening: readonly [string, ...string[]];
	readonly goodbye: string;
}

/** A bound value: the words shown, and the fact that decides whether an answer has changed (T13). */
export interface Operand {
	readonly text: string;
	readonly fact: string | number;
}
export type Operands = Readonly<Record<string, Operand | undefined>>;

/** A report the speaker has received. `atS` is when its source made it, so passing it on does not make it newer (T15). */
export interface Report {
	readonly id: string;
	readonly kind?: string;
	readonly system?: number;
	readonly source: string;
	readonly atS: number;
	readonly about?: SubjectId;
	readonly operands: Operands;
}

/**
 * All that a speaker answers from (T14): its own ship, public record, and the
 * reports it has received, newest first. `found` is what the pilot has in the
 * hold or the Journal.
 */
export interface SpeakerFacts {
	readonly own: Operands;
	readonly record: Operands;
	readonly reports: readonly Report[];
	readonly found: ReadonlySet<SubjectId>;
}

/** The closed list of what a choice can do (T11). A row ends the call with `ends`. */
export type ConversationEffect =
	| { readonly kind: "request-docking" }
	| { readonly kind: "offer-aid" }
	| { readonly kind: "hear-report" }
	| { readonly kind: "answer-offer"; readonly accept: boolean }
	| {
			readonly kind: "remember";
			readonly as: "kindness" | "refusal" | "told";
	  }
	| DemandReply;

/** What the pilot can answer a raider that asks for cargo (T37). */
export type DemandReply =
	| { readonly kind: "refuse-demand" }
	| { readonly kind: "give-cargo" }
	| { readonly kind: "bluff" };

/**
 * An authored topic (T8). Words in braces are operands. A line with `{source}`
 * and `{age}` is news and takes its operands from the report alone; any other
 * line takes them from the speaker's own ship and public record. A row with
 * `news` tells the newest report the pilot has yet to hear from this speaker,
 * in the lines for its kind, and says its `answer` when there has been none.
 */
export interface TopicRow {
	readonly id: string;
	readonly speaker: SpeakerKind | { readonly person: string };
	readonly rank: number;
	readonly say: string;
	readonly answer: readonly string[];
	readonly again?: readonly string[];
	readonly news?: Readonly<Record<string, readonly string[]>>;
	readonly when?: (facts: SpeakerFacts) => boolean;
	readonly about?: SubjectId;
	readonly unlocks?: readonly string[];
	readonly effect?: ConversationEffect;
	readonly ends?: true;
}

/** Checked rows in the order they are offered. */
export interface TopicBook {
	readonly rows: readonly TopicRow[];
	readonly locked: ReadonlySet<string>;
}

const OPERAND = /\{(\w+)\}/g;
const literalLength = (line: string) => line.replace(OPERAND, "").length;

const rowTexts = (row: TopicRow) => [
	row.say,
	...row.answer,
	// Stryker disable next-line ArrayDeclaration: a short word with no operand passes every check on a row's text
	...(row.again ?? []),
	...Object.values(row.news ?? {}).flat(),
];

function rowFault(row: TopicRow, ids: ReadonlySet<string>): string | null {
	const [, ...lines] = rowTexts(row);
	if (literalLength(row.say) > SAY_MAX) return `say is over ${SAY_MAX}`;
	if (lines.some((line) => literalLength(line) > LINE_MAX))
		return `a line is over ${LINE_MAX}`;
	if ((row.answer.length === 0 && !row.effect) || row.again?.length === 0)
		return "nothing would be said";
	if (row.about !== undefined && !row.say.startsWith(ASK_ABOUT))
		return `say must start with ${ASK_ABOUT}`;
	if (rowTexts(row).some((l) => l.includes("{source}") !== l.includes("{age}")))
		return "news needs both {source} and {age}";
	const unknown = row.unlocks?.find((id) => !ids.has(id));
	return unknown === undefined ? null : `unlocks unknown topic ${unknown}`;
}

/** Checks authored rows and puts them in order: by rank, then by id (T8, T9). Throws on a faulty row. */
export function topicBook(rows: readonly TopicRow[]): TopicBook {
	const ids = new Set<string>();
	for (const { id } of rows) {
		if (ids.has(id)) throw new Error(`topic ${id}: id is used twice`);
		ids.add(id);
	}
	for (const row of rows) {
		const fault = rowFault(row, ids);
		if (fault) throw new Error(`topic ${row.id}: ${fault}`);
	}
	return {
		// Stryker disable next-line EqualityOperator: ids are unique, so two rows never tie on id
		rows: [...rows].sort((a, b) => a.rank - b.rank || (a.id < b.id ? -1 : 1)),
		locked: new Set(rows.flatMap((row) => row.unlocks ?? [])),
	};
}

/** One line of a conversation. `ship` is a note from the pilot's own ship. */
export interface Line {
	readonly by: "pilot" | "speaker" | "ship";
	readonly text: string;
	readonly atS: number;
}

type Asked = ReadonlyMap<string, string>;

/** The open conversation. The last of `heard` is the line on the glass; `waiting` is not yet said. */
export interface Talk {
	readonly speaker: Speaker;
	readonly reachKm: number;
	readonly heard: readonly Line[];
	readonly waiting: readonly string[];
	readonly readS: number;
	readonly earlier: Asked;
	readonly asked: Asked;
	readonly closing: boolean;
}

/** Someone asking for a conversation, and how far their radio carries (T5). */
export interface Caller {
	readonly speaker: Speaker;
	readonly reachKm: number;
}
export interface WaitingCall extends Caller {
	readonly waitS: number;
}
export interface MissedCall {
	readonly party: Party;
	readonly atS: number;
}

/** All of the radio's state for a session. Calls wait oldest first. None of it is saved. */
export interface Comms {
	readonly book: TopicBook;
	readonly nowS: number;
	readonly holdS: number;
	readonly missile: boolean;
	readonly talk: Talk | null;
	readonly calls: readonly WaitingCall[];
	readonly missed: readonly MissedCall[];
	readonly ships: ReadonlyMap<string, Asked>;
	readonly stations: ReadonlyMap<string, Asked>;
}

/** Why a conversation ended (T7), or that it was refused (T3). */
export type EndReason =
	| "refused"
	| "pilot"
	| "answered-another"
	| "demand"
	| "speaker"
	| "out-of-range"
	| "destroyed"
	| "left-flight"
	| "fired-on";

/** A finished conversation, with every line that was said. */
export interface Ended {
	readonly party: Party;
	readonly reason: EndReason;
	readonly lines: readonly Line[];
	readonly atS: number;
}

/** The finished conversations with one more, inside the session's limits (T42). */
export const keepTalk = (
	past: readonly Ended[],
	ended: Ended,
): readonly Ended[] =>
	[...past, { ...ended, lines: ended.lines.slice(-LINES_KEPT) }].slice(
		-TALKS_KEPT,
	);

/** An effect for the game to carry out once. It may answer with `tell`. */
export interface ChosenEffect {
	readonly do: ConversationEffect;
	readonly topic: string;
	readonly party: Party;
	readonly report: Report | null;
}

/** The new state, and what the game has to act on or record. */
export interface Turn {
	readonly comms: Comms;
	readonly ended: Ended | null;
	readonly missed: readonly MissedCall[];
	readonly effect: ChosenEffect | null;
}

/** Where the other party is now. `gone` is a ship the game no longer tracks. */
export type Presence =
	| "destroyed"
	| "gone"
	| {
			readonly distanceKm: number;
			readonly onScanner: boolean;
			readonly firedOn: boolean;
			readonly aboard?: boolean;
	  };

/**
 * What the game tells the radio each step. `nowS` is the game clock. `readS` is
 * the wall-clock time since the last step, and only reading uses it. `sounded`
 * is true in the step a warning sounds, not for as long as its text stays up.
 */
export interface World {
	readonly nowS: number;
	readonly readS: number;
	readonly inFlight: boolean;
	readonly warning: { readonly sounded: boolean; readonly missile: boolean };
	readonly who: (partyId: string) => Presence;
}

/** Starts a session's radio at the present game time. */
export const createComms = (book: TopicBook, nowS: number): Comms => ({
	book,
	nowS,
	holdS: 0,
	missile: false,
	talk: null,
	calls: [],
	missed: [],
	ships: new Map(),
	stations: new Map(),
});

const turn = (comms: Comms, over: Partial<Turn> = {}): Turn => ({
	comms,
	ended: null,
	missed: [],
	effect: null,
	...over,
});

/** An ordinary ship's identity: its carrier instance on one voyage (T13). */
export const shipPartyId = (
	key: CarrierKey,
	instanceOrdinal: number,
	voyageOrdinal: number,
): string => `${key}#${instanceOrdinal}/${voyageOrdinal}`;

/** Who a party is across voyages: a ship keeps its name and its place in the list on the next one. */
export const personOf = (partyId: string): string =>
	partyId.replace(/(#\d+)\/\d+$/, "$1");

/** How a speaker is introduced (T18). */
export const introduction = (party: Party): string =>
	party.does === null ? party.name : `${party.name}, ${party.does}`;

/** The one line a conversation shrinks to during a warning (T28). */
export const holdLine = (party: Party): string => `${party.name}, on hold`;

/** The distance the pilot may read. A caller that is no display contact has none
 *  (T5), and neither has a passenger. */
export const shownDistance = (
	at: Exclude<Presence, string>,
): number | "beyond scanner range" | null => {
	if (at.aboard) return null;
	return at.onScanner ? at.distanceKm : "beyond scanner range";
};

/**
 * The good a ship names when asked, or null when it declines (T16, T17). Seed it
 * from `carrierInstanceSeed` with a domain tag of its own.
 */
export function cargoNamed(
	manifest: readonly { readonly good: string; readonly tonnes: number }[],
	isContraband: (good: string) => boolean,
	instanceSeed: number,
): string | null {
	if (manifest.some((line) => isContraband(line.good))) return null;
	// Stryker disable next-line EqualityOperator: a draw of exactly the share is one value in 2^32
	if (seededRand(instanceSeed)() < CARGO_DECLINE_SHARE) return null;
	const main = manifest.reduce<(typeof manifest)[number] | null>(
		(most, line) => (most && most.tonnes >= line.tonnes ? most : line),
		null,
	);
	return main?.good ?? null;
}

/** Who may speak, first to last (T27). */
export const VOICE_ORDER = ["warning", "station", "call", "chatter"] as const;
export type Voice = (typeof VOICE_ORDER)[number];

/** Which of the voices that want to speak is heard (T27). */
export const heardFirst = (wanting: readonly Voice[]): Voice | null =>
	VOICE_ORDER.find((voice) => wanting.includes(voice)) ?? null;

/** How long a line stays before the next one, wall-clock seconds (T39). */
export const lineReadS = (text: string): number =>
	Math.max(LINE_MIN_S, text.length * LINE_S_PER_CHAR);

/** Whether a warning holds the conversation and the talk control (T28). */
export const isHeld = (comms: Comms): boolean =>
	comms.missile || comms.holdS > 0;

const shownLineS = (talk: Talk): number => {
	const line = talk.heard.at(-1);
	// Stryker disable next-line OptionalChaining: a conversation opens with a line, so heard is never empty
	return line?.by === "speaker" ? lineReadS(line.text) : 0;
};
const finished = (talk: Talk): boolean =>
	talk.waiting.length === 0 && talk.readS >= shownLineS(talk);

/** Whether the other party still has something to say or to be read. */
export const isSpeaking = (comms: Comms): boolean =>
	comms.talk !== null && !finished(comms.talk);

function showNext(talk: Talk, atS: number, readS = 0): Talk {
	const [text, ...waiting] = talk.waiting;
	if (text === undefined) return talk;
	const heard = [...talk.heard, { by: "speaker", text, atS } as const];
	return { ...talk, heard, waiting, readS };
}

function read(before: Talk, readS: number, atS: number): Talk {
	let talk = { ...before, readS: before.readS + readS };
	while (talk.waiting.length > 0 && talk.readS >= shownLineS(talk))
		talk = showNext(talk, atS, talk.readS - shownLineS(talk));
	return { ...talk, readS: Math.min(talk.readS, shownLineS(talk)) };
}

const withLast = (
	kept: ReadonlyMap<string, Asked>,
	id: string,
	asked: Asked,
): ReadonlyMap<string, Asked> =>
	new Map(
		[
			...[...kept].filter(([other]) => other !== id),
			[id, asked] as const,
		].slice(-SHIPS_KEPT),
	);

function withAsked(comms: Comms, { type, id }: Party, asked: Asked): Comms {
	if (type === "ship")
		return { ...comms, ships: withLast(comms.ships, id, asked) };
	if (type !== "station") return comms;
	const noticed = new Set(
		comms.book.rows.filter(({ again }) => again).map(({ id }) => id),
	);
	const kept = new Map([...asked].filter(([topic]) => noticed.has(topic)));
	return { ...comms, stations: withLast(comms.stations, id, kept) };
}

function begin(comms: Comms, { speaker, reachKm }: Caller): Comms {
	const { party, opening } = speaker;
	const earlier: Asked =
		comms.ships.get(party.id) ?? comms.stations.get(party.id) ?? new Map();
	const silent: Talk = {
		speaker,
		reachKm,
		heard: [],
		waiting: opening,
		readS: 0,
		earlier,
		asked: new Map(),
		closing: false,
	};
	return {
		...withAsked(comms, party, earlier),
		talk: showNext(silent, comms.nowS),
		calls: comms.calls.filter((c) => c.speaker.party.id !== party.id),
		missed: comms.missed.filter((m) => m.party.id !== party.id),
	};
}

function finish(
	comms: Comms,
	reason: EndReason,
	last: Omit<Line, "atS"> | null,
): Turn {
	if (!comms.talk) return turn(comms);
	const { speaker, heard } = comms.talk;
	const atS = comms.nowS;
	const lines = last ? [...heard, { ...last, atS }] : heard;
	const ended = { party: speaker.party, reason, lines, atS };
	return turn({ ...comms, talk: null }, { ended });
}

const sayGoodbye = (comms: Comms, reason: "pilot" | "answered-another"): Turn =>
	finish(
		comms,
		reason,
		comms.talk && { by: "speaker", text: comms.talk.speaker.goodbye },
	);

function miss(comms: Comms, callers: readonly WaitingCall[]): Turn {
	if (callers.length === 0) return turn(comms);
	const ids = new Set(callers.map((c) => c.speaker.party.id));
	const missed = callers.map((c) => ({
		party: c.speaker.party,
		atS: comms.nowS,
	}));
	const next = {
		...comms,
		calls: comms.calls.filter((c) => !ids.has(c.speaker.party.id)),
		missed: [
			...comms.missed.filter((m) => !ids.has(m.party.id)),
			...missed,
		].slice(-MISSED_KEPT),
	};
	return turn(next, { missed });
}

/** What the pilot has selected when hailing. The refusals are in the speaker's own words, and a speaker who cannot refuse has none. */
export type HailTarget =
	| { readonly crewed: false }
	| {
			readonly crewed: true;
			readonly speaker: Speaker;
			readonly distanceKm: number;
			readonly attacked: false;
			readonly busy: null;
			readonly refusals?: undefined;
	  }
	| {
			readonly crewed: true;
			readonly speaker: Speaker;
			readonly distanceKm: number;
			readonly attacked: boolean;
			readonly busy: "fight" | "transit" | null;
			readonly refusals: Readonly<
				Record<"attacked" | "fight" | "transit", string>
			>;
	  };

/** What came of a hail. A `ship` answer goes to the prompt line; `talking` means one was already open. */
export type HailAnswer =
	| { readonly kind: "ship"; readonly text: string }
	| { readonly kind: "refused"; readonly text: string }
	| { readonly kind: "open" }
	| { readonly kind: "talking" };

const shipAnswer = (text: string): HailAnswer => ({ kind: "ship", text });

/** The pilot hails the selected target (T2, T3). A refusal comes back in `ended`, to be kept with that party. */
export function hail(
	comms: Comms,
	target: HailTarget | null,
	inFlight: boolean,
): Turn & { readonly answer: HailAnswer } {
	const only = (answer: HailAnswer) => ({ ...turn(comms), answer });
	if (comms.talk) return only({ kind: "talking" });
	if (!target) return only(shipAnswer("Select a ship or station to hail."));
	if (!target.crewed) return only(shipAnswer("No one aboard to answer."));
	if (target.distanceKm > HAIL_RANGE_KM)
		return only(
			shipAnswer(
				`Out of radio range. Close to ${HAIL_RANGE_KM / 1e6} million km.`,
			),
		);
	if (!inFlight) return only(shipAnswer(RADIO_CLOSED));
	const { speaker, refusals } = target;
	const refusal = target.attacked ? "attacked" : target.busy;
	if (refusal) {
		const text = refusals![refusal];
		const atS = comms.nowS;
		const ended: Ended = {
			party: speaker.party,
			reason: "refused",
			lines: [{ by: "speaker", text, atS }],
			atS,
		};
		return { ...turn(comms, { ended }), answer: { kind: "refused", text } };
	}
	const opened = begin(comms, { speaker, reachKm: HAIL_RANGE_KM });
	return { ...turn(opened), answer: { kind: "open" } };
}

function cutBy(
	world: World,
	speaker: Speaker,
	limitKm: number,
): { reason: EndReason; text: string } | null {
	if (!world.inFlight) return { reason: "left-flight", text: "Call ended." };
	const at = world.who(speaker.party.id);
	if (at === "destroyed")
		return { reason: "destroyed", text: "The signal stopped." };
	if (at === "gone" || at.distanceKm > limitKm)
		return { reason: "out-of-range", text: "Signal lost." };
	if (at.firedOn)
		return {
			reason: "fired-on",
			text: `${speaker.party.name} has cut the call.`,
		};
	return null;
}

const lost = (world: World, { speaker, reachKm }: Caller) =>
	cutBy(world, speaker, Math.max(CALL_LOST_KM, reachKm));

/** Someone calls the pilot (T4 to T6). `rang` is false, and nothing is recorded, when the call cannot be shown. */
export function ring(
	comms: Comms,
	{ speaker, reachKm }: Caller,
	world: World,
): { readonly comms: Comms; readonly rang: boolean } {
	const { id } = speaker.party;
	const known = [comms.talk, ...comms.calls].some(
		(c) => c?.speaker.party.id === id,
	);
	if (
		known ||
		cutBy(world, speaker, reachKm) ||
		comms.calls.length >= CALLS_WAITING
	)
		return { comms, rang: false };
	const call = { speaker, reachKm, waitS: CALL_WAIT_S };
	return { comms: { ...comms, calls: [...comms.calls, call] }, rang: true };
}

const waitingCall = (comms: Comms, partyId: string) =>
	isHeld(comms)
		? undefined
		: comms.calls.find((c) => c.speaker.party.id === partyId);

/** The pilot answers a waiting call, which ends an open conversation politely (T6). */
export function answer(comms: Comms, partyId: string): Turn {
	const call = waitingCall(comms, partyId);
	if (!call) return turn(comms);
	const closed = sayGoodbye(comms, "answered-another");
	return { ...closed, comms: begin(closed.comms, call) };
}

/** The pilot ignores a waiting call. It is missed and costs nothing (T4). */
export function ignore(comms: Comms, partyId: string): Turn {
	const call = waitingCall(comms, partyId);
	return miss(comms, call ? [call] : []);
}

/**
 * A raider's demand opens at once, ahead of the calls that wait (T6, T7), with
 * its replies beside it. During a warning there is none (T37). What the pilot
 * told this raider before is forgotten, so every demand has all its replies.
 */
export function demand(comms: Comms, raider: Caller): Turn {
	if (isHeld(comms)) return turn(comms);
	const closed = finish(comms, "demand", { by: "ship", text: "Call ended." });
	const { id } = raider.speaker.party;
	const ships = new Map(
		[...closed.comms.ships].filter(([other]) => other !== id),
	);
	const asking = begin({ ...closed.comms, ships }, raider);
	return { ...closed, comms: nextLine(asking) };
}

/** The speaker says one last line and is gone (T7). */
export const speakerEnds = (comms: Comms, text: string): Turn =>
	finish(comms, "speaker", { by: "speaker", text });

/** The pilot ends the call (T7). */
export const hangUp = (comms: Comms): Turn =>
	isHeld(comms) ? turn(comms) : sayGoodbye(comms, "pilot");

/** Shows the speaker's next line at once, or ends the reading of their last one (T30). */
export function nextLine(comms: Comms): Comms {
	const { talk } = comms;
	if (!talk || isHeld(comms) || finished(talk)) return comms;
	const next = talk.waiting.length
		? showNext(talk, comms.nowS)
		: { ...talk, readS: shownLineS(talk) };
	return { ...comms, talk: next };
}

/** Adds a line from the person being spoken to, such as the answer to an effect (T10, T29). */
export function tell(comms: Comms, partyId: string, text: string): Comms {
	const { talk } = comms;
	if (talk?.speaker.party.id !== partyId) return comms;
	const told = { ...talk, waiting: [...talk.waiting, text] };
	const next =
		finished(talk) && !isHeld(comms) ? showNext(told, comms.nowS) : told;
	return { ...comms, talk: next };
}

interface BoundLine {
	readonly text: string;
	readonly facts: readonly (readonly [string, string | number])[];
}

const SPANS = [
	[86_400, "day"],
	[3_600, "hour"],
	[60, "minute"],
] as const;

/** A length of time as a person says it. */
export function spokenSpan(seconds: number): string {
	const span = SPANS.find(([s]) => seconds >= s);
	if (!span) return "less than a minute";
	const [unitS, unit] = span;
	const count = Math.floor(seconds / unitS);
	return `${count} ${unit}${count === 1 ? "" : "s"}`;
}

const newsOperands = (report: Report, nowS: number): Operands => ({
	...report.operands,
	source: { text: report.source, fact: report.source },
	age: { text: spokenSpan(nowS - report.atS), fact: report.atS },
});

function bindLine(
	line: string,
	plain: Operands,
	news: Operands,
): BoundLine | null {
	const operands = isNews(line) ? news : plain;
	const facts = new Map<string, string | number>();
	let whole = true;
	const text = line.replace(OPERAND, (raw, name: string, at: number) => {
		const value = operands[name];
		if (!value) {
			whole = false;
			return raw;
		}
		facts.set(name, value.fact);
		return at === 0
			? `${value.text.charAt(0).toUpperCase()}${value.text.slice(1)}`
			: value.text;
	});
	return whole ? { text, facts: [...facts] } : null;
}

function bindLines(
	lines: readonly string[],
	plain: Operands,
	news: Operands,
): { texts: string[]; facts: string } | null {
	const bound = lines.map((line) => bindLine(line, plain, news));
	const whole = bound.filter((line) => line !== null);
	if (whole.length < bound.length) return null;
	return {
		texts: whole.map((line) => line.text),
		facts: JSON.stringify(whole.map((line) => line.facts)),
	};
}

interface Offer {
	readonly row: TopicRow;
	readonly say: string;
	readonly lines: readonly string[];
	readonly facts: string;
	readonly report: Report | null;
}

const isNews = (line: string) => line.includes("{source}");
const tellsNews = (row: TopicRow) => rowTexts(row).some(isNews);

function newsOffer(
	row: TopicRow,
	talk: Talk,
	{ reports }: SpeakerFacts,
	nowS: number,
): Offer | null {
	const before = talk.earlier.get(row.id);
	const told: readonly string[] =
		before === undefined ? [] : JSON.parse(before);
	const fresh = reports.flatMap((report) => {
		const lines = row.news![report.kind as string];
		if (!lines || told.includes(report.id)) return [];
		const bound = bindLines(lines, {}, newsOperands(report, nowS));
		return bound ? [{ report, lines: bound.texts }] : [];
	});
	const offer = { row, say: row.say };
	if (fresh.length > 0) {
		const [{ report, lines }] = fresh;
		return {
			...offer,
			lines,
			facts: JSON.stringify([...told, report.id]),
			report,
		};
	}
	const lines = before === undefined ? row.answer : row.again;
	return lines
		? { ...offer, lines, facts: JSON.stringify(told), report: null }
		: null;
}

function offerOf(
	row: TopicRow,
	talk: Talk,
	facts: SpeakerFacts,
	nowS: number,
): Offer | null {
	if (row.news) return newsOffer(row, talk, facts, nowS);
	const plain = { ...facts.record, ...facts.own };
	const bind = (report: Report | null) => {
		const news = report ? newsOperands(report, nowS) : {};
		const say = bindLine(row.say, plain, news);
		const full = bindLines(row.answer, plain, news);
		return say && full ? [{ news, say, full, report }] : [];
	};
	const usable = facts.reports.filter(
		(r) => row.about === undefined || r.about === row.about,
	);
	const [bound] = [...(tellsNews(row) ? usable : []), null].flatMap(bind);
	if (!bound) return null;
	const { news, say, full, report } = bound;
	const offer = { row, say: say.text, facts: full.facts, report };
	if (talk.earlier.get(row.id) !== full.facts)
		return { ...offer, lines: full.texts };
	const again = row.again && bindLines(row.again, plain, news);
	return again ? { ...offer, lines: again.texts } : null;
}

const awaitsReply = (comms: Comms): boolean =>
	comms.talk !== null &&
	!comms.talk.closing &&
	!isSpeaking(comms) &&
	!isHeld(comms);

function offers(comms: Comms, facts: SpeakerFacts): Offer[] {
	const { talk, book, nowS } = comms;
	if (!talk || !awaitsReply(comms)) return [];
	const { party, kind } = talk.speaker;
	const wasAsked = (id: string) => talk.asked.has(id) || talk.earlier.has(id);
	const isOpened = (id: string) =>
		book.rows.some((row) => wasAsked(row.id) && row.unlocks?.includes(id));
	const speaks = ({ speaker }: TopicRow) =>
		typeof speaker === "string"
			? speaker === kind
			: speaker.person === party.id;
	return book.rows
		.filter(
			(row) =>
				speaks(row) &&
				!talk.asked.has(row.id) &&
				(!book.locked.has(row.id) || isOpened(row.id)) &&
				(row.about === undefined || facts.found.has(row.about)) &&
				(row.when?.(facts) ?? true),
		)
		.flatMap((row) => offerOf(row, talk, facts, nowS) ?? [])
		.slice(0, REPLIES_SHOWN);
}

/** One row of the reply list. A null topic is `End the call`, which `hangUp` carries out. */
export interface Reply {
	readonly topic: string | null;
	readonly say: string;
}

/** What the pilot can say now (T9). Empty while someone is speaking and during a warning. */
export function replies(comms: Comms, facts: SpeakerFacts): readonly Reply[] {
	if (!awaitsReply(comms)) return [];
	return [
		...offers(comms, facts).map(({ row, say }) => ({ topic: row.id, say })),
		{ topic: null, say: "End the call" },
	];
}

/** The pilot chooses a topic: its lines, its effect and its followers in one step (T10). */
export function choose(comms: Comms, topic: string, facts: SpeakerFacts): Turn {
	const { talk, nowS } = comms;
	const offer = offers(comms, facts).find(({ row }) => row.id === topic);
	if (!talk || !offer) return turn(comms);
	const { row, report } = offer;
	const { party } = talk.speaker;
	const asked = new Map([...talk.asked, [topic, offer.facts] as const]);
	const said: Talk = {
		...talk,
		heard: [...talk.heard, { by: "pilot", text: offer.say, atS: nowS }],
		waiting: offer.lines,
		readS: 0,
		asked,
		closing: row.ends ?? false,
	};
	const next = withAsked(
		{ ...comms, talk: showNext(said, nowS) },
		party,
		new Map([...talk.earlier, ...asked]),
	);
	const effect = row.effect ? { do: row.effect, topic, party, report } : null;
	return turn(next, { effect });
}

/** Moves the radio on: the hold, the waiting calls, the reading, and every ending the world causes (T4 to T7, T28). */
export function step(before: Comms, world: World): Turn {
	const { nowS, warning } = world;
	const dt = Math.max(0, nowS - before.nowS);
	const comms: Comms = {
		...before,
		nowS,
		missile: warning.missile,
		holdS: warning.sounded ? WARNING_HOLD_S : Math.max(0, before.holdS - dt),
	};
	const held = isHeld(comms);
	const calls = held
		? comms.calls
		: comms.calls.map((c) => ({ ...c, waitS: c.waitS - dt }));
	const { comms: rung, missed } = miss(
		{ ...comms, calls },
		calls.filter((c) => c.waitS <= 0 || lost(world, c)),
	);
	if (!rung.talk) return turn(rung, { missed });
	const cut = lost(world, rung.talk);
	if (cut)
		return {
			...finish(rung, cut.reason, { by: "ship", text: cut.text }),
			missed,
		};
	if (held) return turn(rung, { missed });
	const talk = read(rung.talk, world.readS, nowS);
	const moved = { ...rung, talk };
	if (talk.closing && finished(talk))
		return { ...finish(moved, "speaker", null), missed };
	return turn(moved, { missed });
}
