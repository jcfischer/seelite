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
	type Reply,
	replies,
	ring,
	type SpeakerFacts,
	shownDistance,
	step,
	type Turn,
	tell,
	topicBook,
	type World,
} from "./conversation";
import { GLASS_WORDS, REQUEST_DOCKING } from "./pilot-lines";

/** What the radio reads off the game, and the few things it asks the game to do. */
export interface CommsHost {
	gameTime(): number;
	inFlight(): boolean;
	onGlass(): boolean;
	missileIncoming(): boolean;
	who(partyId: string): Presence;
	target(): HailTarget | null;
	facts(party: Party): SpeakerFacts;
	requestDocking(stationId: string): string;
	shipSays(text: string): void;
	tone(): void;
}

/** One line of the block, and whose it is. */
export interface GlassLine {
	readonly by: Line["by"];
	readonly label: string | null;
	readonly text: string;
}

/** One row the pilot can choose. */
export interface GlassRow {
	readonly id: string;
	readonly say: string;
	readonly marked: boolean;
}

/** Everything the block shows (T38). A `hold` has a title and nothing else. */
export interface CommsBlock {
	readonly state: "call" | "talk" | "hold" | "ended" | "station";
	readonly title: string;
	readonly distance: number | string | null;
	readonly waitS: number | null;
	readonly lines: readonly GlassLine[];
	readonly rows: readonly GlassRow[];
	readonly calling: readonly string[];
	readonly talk: string;
}

interface Passing {
	readonly party: Party;
	readonly lines: readonly Line[];
	readonly leftS: number;
}

const ANSWER = "answer";
const IGNORE = "ignore";
const END = "end";
const TOPIC = "topic:";

/** The last thing said, under the pilot's own words when they asked for it. */
const lastExchange = (lines: readonly Line[]): readonly Line[] => [
	...lines.filter((line) => line.by === "pilot").slice(-1),
	...lines.slice(-1).filter((line) => line.by !== "pilot"),
];

const labelled = (lines: readonly Line[]): GlassLine[] =>
	lines.map(({ by, text }) => ({ by, text, label: GLASS_WORDS.by[by] }));

const passing = (party: Party, lines: readonly Line[]): Passing => ({
	party,
	lines,
	leftS: lineReadS(lines.at(-1)?.text ?? ""),
});

const read = (shown: Passing | null, readS: number): Passing | null =>
	shown && shown.leftS > readS
		? { ...shown, leftS: shown.leftS - readS }
		: null;

/** The radio in flight: the open conversation, the calls that wait, the mark, and what the three controls do. */
export class CommsControl {
	private comms: Comms;
	private mark = 0;
	private listName = "";
	private last: Passing | null = null;
	private station: Passing | null = null;
	private warned = false;
	private note: { text: string; leftS: number } | null = null;

	constructor(private readonly host: CommsHost) {
		this.comms = createComms(topicBook([REQUEST_DOCKING]), 0);
	}

	get radio(): Comms {
		return this.comms;
	}

	get shipNote(): string | null {
		return this.note?.text ?? null;
	}

	get listOnGlass(): boolean {
		return this.host.onGlass() && this.rows().length > 0;
	}

	warningSounded(): void {
		this.warned = true;
	}

	step(readS: number): void {
		const reading = this.host.onGlass() ? readS : 0;
		this.absorb(step(this.comms, this.world(this.station ? 0 : reading)));
		this.warned = false;
		if (this.note)
			this.note =
				this.note.leftS > readS
					? { ...this.note, leftS: this.note.leftS - readS }
					: null;
		if (!this.host.inFlight()) {
			this.last = null;
			this.station = null;
		} else if (!isHeld(this.comms)) {
			if (this.station) this.station = read(this.station, reading);
			else this.last = read(this.last, reading);
		}
	}

	leaveFlight(): void {
		this.absorb(step(this.comms, { ...this.world(0), inFlight: false }));
	}

	ring(caller: Caller): boolean {
		const { comms, rang } = ring(this.comms, caller, this.world(0));
		this.comms = comms;
		if (!rang) return false;
		if (!comms.talk && comms.calls.length === 1) this.listName = "";
		this.host.tone();
		return true;
	}

	talk(): void {
		const { talk, calls } = this.comms;
		const waiting = talk !== null || calls.length > 0;
		if (waiting && (!this.host.onGlass() || isHeld(this.comms))) return;
		if (this.station) this.station = null;
		else if (isSpeaking(this.comms)) this.comms = nextLine(this.comms);
		else if (this.last && (calls.length > 0 || this.lastIsSelected()))
			this.last = null;
		else if (waiting) this.choose(this.list().find((r) => r.marked)?.id ?? "");
		else this.hail();
	}

	walk(by: 1 | -1): void {
		if (!this.listOnGlass) return;
		const { length } = this.list();
		this.mark = (this.mark + by + length) % length;
	}

	choose(id: string): void {
		if (!this.host.onGlass() || !this.rows().some((row) => row.id === id))
			return;
		const caller = this.comms.calls[0]?.speaker.party.id ?? "";
		if (id === ANSWER) this.absorb(answer(this.comms, caller));
		else if (id === IGNORE) this.absorb(ignore(this.comms, caller));
		else if (id === END) this.absorb(hangUp(this.comms));
		else {
			const { talk } = this.comms;
			if (!talk) return;
			const facts = this.host.facts(talk.speaker.party);
			this.absorb(choose(this.comms, id.slice(TOPIC.length), facts));
		}
	}

	stationSays(party: Party, text: string): void {
		const { talk, calls, nowS } = this.comms;
		if (talk?.speaker.party.id === party.id)
			this.comms = tell(this.comms, party.id, text);
		else if (talk || calls.length > 0)
			this.station = passing(party, [{ by: "speaker", text, atS: nowS }]);
	}

	block(): CommsBlock | null {
		if (!this.host.onGlass()) return null;
		const { talk, calls } = this.comms;
		if (isHeld(this.comms)) {
			const caller = calls[0]?.speaker.party;
			if (talk) return this.held(holdLine(talk.speaker.party));
			return caller ? this.held(callingLine(caller)) : null;
		}
		const names = calls.map((call) => callingLine(call.speaker.party));
		if (this.station) return this.passed("station", this.station, names);
		if (talk) {
			const { party } = talk.speaker;
			return {
				...this.shown("talk", party, labelled(lastExchange(talk.heard)), names),
				distance: this.distanceTo(party),
				rows: this.list(),
				talk: isSpeaking(this.comms) ? GLASS_WORDS.hurry : GLASS_WORDS.choose,
			};
		}
		if (this.last) return this.passed("ended", this.last, names);
		const call = calls[0];
		if (!call) return null;
		const { party } = call.speaker;
		return {
			...this.shown("call", party, [], names.slice(1)),
			distance: this.distanceTo(party),
			waitS: call.waitS,
			rows: this.list(),
			talk: GLASS_WORDS.choose,
		};
	}

	private held(title: string): CommsBlock {
		return {
			state: "hold",
			title,
			distance: null,
			waitS: null,
			lines: [],
			rows: [],
			calling: [],
			talk: "",
		};
	}

	private shown(
		state: CommsBlock["state"],
		party: Party,
		lines: readonly GlassLine[],
		calling: readonly string[],
	): CommsBlock {
		return {
			...this.held(introduction(party)),
			state,
			lines,
			calling,
			talk: GLASS_WORDS.dismiss,
		};
	}

	private passed(
		state: "ended" | "station",
		{ party, lines }: Passing,
		calling: readonly string[],
	): CommsBlock {
		return this.shown(state, party, labelled(lines.slice(-1)), calling);
	}

	private distanceTo(party: Party): number | string | null {
		const at = this.host.who(party.id);
		return typeof at === "string" ? null : shownDistance(at);
	}

	private lastIsSelected(): boolean {
		const target = this.host.target();
		return (
			target?.crewed === true && target.speaker.party.id === this.last?.party.id
		);
	}

	private hail(): void {
		this.last = null;
		this.note = null;
		const turn = hail(this.comms, this.host.target(), this.host.inFlight());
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

	private close({ party, lines, reason }: Ended): void {
		if (reason !== "answered-another") this.last = passing(party, lines);
	}

	private world(readS: number): World {
		return {
			nowS: this.host.gameTime(),
			readS,
			inFlight: this.host.inFlight(),
			warning: {
				sounded: this.warned,
				missile: this.host.missileIncoming(),
			},
			who: (id) => this.host.who(id),
		};
	}

	private list(): readonly GlassRow[] {
		const rows = this.rows();
		const { talk, calls } = this.comms;
		const opened = talk
			? `${talk.speaker.party.id}@${talk.heard[0]?.atS}`
			: calls[0]?.speaker.party.id;
		const name = [opened, ...rows.map((row) => row.id)].join("|");
		if (rows.length > 0 && name !== this.listName) {
			this.listName = name;
			this.mark = 0;
		}
		return rows.map((row, at) => ({ ...row, marked: at === this.mark }));
	}

	private rows(): readonly Omit<GlassRow, "marked">[] {
		const { talk, calls } = this.comms;
		if (this.station || isHeld(this.comms)) return [];
		if (talk)
			return replies(this.comms, this.host.facts(talk.speaker.party)).map(
				({ topic, say }: Reply) => ({
					id: topic === null ? END : TOPIC + topic,
					say,
				}),
			);
		if (this.last || calls.length === 0) return [];
		return [
			{ id: ANSWER, say: GLASS_WORDS.answer },
			{ id: IGNORE, say: GLASS_WORDS.ignore },
		];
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
