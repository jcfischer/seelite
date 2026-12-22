import { DEFAULT_BINDINGS, unboundChordKey } from "../../src/commands";
import {
	clearOnFocusLoss,
	clearOnMetaRelease,
	HeldKeys,
	type VisibilitySource,
} from "../../src/held-keys";
import type { KeyEventFacts } from "../../src/key-dispatch";
import { exploreBreadthFirst } from "./model-check";

interface PhysicalKey {
	readonly code: string;
	readonly key: string;
	readonly optionKey: string;
}

const KEYS: readonly PhysicalKey[] = [
	{ code: "KeyD", key: "d", optionKey: "∂" },
	{ code: "Backspace", key: "Backspace", optionKey: "Backspace" },
];

type Variant = "plain" | "option" | "meta";
const UP_VARIANTS: readonly Variant[] = ["plain", "option", "meta"];
const DOWN_VARIANTS: readonly Variant[] = ["plain", "option"];

/** A Cmd keyup, as the window hears it. */
export const metaKeyup = () =>
	Object.assign(new Event("keyup"), { key: "Meta" });

/** A document whose visibility a test turns, firing `visibilitychange`. */
export class ModelDocument extends EventTarget implements VisibilitySource {
	visibilityState: DocumentVisibilityState = "visible";
	turn(to: DocumentVisibilityState) {
		this.visibilityState = to;
		this.dispatchEvent(new Event("visibilitychange"));
	}
}

/** The invariants the model checks, and the harm when one breaks. */
export const HELD_KEYS_INVARIANTS = {
	"release-clears":
		"a keyup that reached the game left the key it released, or the key its code was pressed as, held",
	"focus-loss-clears":
		"after a blur, a hidden tab, a Cmd release or a screen opening, a key reads held without a fresh keydown",
	"fresh-press-held": "a keydown that reached the held set does not read held",
	"physical-cleared-only-by-keyup":
		"the physically-down set lost a key no keyup released, or kept one a keyup did",
} as const;

type Invariant = keyof typeof HELD_KEYS_INVARIANTS;

/** One broken invariant, with what the model saw. */
export interface HeldKeysFound {
	readonly invariant: Invariant;
	readonly detail: string;
}

/** How often the explored paths reached the cases the invariants guard. */
export interface HeldKeysObserved {
	readonly optionPress: number;
	readonly optionRelease: number;
	readonly metaRelease: number;
	readonly keyupLostUnderMeta: number;
	readonly clearWithKeyHeld: number;
	readonly keyupStoppedByScreen: number;
	readonly keyupLostUnfocused: number;
	readonly repeatAfterClear: number;
	readonly optionRepeatAfterClear: number;
	readonly physicalKeptThroughClear: number;
}

/** Whether `keysPhysicallyDown` is its own set; false reads the eject off `keys`, as before #710. */
export interface HeldKeysWiring {
	readonly separatePhysical: boolean;
}

const MAIN_WIRING: HeldKeysWiring = { separatePhysical: true };

interface Run {
	readonly keys: HeldKeys;
	readonly physical: HeldKeys;
	readonly down: Set<string>;
	focused: boolean;
	visible: boolean;
	screen: boolean;
	meta: boolean;
	readonly fresh: Map<string, string>;
	readonly cleared: Set<string>;
	readonly ghostPhysical: Map<string, string>;
	readonly seen: { -readonly [K in keyof HeldKeysObserved]: number };
}

/** A plain key event's facts, with `more` laid over them. */
export const keyFacts = (
	key: string,
	code: string,
	down: boolean,
	more: Partial<KeyEventFacts> = {},
): KeyEventFacts => ({
	key,
	code,
	down,
	repeat: false,
	altKey: false,
	ctrlKey: false,
	metaKey: false,
	editable: false,
	...more,
});

const facts = (
	k: PhysicalKey,
	down: boolean,
	variant: Variant,
	repeat = false,
): KeyEventFacts =>
	keyFacts(variant === "option" ? k.optionKey : k.key, k.code, down, {
		repeat,
		altKey: variant === "option",
		metaKey: variant === "meta",
	});

function clearFlight(run: Run, game: () => void) {
	if (run.keys.down.size > 0) run.seen.clearWithKeyHeld += 1;
	game();
	for (const key of run.fresh.values()) run.cleared.add(key);
	run.fresh.clear();
	if (run.physical !== run.keys && run.physical.down.size > 0)
		run.seen.physicalKeptThroughClear += 1;
}

function keydown(run: Run, k: PhysicalKey, variant: Variant, repeat: boolean) {
	if (!run.focused || !run.visible || run.screen) return;
	const route = run.keys.route(facts(k, true, variant, repeat));
	if (route.kind !== "key" && route.kind !== "chord") return;
	const key =
		route.kind === "key"
			? route.key
			: unboundChordKey(DEFAULT_BINDINGS, { ...route, view: "cockpit" });
	if (key === null) return;
	if (route.kind === "chord") run.seen.optionPress += 1;
	if (repeat && run.cleared.has(key)) {
		run.seen.repeatAfterClear += 1;
		if (route.kind === "chord") run.seen.optionRepeatAfterClear += 1;
	}
	run.keys.press(key, k.code);
	if (run.physical !== run.keys) run.physical.press(key, k.code);
	run.fresh.set(k.code, key);
	run.cleared.delete(key);
	run.ghostPhysical.set(k.code, key);
}

function keyup(run: Run, k: PhysicalKey, variant: Variant) {
	if (!run.focused || !run.visible) {
		run.seen.keyupLostUnfocused += 1;
		return;
	}
	if (variant === "option" && k.optionKey !== k.key)
		run.seen.optionRelease += 1;
	if (variant === "meta") run.seen.metaRelease += 1;
	const event = facts(k, false, variant);
	if (run.physical !== run.keys) run.physical.route(event);
	run.ghostPhysical.delete(k.code);
	if (run.screen) {
		run.seen.keyupStoppedByScreen += 1;
		return;
	}
	run.keys.route(event);
	run.fresh.delete(k.code);
}

function apply(run: Run, event: string, win: EventTarget, doc: ModelDocument) {
	const [verb, code, variant] = event.split(" ") as [string, string, Variant];
	const k = KEYS.find((key) => key.code === code);
	if (verb === "down" && k) {
		run.down.add(k.code);
		keydown(run, k, run.meta ? "meta" : variant, false);
	} else if (verb === "repeat" && k)
		keydown(run, k, run.meta ? "meta" : variant, true);
	else if (verb === "lose-up" && k) {
		run.down.delete(k.code);
		run.seen.keyupLostUnderMeta += 1;
	} else if (verb === "meta-down") run.meta = true;
	else if (verb === "meta-up") {
		run.meta = false;
		if (run.focused && run.visible && !run.screen)
			clearFlight(run, () => win.dispatchEvent(metaKeyup()));
	} else if (verb === "up" && k) {
		run.down.delete(k.code);
		keyup(run, k, variant);
	} else if (verb === "blur") {
		run.focused = false;
		clearFlight(run, () => win.dispatchEvent(new Event("blur")));
	} else if (verb === "focus") {
		run.focused = true;
		win.dispatchEvent(new Event("focus"));
	} else if (verb === "hide") {
		run.visible = false;
		clearFlight(run, () => doc.turn("hidden"));
	} else if (verb === "show") {
		run.visible = true;
		doc.turn("visible");
	} else if (verb === "screen-open") {
		run.screen = true;
		clearFlight(run, () => run.keys.clearAll());
	} else if (verb === "screen-close") run.screen = false;
	else throw new Error(`unknown event ${event}`);
}

function replay(path: readonly string[], wiring: HeldKeysWiring): Run {
	const keys = new HeldKeys();
	const win = new EventTarget();
	const doc = new ModelDocument();
	clearOnFocusLoss(keys, win, doc);
	clearOnMetaRelease(keys, win);
	const run: Run = {
		keys,
		physical: wiring.separatePhysical ? new HeldKeys() : keys,
		down: new Set(),
		focused: true,
		visible: true,
		screen: false,
		meta: false,
		fresh: new Map(),
		cleared: new Set(),
		ghostPhysical: new Map(),
		seen: {
			optionPress: 0,
			optionRelease: 0,
			metaRelease: 0,
			keyupLostUnderMeta: 0,
			clearWithKeyHeld: 0,
			keyupStoppedByScreen: 0,
			keyupLostUnfocused: 0,
			repeatAfterClear: 0,
			optionRepeatAfterClear: 0,
			physicalKeptThroughClear: 0,
		},
	};
	for (const event of path) apply(run, event, win, doc);
	return run;
}

function enabled(run: Run): string[] {
	const events: string[] = [];
	for (const k of KEYS)
		if (run.down.has(k.code)) {
			for (const v of DOWN_VARIANTS) events.push(`repeat ${k.code} ${v}`);
			if (run.meta) events.push(`lose-up ${k.code}`);
			for (const v of UP_VARIANTS) events.push(`up ${k.code} ${v}`);
		} else for (const v of DOWN_VARIANTS) events.push(`down ${k.code} ${v}`);
	events.push(run.meta ? "meta-up" : "meta-down");
	events.push(run.focused ? "blur" : "focus");
	events.push(run.visible ? "hide" : "show");
	events.push(run.screen ? "screen-close" : "screen-open");
	return events;
}

const sorted = (values: Iterable<string>) => [...values].sort().join(",");
const entries = (map: ReadonlyMap<string, string>) =>
	sorted([...map].map(([code, key]) => `${code}=${key}`));

function fingerprint(run: Run): string {
	return [
		sorted(run.down),
		run.focused,
		run.visible,
		run.screen,
		run.meta,
		sorted(run.keys.down),
		entries(run.keys.pressedAs),
		sorted(run.physical.down),
		entries(run.physical.pressedAs),
		entries(run.fresh),
		sorted(run.cleared),
		entries(run.ghostPhysical),
	].join("|");
}

function found(run: Run): HeldKeysFound[] {
	const out: HeldKeysFound[] = [];
	const fresh = new Set(run.fresh.values());
	for (const key of run.keys.down)
		if (!fresh.has(key))
			out.push({
				invariant: run.cleared.has(key)
					? "focus-loss-clears"
					: "release-clears",
				detail: `${JSON.stringify(key)} reads held`,
			});
	for (const key of fresh)
		if (!run.keys.down.has(key))
			out.push({
				invariant: "fresh-press-held",
				detail: `${JSON.stringify(key)} was pressed and is not held`,
			});
	const physical = sorted(run.physical.down);
	const expected = sorted(run.ghostPhysical.values());
	if (physical !== expected)
		out.push({
			invariant: "physical-cleared-only-by-keyup",
			detail: `physically down [${physical}], keyups say [${expected}]`,
		});
	return out;
}

/** Every interleaving of keys, focus, visibility and screens, explored. */
export function checkHeldKeysModel(wiring: HeldKeysWiring = MAIN_WIRING) {
	return exploreBreadthFirst<Run, HeldKeysFound, HeldKeysObserved>({
		replay: (path) => replay(path, wiring),
		enabled,
		fingerprint,
		found,
		observed: (run) => ({ ...run.seen }),
	});
}

/** One violation as the invariant, its sentence, and the numbered trace. */
export function describeHeldKeysViolation(
	v: HeldKeysFound & { readonly trace: readonly string[] },
): string {
	return [
		`${v.invariant}: ${HELD_KEYS_INVARIANTS[v.invariant]} (${v.detail})`,
		...v.trace.map((step, i) => `  ${i + 1}. ${step}`),
	].join("\n");
}
