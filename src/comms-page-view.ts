import type { CommsPageReading, PersonReading, PersonRow } from "./comms-page";
import { COMMS_VIEWS } from "./comms-page";
import type { Line } from "./conversation";
import { escapeHtml } from "./escape-html";
import { PAGE_WORDS, RADIO_WORDS } from "./pilot-lines";
import { clockLabel } from "./raider-log";
import { range } from "./units";

/** What the top of the page keeps in both views (T43). */
export interface CommsRail {
	readonly clearance: string;
	readonly hails: string;
	readonly standing: string;
}

export const COMMS_STYLE = `
#live-cockpit[data-live-head-look="left"][data-live-left-view="Communications"] .lc-panel[data-live-panel="left"] { display: flex; flex-direction: column; }
#live-cockpit .lc-comms { --c-ink: #ffdcb0; --c-dim: #d9a066; --c-line: rgba(229, 170, 82, .42); --c-name: #fff0c9; --c-pilot: #ffc55c; --c-on: rgba(223, 122, 20, .34); --c-note: #9ed89b; display: flex; flex-direction: column; gap: 10px; flex: 1 1 auto; min-height: 0; max-height: 100%; padding: 5px; overflow: hidden; color: var(--c-ink); }
#live-cockpit .lc-comms [hidden] { display: none; }
#live-cockpit .lc-comms button { border: 1px solid transparent; border-radius: 3px; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
#live-cockpit .lc-comms button:hover { border-color: var(--c-line); }
.lc-comms-top { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 4px 2em; padding-bottom: 8px; border-bottom: 1px solid var(--c-line); }
.lc-comms-top span b { margin-right: .6em; color: var(--c-dim); font-weight: 400; }
.lc-comms-top span em { color: var(--c-name); font-style: normal; }
.lc-comms-views { display: flex; gap: 6px; margin-left: auto; }
#live-cockpit .lc-comms .lc-comms-views button { padding: .25em .9em; border-color: var(--c-line); }
#live-cockpit .lc-comms .lc-comms-views button[aria-pressed="true"] { border-color: var(--c-pilot); background: var(--c-pilot); color: #1b1200; }
.lc-comms-people { flex: 1 1 0; min-height: 0; display: grid; grid-template-columns: minmax(0, 36%) minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); gap: 0 1.1em; }
.lc-comms-list { min-height: 0; overflow-y: auto; padding-right: 4px; }
.lc-comms-list h3 { margin: .7em 0 .15em; color: var(--c-dim); font: inherit; }
.lc-comms-list h3:first-child { margin-top: 0; }
#live-cockpit .lc-comms .lc-comms-person { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 0 .6em; width: 100%; padding: .25em .45em; border-left-width: 3px; line-height: 1.25; }
#live-cockpit .lc-comms .lc-comms-person[aria-current="true"] { border-left-color: var(--c-pilot); background: var(--c-on); }
.lc-comms-person strong { overflow-wrap: anywhere; color: var(--c-name); font-weight: 600; }
.lc-comms-person small { grid-column: 1 / -1; color: var(--c-dim); font-size: .86em; }
.lc-comms-person i { color: var(--c-pilot); font-size: .86em; font-style: normal; align-self: center; }
.lc-comms-talk { min-width: 0; min-height: 0; display: flex; flex-direction: column; border-left: 1px solid var(--c-line); padding-left: 1.1em; }
.lc-comms-who { flex: none; display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 .9em; }
.lc-comms-who strong { color: var(--c-name); font-size: 1.25em; }
.lc-comms-who span { color: var(--c-dim); }
.lc-comms-lines { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column-reverse; overflow-y: auto; margin: .4em 0; padding-right: .4em; line-height: 1.4; }
.lc-comms-lines > div { margin-bottom: auto; }
.lc-comms-lines p { margin: 0 0 .45em; }
.lc-comms-lines time { display: block; margin: .5em 0 .25em; color: var(--c-dim); font-size: .86em; }
.lc-comms-lines time:first-child { margin-top: 0; }
.lc-comms-lines [data-by="pilot"] { color: var(--c-pilot); }
.lc-comms-lines [data-by="pilot"] b { font-weight: 400; opacity: .8; }
.lc-comms-lines [data-by="ship"] { color: var(--c-note); }
.lc-comms-replies { flex: none; border-top: 1px solid var(--c-line); padding-top: .35em; min-height: 4.6em; }
#live-cockpit .lc-comms .lc-comms-replies button { display: block; width: 100%; padding: .22em .5em; }
#live-cockpit .lc-comms .lc-comms-replies button::before { content: "›"; margin-right: .6em; color: var(--c-pilot); }
.lc-comms-replies p, .lc-comms-empty { margin: .2em .5em; color: var(--c-dim); }
.lc-comms-events { flex: 1 1 0; min-height: 0; overflow-y: auto; margin: 0; padding: 0; list-style: none; }
.lc-comms-events li { display: grid; grid-template-columns: 5em minmax(0, 1fr); padding: .32em .3em; border-bottom: 1px solid var(--c-line); line-height: 1.4; }
.lc-comms-events time { color: var(--c-dim); }
body[data-mfd] #live-cockpit .lc-comms { --c-ink: #bfeedd; --c-dim: #8fbfae; --c-line: #2f6154; --c-name: #effff9; --c-pilot: #ffcb77; --c-on: #15443a; --c-note: #92e7cd; height: 100%; }
`;

const button = (data: string, id: string, body: string, more = "") =>
	`<button type="button" data-live-comms-${data}="${escapeHtml(id)}"${more}>${body}</button>`;

/** The page's fixed parts. `CommsPageView` fills them. The lines are laid out from the foot, so zero is the newest. */
export const commsBody = (): string =>
	`<div class="lc-panel-body lc-comms" data-live-comms><div class="lc-comms-top"><span><b>CLEARANCE</b><em data-live-clearance></em></span><span><b>HAILS</b><em data-live-hails></em></span><span><b>STANDING</b><em data-live-legal-status></em></span><nav class="lc-comms-views" data-comms-part="views"></nav></div><div class="lc-comms-people" data-comms-part="people"><div class="lc-comms-list" data-comms-part="list"></div><section class="lc-comms-talk" data-comms-part="talk"><div class="lc-comms-who" data-comms-part="who"></div><div class="lc-comms-lines" data-comms-part="lines" data-live-comms-scroll="lines"></div><div class="lc-comms-replies" data-comms-part="replies"></div></section></div><ul class="lc-comms-events" data-comms-part="events" data-live-comms-scroll="events" data-live-raider-log hidden></ul></div>`;

const distanceText = ({ distance }: PersonRow): string =>
	typeof distance === "number" ? range(distance) : (distance ?? "");

/** The second line of a row: the trade, then how far away they are. */
export const personDetail = (row: PersonRow): string =>
	[row.party.does, distanceText(row)].filter(Boolean).join(" · ");

/** The mark on a row: how long a caller waits, that their call was missed, or that they are the target. */
export function personMark(row: PersonRow, target: string | null): string {
	if (row.waitS !== null)
		return `${RADIO_WORDS.waits} ${Math.ceil(row.waitS)} s`;
	if (row.missed) return PAGE_WORDS.missedCall;
	return row.party.id === target ? PAGE_WORDS.target : "";
}

const people = ({ groups, person, target }: CommsPageReading): string =>
	groups
		.map(
			({ title, rows }) =>
				`<h3>${title}</h3>${rows
					.map((row) =>
						button(
							"person",
							row.party.id,
							`<strong>${escapeHtml(row.party.name)}</strong><i></i><small></small>`,
							` class="lc-comms-person" aria-current="${row.party.id === person?.party.id}"${row.party.id === target ? " data-comms-target" : ""}`,
						),
					)
					.join("")}`,
		)
		.join("") || `<p class="lc-comms-empty">${PAGE_WORDS.nobody}</p>`;

/** One line of a conversation, with the pilot's own words labelled. */
export const spokenLine = ({ by, text }: Line): string =>
	`<p data-by="${by}">${by === "pilot" ? `<b>${PAGE_WORDS.you}:</b> ` : ""}${escapeHtml(text)}</p>`;

/** The order a keyboard or pad walks the page: the conversation comes straight after the person it is with. */
export function commsWalk<T>(
	items: readonly T[],
	isChosen: (item: T) => boolean,
	inTalk: (item: T) => boolean,
): T[] {
	const at = items.findIndex(isChosen);
	if (at === -1) return [...items];
	const rest = items.slice(at + 1);
	return [
		...items.slice(0, at + 1),
		...rest.filter(inTalk),
		...rest.filter((item) => !inTalk(item)),
	];
}

/** Scrolls a long region by one step of the cursor. False at its end, where the cursor moves on. A single pixel is rounding. */
export function scrollStep(region: HTMLElement, delta: number): boolean {
	const from = region.scrollTop;
	region.scrollTop = from + Math.sign(delta) * region.clientHeight * 0.6;
	return Math.abs(region.scrollTop - from) > 1;
}

const conversation = (person: PersonReading | null): string =>
	`<div>${(person?.parts ?? [])
		.map(
			({ atS, lines }) =>
				`<time>${clockLabel(atS)}</time>${lines.map(spokenLine).join("")}`,
		)
		.join("")}</div>`;

const answers = (person: PersonReading | null): string =>
	(person?.replies ?? [])
		.map(({ id, say }) => button("reply", id, escapeHtml(say)))
		.join("") + (person?.note ? `<p>${escapeHtml(person.note)}</p>` : "");

const happened = ({ events }: CommsPageReading): string =>
	events
		.map(
			({ at, text }) =>
				`<li><time>${clockLabel(at)}</time><span>  ${escapeHtml(text)}</span></li>`,
		)
		.join("") || `<li class="lc-comms-empty">${PAGE_WORDS.noEvents}</li>`;

const CONTROLS = {
	view: "liveCommsView",
	person: "liveCommsPerson",
	reply: "liveCommsReply",
	scroll: "liveCommsScroll",
} as const;
type ControlKind = keyof typeof CONTROLS;

/** Everything on the page that a pointer, a key or the pad can land on. */
export const COMMS_CONTROLS = Object.keys(CONTROLS)
	.map((kind) => `[data-live-comms-${kind}]`)
	.join(",");

/** Which of the page's controls an element is, if it is one. */
export function commsControl(
	el: HTMLElement,
): { readonly kind: ControlKind; readonly id: string } | null {
	for (const kind of Object.keys(CONTROLS) as ControlKind[]) {
		const id = el.dataset[CONTROLS[kind]];
		if (id !== undefined) return { kind, id };
	}
	return null;
}

const controlId = (el: HTMLElement): string | null =>
	commsControl(el)?.id ?? null;

const write = (el: Element | null, text: string) => {
	if (el && el.textContent !== text) el.textContent = text;
};

/** Draws the page into `commsBody` and touches only what changed, so a list keeps its place while distances run. */
export class CommsPageView {
	private readonly drawn = new Map<string, string>();

	constructor(private readonly root: ParentNode) {}

	draw(reading: CommsPageReading, rail: CommsRail): void {
		write(this.root.querySelector("[data-live-clearance]"), rail.clearance);
		write(this.root.querySelector("[data-live-hails]"), rail.hails);
		write(this.root.querySelector("[data-live-legal-status]"), rail.standing);
		this.put(
			"views",
			COMMS_VIEWS.map((view) =>
				button("view", view, view, ` aria-pressed="${view === reading.view}"`),
			).join(""),
		);
		const events = reading.view === PAGE_WORDS.events;
		const log = this.part("events");
		const opened = events && log.hidden;
		log.hidden = !events;
		this.part("people").hidden = events;
		if (!events) {
			this.drawPeople(reading);
			return;
		}
		this.put("events", happened(reading));
		if (opened) log.scrollTop = 0;
	}

	private drawPeople(reading: CommsPageReading): void {
		const { groups, person, target } = reading;
		this.part("talk").hidden = person === null;
		this.put("list", people(reading));
		const buttons = this.part("list").querySelectorAll("button");
		for (const [i, row] of groups.flatMap((g) => g.rows).entries()) {
			write(buttons[i].querySelector("small"), personDetail(row));
			write(buttons[i].querySelector("i"), personMark(row, target));
		}
		this.put(
			"who",
			person
				? `<strong>${escapeHtml(person.party.name)}</strong><span></span>`
				: "",
		);
		if (person)
			write(this.part("who").querySelector("span"), personDetail(person));
		if (this.put("lines", conversation(person)))
			this.part("lines").scrollTop = 0;
		this.put("replies", answers(person));
	}

	private part(name: string): HTMLElement {
		return this.root.querySelector(
			`[data-comms-part="${name}"]`,
		) as HTMLElement;
	}

	private put(name: string, markup: string): boolean {
		if (this.drawn.get(name) === markup) return false;
		this.drawn.set(name, markup);
		const part = this.part(name);
		const held = document.activeElement;
		const id = part.contains(held) ? controlId(held as HTMLElement) : null;
		part.innerHTML = markup;
		if (id !== null) {
			const buttons = [...part.querySelectorAll("button")];
			(buttons.find((b) => controlId(b) === id) ?? buttons[0])?.focus({
				preventScroll: true,
			});
		}
		return true;
	}
}
