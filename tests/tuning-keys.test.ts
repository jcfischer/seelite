import { describe, expect, test } from "bun:test";
import { parseLayout, serializeLayout } from "../src/binding-store";
import {
	type CommandId,
	collisions,
	commandById,
	DEFAULT_BINDINGS,
	type Layout,
	LAYOUT_NAMES,
	resolveKey,
	SHIPPED_LAYOUTS,
} from "../src/commands";
import { controlsCatalogue } from "../src/controls-catalogue";
import { controlsBody } from "../src/controls-reference";
import { instrumentPage } from "../src/courier-deck/instruments";
import { assignedKey } from "./lib/assigned-key";

const FORMER: readonly (readonly [CommandId, string, string])[] = [
	["tune.reset", "0", "Digit0"],
	["tune.exponentUp", "]", "BracketRight"],
	["tune.exponentDown", "[", "BracketLeft"],
	["tune.vMaxUp", "=", "Equal"],
	["tune.vMaxDown", "-", "Minus"],
	["tune.dropRadiusUp", "'", "Quote"],
	["tune.dropRadiusDown", ";", "Semicolon"],
	["tune.dropSpeedUp", ".", "Period"],
	["tune.dropSpeedDown", ",", "Comma"],
	["tune.vicinityUp", "m", "KeyM"],
	["tune.vicinityDown", "n", "KeyN"],
	["tune.approachLeadUp", "l", "KeyL"],
	["tune.approachLeadDown", "k", "KeyK"],
];

const press = (layout: Layout, key: string, code?: string) =>
	resolveKey(layout, { key, code, view: "cockpit" });

const savedBefore = (
	command: CommandId,
	formerKey: string,
	to: object,
	base?: string,
) =>
	JSON.stringify({
		version: 1,
		...(base ? { base } : {}),
		moves: [
			{
				command,
				from: {
					kind: "key",
					key: formerKey,
					...(/[a-z]/.test(formerKey)
						? { code: `Key${formerKey.toUpperCase()}` }
						: {}),
				},
				to,
			},
		],
	});

describe("the cruise tuning commands ship without a key (node #1584)", () => {
	test.each([...LAYOUT_NAMES])("no former key does anything on %s", (name) => {
		for (const [, key, code] of FORMER)
			for (const view of ["cockpit", "chase"] as const)
				expect(
					resolveKey(SHIPPED_LAYOUTS[name], { key, code, view }),
					key,
				).toEqual([]);
	});

	test.each(FORMER)("%s is listed as unbound on the Controls page", (id) => {
		const body = controlsBody(controlsCatalogue(), new Set());
		const row = body.split(`data-live-controls-row="${id}"`)[1];
		expect(row?.split("</div>")[0]).toContain("<em>unbound</em>");
		expect(commandById(id).rebindable).toBe(true);
	});

	test.each(FORMER)("a player can give %s a key, and it is kept", (id, key) => {
		const layout = assignedKey(id, key);
		expect(collisions(layout)).toEqual([]);
		const loaded = parseLayout(serializeLayout(layout));
		expect(loaded.notices).toEqual([]);
		expect(press(loaded.layout, key)).toEqual([id]);
	});

	test("the Courier's Tuning page has a button for each of them", () => {
		const page = instrumentPage("Tuning", "courier");
		const buttons = [...page.matchAll(/data-command="([^"]+)"/g)].map(
			(match) => match[1] as string,
		);
		expect(buttons.sort()).toEqual(FORMER.map(([id]) => id as string).sort());
	});
});

describe("a layout saved while the tuning commands had keys (node #1584)", () => {
	test.each(FORMER)("%s keeps the key the player chose", (id, formerKey) => {
		const loaded = parseLayout(
			savedBefore(id, formerKey, { kind: "key", key: "£" }),
		);
		expect(loaded.notices).toEqual([]);
		expect(press(loaded.layout, "£")).toEqual([id]);
		expect(press(loaded.layout, formerKey)).toEqual([]);
	});

	test("it keeps a pad button, on the mouse-flight layout too", () => {
		const loaded = parseLayout(
			savedBefore(
				"tune.vMaxUp",
				"=",
				{ kind: "pad-button", button: "l3" },
				"mouse-flight",
			),
		);
		expect(loaded.notices.filter((n) => n.kind === "rejected")).toEqual([]);
		expect(loaded.layout.base).toBe("mouse-flight");
		expect(
			loaded.layout.find((b) => b.command === "tune.vMaxUp")?.trigger,
		).toMatchObject({ kind: "pad-button", button: "l3" });
	});

	test("the next save stores it as a move from unbound", () => {
		const loaded = parseLayout(
			savedBefore("tune.vMaxUp", "=", { kind: "key", key: "£" }),
		);
		const again = serializeLayout(loaded.layout);
		expect(JSON.parse(again).moves[0].from).toEqual({ kind: "unbound" });
		expect(press(parseLayout(again).layout, "£")).toEqual(["tune.vMaxUp"]);
	});

	test("a second row for one command is still named as a repeat", () => {
		const blob = JSON.parse(
			savedBefore("tune.vMaxUp", "=", { kind: "key", key: "£" }),
		);
		blob.moves.push({ ...blob.moves[0], to: { kind: "key", key: "§" } });
		const loaded = parseLayout(JSON.stringify(blob));
		expect(press(loaded.layout, "£")).toEqual(["tune.vMaxUp"]);
		expect(loaded.notices).toMatchObject([
			{ kind: "rejected", reason: "already-changed" },
		]);
	});

	test("a command with another trigger keeps the old rule for a missing key", () => {
		const loaded = parseLayout(
			savedBefore(
				"fight.firePulse",
				"=",
				{ kind: "key", key: "£", hold: true },
				"mouse-flight",
			),
		);
		expect(loaded.layout).toBe(SHIPPED_LAYOUTS["mouse-flight"]);
		expect(loaded.notices).toMatchObject([
			{ kind: "rejected", reason: "moved-default" },
		]);
	});

	test("a command that still ships a key is told its default moved", () => {
		const loaded = parseLayout(
			savedBefore("fly.cruise", "=", { kind: "key", key: "£" }),
		);
		expect(loaded.layout).toBe(DEFAULT_BINDINGS);
		expect(loaded.notices).toMatchObject([
			{ kind: "rejected", reason: "moved-default" },
		]);
	});
});
