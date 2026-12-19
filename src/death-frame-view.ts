import {
	type CarriedDeathFrame,
	deathFrameRemainingMs,
	takeDeathFrame,
} from "./death-frame";

class DeathFrameView {
	private frame: HTMLElement | null = null;
	private carried: CarriedDeathFrame | null = null;
	private onPress: (() => void) | null = null;
	private bootDock = false;
	private bootPending = false;
	private removal: number | null = null;
	private readonly keys = new Set<string>();
	private readonly buttons = new Set<number>();
	private listening = false;
	private swallowClick = false;
	private sequencePress: (() => void) | null = null;

	start(): void {
		if (this.listening) return;
		this.listening = true;
		window.addEventListener(
			"keydown",
			(event) => {
				const held = this.keys.has(event.code);
				this.keys.add(event.code);
				if (!this.blocking) return;
				if (event.metaKey || event.ctrlKey || event.code === "F5") {
					event.stopImmediatePropagation();
					return;
				}
				this.consume(event);
				if (!held && !event.repeat) this.press();
			},
			true,
		);
		window.addEventListener(
			"keyup",
			(event) => {
				this.keys.delete(event.code);
				if (this.blocking) this.consume(event);
			},
			true,
		);
		window.addEventListener(
			"pointerdown",
			(event) => {
				const held = this.buttons.has(event.button);
				this.buttons.add(event.button);
				if (!this.blocking) {
					this.swallowClick = false;
					return;
				}
				this.swallowClick = true;
				this.consume(event);
				if (!held) this.press();
			},
			true,
		);
		window.addEventListener(
			"pointerup",
			(event) => {
				this.buttons.clear();
				if (this.blocking || this.swallowClick) this.consume(event);
				window.setTimeout(() => {
					this.swallowClick = false;
				}, 0);
			},
			true,
		);
		for (const type of [
			"click",
			"mousedown",
			"mouseup",
			"wheel",
			"contextmenu",
		]) {
			window.addEventListener(
				type,
				(event) => {
					if (this.blocking || this.swallowClick) this.consume(event);
					if (type === "click") this.swallowClick = false;
				},
				{ capture: true, passive: false },
			);
		}
		window.addEventListener("pointercancel", () => this.forgetInput());
		window.addEventListener("blur", () => this.forgetInput());
		document.addEventListener("visibilitychange", () => {
			if (document.hidden) this.forgetInput();
		});
		window.addEventListener("error", () => {
			if (this.bootPending) this.clear();
		});
		window.addEventListener("unhandledrejection", () => {
			if (this.bootPending) this.clear();
		});
	}

	get visible(): boolean {
		return this.frame !== null;
	}

	private get blocking(): boolean {
		return this.visible || this.sequencePress !== null;
	}

	sequenceInput(press: (() => void) | null): void {
		this.sequencePress = press;
	}

	show(carried: CarriedDeathFrame, boot = false): void {
		if (carried.unseen)
			carried = { lines: carried.lines, startedAt: Date.now() };
		this.clear();
		this.bootPending = boot;
		this.carried = carried;
		const frame = document.createElement("div");
		frame.dataset.deathFrame = "";
		frame.dataset.startedAt = String(carried.startedAt);
		frame.setAttribute("role", "status");
		frame.style.cssText =
			"position:fixed;inset:0;z-index:10000;background:#000;color:#d7e7eb;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1em;padding:2rem;box-sizing:border-box;text-align:center;font:18px/1.6 Menlo, monospace;";
		for (const text of carried.lines) {
			const line = document.createElement("div");
			line.textContent = text;
			frame.append(line);
		}
		document.body.append(frame);
		this.frame = frame;
	}

	waitForPress(open: () => void): void {
		this.onPress = open;
	}

	padPress(pressed: boolean): boolean {
		if (!this.blocking) return false;
		if (pressed) this.press();
		return true;
	}

	finishBoot(docked: boolean, overlayOpen: boolean): void {
		if (!this.visible) return;
		if (!docked || overlayOpen) this.clear();
		else this.bootDock = true;
	}

	afterDockDraw(overlayOpen: boolean): void {
		if (!this.bootDock || !this.carried) return;
		if (overlayOpen) {
			this.clear();
			return;
		}
		if (this.removal !== null) return;
		this.bootPending = false;
		this.removal = window.setTimeout(
			() => {
				requestAnimationFrame(() => this.clear());
			},
			deathFrameRemainingMs(this.carried.startedAt, Date.now()),
		);
	}

	clear(): void {
		this.frame?.remove();
		this.frame = null;
		this.carried = null;
		this.onPress = null;
		this.bootDock = false;
		this.bootPending = false;
		if (this.removal !== null) window.clearTimeout(this.removal);
		this.removal = null;
	}

	private press(): void {
		if (this.sequencePress) {
			this.sequencePress();
			return;
		}
		const open = this.onPress;
		if (!open) return;
		this.clear();
		open();
	}

	private consume(event: Event): void {
		event.preventDefault();
		event.stopImmediatePropagation();
	}

	private forgetInput(): void {
		this.keys.clear();
		this.buttons.clear();
		this.swallowClick = false;
	}
}

/** Shared by the entry and the game's death and dock boundaries. */
export const deathFrameView = new DeathFrameView();

/** Storage access itself may throw, before any method can be called. */
export function deathFrameSessionStore(): Storage | null {
	try {
		return window.sessionStorage;
	} catch {
		return null;
	}
}

/** Runs before the dynamic game import, taking the text even if boot fails. */
export function showCarriedDeathFrame(): void {
	deathFrameView.start();
	const carried = takeDeathFrame(deathFrameSessionStore());
	if (carried) deathFrameView.show(carried, true);
}
