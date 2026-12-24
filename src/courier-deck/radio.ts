import type { RadioScreen } from "../comms-control";
import { escapeHtml } from "../escape-html";
import { RADIO_WORDS } from "../pilot-lines";
import { range } from "../units";

/** The controls as the device in use names them. */
export interface TalkControls {
	readonly talk: string;
	readonly next: string;
	readonly previous: string;
}

/** What the forward right screen shows while somebody is on the radio. `berth` is the one that station has cleared. */
export interface RadioReading {
	readonly screen: RadioScreen;
	readonly keys: TalkControls;
	readonly berth: string | null;
}

/** Drawn in the deck's typeface to find out how wide this machine really sets it. */
export const TYPE_SAMPLE = "SPHINX OF BLACK QUARTZ, JUDGE MY VOW 0123456789";
const ARIAL_NARROW_EMS = 22.59;

/**
 * How far to narrow the text so that it takes the room Arial Narrow takes, on a
 * machine that has only a wider face. The height does not change.
 */
export const narrowing = (sampleEms: number): number =>
	Math.min(1, ARIAL_NARROW_EMS / sampleEms);

/** How many replies stand on the forward right screen at once. */
export const ROWS_SHOWN = 3;

/** The first reply shown, so that the marked one keeps a neighbour on each side while it can. */
export const firstReply = (count: number, marked: number): number =>
	Math.max(0, Math.min(marked - 1, count - ROWS_SHOWN));

const cell = (name: string, text: string) =>
	`<span class="${name}">${escapeHtml(text)}</span>`;

const distanceText = (at: RadioScreen["distance"]): string =>
	typeof at === "number" ? range(at) : (at ?? "");

function replyRows({ rows }: RadioScreen): string {
	const first = firstReply(
		rows.length,
		rows.findIndex((row) => row.marked),
	);
	const last = Math.min(rows.length, first + ROWS_SHOWN);
	return rows
		.slice(first, last)
		.map(({ id, say, marked }, i) => {
			const above = i === 0 && first > 0;
			const below = first + i === last - 1 && last < rows.length;
			const more = above ? "▲" : "▼";
			return `<button type="button" tabindex="-1" data-comms-row="${escapeHtml(id)}"${marked ? " data-marked" : ""}>${cell("say", say)}${above || below ? cell("more", more) : ""}</button>`;
		})
		.join("");
}

function hints({ rows, talk }: RadioScreen, keys: TalkControls): string {
	if (rows.length < 2) return cell("keys", `${keys.talk} ${talk}`);
	const at = rows.findIndex((row) => row.marked) + 1;
	return (
		cell("keys", `${keys.talk} ${talk} · ${keys.previous} ▲ · ${keys.next} ▼`) +
		(rows.length > ROWS_SHOWN ? cell("at", `${at}/${rows.length}`) : "")
	);
}

/** The screen as markup: the target readout's own header and name row, then the last line and the replies. */
export function radioMarkup(
	{ screen, keys, berth }: RadioReading,
	screenKey: string,
): string {
	if (screen.state === "hold")
		return `<div class="held">${escapeHtml(noticeLine(screen))}</div>`;
	const { line } = screen;
	const said =
		screen.state === "call"
			? `${RADIO_WORDS.calling} · ${RADIO_WORDS.waits} ${Math.ceil(screen.waitS ?? 0)} s`
			: [line?.by === "ship" ? RADIO_WORDS.ship : null, line?.text]
					.filter(Boolean)
					.join(" · ");
	return (
		`<div class="label"><b>${escapeHtml(screenKey)}</b><strong>Comms</strong>${cell("does", screen.calling[0] ?? screen.does ?? "")}</div>` +
		`<div class="who">${cell("name", screen.name)}${cell(typeof screen.distance === "string" ? "unseen" : "far", distanceText(screen.distance))}</div>` +
		`<p>${escapeHtml(said)}</p>` +
		(berth
			? `<div class="berth">${escapeHtml(`${RADIO_WORDS.berth} ${berth}`)}</div>`
			: "") +
		`<div class="replies">${replyRows(screen)}</div>` +
		`<div class="hints">${hints(screen, keys)}</div>`
	);
}

/**
 * The one line for a pilot who cannot see the screen: in chase view, and in the
 * alert strip while they look at a side console or the radar. The replies are on
 * the screen only. A refusal, and any other last words, are the line itself.
 */
export function noticeLine({ state, line, name }: RadioScreen): string {
	if (state === "call") return `${name} ${RADIO_WORDS.calling}`;
	if (!line || state === "talk" || state === "station")
		return `${name} ${RADIO_WORDS.onRadio}`;
	return state === "ended" && line.by === "speaker"
		? `${name}: ${line.text}`
		: line.text;
}
