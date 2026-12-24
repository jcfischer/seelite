import type { CommsBlock } from "./comms-control";
import { escapeHtml } from "./escape-html";
import type { MarkerLabelBounds } from "./hud";
import { GLASS_WORDS } from "./pilot-lines";
import { range } from "./units";

/** The controls as the layout in force names them. */
export interface TalkControls {
	readonly talk: string;
	readonly next: string;
	readonly previous: string;
}

/** The block's parts, each drawn again only when its own text changes. */
export interface BlockParts {
	readonly head: string;
	readonly lines: string;
	readonly rows: string;
	readonly foot: string;
}

const span = (name: string, text: string) =>
	`<span class="${name}">${escapeHtml(text)}</span>`;

const distanceText = (at: number | string): string =>
	typeof at === "number" ? range(at) : at;

function head(block: CommsBlock): string {
	const facts = [
		...(block.state === "call" ? [GLASS_WORDS.calling] : []),
		...(block.distance === null ? [] : [distanceText(block.distance)]),
		...(block.waitS === null
			? []
			: [`${GLASS_WORDS.waits} ${Math.ceil(block.waitS)} s`]),
	];
	return (
		`<strong>${escapeHtml(block.title)}</strong>` +
		(facts.length > 0 ? span("cg-facts", facts.join(" · ")) : "")
	);
}

function foot(block: CommsBlock, keys: TalkControls): string {
	const controls = [
		`${keys.talk} ${block.talk}`,
		...(block.rows.length > 1
			? [
					`${keys.next} ${GLASS_WORDS.next}`,
					`${keys.previous} ${GLASS_WORDS.previous}`,
				]
			: []),
	];
	return (
		block.calling.map((line) => span("cg-calling", line)).join("") +
		(block.state === "hold" ? "" : span("cg-keys", controls.join(" · ")))
	);
}

/** The block as markup (T38). Every word goes through `escapeHtml`. */
export const blockParts = (
	block: CommsBlock,
	keys: TalkControls,
): BlockParts => ({
	head: head(block),
	lines: block.lines
		.map(
			({ by, label, text }) =>
				`<p data-comms-by="${by}">${label ? `<b>${escapeHtml(label)}</b> ` : ""}${escapeHtml(text)}</p>`,
		)
		.join(""),
	rows: block.rows
		.map(
			({ id, say, marked }) =>
				`<button type="button" tabindex="-1" data-comms-row="${escapeHtml(id)}"${marked ? " data-marked" : ""}>${escapeHtml(say)}</button>`,
		)
		.join(""),
	foot: foot(block, keys),
});

/** Under the save-fault badge, which ends at 38 px. */
export const BLOCK_TOP_PX = 48;
const BLOCK_MAX_WIDTH_PX = 380;
const LEFT_SHARE = 0.03;
const GAP_PX = 8;

const meets = (a: MarkerLabelBounds, b: MarkerLabelBounds): boolean =>
	a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/**
 * Where a block of this height goes: upper left, inside the left third of the
 * glass (T39), and below whatever text already stands there.
 */
export function blockPlace(
	glassWidth: number,
	height: number,
	taken: readonly MarkerLabelBounds[],
): MarkerLabelBounds {
	const left = Math.round(glassWidth * LEFT_SHARE);
	const right = Math.min(left + BLOCK_MAX_WIDTH_PX, Math.floor(glassWidth / 3));
	let place = {
		left,
		top: BLOCK_TOP_PX,
		right,
		bottom: BLOCK_TOP_PX + height,
	};
	for (const other of [...taken].sort((a, b) => a.top - b.top)) {
		if (!meets(place, other)) continue;
		const top = Math.ceil(other.bottom + GAP_PX);
		place = { ...place, top, bottom: top + height };
	}
	return place;
}

/** How far right a label has to move to clear the block. */
export const clearOfBlock = (
	block: MarkerLabelBounds | null,
	label: MarkerLabelBounds,
): number =>
	block && meets(block, label) ? block.right + GAP_PX - label.left : 0;
