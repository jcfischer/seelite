import { describe, expect, test } from "bun:test";
import type { CommsBlock } from "../src/comms-control";
import {
	chaseLine,
	firstReply,
	REPLIES_SHOWN,
	radioMarkup,
} from "../src/courier-deck/radio";

const keys = { talk: "o", next: "p", previous: "i" };

const talk = (count: number, marked: number): CommsBlock => ({
	state: "talk",
	title: "ARAN, freighter",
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

const shown = (block: CommsBlock) => {
	const markup = radioMarkup({ block, keys }, "3");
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
				expect(marked).toBeLessThan(first + REPLIES_SHOWN);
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
		expect(radioMarkup({ block, keys }, "3")).toBe(
			'<div class="held">ARAN, on hold</div>',
		);
		expect(chaseLine(block)).toBe("ARAN, on hold");
	});

	test("chase view gets one line and no reply", () => {
		expect(chaseLine({ ...talk(2, 0), state: "call" })).toBe("ARAN is calling");
		expect(chaseLine(talk(2, 0))).toBe("ARAN is on the radio");
		expect(chaseLine({ ...talk(0, 0), state: "ended" })).toBeNull();
	});
});
