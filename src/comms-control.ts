import type { CarrierKey } from "./carrier-key";
import {
	answer,
	type Caller,
	type Comms,
	choose,
	createComms,
	type DemandReply,
	demand,
	type Ended,
	HAIL_RANGE_KM,
	type HailTarget,
	hail,
	hangUp,
	holdLine,
	ignore,
	isHeld,
	isSpeaking,
	keepTalk,
	type Line,
	lineReadS,
	MISSED_KEPT,
	type MissedCall,
	nextLine,
	type Party,
	personOf,
	type Presence,
	type Report,
	replies,
	ring,
	type SpeakerFacts,
	type Speaker,
	shownDistance,
	speakerEnds,
	step,
	type TopicRow,
	type Turn,
	tell,
	topicBook,
	type World,
} from "./conversation";
import {
	callingLine,
	PAGE_WORDS,
	RADIO_WORDS,
	spokenLine,
} from "./pilot-lines";
import { RADIO_TOPICS } from "./pilot-topics";

/**
 * What the radio reads off the game, and the few things it asks the game to do.
 * `fitted` says whether this cabin has a screen to talk on, and without one the
 * radio is off. `onScreen` says whether the pilot can see the replies now, and
 * only then do the controls choose.
 */
export interface CommsHost {
	gameTime(): number;
	fitted(): boolean;
	inFlight(): boolean;
	onScreen(): boolean;
	missileIncoming(): boolean;
	who(partyId: string): Presence;
	targetId(): string | null;
	target(): HailTarget | null;
	reach(partyId: string): HailTarget | null;
	facts(party: Party): SpeakerFacts;
	requestDocking(stationId: string): string;
	offerAid(shipId: string): string;
	answerDemand(reply: DemandReply["kind"]): string;
	hearReport(party: Party, report: Report): void;
	talkBegins(party: Party): void;
	shipSays(text: string): void;
	tone(sound?: "distress"): void;
}

/** One line of the screen, and whose it is. */
export interface ScreenLine {
	readonly by: Line["by"];
	readonly text: string;
}

/** One row the pilot can choose. */
export interface ScreenRow {
	readonly id: string;
	readonly say: string;
	readonly marked: boolean;
}

/** Everything the right screen shows (T38). A `hold` has its line and nothing else. */
export interface RadioScreen {
	readonly state: "call" | "talk" | "hold" | "ended" | "station";
	readonly partyId: string;
	readonly name: string;
	readonly does: string | null;
	readonly distance: number | string | null;
	readonly waitS: number | null;
	readonly line: ScreenLine | null;
	readonly rows: readonly ScreenRow[];
	readonly calling: readonly string[];
	readonly talk: string;
}

/** One conversation with a person: when it began, and what was said. */
export interface TalkPart {
	readonly atS: number;
	readonly lines: readonly Line[];
}

/** One thing the pilot can press for a person on the Comms page. */
export interface PageRow {
	readonly id: string;
	readonly say: string;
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

interface ShipNote {
	readonly text: string;
	readonly targetId?: string | null;
	readonly leftS: number;
}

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
	private note: ShipNote | null = null;
	private past: readonly Ended[] = [];
	private unanswered: readonly MissedCall[] = [];

	constructor(
		private readonly host: CommsHost,
		topics: readonly TopicRow[] = RADIO_TOPICS,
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

	get missedCalls(): readonly MissedCall[] {
		return this.unanswered;
	}

	get power(): "none" | "closed" | "open" {
		if (!this.host.fitted()) return "none";
		return this.host.inFlight() ? "open" : "closed";
	}

	get onHold(): string | null {
		const { talk } = this.comms;
		return talk && isHeld(this.comms) ? holdLine(talk.speaker.party) : null;
	}

	saidWith(partyId: string): readonly TalkPart[] {
		const { talk } = this.comms;
		const person = personOf(partyId);
		const talks = this.past.filter(
			({ party }) => personOf(party.id) === person,
		);
		const now =
			talk && personOf(talk.speaker.party.id) === person ? [talk.heard] : [];
		return [...talks.map(({ lines }) => lines), ...now].map((lines) => ({
			atS: lines[0].atS,
			lines,
		}));
	}

	pageRows(partyId: string): readonly PageRow[] {
		return this.rowsWith(partyId).map(({ id, say }) => ({ id, say }));
	}

	pickOnPage(partyId: string, id: string): void {
		const row = this.rowsWith(partyId).find((each) => each.id === id);
		if (!row) return;
		this.marked = null;
		this.last = null;
		this.station = null;
		this.absorb(row.pick());
	}

	get warns(): boolean {
		return isHeld(this.comms) || this.warned || this.host.missileIncoming();
	}

	get takesDemand(): boolean {
		return this.host.onScreen() && !this.warns;
	}

	talksTo(partyId: string): boolean {
		return this.comms.talk?.speaker.party.id === partyId;
	}

	demand(raider: Speaker): void {
		this.marked = null;
		this.station = null;
		this.note = null;
		this.absorb(
			demand(this.comms, { speaker: raider, reachKm: HAIL_RANGE_KM }),
		);
		this.host.tone();
	}

	endWith(partyId: string, text: string): void {
		if (this.talksTo(partyId)) this.absorb(speakerEnds(this.comms, text));
	}

	warningSounded(): void {
		this.warned = true;
	}

	step(readS: number): void {
		this.absorb(step(this.comms, this.world(this.station ? 0 : readS)));
		this.warned = false;
		if (this.note)
			this.note =
				this.note.leftS > readS &&
				(this.note.targetId === undefined ||
					this.note.targetId === this.host.targetId())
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

	ring(caller: Caller, sound?: "distress"): boolean {
		const { comms, rang } = ring(this.comms, caller, this.world(0));
		this.comms = comms;
		if (!rang) return false;
		this.note = null;
		if (!comms.talk && comms.calls.length === 1) this.marked = null;
		this.host.tone(sound);
		return true;
	}

	distress(caller: Caller, text: string): boolean {
		if (this.host.fitted()) return this.ring(caller, "distress");
		this.noteSaid(caller.speaker.party, text);
		this.host.tone("distress");
		return true;
	}

	transmit(party: Party, text: string): void {
		this.host.tone();
		if (!this.host.fitted()) {
			this.noteSaid(party, text);
			return;
		}
		const { talk, nowS } = this.comms;
		if (talk?.speaker.party.id === party.id) {
			this.comms = tell(this.comms, party.id, text);
			return;
		}
		const calls = this.comms.calls.filter(
			(call) => call.speaker.party.id !== party.id,
		);
		this.comms = { ...this.comms, calls };
		const line = passing(party, { by: "speaker", text, atS: nowS });
		if (talk || calls.length > 0) this.station = line;
		else this.last = line;
	}

	private noteSaid({ name }: Party, said: string): void {
		const text = spokenLine(name, said);
		this.note = { text, leftS: lineReadS(text) };
	}

	talk(): void {
		const { talk, calls } = this.comms;
		const waiting = talk !== null || calls.length > 0;
		const open = waiting || this.last !== null || this.station !== null;
		if (!this.host.fitted() || (open && !this.host.onScreen())) return;
		if (open && isHeld(this.comms)) return;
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
				...this.shown("talk", party, talk.heard.at(-1), names),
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
			...this.shown("call", party, undefined, names.slice(1)),
			distance: this.distanceTo(party),
			waitS: call.waitS,
			rows: this.list(),
			talk: RADIO_WORDS.choose,
		};
	}

	private flying(): boolean {
		return this.host.fitted() && this.host.inFlight();
	}

	private held(party: Party, says: (party: Party) => string): RadioScreen {
		const line = { by: "ship" as const, text: says(party) };
		return { ...this.blank(party), state: "hold", line };
	}

	private blank(party: Party) {
		return {
			partyId: party.id,
			name: party.name,
			does: party.does,
			distance: null,
			waitS: null,
			rows: [],
			calling: [],
			talk: "",
		};
	}

	private shown(
		state: RadioScreen["state"],
		party: Party,
		line: Line | undefined,
		calling: readonly string[],
	): RadioScreen {
		return {
			...this.blank(party),
			state,
			line: line ? { by: line.by, text: line.text } : null,
			calling,
			talk: RADIO_WORDS.dismiss,
		};
	}

	private passed(
		state: "ended" | "station",
		{ party, line }: Passing,
		calling: readonly string[],
	): RadioScreen {
		return this.shown(state, party, line, calling);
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
		const targetId = this.host.targetId();
		this.note = { text, targetId, leftS: lineReadS(text) };
		this.host.shipSays(text);
	}

	private absorb({ comms, ended, missed, effect }: Turn): void {
		const before = this.comms.talk?.speaker;
		this.comms = comms;
		if (comms.talk && comms.talk.speaker !== before)
			this.host.talkBegins(comms.talk.speaker.party);
		this.unanswered = [...this.unanswered, ...missed].slice(-MISSED_KEPT);
		if (ended) this.close(ended);
		if (!effect) return;
		const { id } = effect.party;
		if (effect.do.kind === "request-docking")
			this.comms = tell(this.comms, id, this.host.requestDocking(id));
		if (effect.do.kind === "offer-aid")
			this.comms = tell(this.comms, id, this.host.offerAid(id));
		switch (effect.do.kind) {
			case "refuse-demand":
			case "give-cargo":
			case "bluff":
				this.endWith(id, this.host.answerDemand(effect.do.kind));
		}
		if (effect.report) this.host.hearReport(effect.party, effect.report);
	}

	private close(ended: Ended): void {
		const { party, lines } = ended;
		this.past = keepTalk(this.past, ended);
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
		if (talk) return this.talkRows(talk.speaker.party);
		if (this.last) return [];
		return calls
			.slice(0, 1)
			.flatMap(({ speaker: { party } }) => this.callRows(party.id));
	}

	private talkRows(party: Party): readonly Row[] {
		const facts = this.host.facts(party);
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

	private callRows(partyId: string): readonly Row[] {
		return [
			{
				id: "answer",
				say: RADIO_WORDS.answer,
				pick: () => answer(this.comms, partyId),
			},
			{
				id: "ignore",
				say: RADIO_WORDS.ignore,
				pick: () => ignore(this.comms, partyId),
			},
		];
	}

	private rowsWith(partyId: string): readonly Row[] {
		const { talk, calls } = this.comms;
		if (!this.flying() || isHeld(this.comms)) return [];
		if (talk && personOf(talk.speaker.party.id) === personOf(partyId))
			return isSpeaking(this.comms)
				? [{ id: "next", say: PAGE_WORDS.next, pick: () => this.skip() }]
				: this.talkRows(talk.speaker.party);
		if (calls.some((call) => call.speaker.party.id === partyId))
			return this.callRows(partyId);
		const target = talk ? null : this.host.reach(partyId);
		if (!target?.crewed || target.distanceKm > HAIL_RANGE_KM) return [];
		return [
			{
				id: "hail",
				say: PAGE_WORDS.hail,
				pick: () => hail(this.comms, target, true),
			},
		];
	}

	private skip(): Turn {
		return {
			comms: nextLine(this.comms),
			ended: null,
			missed: [],
			effect: null,
		};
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
