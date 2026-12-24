import type { CarrierKey } from "./carrier-key";
import {
	answer,
	type Caller,
	type Comms,
	callingLine,
	choose,
	createComms,
	type Ended,
	type HailTarget,
	hail,
	hangUp,
	holdLine,
	ignore,
	introduction,
	isHeld,
	isSpeaking,
	type Line,
	lineReadS,
	nextLine,
	type Party,
	type Presence,
	replies,
	ring,
	type SpeakerFacts,
	shownDistance,
	step,
	type TopicRow,
	type Turn,
	tell,
	topicBook,
	type World,
} from "./conversation";
import { RADIO_WORDS, REQUEST_DOCKING } from "./pilot-lines";

/**
 * What the radio reads off the game, and the few things it asks the game to do.
 * `fitted` says whether this cabin has a screen to talk on, and without one the
 * radio is off. `onScreen` says whether the pilot can see the replies now, and
 * only then do the controls choose.
 */
export interface CommsHost {
	gameTime(): number;
	/** Whether this cabin has a screen to talk on. Without one the radio is off. */
	fitted(): boolean;
	inFlight(): boolean;
	/** Whether the pilot can see the replies now. Only then do the controls choose. */
	onScreen(): boolean;
	missileIncoming(): boolean;
	who(partyId: string): Presence;
	target(): HailTarget | null;
	facts(party: Party): SpeakerFacts;
	requestDocking(stationId: string): string;
	shipSays(text: string): void;
	tone(): void;
}

/** One line of the screen, and whose it is. */
export interface ScreenLine {
	readonly by: Line["by"];
	readonly label: string | null;
	readonly text: string;
}

/** One row the pilot can choose. */
export interface ScreenRow {
	readonly id: string;
	readonly say: string;
	readonly marked: boolean;
}

/** Everything the right screen shows (T38). A `hold` has a title and nothing else. */
export interface RadioScreen {
	readonly state: "call" | "talk" | "hold" | "ended" | "station";
	readonly title: string;
	readonly partyId: string;
	readonly name: string;
	readonly does: string | null;
	readonly distance: number | string | null;
	readonly waitS: number | null;
	readonly lines: readonly ScreenLine[];
	readonly rows: readonly ScreenRow[];
	readonly calling: readonly string[];
	readonly talk: string;
}

interface Passing {
	readonly party: Party;
	readonly line: Line;
	readonly leftS: number;
}

interface Row {
	readonly id: string;
	readonly say: string;
	readonly pick: () => Turn;
}

const lastExchange = (lines: readonly Line[]): readonly Line[] => [
	...lines.filter((line) => line.by === "pilot").slice(-1),
	...lines.slice(-1),
];

const labelled = (lines: readonly Line[]): ScreenLine[] =>
	lines.map(({ by, text }) => ({ by, text, label: RADIO_WORDS.by[by] }));

const passing = (party: Party, line: Line): Passing => ({
	party,
	line,
	leftS: lineReadS(line.text),
});

const read = (shown: Passing | null, readS: number): Passing | null =>
	shown && shown.leftS > readS
		? { ...shown, leftS: shown.leftS - readS }
		: null;

/** The radio in flight: the open conversation, the calls that wait, the mark, and what the three controls do. */
export class CommsControl {
	private comms: Comms;
	private marked: string | null = null;
	private last: Passing | null = null;
	private station: Passing | null = null;
	private warned = false;
	private note: { text: string; leftS: number } | null = null;

	constructor(
		private readonly host: CommsHost,
		topics: readonly TopicRow[] = [REQUEST_DOCKING],
	) {
		this.comms = createComms(topicBook(topics), 0);
	}

	get radio(): Comms {
		return this.comms;
	}

	get shipNote(): string | null {
		return this.note?.text ?? null;
	}

	get listOnScreen(): boolean {
		return this.host.onScreen() && this.rows().length > 0;
	}

	warningSounded(): void {
		this.warned = true;
	}

	step(readS: number): void {
		this.absorb(step(this.comms, this.world(this.station ? 0 : readS)));
		this.warned = false;
		if (this.note)
			this.note =
				this.note.leftS > readS
					? { ...this.note, leftS: this.note.leftS - readS }
					: null;
		if (!this.flying()) {
			this.last = null;
			this.station = null;
		} else if (!isHeld(this.comms)) {
			if (this.station) this.station = read(this.station, readS);
			else this.last = read(this.last, readS);
		}
	}

	leaveFlight(): void {
		this.absorb(step(this.comms, { ...this.world(0), inFlight: false }));
		this.last = null;
		this.station = null;
	}

	ring(caller: Caller): boolean {
		if (!this.host.fitted()) return false;
		const { comms, rang } = ring(this.comms, caller, this.world(0));
		this.comms = comms;
		if (!rang) return false;
		if (!comms.talk && comms.calls.length === 1) this.marked = null;
		this.host.tone();
		return true;
	}

	talk(): void {
		const { talk, calls } = this.comms;
		const waiting = talk !== null || calls.length > 0;
		const open = waiting || this.last !== null || this.station !== null;
		if (!this.host.fitted() || (open && !this.host.onScreen())) return;
		if (waiting && isHeld(this.comms)) return;
		if (this.station) this.station = null;
		else if (isSpeaking(this.comms)) this.comms = nextLine(this.comms);
		else if (this.last && this.closesLast(this.last.party)) this.last = null;
		else if (waiting)
			for (const { id } of this.list().filter((row) => row.marked))
				this.choose(id);
		else this.hail();
	}

	walk(by: 1 | -1): void {
		if (!this.listOnScreen) return;
		const rows = this.list();
		const at = rows.findIndex((row) => row.marked);
		const ids = rows.map(({ id }) => id);
		this.marked = ids.at((at + by) % ids.length) ?? null;
	}

	choose(id: string): void {
		const row = this.rows().find((each) => each.id === id);
		if (!row || !this.host.onScreen()) return;
		this.marked = null;
		this.absorb(row.pick());
	}

	stationSays(party: Party, text: string): void {
		const { talk, calls, nowS } = this.comms;
		if (talk?.speaker.party.id === party.id)
			this.comms = tell(this.comms, party.id, text);
		else if (talk || calls.length > 0)
			this.station = passing(party, { by: "speaker", text, atS: nowS });
	}

	screen(): RadioScreen | null {
		const { talk, calls } = this.comms;
		if (isHeld(this.comms)) {
			const caller = calls[0]?.speaker.party;
			if (talk) return this.held(talk.speaker.party, holdLine);
			return caller ? this.held(caller, callingLine) : null;
		}
		const names = calls.map((call) => callingLine(call.speaker.party));
		if (this.station) return this.passed("station", this.station, names);
		if (talk) {
			const { party } = talk.speaker;
			return {
				...this.shown("talk", party, labelled(lastExchange(talk.heard)), names),
				distance: this.distanceTo(party),
				rows: this.list(),
				talk: isSpeaking(this.comms) ? RADIO_WORDS.hurry : RADIO_WORDS.choose,
			};
		}
		if (this.last)
			return {
				...this.passed("ended", this.last, names),
				talk: this.closesLast(this.last.party)
					? RADIO_WORDS.dismiss
					: RADIO_WORDS.hail,
			};
		const call = calls[0];
		if (!call) return null;
		const { party } = call.speaker;
		return {
			...this.shown("call", party, [], names.slice(1)),
			distance: this.distanceTo(party),
			waitS: call.waitS,
			rows: this.list(),
			talk: RADIO_WORDS.choose,
		};
	}

	private flying(): boolean {
		return this.host.fitted() && this.host.inFlight();
	}

	private held(party: Party, title: (party: Party) => string): RadioScreen {
		return {
			state: "hold",
			title: title(party),
			partyId: party.id,
			name: party.name,
			does: party.does,
			distance: null,
			waitS: null,
			lines: [],
			rows: [],
			calling: [],
			talk: "",
		};
	}

	private shown(
		state: RadioScreen["state"],
		party: Party,
		lines: readonly ScreenLine[],
		calling: readonly string[],
	): RadioScreen {
		return {
			...this.held(party, introduction),
			state,
			lines,
			calling,
			talk: RADIO_WORDS.dismiss,
		};
	}

	private passed(
		state: "ended" | "station",
		{ party, line }: Passing,
		calling: readonly string[],
	): RadioScreen {
		return this.shown(state, party, labelled([line]), calling);
	}

	private distanceTo(party: Party): number | string | null {
		const at = this.host.who(party.id);
		return typeof at === "string" ? null : shownDistance(at);
	}

	private closesLast({ id }: Party): boolean {
		if (this.comms.calls.length > 0) return true;
		const target = this.host.target();
		return target?.crewed === true && target.speaker.party.id === id;
	}

	private hail(): void {
		this.last = null;
		this.note = null;
		const turn = hail(this.comms, this.host.target(), this.flying());
		this.absorb(turn);
		if (turn.answer.kind !== "ship") return;
		const { text } = turn.answer;
		this.note = { text, leftS: lineReadS(text) };
		this.host.shipSays(text);
	}

	private absorb({ comms, ended, effect }: Turn): void {
		this.comms = comms;
		if (ended) this.close(ended);
		if (effect?.do.kind !== "request-docking") return;
		const { id } = effect.party;
		this.comms = tell(this.comms, id, this.host.requestDocking(id));
	}

	private close({ party, lines }: Ended): void {
		this.last = passing(party, lines.at(-1) as Line);
	}

	private world(readS: number): World {
		return {
			nowS: this.host.gameTime(),
			readS,
			inFlight: this.flying(),
			warning: {
				sounded: this.warned,
				missile: this.host.missileIncoming(),
			},
			who: (id) => this.host.who(id),
		};
	}

	private list(): readonly ScreenRow[] {
		const rows = this.rows();
		const at = Math.max(
			0,
			rows.findIndex(({ id }) => id === this.marked),
		);
		return rows.map(({ id, say }, row) => ({ id, say, marked: row === at }));
	}

	private rows(): readonly Row[] {
		const { talk, calls } = this.comms;
		if (this.station || isHeld(this.comms)) return [];
		if (talk) {
			const facts = this.host.facts(talk.speaker.party);
			return replies(this.comms, facts).map(({ topic, say }) =>
				topic === null
					? { id: "end", say, pick: () => hangUp(this.comms) }
					: {
							id: `topic:${topic}`,
							say,
							pick: () => choose(this.comms, topic, facts),
						},
			);
		}
		if (this.last) return [];
		return calls.slice(0, 1).flatMap(({ speaker: { party } }) => [
			{
				id: "answer",
				say: RADIO_WORDS.answer,
				pick: () => answer(this.comms, party.id),
			},
			{
				id: "ignore",
				say: RADIO_WORDS.ignore,
				pick: () => ignore(this.comms, party.id),
			},
		]);
	}
}

/** The carrier and instance behind an ordinary ship's party id. */
export function shipOfParty(partyId: string): {
	readonly key: CarrierKey;
	readonly instanceOrdinal: number;
} {
	const at = partyId.lastIndexOf("#");
	return {
		key: partyId.slice(0, at) as CarrierKey,
		instanceOrdinal: Number.parseInt(partyId.slice(at + 1), 10),
	};
}
