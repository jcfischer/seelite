import type { CommsControl, PageRow, TalkPart } from "./comms-control";
import {
	HAIL_RANGE_KM,
	type MissedCall,
	type Party,
	personOf,
	RADIO_CLOSED,
	type WaitingCall,
} from "./conversation";
import type { MetPerson } from "./people-met";
import { missedCallLine, PAGE_WORDS } from "./pilot-lines";
import { type LogEntry, newestFirst } from "./raider-log";

/** The two views of the page (T44). */
export const COMMS_VIEWS = [PAGE_WORDS.people, PAGE_WORDS.events] as const;
export type CommsView = (typeof COMMS_VIEWS)[number];

/** Someone who can be hailed, and how far away they are. */
export interface NearPerson {
	readonly party: Party;
	readonly distanceKm: number;
}

/** One person's row in the list. */
export interface PersonRow {
	readonly party: Party;
	readonly distance: number | typeof BEYOND | null;
	readonly waitS: number | null;
	readonly missed: boolean;
}

export interface PeopleGroup {
	readonly title: string;
	readonly rows: readonly PersonRow[];
}

interface People {
	readonly calls: readonly WaitingCall[];
	readonly near: readonly NearPerson[];
	readonly missed: readonly MissedCall[];
	readonly met: readonly MetPerson[];
	readonly talking: Party | null;
}

const BEYOND = "beyond scanner range" as const;

const latest = <T extends { readonly atS: number }>(rows: readonly T[]): T[] =>
	[...rows].sort((a, b) => b.atS - a.atS);

const stationsThenNearest = (a: NearPerson, b: NearPerson) =>
	Number(b.party.type === "station") - Number(a.party.type === "station") ||
	a.distanceKm - b.distanceKm;

/** Everyone the page lists, each once, in the first group that fits (T41). */
export function peopleGroups(people: People): readonly PeopleGroup[] {
	const { calls, near, missed, met, talking } = people;
	const missedIds = new Set(missed.map(({ party }) => personOf(party.id)));
	const listed = new Set<string>();
	const group = (title: string, rows: readonly PersonRow[]): PeopleGroup => ({
		title,
		rows: rows.filter(({ party }) => {
			const person = personOf(party.id);
			if (listed.has(person)) return false;
			listed.add(person);
			return true;
		}),
	});
	const plain = { distance: null, waitS: null, missed: false };
	const unseen =
		talking && !near.some(({ party }) => party.id === talking.id)
			? [{ ...plain, party: talking, distance: BEYOND }]
			: [];
	return [
		group(
			PAGE_WORDS.calling,
			calls.map(({ speaker: { party }, waitS }) => ({
				party,
				distance:
					near.find((n) => n.party.id === party.id)?.distanceKm ?? BEYOND,
				waitS,
				missed: false,
			})),
		),
		group(PAGE_WORDS.range, [
			...near
				.filter(
					({ party, distanceKm }) =>
						distanceKm <= HAIL_RANGE_KM || party.id === talking?.id,
				)
				.sort(stationsThenNearest)
				.map(({ party, distanceKm }) => ({
					party,
					distance: distanceKm,
					waitS: null,
					missed: missedIds.has(personOf(party.id)),
				})),
			...unseen,
		]),
		group(
			PAGE_WORDS.missed,
			latest(missed).map(({ party }) => ({ ...plain, party })),
		),
		group(
			PAGE_WORDS.met,
			latest(met).map(({ party }) => ({ ...plain, party })),
		),
	].filter(({ rows }) => rows.length > 0);
}

/** The chosen person: what was said, what can be pressed, and why nothing can. */
export interface PersonReading extends PersonRow {
	readonly parts: readonly TalkPart[];
	readonly replies: readonly PageRow[];
	readonly note: string | null;
}

/** Everything the page shows. `target` is the party the pilot has selected. */
export interface CommsPageReading {
	readonly view: CommsView;
	readonly groups: readonly PeopleGroup[];
	readonly person: PersonReading | null;
	readonly target: string | null;
	readonly events: readonly LogEntry[];
}

/** What the page reads off the radio. */
export type PageRadio = Pick<
	CommsControl,
	"missedCalls" | "power" | "onHold" | "saidWith" | "pageRows" | "pickOnPage"
> & {
	readonly radio: {
		readonly calls: readonly WaitingCall[];
		readonly missed: readonly MissedCall[];
		readonly talk: { readonly speaker: { readonly party: Party } } | null;
	};
};

/** What the page reads off the game. */
export interface PageHost {
	near(): readonly NearPerson[];
	met(): readonly MetPerson[];
	target(): string | null;
	events(): readonly LogEntry[];
}

/** The Comms page: which view is open, who is chosen, and what a press does. */
export class CommsPage {
	private view: CommsView = PAGE_WORDS.people;
	private chosen: string | null = null;
	private talking: string | null = null;

	constructor(
		private readonly radio: PageRadio,
		private readonly host: PageHost,
	) {}

	press(kind: "view" | "person" | "reply", id: string): void {
		if (kind === "view")
			this.view = COMMS_VIEWS.find((view) => view === id) ?? this.view;
		else if (kind === "person") this.chosen = id;
		else {
			const who = this.read().person?.party.id;
			if (who !== undefined) this.radio.pickOnPage(who, id);
		}
	}

	read(): CommsPageReading {
		const { calls, missed, talk } = this.radio.radio;
		const talking = talk?.speaker.party ?? null;
		this.followTalk(talking?.id ?? null);
		const target = this.host.target();
		const { view } = this;
		if (view === PAGE_WORDS.events)
			return {
				view,
				groups: [],
				person: null,
				target,
				events: newestFirst([
					...this.host.events(),
					...this.radio.missedCalls.map(({ party, atS }) => ({
						at: atS,
						text: missedCallLine(party.name),
					})),
				]),
			};
		const met = this.host.met();
		const near = this.host.near();
		const groups = peopleGroups({ calls, near, missed, met, talking });
		const rows = groups.flatMap((group) => group.rows);
		const find = (id: string | null) =>
			id === null
				? undefined
				: rows.find((r) => personOf(r.party.id) === personOf(id));
		const row =
			find(this.chosen) ??
			find(calls[0]?.speaker.party.id ?? null) ??
			find(target) ??
			rows[0];
		return {
			view,
			groups,
			person: row ? this.person(row, met) : null,
			target,
			events: [],
		};
	}

	private followTalk(talking: string | null): void {
		if (talking !== null && talking !== this.talking) this.chosen = talking;
		this.talking = talking;
	}

	private person(row: PersonRow, met: readonly MetPerson[]): PersonReading {
		const { id } = row.party;
		const known = met.find(({ party }) => party.id === id)?.parts ?? [];
		return {
			...row,
			parts: [...known, ...this.radio.saidWith(id)],
			replies: this.radio.power === "open" ? this.radio.pageRows(id) : [],
			note: this.note(),
		};
	}

	private note(): string | null {
		const { power } = this.radio;
		if (power === "none") return PAGE_WORDS.noRadio;
		return power === "closed" ? RADIO_CLOSED : this.radio.onHold;
	}
}
