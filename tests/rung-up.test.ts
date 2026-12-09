import { describe, expect, test } from "bun:test";
import { displayAmount } from "../src/commodity-pools";
import { money } from "../src/exact-amount";
import { COMMS_LINES, rungSpokenLines } from "../src/comms";
import {
	LADDERS,
	RUNG_NAMES,
	TOP_RUNG,
	bankOnDock,
	emptyLadderRecord,
	emptyPending,
	ladderAfterDeath,
	ladderAfterSettlement,
	pendingKill,
	threshold,
	type LadderRecord,
} from "../src/ladder";
import { commanderBody, ladderView } from "../src/ladder-view";
import {
	ALL_AT_TOP,
	NOTHING_NEW,
	TOP_OF_LADDER,
	RUNG_NOTICE_STYLE,
	markSteps,
	pendingCredit,
	pendingHintText,
	pendingHints,
	pendingRungs,
	rungNotice,
	rungNoticeBody,
	rungSteps,
	unlockedBy,
	viewMarks,
} from "../src/rung-up";
import { textToTokens } from "../src/speech-lexicon";
import { textToIpa } from "../src/neural-voice";

const record = (banked: Partial<LadderRecord["banked"]>): LadderRecord => ({
	...emptyLadderRecord(),
	banked: { combat: 0, trade: 0, exploration: 0, ...banked },
});
const station = "0/1/station-trade" as never;
const dock = (r: LadderRecord, pending = emptyPending()) =>
	bankOnDock(r, pending, { galaxyIndex: 0, station, gameTime: 100 });
const text = (ids: ReturnType<typeof rungSpokenLines>) =>
	ids.map((id) => COMMS_LINES[id].text);

describe("steps from the rungs before and after a bank", () => {
	test("one ladder on a dock", () => {
		const before = record({ combat: threshold("combat", 1) - 0.1 });
		const after = dock(before, pendingKill(emptyPending(), 0.2));
		expect(rungSteps(before, after)).toEqual([
			{ ladder: "combat", from: 0, to: 1 },
		]);
	});

	test("two ladders on one dock", () => {
		const before = record({
			combat: threshold("combat", 1) - 0.1,
			exploration: Math.ceil(threshold("exploration", 1)) - 1,
		});
		const after = dock(before, pendingKill(emptyPending(), 0.2));
		expect(rungSteps(before, after).map((s) => s.ladder)).toEqual([
			"combat",
			"exploration",
		]);
		const html = rungNoticeBody(rungNotice(before, after)!);
		expect(html.match(/data-live-rung-notice/g)).toHaveLength(1);
		expect(html).toContain('</div><div data-live-rung-step="exploration">');
	});

	test("trade, at the console", () => {
		const before = record({ trade: threshold("trade", 2) - 1 });
		const after = ladderAfterSettlement(before, 5, {});
		expect(rungSteps(before, after)).toEqual([
			{ ladder: "trade", from: 1, to: 2 },
		]);
	});

	test("none", () => {
		const before = record({});
		expect(rungNotice(before, dock(before))).toBeNull();
		expect(rungNotice(before, before)).toBeNull();
	});

	test("a step earns a notice even without a capstone", () => {
		const before = record({ combat: threshold("combat", 1) - 0.1 });
		expect(
			rungNotice(before, dock(before, pendingKill(emptyPending(), 0.2))),
		).toEqual({
			steps: [{ ladder: "combat", from: 0, to: 1 }],
			capstone: false,
		});
	});

	test("a step lost to a death and earned again is a step again", () => {
		const atDock = record({ combat: threshold("combat", 1) - 0.1 });
		const climbed = dock(atDock, pendingKill(emptyPending(), 0.2));
		const woke = ladderAfterDeath(atDock, climbed);
		expect(rungSteps(woke, climbed)).toHaveLength(1);
	});
});

describe("the unlock list, read from the gate table", () => {
	test("the notice and new mark have console styles", () => {
		expect(RUNG_NOTICE_STYLE).toMatch(
			/\.lc-rung-notice\s*\{[^}]*\bflex:\s*none;/,
		);
		expect(RUNG_NOTICE_STYLE).toMatch(/\.lc-rung-new\s*\{[^}]*\bcolor:/);
	});

	test("hulls and equipment the step opened", () => {
		expect(unlockedBy({ ladder: "combat", from: 0, to: 1 })).toEqual([
			"Extra Pulse Laser",
			"Missile",
		]);
		expect(unlockedBy({ ladder: "trade", from: 1, to: 2 })).toEqual([
			"Prospector hull",
			"Mining Laser",
		]);
		expect(unlockedBy({ ladder: "combat", from: 1, to: 3 })).toEqual([
			"E.C.M. System",
			"Interceptor hull",
			"Extra Beam Laser",
		]);
	});

	test("nothing new, and a gate on something no station sells", () => {
		for (const step of [
			{ ladder: "exploration", from: 1, to: 2 },
			{ ladder: "combat", from: 6, to: 7 },
			{ ladder: "exploration", from: 4, to: 5 },
		] as const) {
			expect(unlockedBy(step)).toEqual([]);
			expect(rungNoticeBody({ steps: [step], capstone: false })).toContain(
				NOTHING_NEW,
			);
		}
	});

	test("the notice names the ladder and both rungs", () => {
		const html = rungNoticeBody({
			steps: [{ ladder: "combat", from: 0, to: 1 }],
			capstone: false,
		});
		expect(html).toContain("Combat rating");
		expect(html).toContain(RUNG_NAMES.combat[0]);
		expect(html).toContain(RUNG_NAMES.combat[1]);
		expect(html).not.toContain(TOP_OF_LADDER);
		expect(html).not.toContain("<button");
		expect(html).toBe(
			'<aside class="lc-rung-notice" data-live-rung-notice role="status"><div data-live-rung-step="combat"><p><b>Combat rating</b> Unblooded → <strong>Green</strong></p><p data-live-rung-unlocks>Now on sale: Extra Pulse Laser, Missile</p></div></aside>',
		);
	});

	test("the nothing-new notice still names the ladder and both ratings", () => {
		expect(
			rungNoticeBody({
				steps: [{ ladder: "exploration", from: 1, to: 2 }],
				capstone: false,
			}),
		).toBe(
			'<aside class="lc-rung-notice" data-live-rung-notice role="status"><div data-live-rung-step="exploration"><p><b>Exploration rating</b> Drifter → <strong>Wayfarer</strong></p><p data-live-rung-unlocks>Nothing new to buy yet</p></div></aside>',
		);
	});
});

describe("top rungs and the capstone", () => {
	const top = (l: (typeof LADDERS)[number]) => threshold(l, TOP_RUNG);

	test("a top rung says so, and the capstone dock says all three", () => {
		const before = record({
			combat: top("combat") - 0.1,
			trade: top("trade"),
			exploration: top("exploration"),
		});
		const after = dock(before, pendingKill(emptyPending(), 0.2));
		const notice = rungNotice(before, after);
		expect(notice?.capstone).toBe(true);
		const html = rungNoticeBody(notice!);
		expect(html).toContain(TOP_OF_LADDER);
		expect(html).toContain(ALL_AT_TOP);
		expect(html).toContain(
			"<p data-live-rung-top>The highest rating on this ladder</p>",
		);
		expect(html).toEndWith(
			"<p data-live-rung-capstone>All three ratings at their highest</p></aside>",
		);
		expect(text(rungSpokenLines(notice!))).toEqual([
			`Commander, your combat rating is now ${RUNG_NAMES.combat[TOP_RUNG]}.`,
			"There is no higher rating.",
			"All three ratings at their highest.",
		]);
	});

	test("the first capstone dock earns a notice even if trade already banked the last step", () => {
		const before = record({
			combat: top("combat"),
			trade: top("trade"),
			exploration: top("exploration"),
		});
		expect(rungNotice(before, dock(before))).toEqual({
			steps: [],
			capstone: true,
		});
	});

	test("a dock after the capstone says nothing", () => {
		const r = dock(
			record({
				combat: top("combat"),
				trade: top("trade"),
				exploration: top("exploration"),
			}),
		);
		expect(rungNotice(r, dock(r))).toBeNull();
	});

	test("one line per step, three steps at most", () => {
		const steps = [...LADDERS, "combat" as const].map((ladder) => ({
			ladder,
			from: 0,
			to: 1,
		}));
		expect(text(rungSpokenLines({ steps, capstone: false }))).toEqual([
			"Commander, your combat rating is now Green.",
			"Commander, your trade rating is now Carter.",
			"Commander, your exploration rating is now Drifter.",
		]);
	});
});

describe("the pending hint", () => {
	test("rounded trade credit never becomes pending when exact credit is below a rung", () => {
		const at = threshold("trade", 1);
		const tradeExact = money.subtract(
			money.fromNumber(at),
			money.fromTicks(1n),
		);
		const r = { ...record({ trade: displayAmount(tradeExact) }), tradeExact };
		expect(r.banked.trade).toBe(at);
		expect(pendingRungs(r, emptyPending())).toEqual({});
		expect(pendingHints({}, r, emptyPending()).hints).toEqual([]);
	});

	test("exploration counts both first systems and kinds, including legacy flights without kinds", () => {
		const systems = [{ galaxyIndex: 0, systemIndex: 4 }];
		expect(pendingCredit({ combat: 0.25, systems })).toEqual({
			combat: 0.25,
			trade: 0,
			exploration: 1,
		});
		const pending = { combat: 0, systems, kinds: ["wreck"] as const };
		expect(pendingCredit(pending)).toEqual({
			combat: 0,
			trade: 0,
			exploration: 2,
		});
		const r = record({ exploration: threshold("exploration", 1) - 2 });
		expect(pendingRungs(r, { combat: 0, systems })).toEqual({});
		expect(pendingRungs(r, pending)).toEqual({ exploration: 1 });
	});

	test("once per rung crossed", () => {
		const r = record({ combat: threshold("combat", 1) - 0.1 });
		const first = pendingHints({}, r, pendingKill(emptyPending(), 0.2));
		expect(first.hints).toEqual([{ ladder: "combat", rung: 1 }]);
		expect(pendingHintText("combat", 1)).toBe(
			"Combat rating pending: Green. Dock to bank it.",
		);
		const again = pendingHints(
			first.hinted,
			r,
			pendingKill(emptyPending(), 0.4),
		);
		expect(again.hints).toEqual([]);
		const next = pendingHints(
			again.hinted,
			r,
			pendingKill(emptyPending(), threshold("combat", 2)),
		);
		expect(next.hints).toEqual([{ ladder: "combat", rung: 2 }]);
	});

	test("again for a rung whose pending credit was lost and re-earned", () => {
		const r = record({ combat: threshold("combat", 1) - 0.1 });
		const kill = pendingKill(emptyPending(), 0.2);
		const lost = pendingHints(
			pendingHints({}, r, kill).hinted,
			r,
			emptyPending(),
		);
		expect(pendingHints(lost.hinted, r, kill).hints).toEqual([
			{ ladder: "combat", rung: 1 },
		]);
	});

	test("nothing pending short of the threshold", () => {
		const r = record({});
		expect(pendingHints({}, r, pendingKill(emptyPending(), 0.1)).hints).toEqual(
			[],
		);
		expect(pendingHints({}, r, emptyPending()).hints).toEqual([]);
	});

	test("the Commander page shows the pending rung on its ladder's row", () => {
		const r = record({ combat: threshold("combat", 2) - 0.1 });
		const html = commanderBody(ladderView(r, pendingKill(emptyPending(), 0.2)));
		expect(html).toContain("Green → Scrapper (dock to bank)");
		expect(commanderBody(ladderView(r, emptyPending()))).not.toContain(
			"dock to bank",
		);
	});
});

describe("the new mark", () => {
	const marks = markSteps({}, [{ ladder: "trade", from: 0, to: 1 }]);

	test("stands until the tab is opened and left", () => {
		const r = record({});
		const view = (m: typeof marks) => ladderView(r, emptyPending(), m);
		expect(view(marks).unseen).toBe(true);
		expect(viewMarks(marks, false)).toBe(marks);
		const open = viewMarks(marks, true);
		expect(view(open).unseen).toBe(false);
		expect(commanderBody(view(open))).toContain("data-live-ladder-new");
		expect(viewMarks(open, false)).toEqual({});
	});

	test("leaving clears seen marks while preserving steps still unseen", () => {
		expect(viewMarks({ combat: "seen", trade: "unseen" }, false)).toEqual({
			trade: "unseen",
		});
		const mixed = { combat: "seen", exploration: "unseen" } as const;
		expect(viewMarks(mixed, true)).toEqual({
			combat: "seen",
			exploration: "seen",
		});
	});
});

describe("every new word is one the voices can say", () => {
	test("all 27 rung names and the ladder names, in both voices", () => {
		const words = [...LADDERS, ...LADDERS.flatMap((l) => RUNG_NAMES[l])].join(
			". ",
		);
		expect(textToTokens(words).unknown).toEqual([]);
		for (const voice of ["af_nicole", "bm_lewis"] as const)
			expect(textToIpa(words, voice).unknown).toEqual([]);
	});
});
