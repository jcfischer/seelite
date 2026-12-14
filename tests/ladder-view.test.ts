/**
 * #564: the Commander page on the right console — the three ladders (#183 D9).
 *
 * Rows on the string builder, for `hold-view.ts`'s reason: a probe reads one
 * rendered case and a branch needs rows.
 */
import { describe, expect, test } from "bun:test";
import {
	LADDER_TOP,
	type LadderRecord,
	RUNG_NAMES,
	emptyLadderRecord,
	emptyPending,
	threshold,
} from "../src/ladder";
import {
	RATE_MIN_PLAYED_H,
	commanderBody,
	ladderView,
	ladderViewKey,
} from "../src/ladder-view";
import { markSteps, viewMarks } from "../src/rung-up";

const record = (over: Partial<LadderRecord> = {}): LadderRecord => ({
	...emptyLadderRecord(),
	...over,
});

describe("the view", () => {
	test("only ladders crossing a pending threshold name a pending rung", () => {
		const r = record({
			banked: {
				combat: threshold("combat", 2) - 0.1,
				trade: 0,
				exploration: 0,
			},
		});
		const view = ladderView(r, { combat: 0.2, systems: [] });
		expect(view.rows.map((row) => row.pendingRung)).toEqual([
			RUNG_NAMES.combat[2],
			null,
			null,
		]);
		expect(
			ladderView(r, emptyPending()).rows.map((row) => row.pendingRung),
		).toEqual([null, null, null]);
	});

	test("a new mark is readable during the first visit and gone on the next", () => {
		const r = record();
		const marks = markSteps({}, [{ ladder: "trade", from: 0, to: 1 }]);
		const unopened = ladderView(r, emptyPending(), marks);
		expect(unopened.unseen).toBe(true);
		expect(unopened.rows.map((row) => row.isNew)).toEqual([false, true, false]);
		const openedMarks = viewMarks(marks, true);
		const opened = ladderView(r, emptyPending(), openedMarks);
		expect(opened.unseen).toBe(false);
		expect(opened.rows.map((row) => row.isNew)).toEqual([false, true, false]);
		expect(commanderBody(opened)).toContain(
			'<em class="lc-rung-new" data-live-ladder-new>new</em>',
		);
		const seen = ladderView(r, emptyPending(), viewMarks(openedMarks, false));
		expect(seen.rows.every((row) => !row.isNew)).toBe(true);
		expect(commanderBody(seen)).not.toContain('class="lc-rung-new"');
	});

	test("the redraw key distinguishes every row's pending rung and new mark", () => {
		const view = ladderView(record(), emptyPending());
		expect(ladderViewKey(view)).toBe(
			"0:0.0:0.0:null:false,0:0 Cr:0.0:null:false,0:0:0.0:null:false|0.0|false",
		);
		for (const ladder of ["combat", "trade", "exploration"] as const) {
			const changed = (fields: { pendingRung?: string; isNew?: boolean }) => ({
				...view,
				rows: view.rows.map((row) =>
					row.ladder === ladder ? { ...row, ...fields } : row,
				),
			});
			expect(
				ladderViewKey(changed({ pendingRung: RUNG_NAMES[ladder][1] })),
			).not.toBe(ladderViewKey(view));
			expect(ladderViewKey(changed({ isNew: true }))).not.toBe(
				ladderViewKey(view),
			);
		}
	});

	test("a new pilot stands on rung 0 of all three, with the next rung named", () => {
		const view = ladderView(record(), emptyPending());
		expect(view.rows.map((r) => r.ladder)).toEqual([
			"combat",
			"trade",
			"exploration",
		]);
		for (const row of view.rows) {
			expect(row.rung).toBe(0);
			expect(row.name).toBe(RUNG_NAMES[row.ladder][0]);
			expect(row.next).toEqual({
				rung: 1,
				name: RUNG_NAMES[row.ladder][1],
				at: threshold(row.ladder, 1),
			});
		}
	});

	test("pending credit is shown beside the banked figure, and not banked", () => {
		const view = ladderView(record(), {
			combat: 0.75,
			systems: [{ galaxyIndex: 0, systemIndex: 4 }],
		});
		const combat = view.rows.find((r) => r.ladder === "combat");
		const exploration = view.rows.find((r) => r.ladder === "exploration");
		expect(combat?.banked).toBe(0);
		expect(combat?.pending).toBe(0.75);
		expect(exploration?.pending).toBe(1);
		// Trade is banked at the console, so it never has a pending figure.
		expect(view.rows.find((r) => r.ladder === "trade")?.pending).toBe(0);
	});

	test("the top rung has no next", () => {
		const view = ladderView(
			record({
				banked: { combat: LADDER_TOP.combat, trade: 0, exploration: 0 },
			}),
			emptyPending(),
		);
		expect(view.rows[0].rung).toBe(8);
		expect(view.rows[0].next).toBeNull();
	});

	test("the play log turns banked credit into a rate per hour", () => {
		const view = ladderView(
			record({
				banked: { combat: 3, trade: 20_000, exploration: 40 },
				playedS: 7200,
			}),
			emptyPending(),
		);
		expect(view.playedH).toBe(2);
		expect(view.rows.map((r) => r.perHour)).toEqual([1.5, 10_000, 20]);
	});

	test("no rate under an hour of play", () => {
		for (const playedS of [0, 60, RATE_MIN_PLAYED_H * 3600 - 1]) {
			const view = ladderView(
				record({ banked: { combat: 1, trade: 1, exploration: 1 }, playedS }),
				emptyPending(),
			);
			expect(view.rows.every((r) => r.perHour === null)).toBe(true);
		}
	});
});

describe("the body", () => {
	test("names the banked and pending rung on the same ladder's row", () => {
		const r = record({
			banked: {
				combat: threshold("combat", 2) - 0.1,
				trade: 0,
				exploration: 0,
			},
		});
		const html = commanderBody(ladderView(r, { combat: 0.2, systems: [] }));
		expect(html).toContain(
			'<small class="lc-ladder-pending" data-live-ladder-pending-rung>Green → Scrapper (dock to bank)</small>',
		);
		expect(html.match(/data-live-ladder-pending-rung/g)).toHaveLength(1);
		expect(commanderBody(ladderView(r, emptyPending()))).not.toContain(
			"(dock to bank)",
		);
	});

	test("names every ladder, its rung and the next rung", () => {
		const html = commanderBody(ladderView(record(), emptyPending()));
		for (const ladder of ["COMBAT", "TRADE", "EXPLORATION"])
			expect(html).toContain(ladder);
		expect(html).toContain(RUNG_NAMES.trade[0].toUpperCase());
		expect(html).toContain(RUNG_NAMES.trade[1].toUpperCase());
		expect(html).toContain('data-live-ladder="trade"');
		expect(html).toContain(
			"<strong>RUNG 0 · UNBLOODED</strong><small>NEXT GREEN AT 1.2</small>",
		);
	});

	test("prints the next threshold rounded up, so the figure it names is enough", () => {
		// Exploration's rung 1 is 1055 / 128 = 8.24 kinds; 8 does not reach it.
		const html = commanderBody(ladderView(record(), emptyPending()));
		expect(html).toContain(`AT ${Math.ceil(threshold("exploration", 1))}<`);
		expect(Math.ceil(threshold("exploration", 1))).toBe(9);
		expect(html).toContain("AT 1.2<");
	});

	test("shows this flight's pending credit as unbanked", () => {
		const html = commanderBody(
			ladderView(record(), { combat: 1.25, systems: [] }),
		);
		expect(html).toContain("+1.3 UNBANKED");
	});

	test("says the capstone is reached, and nothing more", () => {
		const html = commanderBody(
			ladderView(record({ capstoneAt: 1000 }), emptyPending()),
		);
		expect(html).toContain("data-live-capstone");
	});
});
