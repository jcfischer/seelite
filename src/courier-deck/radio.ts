import type { CommsBlock } from "../comms-control";
import type { TalkControls } from "../comms-block";
import { escapeHtml } from "../escape-html";
import { GLASS_WORDS } from "../pilot-lines";
import { range } from "../units";

/** What the forward right screen shows while somebody is on the radio. */
export interface RadioReading {
	readonly block: CommsBlock;
	readonly keys: TalkControls;
}

/** How many replies stand on the forward right screen at once. */
export const REPLIES_SHOWN = 3;

/** The first reply shown, so that the marked one keeps a neighbour on each side while it can. */
export const firstReply = (count: number, marked: number): number =>
	Math.max(0, Math.min(marked - 1, count - REPLIES_SHOWN));

const cell = (name: string, text: string) =>
	`<span class="${name}">${escapeHtml(text)}</span>`;

const distanceText = (at: CommsBlock["distance"]): string =>
	typeof at === "number" ? range(at) : (at ?? "");

function replyRows({ rows }: CommsBlock): string {
	const first = firstReply(
		rows.length,
		rows.findIndex((row) => row.marked),
	);
	const last = Math.min(rows.length, first + REPLIES_SHOWN);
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

function hints({ rows, talk }: CommsBlock, keys: TalkControls): string {
	if (rows.length < 2) return cell("keys", `${keys.talk} ${talk}`);
	const at = rows.findIndex((row) => row.marked) + 1;
	return (
		cell("keys", `${keys.talk} ${talk} · ${keys.previous} ▲ · ${keys.next} ▼`) +
		(rows.length > REPLIES_SHOWN ? cell("at", `${at}/${rows.length}`) : "")
	);
}

/** The screen as markup: the target readout's own header and name row, then the last line and the replies. */
export function radioMarkup(
	{ block, keys }: RadioReading,
	screenKey: string,
): string {
	if (block.state === "hold")
		return `<div class="held">${escapeHtml(block.title)}</div>`;
	const line = block.lines.at(-1);
	const said =
		block.state === "call"
			? `${GLASS_WORDS.calling} · ${GLASS_WORDS.waits} ${Math.ceil(block.waitS ?? 0)} s`
			: [line?.by === "ship" ? line.label : null, line?.text]
					.filter(Boolean)
					.join(" · ");
	return (
		`<div class="label"><b>${escapeHtml(screenKey)}</b><strong>Comms</strong>${cell("does", block.does ?? "")}</div>` +
		`<div class="who">${cell("name", block.name)}${cell("far", distanceText(block.distance))}</div>` +
		`<p>${escapeHtml(said)}</p>` +
		`<div class="replies">${replyRows(block)}</div>` +
		`<div class="hints">${hints(block, keys)}</div>`
	);
}

/** The one line chase view gives a call or a conversation. The replies are in the cockpit. */
export function chaseLine({ state, title, name }: CommsBlock): string | null {
	if (state === "call") return `${name} ${GLASS_WORDS.calling}`;
	if (state === "hold") return title;
	return state === "talk" ? `${name} ${GLASS_WORDS.onRadio}` : null;
}
