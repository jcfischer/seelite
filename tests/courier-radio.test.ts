import { describe, expect, test } from "bun:test";
import type { RadioScreen } from "../src/comms-control";
import {
	noticeLine,
	firstReply,
	narrowing,
	ROWS_SHOWN,
	radioMarkup,
} from "../src/courier-deck/radio";
import { statusRows } from "../src/courier-deck/status";

const keys = { talk: "o", next: "p", previous: "i" };

const talk = (count: number, marked: number): RadioScreen => ({
	state: "talk",
	title: "ARAN, freighter",
	partyId: "aran",
	name: "ARAN",
	does: "freighter",
	distance: 6,
	waitS: null,
	lines: [
		{ by: "pilot", label: "YOU", text: "Asked" },
		{ by: "speaker", label: null, text: "Told <you>" },
	],
	rows: Array.from({ length: count }, (_, i) => ({
		id: `r${i}`,
		say: `reply ${i}`,
		marked: i === marked,
	})),
	calling: [],
	talk: "choose",
});

const shown = (screen: RadioScreen) => {
	const markup = radioMarkup({ screen, keys, berth: null }, "3");
	return {
		markup,
		replies: [...markup.matchAll(/reply (\d+)/g)].map((m) => Number(m[1])),
		up: markup.includes('"more">▲'),
		down: markup.includes('"more">▼'),
	};
};

describe("the forward right screen on the radio", () => {
	test("the marked reply is always one of those shown", () => {
		for (let count = 1; count <= 8; count++)
			for (let marked = 0; marked < count; marked++) {
				const first = firstReply(count, marked);
				expect(first).toBeGreaterThanOrEqual(0);
				expect(marked).toBeGreaterThanOrEqual(first);
				expect(marked).toBeLessThan(first + ROWS_SHOWN);
			}
	});

	test("six replies scroll, and arrows say which way there are more", () => {
		const top = shown(talk(6, 0));
		expect(top.replies).toEqual([0, 1, 2]);
		expect([top.up, top.down]).toEqual([false, true]);
		const middle = shown(talk(6, 3));
		expect(middle.replies).toEqual([2, 3, 4]);
		expect([middle.up, middle.down]).toEqual([true, true]);
		const end = shown(talk(6, 5));
		expect(end.replies).toEqual([3, 4, 5]);
		expect([end.up, end.down]).toEqual([true, false]);
		expect(end.markup).toContain("6/6");
	});

	test("three replies need no arrows and no count", () => {
		const { replies, up, down, markup } = shown(talk(3, 1));
		expect(replies).toEqual([0, 1, 2]);
		expect([up, down]).toEqual([false, false]);
		expect(markup).not.toContain("2/3");
	});

	test("it shows the last line only, escaped", () => {
		const { markup } = shown(talk(1, 0));
		expect(markup).toContain("Told &lt;you&gt;");
		expect(markup).not.toContain("Asked");
	});

	test("a hold is one line", () => {
		const block = {
			...talk(2, 0),
			state: "hold" as const,
			title: "ARAN, on hold",
		};
		expect(radioMarkup({ screen: block, keys, berth: null }, "3")).toBe(
			'<div class="held">ARAN, on hold</div>',
		);
		expect(noticeLine(block)).toBe("ARAN, on hold");
	});

	test("a call says how long it waits, and offers the keys of the device in use", () => {
		const { markup } = shown({
			...talk(2, 0),
			state: "call",
			lines: [],
			waitS: 24.2,
		});
		expect(markup).toContain("<p>is calling · waits 25 s</p>");
		expect(markup).toContain("o choose · i ▲ · p ▼");
	});

	test("one row needs no keys to walk", () => {
		const { markup } = shown(talk(1, 0));
		expect(markup).toContain('"keys">o choose<');
	});

	test("the header has the screen's key, the trade, the name and the distance", () => {
		const { markup } = shown(talk(1, 0));
		expect(markup).toContain("<b>3</b><strong>Comms</strong>");
		expect(markup).toContain('"does">freighter<');
		expect(markup).toContain('"name">ARAN<');
		expect(markup).toContain('"far">6.0 km<');
	});

	test("somebody else calling takes the trade's place", () => {
		const { markup } = shown({ ...talk(1, 0), calling: ["OTHER is calling"] });
		expect(markup).toContain('"does">OTHER is calling<');
	});

	test("a caller off the scanner has words for a distance, and a raider has no trade", () => {
		const { markup } = shown({
			...talk(1, 0),
			distance: "beyond scanner range",
			does: null,
		});
		expect(markup).toContain('"unseen">beyond scanner range<');
		expect(markup).toContain('"does"><');
		expect(shown({ ...talk(1, 0), distance: null }).markup).toContain(
			'"far"><',
		);
	});

	test("the ship's own line says that it is the ship's", () => {
		const line = { by: "ship" as const, label: "SHIP", text: "Signal lost." };
		expect(shown({ ...talk(0, 0), lines: [line] }).markup).toContain(
			"<p>SHIP · Signal lost.</p>",
		);
	});

	test("the berth stands under the line once it is cleared, and not before", () => {
		const cleared = radioMarkup(
			{ screen: talk(1, 0), keys, berth: "OVERHEAD-DEEP" },
			"3",
		);
		expect(cleared).toContain(
			'</p><div class="berth">Berth OVERHEAD-DEEP</div>',
		);
		expect(shown(talk(1, 0)).markup).not.toContain("berth");
	});

	test("a pilot who cannot see the screen gets one line and no reply", () => {
		expect(noticeLine({ ...talk(2, 0), state: "call" })).toBe(
			"ARAN is calling",
		);
		expect(noticeLine(talk(2, 0))).toBe("ARAN is on the radio");
		expect(noticeLine({ ...talk(0, 0), state: "ended" })).toBe(
			"ARAN is on the radio",
		);
	});

	test("that line stands in the alert strip, below the clearance", () => {
		const row = (text: string) => [{ text }];
		const readings = new Map([
			["radio", row("ARAN is calling")],
			["clearance", row("CLEARED")],
			["status", row("elsewhere")],
		]);
		expect(statusRows(readings, true).map(({ text }) => text)).toEqual([
			"CLEARED",
			"ARAN is calling",
		]);
	});

	test("a wider typeface is narrowed, and a narrower one is left alone", () => {
		expect(narrowing(27.55)).toBeCloseTo(0.82, 2);
		expect(narrowing(22.59)).toBe(1);
		expect(narrowing(20)).toBe(1);
	});
});
