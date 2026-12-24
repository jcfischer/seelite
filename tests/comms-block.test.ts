import { describe, expect, test } from "bun:test";
import {
	BLOCK_TOP_PX,
	blockParts,
	blockPlace,
	clearOfBlock,
} from "../src/comms-block";
import type { CommsBlock } from "../src/comms-control";

const KEYS = { talk: "o", next: "p", previous: "i" };
const block = (over: Partial<CommsBlock>): CommsBlock => ({
	state: "talk",
	title: "RAANAR, freighter",
	name: "RAANAR",
	does: "freighter",
	distance: null,
	waitS: null,
	lines: [],
	rows: [],
	calling: [],
	talk: "choose",
	...over,
});

describe("the block's words", () => {
	test("a call names the caller, the distance and how long they wait", () => {
		expect(
			blockParts(
				block({
					state: "call",
					distance: 1234.56,
					waitS: 40.2,
					rows: [
						{ id: "answer", say: "Answer", marked: true },
						{ id: "ignore", say: "Ignore", marked: false },
					],
					calling: ["OTHER is calling", "THIRD is calling"],
				}),
				KEYS,
			),
		).toEqual({
			head: '<strong>RAANAR, freighter</strong><span class="cg-facts">is calling · 1234.6 km · waits 41 s</span>',
			lines: "",
			rows:
				'<button type="button" tabindex="-1" data-comms-row="answer" data-marked>Answer</button>' +
				'<button type="button" tabindex="-1" data-comms-row="ignore">Ignore</button>',
			foot: '<span class="cg-calling">OTHER is calling</span><span class="cg-calling">THIRD is calling</span><span class="cg-keys">o choose · p next · i previous</span>',
		});
	});

	test("a caller beyond the scanner has words for a distance", () => {
		expect(
			blockParts(block({ distance: "beyond scanner range" }), KEYS).head,
		).toBe(
			'<strong>RAANAR, freighter</strong><span class="cg-facts">beyond scanner range</span>',
		);
	});

	test("each line says whose it is, and names are escaped", () => {
		const parts = blockParts(
			block({
				title: "A<B",
				lines: [
					{ by: "pilot", label: "YOU", text: "Request docking" },
					{ by: "speaker", label: null, text: "R&D" },
				],
				rows: [{ id: 'x"', say: "<End>", marked: true }],
			}),
			KEYS,
		);
		expect(parts.head).toBe("<strong>A&lt;B</strong>");
		expect(parts.lines).toBe(
			'<p data-comms-by="pilot"><b>YOU</b> Request docking</p>' +
				'<p data-comms-by="speaker">R&amp;D</p>',
		);
		expect(parts.rows).toBe(
			'<button type="button" tabindex="-1" data-comms-row="x&quot;" data-marked>&lt;End&gt;</button>',
		);
		expect(parts.foot).toBe('<span class="cg-keys">o choose</span>');
	});

	test("on hold there is one line and no controls", () => {
		expect(
			blockParts(block({ state: "hold", title: "RAANAR, on hold" }), KEYS),
		).toEqual({
			head: "<strong>RAANAR, on hold</strong>",
			lines: "",
			rows: "",
			foot: "",
		});
	});
});

describe("the block's place", () => {
	test("upper left, and never past the first third", () => {
		expect(blockPlace(1440, 200, [])).toEqual({
			left: 43,
			top: BLOCK_TOP_PX,
			right: 423,
			bottom: BLOCK_TOP_PX + 200,
		});
		expect(blockPlace(900, 200, []).right).toBe(300);
	});

	test("below each text it would cover, in turn, whatever order they come in", () => {
		const cue = { left: 43, top: 117, right: 328, bottom: 190.5 };
		const lower = { left: 300, top: 260, right: 700, bottom: 280 };
		expect(blockPlace(1440, 200, [lower, cue])).toMatchObject({
			top: 288,
			bottom: 488,
		});
	});

	test("beside a text that only touches it, it stays", () => {
		const { left, right, top, bottom } = blockPlace(1440, 200, []);
		for (const other of [
			{ left: right, top, right: right + 50, bottom },
			{ left: left - 50, top, right: left, bottom },
			{ left, top: bottom, right, bottom: bottom + 20 },
			{ left, top: top - 20, right, bottom: top },
		])
			expect(blockPlace(1440, 200, [other]).top).toBe(BLOCK_TOP_PX);
	});

	test("a label it would cover moves to its right edge", () => {
		const place = blockPlace(1440, 200, []);
		const label = { left: 100, top: 100, right: 200, bottom: 117 };
		expect(clearOfBlock(place, label)).toBe(423 + 8 - 100);
		expect(clearOfBlock(null, label)).toBe(0);
		expect(clearOfBlock(place, { ...label, left: 500, right: 600 })).toBe(0);
	});
});
