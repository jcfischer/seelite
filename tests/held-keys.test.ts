import { describe, expect, test } from "bun:test";
import { DEFAULT_BINDINGS, isHeld } from "../src/commands";
import {
	clearOnFocusLoss,
	clearOnMetaRelease,
	HeldKeys,
} from "../src/held-keys";
import type { KeyEventFacts } from "../src/key-dispatch";
import {
	keyFacts as facts,
	ModelDocument,
	metaKeyup,
} from "./helpers/held-keys-model";

const fly = (held: HeldKeys) => ({
	press(key: string, code: string) {
		const r = held.route(facts(key, code, true));
		if (r.kind === "key") held.press(r.key, code);
	},
	release(key: string, code: string, more: Partial<KeyEventFacts> = {}) {
		return held.route(facts(key, code, false, more));
	},
});

describe("a yaw key let go is no longer held (#390)", () => {
	test("D released under Option on macOS stops the starboard yaw", () => {
		const held = new HeldKeys();
		const keys = fly(held);
		keys.press("d", "KeyD");
		expect(
			isHeld(DEFAULT_BINDINGS, "fly.yawStarboard", held.down, "cockpit"),
		).toBe(true);
		keys.release("∂", "KeyD", { altKey: true });
		expect(
			isHeld(DEFAULT_BINDINGS, "fly.yawStarboard", held.down, "cockpit"),
		).toBe(false);
		expect(held.down.size).toBe(0);
	});

	test("A then reverses the turn instead of cancelling a stuck D", () => {
		const held = new HeldKeys();
		const keys = fly(held);
		keys.press("d", "KeyD");
		keys.release("∂", "KeyD", { altKey: true });
		keys.press("a", "KeyA");
		expect(isHeld(DEFAULT_BINDINGS, "fly.yawPort", held.down, "cockpit")).toBe(
			true,
		);
		expect(
			isHeld(DEFAULT_BINDINGS, "fly.yawStarboard", held.down, "cockpit"),
		).toBe(false);
	});

	test("an ordinary release still clears the key it names", () => {
		const held = new HeldKeys();
		const keys = fly(held);
		keys.press("a", "KeyA");
		keys.press("d", "KeyD");
		keys.release("a", "KeyA");
		expect([...held.down]).toEqual(["d"]);
	});

	test("a release clears the key it names even when its code pressed another", () => {
		const held = new HeldKeys();
		const keys = fly(held);
		keys.press("d", "KeyD");
		keys.press("a", "KeyA");
		keys.release("d", "KeyA");
		expect(held.down.has("d")).toBe(false);
	});

	test("keys pressed without a code do not release each other", () => {
		const held = new HeldKeys();
		const keys = fly(held);
		keys.press("a", "");
		keys.press("d", "");
		keys.release("a", "");
		expect([...held.down]).toEqual(["d"]);
	});

	test("a released key leaves no code behind", () => {
		const held = new HeldKeys();
		const keys = fly(held);
		keys.press("d", "KeyD");
		keys.release("∂", "KeyD", { altKey: true });
		expect(held.pressedAs.size).toBe(0);
	});
});

describe("a release clears whatever else the event carries (#377 ruling 1, #349)", () => {
	for (const [name, more] of [
		["Meta", { metaKey: true }],
		["Ctrl", { ctrlKey: true }],
		["a text field", { editable: true }],
		["a repeat flag", { repeat: true }],
	] as const)
		test(`under ${name}`, () => {
			const held = new HeldKeys();
			const keys = fly(held);
			keys.press("w", "KeyW");
			expect(keys.release("w", "KeyW", more)).toEqual({
				kind: "release",
				key: "w",
			});
			expect(held.down.size).toBe(0);
		});

	test("route hands back the law's answer for a press and holds nothing itself", () => {
		const held = new HeldKeys();
		expect(held.route(facts("w", "KeyW", true))).toMatchObject({
			kind: "key",
			key: "w",
		});
		expect(held.down.size).toBe(0);
	});
});

describe("only a release lets go", () => {
	for (const [name, more] of [
		["a chord on the held key's code", { altKey: true }],
		["a swallowed press under Meta", { metaKey: true }],
		["a press typed into a field", { editable: true }],
	] as const)
		test(name, () => {
			const held = new HeldKeys();
			fly(held).press("d", "KeyD");
			held.route(facts(more.altKey ? "∂" : "d", "KeyD", true, more));
			expect([...held.down]).toEqual(["d"]);
			expect(held.pressedAs.get("KeyD")).toBe("d");
		});
});

describe("clearAll", () => {
	test("lets go of every key and every code", () => {
		const held = new HeldKeys();
		const keys = fly(held);
		keys.press("d", "KeyD");
		keys.press("w", "KeyW");
		held.clearAll();
		expect(held.down.size).toBe(0);
		expect(held.pressedAs.size).toBe(0);
	});

	test("a fresh press after it is held, and its release clears it", () => {
		const held = new HeldKeys();
		const keys = fly(held);
		keys.press("d", "KeyD");
		held.clearAll();
		keys.press("d", "KeyD");
		expect([...held.down]).toEqual(["d"]);
		keys.release("∂", "KeyD", { altKey: true });
		expect(held.down.size).toBe(0);
	});
});

describe("clearOnFocusLoss: a window that cannot hear the release lets go first", () => {
	const wired = () => {
		const held = new HeldKeys();
		const win = new EventTarget();
		const doc = new ModelDocument();
		clearOnFocusLoss(held, win, doc);
		fly(held).press("d", "KeyD");
		return { held, win, doc };
	};

	test("a blur", () => {
		const { held, win } = wired();
		win.dispatchEvent(new Event("blur"));
		expect(held.down.size).toBe(0);
	});

	test("a hidden tab", () => {
		const { held, doc } = wired();
		doc.turn("hidden");
		expect(held.down.size).toBe(0);
	});

	test("a tab shown again keeps what is held", () => {
		const { held, doc } = wired();
		doc.turn("visible");
		expect([...held.down]).toEqual(["d"]);
	});

	test("a focus keeps what is held", () => {
		const { held, win } = wired();
		win.dispatchEvent(new Event("focus"));
		expect([...held.down]).toEqual(["d"]);
	});
});

describe("clearOnMetaRelease: macOS sends no keyup for a key let go under Cmd", () => {
	const wired = () => {
		const held = new HeldKeys();
		const win = new EventTarget();
		clearOnMetaRelease(held, win);
		fly(held).press("d", "KeyD");
		return { held, win };
	};

	test("D let go under Cmd stops yawing, and A then turns to port", () => {
		const { held, win } = wired();
		win.dispatchEvent(metaKeyup());
		expect(held.down.size).toBe(0);
		fly(held).press("a", "KeyA");
		expect([...held.down]).toEqual(["a"]);
	});

	test("another key's release keeps D held", () => {
		const { held, win } = wired();
		win.dispatchEvent(Object.assign(new Event("keyup"), { key: "Shift" }));
		expect([...held.down]).toEqual(["d"]);
	});
});
