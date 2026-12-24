import {
	type BlockParts,
	blockParts,
	blockPlace,
	type TalkControls,
} from "./comms-block";
import type { CommsBlock } from "./comms-control";
import type { MarkerLabelBounds } from "./hud";

export interface CommsGlass {
	readonly update: (
		block: CommsBlock | null,
		keys: () => TalkControls,
		glassWidth: number,
		taken: () => readonly MarkerLabelBounds[],
	) => MarkerLabelBounds | null;
}

const STYLE = `
#seelite-comms { position: fixed; pointer-events: none; padding: 9px 12px 8px; color: #c8e7f7; background: rgba(4, 12, 20, .84); border-left: 2px solid #74eaff; font: 12px/1.45 Menlo, monospace; box-sizing: border-box; }
#seelite-comms[hidden] { display: none; }
#seelite-comms[data-state="call"] { border-left-color: #ffd678; }
#seelite-comms strong { display: block; color: #74eaff; font-weight: 600; }
#seelite-comms span { display: block; color: #8fb4c8; font-size: 11px; }
#seelite-comms p { margin: 6px 0 0; color: #e8f6ff; }
#seelite-comms p b { color: #74eaff; font-size: 10px; letter-spacing: .08em; }
#seelite-comms p[data-comms-by="pilot"], #seelite-comms p[data-comms-by="pilot"] b { color: #7fe0a0; }
#seelite-comms p[data-comms-by="ship"], #seelite-comms p[data-comms-by="ship"] b { color: #ffb1a8; }
#seelite-comms div:nth-of-type(2):not(:empty) { margin-top: 7px; }
#seelite-comms button { display: block; width: 100%; margin: 0; padding: 3px 8px; border: 0; border-left: 2px solid transparent; color: #c8e7f7; background: none; font: inherit; text-align: left; cursor: pointer; pointer-events: auto; }
#seelite-comms button::before { content: "\\00a0\\00a0"; }
#seelite-comms button[data-marked] { color: #ffd678; border-left-color: #ffd678; background: rgba(255, 214, 120, .12); }
#seelite-comms button[data-marked]::before { content: "\\203a\\00a0"; }
#seelite-comms .cg-calling { margin-top: 6px; color: #ffd678; }
#seelite-comms .cg-keys { margin-top: 6px; font-size: 10px; }
`;

const PARTS = ["head", "lines", "rows", "foot"] as const;

/** Mounts the block under the marker overlay, so a reticle or a cue is drawn over it and never hidden. */
export function mountCommsGlass(
	overlay: HTMLElement,
	choose: (rowId: string) => void,
): CommsGlass {
	const style = document.createElement("style");
	style.textContent = STYLE;
	document.head.append(style);
	const root = document.createElement("section");
	root.id = "seelite-comms";
	root.hidden = true;
	const boxes = PARTS.map(() => document.createElement("div"));
	root.append(...boxes);
	root.addEventListener("click", (e) => {
		const row =
			e.target instanceof Element
				? e.target.closest<HTMLButtonElement>("[data-comms-row]")
				: null;
		if (!row) return;
		e.stopPropagation();
		row.blur();
		choose(row.dataset.commsRow ?? "");
	});
	overlay.before(root);
	let drawn: Partial<BlockParts> = {};
	let height = 0;
	let width = "";
	return {
		update(block, keys, glassWidth, taken) {
			if (root.hidden !== (block === null)) root.hidden = block === null;
			if (!block) return null;
			const parts = blockParts(block, keys());
			const wide = blockPlace(glassWidth, 0, []);
			const nextWidth = `${wide.right - wide.left}px`;
			const stale = PARTS.filter((part) => parts[part] !== drawn[part]);
			for (const part of stale)
				(boxes[PARTS.indexOf(part)] as HTMLElement).innerHTML = parts[part];
			drawn = parts;
			root.dataset.state = block.state;
			if (stale.length > 0 || nextWidth !== width) {
				width = nextWidth;
				root.style.width = width;
				height = root.offsetHeight;
			}
			const place = blockPlace(glassWidth, height, taken());
			root.style.left = `${place.left}px`;
			root.style.top = `${place.top}px`;
			return place;
		},
	};
}
