import { escapeHtml as esc } from "./escape-html";
import { HULL_SPECS, PURCHASABLE_HULL_IDS, type HullId } from "./hull";
import {
	GATES,
	LADDERS,
	type Ladder,
	type LadderRecord,
	type PendingCredit,
	RUNG_NAMES,
	TOP_RUNG,
	TOP_RUNGS,
	gateRefusal,
	rungsOf,
	rungOf,
} from "./ladder";
import { LEGACY_MODULES } from "./module-identities";

/** One ladder's climb in one bank. */
export interface RungStep {
	ladder: Ladder;
	from: number;
	to: number;
}

/** What one bank did that the pilot is told about. */
export interface RungNotice {
	steps: readonly RungStep[];
	capstone: boolean;
}

/** Every ladder whose rung rose between two records. */
export const rungSteps = (
	before: LadderRecord,
	after: LadderRecord,
): RungStep[] => {
	const was = rungsOf(before);
	const now = rungsOf(after);
	return LADDERS.filter((l) => now[l] > was[l]).map((ladder) => ({
		ladder,
		from: was[ladder],
		to: now[ladder],
	}));
};

/** The notice a bank earns, or `null` when it moved no rung and set no
 *  capstone. */
export const rungNotice = (
	before: LadderRecord,
	after: LadderRecord,
): RungNotice | null => {
	if (before === after) return null;
	const steps = rungSteps(before, after);
	const capstone = before.capstoneAt === null && after.capstoneAt !== null;
	return steps.length > 0 || capstone ? { steps, capstone } : null;
};

const isHull = (name: string): name is HullId =>
	Object.hasOwn(HULL_SPECS, name);

const onSale = (name: string): boolean =>
	isHull(name)
		? (PURCHASABLE_HULL_IDS as readonly string[]).includes(name)
		: Object.hasOwn(LEGACY_MODULES, name);

const label = (name: string): string =>
	isHull(name) ? `${name[0].toUpperCase()}${name.slice(1)} hull` : name;

/** The hulls and equipment on sale whose gate this step opened. */
export const unlockedBy = ({ ladder, from, to }: RungStep): string[] =>
	Object.keys(GATES)
		.filter(
			(name) =>
				onSale(name) &&
				gateRefusal(name, { ...TOP_RUNGS, [ladder]: from }) !== null &&
				gateRefusal(name, { ...TOP_RUNGS, [ladder]: to }) === null,
		)
		.map(label);

export const NOTHING_NEW = "Nothing new to buy yet";
export const TOP_OF_LADDER = "The highest rating on this ladder";
export const ALL_AT_TOP = "All three ratings at their highest";

const title = (ladder: Ladder): string =>
	`${ladder[0].toUpperCase()}${ladder.slice(1)}`;

/** The docked console's notice. It holds no control, so it blocks none. */
export function rungNoticeBody(notice: RungNotice): string {
	const steps = notice.steps
		.map((step) => {
			const { ladder, from, to } = step;
			const unlocks = unlockedBy(step);
			const opens = unlocks.length
				? `Now on sale: ${unlocks.join(", ")}`
				: NOTHING_NEW;
			const top =
				to >= TOP_RUNG ? `<p data-live-rung-top>${TOP_OF_LADDER}</p>` : "";
			return `<div data-live-rung-step="${ladder}"><p><b>${title(ladder)} rating</b> ${esc(RUNG_NAMES[ladder][from])} → <strong>${esc(RUNG_NAMES[ladder][to])}</strong></p><p data-live-rung-unlocks>${esc(opens)}</p>${top}</div>`;
		})
		.join("");
	const capstone = notice.capstone
		? `<p data-live-rung-capstone>${ALL_AT_TOP}</p>`
		: "";
	return `<aside class="lc-rung-notice" data-live-rung-notice role="status">${steps}${capstone}</aside>`;
}

export const RUNG_NOTICE_STYLE = `
.lc-rung-notice { flex: none; margin-top: 8px; padding: 8px 14px; border: 1px solid #e5aa52; background: rgba(70, 36, 8, .75); color: #ffe1a9; font-size: 12px; display: flex; flex-wrap: wrap; gap: 4px 32px; }
.lc-rung-notice p { margin: 2px 0; }
.lc-rung-notice strong { color: #fff0c9; }
.lc-rung-new { margin-left: 6px; color: #7fe0a0; font-size: 10px; letter-spacing: .08em; font-style: normal; }
`;

/** Each ladder's credit earned since the last dock. Trade banks at once. */
export const pendingCredit = (
	pending: PendingCredit,
): Record<Ladder, number> => ({
	combat: pending.combat,
	trade: 0,
	exploration: pending.systems.length + (pending.kinds?.length ?? 0),
});

/** The rung banked plus pending credit would reach, where that is higher. */
export const pendingRungs = (
	record: LadderRecord,
	pending: PendingCredit,
): Partial<Record<Ladder, number>> => {
	const rungs = rungsOf(record);
	const credit = pendingCredit(pending);
	return Object.fromEntries(
		LADDERS.filter((l) => credit[l] > 0).flatMap((ladder) => {
			const rung = rungOf(ladder, record.banked[ladder] + credit[ladder]);
			return rung > rungs[ladder] ? [[ladder, rung]] : [];
		}),
	);
};

export type HintedRungs = Readonly<Partial<Record<Ladder, number>>>;

/** The pending rungs not yet hinted, and what now counts as hinted. A rung
 *  that is no longer pending is forgotten, so earning it again hints again. */
export const pendingHints = (
	hinted: HintedRungs,
	record: LadderRecord,
	pending: PendingCredit,
): { hints: { ladder: Ladder; rung: number }[]; hinted: HintedRungs } => {
	const reach = pendingRungs(record, pending);
	const hints = LADDERS.flatMap((ladder) => {
		const rung = reach[ladder];
		return rung !== undefined && rung > (hinted[ladder] ?? 0)
			? [{ ladder, rung }]
			: [];
	});
	return { hints, hinted: reach };
};

export const pendingHintText = (ladder: Ladder, rung: number): string =>
	`${title(ladder)} rating pending: ${RUNG_NAMES[ladder][rung]}. Dock to bank it.`;

/** Rungs stepped this session that the Commander tab still marks `new`. */
export type RungMarks = Readonly<Partial<Record<Ladder, "unseen" | "seen">>>;

export const markSteps = (
	marks: RungMarks,
	steps: readonly RungStep[],
): RungMarks =>
	steps.length
		? {
				...marks,
				...Object.fromEntries(steps.map((s) => [s.ladder, "unseen"])),
			}
		: marks;

/** Opening the tab sees every mark; leaving it drops the seen ones, so a mark
 *  is readable for the whole of the first visit. */
export const viewMarks = (marks: RungMarks, viewing: boolean): RungMarks => {
	const stale = LADDERS.some((l) => marks[l] === (viewing ? "unseen" : "seen"));
	if (!stale) return marks;
	const next: Partial<Record<Ladder, "unseen" | "seen">> = {};
	for (const ladder of LADDERS) {
		const mark = marks[ladder];
		if (mark && viewing) next[ladder] = "seen";
		else if (mark === "unseen") next[ladder] = mark;
	}
	return next;
};
