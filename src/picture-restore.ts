import type { GpuSources } from "./gpu-sources";

export const PICTURE_TEXT = {
	restoring: "Restoring the picture…",
	partial:
		"Some surfaces could not be restored. Reload the page to bring them back.",
	gone: "The picture was lost. Reload the page to bring it back.",
} as const;

/** How long the browser may take to hand over a new context before the line
 *  tells the player to reload. */
export const PATIENCE_MS = 10_000;

/**
 * What the player gets while the game's picture is lost (node #1793): the
 * clock held, because nobody can fly a ship they cannot see, and one line that
 * says so until every image is back.
 */
export class PictureRestore {
	held = false;
	private losses = 0;
	private patience: ReturnType<typeof setTimeout> | undefined;

	constructor(
		private readonly sources: Pick<GpuSources, "restore">,
		private readonly show: (text: string | null) => void,
		private readonly onReady: () => void,
		private readonly patienceMs = PATIENCE_MS,
	) {}

	lost(): void {
		this.losses++;
		this.held = true;
		this.show(PICTURE_TEXT.restoring);
		clearTimeout(this.patience);
		this.patience = setTimeout(
			() => this.show(PICTURE_TEXT.gone),
			this.patienceMs,
		);
	}

	async restored(): Promise<void> {
		clearTimeout(this.patience);
		this.held = true;
		this.show(PICTURE_TEXT.restoring);
		const loss = this.losses;
		const whole = await this.sources.restore();
		if (loss !== this.losses) return;
		this.held = false;
		this.show(whole ? null : PICTURE_TEXT.partial);
		this.onReady();
	}
}

const STYLE_ID = "seelite-picture-line-style";
const STYLE = `
#seelite-picture-line {
  position: fixed; left: 50%; top: 40%; transform: translateX(-50%);
  z-index: 80; margin: 0; padding: 10px 16px; max-width: 80vw;
  font: 600 14px/1.4 Menlo, monospace; text-align: center; color: #d8f6ff;
  background: rgba(2, 8, 11, .92); border: 1px solid #5fe3ff; border-radius: 4px;
  pointer-events: none;
}
#seelite-picture-line[hidden] { display: none; }
`;

/** The line, on `body`: it has to show in every view and over every screen. */
export function mountPictureLine(): (text: string | null) => void {
	if (!document.getElementById(STYLE_ID)) {
		const style = document.createElement("style");
		style.id = STYLE_ID;
		style.textContent = STYLE;
		document.head.append(style);
	}
	const line = document.createElement("p");
	line.id = "seelite-picture-line";
	line.setAttribute("role", "status");
	line.hidden = true;
	document.body.append(line);
	return (text) => {
		line.textContent = text ?? "";
		line.hidden = text === null;
	};
}
