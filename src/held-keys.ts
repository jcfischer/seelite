import { type KeyEventFacts, type KeyRoute, keyDispatch } from "./key-dispatch";

/**
 * The keys a window believes are down (`down`, by the name `keyDispatch`
 * gave each press; `pressedAs` maps a physical code to that name), and the
 * only three ways that belief changes: `route`, which applies a release,
 * `press`, and `clearAll` on a blur, a hidden tab, a Cmd release or a
 * screen opening.
 *
 * A release is not a method a caller may skip. `route` asks `keyDispatch`
 * and applies a release before it hands the route back, so no screen, surface
 * or modal check written after it can return early past a keyup
 * (https://github.com/jcfischer/seelite/pull/349). The release takes out the
 * key it names and the key its physical code was pressed as: on macOS D let go
 * under Option reports `∂` (https://github.com/jcfischer/seelite/issues/390).
 */
export class HeldKeys {
	readonly #down = new Set<string>();
	readonly #pressedAs = new Map<string, string>();

	get down(): ReadonlySet<string> {
		return this.#down;
	}

	get pressedAs(): ReadonlyMap<string, string> {
		return this.#pressedAs;
	}

	route(facts: KeyEventFacts): KeyRoute {
		const route = keyDispatch(facts);
		if (route.kind === "release") {
			this.#down.delete(route.key);
			this.#down.delete(this.#pressedAs.get(facts.code) ?? route.key);
			this.#pressedAs.delete(facts.code);
		}
		return route;
	}

	press(key: string, code: string): void {
		this.#down.add(key);
		if (code) this.#pressedAs.set(code, key);
	}

	clearAll(): void {
		this.#down.clear();
		this.#pressedAs.clear();
	}
}

/** What `clearOnFocusLoss` listens on: the window, and the document. */
export interface FocusSource {
	addEventListener(type: string, listener: () => void): void;
}

/** The document's visibility, as `clearOnFocusLoss` reads it. */
export interface VisibilitySource extends FocusSource {
	readonly visibilityState: DocumentVisibilityState;
}

/**
 * A window that loses focus, or a tab that is hidden, never hears the keyups
 * that follow, so the keys it holds are let go of then
 * (https://github.com/jcfischer/seelite/pull/1332).
 */
export function clearOnFocusLoss(
	held: HeldKeys,
	win: FocusSource,
	doc: VisibilitySource,
): void {
	win.addEventListener("blur", () => held.clearAll());
	doc.addEventListener("visibilitychange", () => {
		if (doc.visibilityState === "hidden") held.clearAll();
	});
}

/** What `clearOnMetaRelease` listens on: the window's keyups. */
export interface KeyupSource {
	addEventListener(type: "keyup", listener: (e: Event) => void): void;
}

/**
 * macOS sends no keyup for a key let go while Cmd is down
 * (https://bugzilla.mozilla.org/show_bug.cgi?id=1299553), so when Cmd comes up
 * nothing says which keys are still down, and every one is let go of. A key
 * still down is held again on its next press or OS repeat.
 */
export function clearOnMetaRelease(held: HeldKeys, win: KeyupSource): void {
	win.addEventListener("keyup", (e) => {
		if ((e as KeyboardEvent).key === "Meta") held.clearAll();
	});
}
