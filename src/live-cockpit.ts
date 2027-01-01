import type { CommsPageReading } from "./comms-page";
import {
	COMMS_CONTROLS,
	COMMS_STYLE,
	CommsPageView,
	commsBody,
	commsControl,
	commsWalk,
	scrollStep,
} from "./comms-page-view";
import { range } from "./units";
import { wreckCueMarkup, WRECK_CUE_STYLE, type WreckCue } from "./scanner-view";
import {
	boardBody,
	REQUESTS_STYLE,
	ageText,
	requestCue,
	type RequestsView,
	journalBody,
	requestsPageKey,
} from "./requests-view";
import {
	RELAY_CUE_STYLE,
	type RelayCue,
	relayCueKey,
	relayCueMarkup,
} from "./relay-cue";
import {
	type HeadLook,
	NAV_FILTER_KINDS,
	type NavFilter,
	type NavRow,
	type ScannerContact,
	cockpitView,
} from "./cockpit";
import type { DockPhase } from "./dock-session";
import type { TaskGroup } from "./commands";
import { CONTROLS, type ControlsCatalogue } from "./controls-catalogue";
import {
	type ControlsAction,
	controlsBody,
	controlsTreeMarkup,
	focusAfterFold,
	groupFocusId,
	rowFocusId,
	toggleGroup,
} from "./controls-reference";
import { padHintFor } from "./key-names";
import type { ScanConsoleReadout } from "./carrier-scan";
import type { DuelConsoleReadout } from "./duel-hud";
import {
	isYardActionType,
	type HullOffer,
	type StationAction,
} from "./station-commerce";
import type { HullId } from "./hull";
import type { HoldBids, HoldSummary } from "./hold";
import { escapeHtml } from "./escape-html";
import { outfittingBody } from "./outfitting-view";
import type { OutfittingScreen } from "./outfitting";
import { encodeHullPress } from "./yard-order";
import { yardTermsText } from "./yard-terms";
import { HOLD_STYLE, holdBody } from "./hold-view";
import {
	LADDER_STYLE,
	type LadderView,
	commanderBody,
	ladderViewKey,
} from "./ladder-view";
import { RUNG_NOTICE_STYLE, type RungNotice, rungNoticeBody } from "./rung-up";
import type {
	ConsoleEquipmentScreen,
	ConsoleMarketRow,
	StationConsoleTab,
} from "./station-console";
import {
	entrustedClause,
	marketDisplayValues,
	SHELF_MAX_TITLE,
} from "./station-console";
import { LANE_WAIT_REASON, withLaneWait } from "./docking-director";
import type { LaneRefusal } from "./station-traffic";
import { FIRST_DAY_STEPS, type FirstDayStepId } from "./first-day";
import {
	type FocusCursor,
	NO_FOCUS,
	focusedItem,
	keepFocusAmong,
	moveFocus,
	refreshFocus,
	setFocus,
} from "./panel-focus";

export type RightTab =
	| "Flight"
	| "Drive"
	| "Hold"
	| "Commander"
	| "Controls"
	| "Tuning";

/**
 * The docked consoles' words for a held launch (#314). **SHIP, not CARRIER**:
 * the keys keep the consequence model's word, and the player reads a ship —
 * a `carrier` is also a capital hull on the roster. The reason is
 * `LANE_WAIT_REASON`'s, the glass's own spelling, so the console and the
 * arrival wait cannot word one refusal two ways (#521).
 */
export const LAUNCH_HOLD_NOTICE: Readonly<Record<LaneRefusal, string>> =
	Object.fromEntries(
		Object.entries(LANE_WAIT_REASON).map(([refusal, reason]) => [
			refusal,
			`LAUNCH HELD — ${reason.toUpperCase()}`,
		]),
	) as Record<LaneRefusal, string>;

/** Why REVIEW QUOTE is disabled, in the pilot's words; null when it is pressable. */
export function refineryQuoteBlock(
	view: Pick<RefineryConsole, "saving" | "online" | "ore">,
): string | null {
	if (view.saving) return "Saving: the quote returns when the save finishes.";
	if (!view.online)
		return "Processing is offline at this refinery: quotes return when it restarts.";
	if (!view.ore.length) return "No ore is aboard to quote.";
	return null;
}

/** A held launch's notice: the reason, then Traffic's estimate when it has
 *  one (#521). Keyed into the value key, so the figure re-renders as it runs
 *  down rather than freezing at the first frame's. */
export function launchHoldText(hold: LiveCockpitState["launchHold"]): string {
	if (!hold) return "";
	return withLaneWait(LAUNCH_HOLD_NOTICE[hold.refusal], hold.waitS);
}

const RIGHT_TABS: readonly RightTab[] = [
	"Flight",
	"Drive",
	"Hold",
	"Commander",
	"Controls",
	"Tuning",
];

/**
 * The left console's tabs.
 *
 * `Galaxy Map` sits here rather than being its own surface because
 * `galaxy-map.md` §1 ratified it as "a tab on the left Navigation console. Not
 * a full-screen mode, not a fifth panel, not an application" — #70's rule that
 * a screen answers *which wall or which tab*, never *which application*.
 */
export type LeftTab =
	| "Navigation"
	| "Sweep"
	| "Galaxy Map"
	| "Communications"
	| "Journal"
	| "First day";
const LEFT_TABS: readonly LeftTab[] = [
	"Navigation",
	"Sweep",
	"Galaxy Map",
	"Communications",
	"Journal",
	"First day",
];

export interface SweepPanel {
	site?: { id: string; name: string; range: string };
	fitted: boolean;
	status: string;
	refusal: string | null;
	charging: boolean;
	rows: { id: string; label: string; region: string; age: string }[];
}

export function sweepBody(sweep: SweepPanel | undefined): string {
	const action = sweep?.fitted
		? `<button class="lc-station-action" type="button" data-live-sweep-action ${sweep.refusal || sweep.charging ? "disabled" : ""}>SWEEP</button>`
		: "";
	const site = sweep?.site;
	const target = site
		? `<button type="button" class="lc-station-action" data-live-nav-target="${escapeHtml(site.id)}">TARGET · ${escapeHtml(site.name)} · ${escapeHtml(site.range)}</button>`
		: "";
	const rows = (sweep?.rows ?? [])
		.map(
			(row) =>
				`<li data-live-sweep-region="${escapeHtml(row.id)}"><h3>${escapeHtml(row.label)}</h3><p>${escapeHtml(row.region)}</p><small>OWN SENSORS · ${escapeHtml(row.age)}</small></li>`,
		)
		.join("");
	return `<div class="lc-panel-body" data-live-sweep><div class="lc-rail"><b>REGIONS</b><span>OWN SENSORS</span><span>NO DRIVE COST</span></div><div class="lc-panel-copy">${action}<p data-live-sweep-status>${escapeHtml(sweep?.refusal ?? sweep?.status ?? "Long-Range Scanner required")}</p>${target}<p>Regions to search. Fly close to identify a contact.</p><ul class="lc-sweep-list">${rows || "<li>No saved regions in this system.</li>"}</ul></div></div>`;
}

/** What the First day tab shows (#408), all of it derived by `first-day.ts`. */
export interface FirstDayPanel {
	current: FirstDayStepId;
	text: string;
	stationLine: string | null;
	consoleLine: string | null;
	controls: { keyboard: string; controller: string };
	eject: string | null;
}

export interface LiveCockpitState {
	courier?: boolean;
	wreck?: WreckCue | null;
	requests?: RequestsView;
	firstDay?: FirstDayPanel;
	visible: boolean;
	dockPhase: DockPhase;
	headLook: HeadLook;
	leftTab: LeftTab;
	sweep?: SweepPanel;
	rightTab: RightTab;
	contacts: ScannerContact[];
	navRows: NavRow[];
	navFilter: NavFilter;
	systemName: string;
	targetId: string | null;
	targetName: string | null;
	target: string;
	targetBearingDeg: number | null;
	mode: string;
	throttle: string;
	speed: string;
	assist: string;
	charge: string;
	legalStatus: string;
	hails: string;
	duel: DuelConsoleReadout | null;
	scan: ScanConsoleReadout | null;
	comms: CommsPageReading | null;
	clearance: string;
	relay?: RelayCue | null;
	tuning: string;
	stationConsole: {
		label: string;
		tab: StationConsoleTab;
		market: readonly ConsoleMarketRow[];
		equipment: ConsoleEquipmentScreen;
		outfitting?: OutfittingScreen;
		shipyard: {
			flown: HullId;
			offers: readonly HullOffer[];
			projectHtml?: string;
		} | null;
		credits: number;
		hold: HoldSummary;
		message: string | null;
		serviceNotice?: string | null;
		cargo: readonly string[];
		ownedEquipment: readonly string[];
		recoveredFittings?: readonly {
			id: string;
			tonnes: number;
			index: number;
			priceCr: number;
			locked: { ladder: string; rung: number; name: string } | null;
			owned: boolean;
		}[];
		fuelLy: number;
		fuelCapacityLy: number;
		refinery?: RefineryConsole | null;
		revision: number;
	} | null;
	hold: HoldSummary;
	holdBids: HoldBids;
	ladders: LadderView;
	rungNotice?: RungNotice | null;
	launchHold: { refusal: LaneRefusal; waitS: number | null } | null;
}

const LEFT_READOUT = `<div class="lc-readout"><span><b>SCANNER RANGE</b><em>10,000 km</em></span><span><b>CONTACTS</b><em data-live-contact-count></em></span><span><b>STANDING</b><em data-live-legal-status></em></span></div>`;

/** One queued job's row on the Refinery tab. */
export interface RefineryJobRow {
	id: number;
	good: string;
	tonnes: number;
	product: string;
	output: string;
	status: string;
	workLeft: number;
	percent: number;
}

/** The Refinery tab's whole view (node #1195). */
export interface RefineryConsole {
	view: "submit" | "jobs";
	online: boolean;
	saving: boolean;
	notice: string | null;
	ore: readonly { good: string; tonnes: number }[];
	selected: string;
	tonnes: number;
	quote: {
		good: string;
		tonnes: number;
		product: string;
		output: string;
		fee: string;
		position: number;
		workS: number;
		stale: boolean;
	} | null;
	jobs: readonly RefineryJobRow[];
	queueCount: number;
	collectable: readonly {
		product: string;
		text: string;
		units: number;
		finished: boolean;
	}[];
	pooled: readonly { product: string; text: string }[];
}

export interface LiveCockpitCallbacks {
	onSweep?: () => void;
	onComms?: (kind: "view" | "person" | "reply", id: string) => void;
	onRequestAction?: (action: string, id: string) => void;
	onRightTab: (tab: RightTab) => void;
	onLeftTab: (tab: LeftTab) => void;
	onNavFilter: (filter: NavFilter, source: "chip" | "query") => void;
	onSelectTarget: (id: string) => void;
	onStationTab: (tab: StationConsoleTab) => void;
	onRefineryCollect?: (product: string) => void;
	onRefineryAction?: (
		action: "view-submit" | "view-jobs" | "quote" | "submit",
	) => void;
	onRefineryGood?: (good: string) => void;
	onRefineryTonnes?: (tonnes: number) => void;
	onStationAction: (action: StationAction["type"], name: string) => void;
	onConsolePress?: () => void;
	onOutfittingSelect?: (kind: "slot" | "candidate", name: string) => void;
	onLaunch: () => void;
	onCancelLaunch: () => void;
	onRebindRow: (command: string) => void;
	onControlsAction: (action: ControlsAction) => void;
	onChartHost: (host: HTMLElement | null) => void;
	onHover?: () => void;
}

interface CockpitElements {
	requestAges: HTMLElement[];
	director: HTMLElement | null;
	leftPanelCopy: HTMLElement | null;
	rightPanelCopy: HTMLElement | null;
	contactCount: HTMLElement | null;
	legalStatus: HTMLElement | null;
	hails: HTMLElement | null;
	assistReadout: HTMLElement | null;
	chargeReadout: HTMLElement | null;
	duel: HTMLElement | null;
	duelFore: HTMLElement | null;
	duelAft: HTMLElement | null;
	duelHull: HTMLElement | null;
	duelBank: HTMLElement | null;
	duelHeat: HTMLElement | null;
	scanReadout: HTMLElement | null;
	scanName: HTMLElement | null;
	scanRegistry: HTMLElement | null;
	scanStanding: HTMLElement | null;
	scanManifest: HTMLElement | null;
	scanAge: HTMLElement | null;
	relayCue: HTMLElement | null;
	navList: HTMLElement | null;
	navQuery: HTMLInputElement | null;
	arrow: HTMLElement | null;
	launchNotices: HTMLElement[];
}

const STYLE_ID = "seelite-live-cockpit-style";

function navEta(seconds: number | null) {
	if (seconds === null) return "—";
	if (seconds < 90) return `${seconds.toFixed(0)}s`;
	if (seconds < 5_400) return `${(seconds / 60).toFixed(1)}m`;
	if (seconds < 172_800) return `${(seconds / 3_600).toFixed(1)}h`;
	return `${(seconds / 86_400).toFixed(0)}d`;
}

const STYLE = `${REQUESTS_STYLE}${HOLD_STYLE}${LADDER_STYLE}${RUNG_NOTICE_STYLE}${RELAY_CUE_STYLE}${WRECK_CUE_STYLE}${COMMS_STYLE}
#live-cockpit { position: fixed; inset: 0; z-index: 4; pointer-events: none; color: #c8e7f7; font: 12px/1.35 Menlo, monospace; text-shadow: 0 0 8px rgba(0, 0, 0, .92); }
#live-cockpit[data-live-active="false"] { display: none; }
#live-cockpit * { box-sizing: border-box; }
.lc-director { position: absolute; top: 38%; left: 50%; width: 172px; transform: translate(-50%, -50%); color: #ffe0a2; text-align: center; }
#live-cockpit[data-live-target-director="false"] .lc-director { display: none; }
.lc-director::before { content: ""; display: block; width: 66px; height: 66px; margin: 0 auto 8px; border: 2px solid currentColor; border-radius: 50%; box-shadow: 0 0 18px currentColor; }
.lc-target-arrow { position: absolute; left: 50%; top: 21px; color: #ffe0a2; font-size: 24px; line-height: 1; transform: rotate(var(--target-bearing)) translateX(48px); transform-origin: 0 50%; }
.lc-panel { display: none; position: absolute; inset: 7% 8% 12%; overflow: auto; padding: 20px 30px; border: 1px solid rgba(229, 170, 82, .9); border-radius: 8px; background: linear-gradient(104deg, rgba(46, 18, 5, .96), rgba(12, 8, 6, .93)); box-shadow: inset 0 0 68px rgba(231, 123, 31, .17), 0 0 28px rgba(227, 133, 39, .15); color: #ffd48c; pointer-events: auto; }
#live-cockpit[data-live-head-look="left"] .lc-panel[data-live-panel="left"], #live-cockpit[data-live-head-look="right"] .lc-panel[data-live-panel="right"] { display: block; }
#live-cockpit[data-live-head-look="left"] .lc-director, #live-cockpit[data-live-head-look="right"] .lc-director { opacity: .12; }
.lc-panel header { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; padding-bottom: 11px; border-bottom: 2px solid #e5aa52; }
.lc-panel h2 { margin: 0; color: #ffe1a9; font-size: 18px; letter-spacing: .1em; }
.lc-panel header small { color: #cb8c51; }
.lc-tabs { display: flex; gap: 7px; margin: 12px 0; border-bottom: 1px solid rgba(229, 170, 82, .55); }
.lc-tab { border: 0; border-bottom: 2px solid transparent; background: transparent; color: #d49352; cursor: pointer; font: inherit; font-size: 11px; letter-spacing: .05em; padding: 7px 10px; }
.lc-tab[aria-selected="true"] { border-color: #ffe0a2; color: #fff0c9; background: rgba(223, 122, 20, .18); }
.lc-panel-body { display: grid; grid-template-columns: minmax(135px, .42fr) 1fr; gap: 18px; min-height: 240px; }
/* The chart tab takes the panel's whole height. Left as a block panel the
   chart sat at its 300px minimum with half the console empty below it — every
   check green and a third of the surface wasted. */
#live-cockpit[data-live-head-look="left"][data-live-left-view="Galaxy Map"] .lc-panel[data-live-panel="left"] { display: flex; flex-direction: column; }
.lc-panel-body[data-live-chart-body] { grid-template-columns: 1fr; flex: 1 1 auto; min-height: 0; }
.lc-panel-body.lc-hold-body { grid-template-columns: 1fr; }
.lc-panel-body.lc-ladders-body { grid-template-columns: 1fr; }
.lc-rail { display: grid; align-content: start; gap: 8px; padding: 14px 12px; border-right: 1px solid rgba(229, 170, 82, .42); color: #e9a766; font-size: 11px; }
.lc-rail b { color: #ffe1a9; letter-spacing: .08em; }
.lc-rail em { display: block; color: #fff0c9; font-style: normal; letter-spacing: .05em; }
.lc-rail button { border: 0; padding: 0; background: transparent; color: inherit; cursor: pointer; font: inherit; text-align: left; letter-spacing: .05em; }
.lc-rail button:hover { color: #fff0c9; }
.lc-panel-copy { display: grid; align-content: start; gap: 12px; padding: 14px 2px; }
.lc-panel-copy h3, .lc-panel-copy p { margin: 0; }
.lc-panel-copy h3 { color: #ffe1a9; font-size: 15px; letter-spacing: .08em; }
.lc-panel-copy p { max-width: 48ch; color: #ffdcb0; line-height: 1.6; }
.lc-readout { display: grid; gap: 6px; color: #f5bd78; font-size: 11px; }
.lc-readout span { display: flex; justify-content: space-between; gap: 12px; padding-bottom: 4px; border-bottom: 1px solid rgba(229, 170, 82, .34); }
/* The Controls tab (#372): a header line, then a two-level tree of task groups.
   The body is replaced wholesale, so these rules own the whole panel width. */
.lc-panel-body.lc-controls { display: flex; flex-direction: column; gap: 10px; }
.lc-controls-head { display: flex; flex-wrap: wrap; gap: 4px 16px; color: #f5bd78; font-size: 11px; }
.lc-controls-head b { color: #ffe1a9; letter-spacing: .08em; }
/* #381 S3's band: what the stored layout could not do. Amber rather than
   red - hud-and-scanner.md §4 owns red as *refusal*, and every one of these is
   a thing the player can still act on. */
.lc-controls-notices { display: grid; gap: 2px; margin: 6px 0; padding: 6px 10px; list-style: none; border-left: 2px solid #f5bd78; background: rgba(245,189,120,.08); }
.lc-controls-notice { color: #ffd9a0; font-size: 11px; line-height: 1.45; }
.lc-controls-tree { display: grid; gap: 1px; }
.lc-controls-group { display: flex; justify-content: space-between; width: 100%; margin-top: 8px; padding: 5px 6px; border: 0; border-bottom: 1px solid rgba(229, 170, 82, .55); background: rgba(223, 122, 20, .12); color: #ffe1a9; cursor: pointer; font: inherit; letter-spacing: .1em; text-align: left; }
.lc-controls-group:hover { color: #fff0c9; }
.lc-controls-group small { color: #cb8c51; }
/* The settings door (#369 D12). **Deliberately quieter than a group header**,
   which is what it inherited when it had no rule of its own: unstyled it drew
   a full-width bar and read as the most important thing on the tab, which a
   door out of a reference is not. Right-aligned and narrow, so it reads as a
   way out rather than as a section of the list it sits above. */
.lc-controls-door { display: block; margin: 0 0 4px auto; padding: 3px 10px; border: 1px solid rgba(139, 168, 209, .35); border-radius: 3px; background: transparent; color: #8ba8d1; cursor: pointer; font: inherit; letter-spacing: .08em; }
.lc-controls-door:hover { color: #cfe3ff; border-color: rgba(139, 168, 209, .6); }
.lc-controls-row { display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr) minmax(0, 1.2fr); gap: 2px 14px; align-items: baseline; padding: 3px 6px; border-bottom: 1px solid rgba(229, 170, 82, .18); font-size: 11px; }
.lc-controls-name { color: #ffdcb0; }
.lc-controls-keys { display: flex; flex-wrap: wrap; gap: 4px; }
.lc-controls-keys kbd, .lc-controls-keys em { padding: 0 5px; border: 1px solid rgba(229, 170, 82, .6); border-radius: 3px; color: #fff0c9; font: inherit; font-style: normal; }
/* A key bound on another layout (node #382): its mark sits beside the kbd, not
   in it, so the key still reads as the character it was recorded with. The
   door's blue rather than amber or red - it is attribution, not a fault. */
.lc-controls-recorded { display: inline-flex; align-items: baseline; gap: 2px; }
.lc-controls-mark { color: #8ba8d1; font-size: 9px; font-style: normal; }
.lc-controls-note { color: #cb8c51; font-size: 10px; }
@media (max-width: 600px) { .lc-controls-row { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); font-size: 10px; } .lc-controls-note { grid-column: 1 / -1; } }
.lc-nav-filters { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.lc-chip { border: 1px solid rgba(229, 170, 82, .5); border-radius: 3px; padding: 4px 9px; background: transparent; color: #d49352; cursor: pointer; font: inherit; font-size: 10px; letter-spacing: .08em; }
.lc-chip[aria-pressed="true"] { border-color: #ffe0a2; background: rgba(223, 122, 20, .26); color: #fff0c9; }
.lc-nav-query { flex: 1 1 96px; min-width: 84px; border: 1px solid rgba(229, 170, 82, .5); border-radius: 3px; padding: 4px 7px; background: rgba(8, 5, 3, .6); color: #ffe1a9; font: inherit; font-size: 11px; }
.lc-nav-list { display: grid; gap: 2px; margin: 0; padding: 0; list-style: none; max-height: 234px; overflow: auto; }
/* https://github.com/jcfischer/seelite/issues/1234 - a populated charted field
   puts 596 rows in this list and the panel shows six. Skipping the layout and
   paint of the rows outside it is 4.7 ms of frame the list used to spend on
   rows no pilot can see.
   A contained row paints at the second rendering opportunity after it is
   inserted, not on the tick its text is written: the panel's first painted
   frame carries the rows, a same-tick DOM read of it does not. */
.lc-nav-list > li { content-visibility: auto; contain-intrinsic-size: auto 45px; }
.lc-sweep-list { display: grid; gap: 12px; margin: 0; padding: 0; list-style: none; max-height: 280px; overflow: auto; }
.lc-sweep-list li { padding: 10px 12px; border-left: 3px solid #c39a60; background: #a0743012; }
.lc-sweep-list small { color: #bfa57c; }
.lc-nav-row { display: grid; grid-template-columns: 1fr auto auto; gap: 3px 10px; width: 100%; border: 0; border-bottom: 1px solid rgba(229, 170, 82, .22); padding: 5px 6px; background: transparent; color: #ffdcb0; cursor: pointer; font: inherit; font-size: 11px; text-align: left; }
.lc-nav-row:not(:disabled):hover { background: rgba(223, 122, 20, .14); }
.lc-nav-row:disabled { cursor: default; opacity: .65; }
.lc-nav-detail { grid-column: 1 / -1; color: #e7b77d; font-size: 10px; line-height: 1.4; }
.lc-nav-row[aria-current="true"] { background: rgba(223, 122, 20, .3); color: #fff0c9; }
/* The pad's cursor. A ring *and* a wash rather than a ring alone: a 2px amber
   outline on an amber console was the principal's first finding on the flown
   leg — it does not read, least of all on a nav row that already carries
   aria-current's fill. The wash is cool where every other highlight here is
   warm, so the two answer their different questions in different colours:
   which row is selected, and which row the pad would act on next. #283. */
[data-live-focus="true"] {
  outline: 2px solid #9fe8ff; outline-offset: 2px; border-radius: 3px;
  /* The wash is an inset shadow, not a background. Written as a background it
     needed !important to win, and winning is exactly wrong: it replaced
     aria-current's amber fill on a row that is both selected and ringed —
     the one row this comment's "two highlights, two questions" is about. A
     shadow layers over the fill instead of fighting it for one property. */
  box-shadow: 0 0 12px rgba(120, 210, 255, .55),
    inset 0 0 0 100vmax rgba(96, 200, 255, .22);
}
/* Which surface the pad is on. Same cool family as the ring, on the panel's own
   border, so "the d-pad is walking this one" is answerable without pressing
   anything. */
[data-live-pad-scope="true"] { border-color: #9fe8ff !important; box-shadow: inset 0 0 68px rgba(231, 123, 31, .17), 0 0 22px rgba(120, 210, 255, .4); }
.lc-pad-hint { margin-top: 8px; color: #9fe8ff; font-size: 10px; letter-spacing: .05em; opacity: .85; }
.lc-nav-row i { color: #cb8c51; font-style: normal; }
.lc-nav-row em { color: #f5bd78; font-style: normal; }
.lc-nav-empty { padding: 10px 6px; color: #cb8c51; font-size: 11px; }
.lc-chart-host[data-live-chart-error]::after { content: "CHART UNAVAILABLE — reload"; position: absolute; inset: 0; display: grid; place-content: center; color: #ffb0a2; letter-spacing: .08em; }
.lc-chart-host { position: relative; min-height: 300px; height: 100%; border: 1px solid rgba(229, 170, 82, .34); border-radius: 4px; overflow: hidden; background: #05080d; }
.lc-station-console { display: none; position: absolute; inset: 0; overflow: auto; padding: 20px 30px; background: linear-gradient(104deg, #2e1205, #0c0806); box-shadow: inset 0 0 68px rgba(231, 123, 31, .17); color: #ffd48c; pointer-events: auto; }
#live-cockpit[data-live-docked="true"][data-live-head-look="forward"] .lc-station-console { display: flex; flex-direction: column; }
#live-cockpit[data-live-docked="true"] .lc-director { display: none; }
.lc-station-console header { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; padding-bottom: 11px; border-bottom: 2px solid #e5aa52; }
.lc-station-console h2 { margin: 0; color: #ffe1a9; font-size: 18px; letter-spacing: .1em; }
.lc-station-console header small { color: #cb8c51; }
.lc-station-market { flex: 1; overflow: auto; margin-top: 8px; padding-right: 6px; }
.lc-station-row { display: grid; grid-template-columns: minmax(120px, 1.4fr) 1fr 1fr auto; gap: 10px; align-items: baseline; padding: 3px 2px; border-bottom: 1px solid rgba(229, 170, 82, .22); font-size: 11px; }
.lc-station-row[data-live-listed="false"] { color: #8d7057; }
/* §5.6 gave the market a fifth cell — GOOD, BUY, SELL, SHELF, ACTION — and #473 D10 a
 * sixth, HELD, before ACTION; the
 * shared four-column rule above is what the equipment list still wants. Without
 * this the ACTION button wrapped onto a second grid line in every listed row and
 * in the header, which no probe sees because a wrapped button is still a button:
 * The check that does exist is tests/live-cockpit.test.ts's row-arity row: it reads this
 * rule back as six tracks and the row templates as six spans, and holds the shared rule
 * at four. A seventh cell beside six tracks would wrap the price into the name's column,
 * and a wrapped button is still a button, so no probe would see it. (No backticks here:
 * this comment lives inside the stylesheet's template literal.) 
*/
.lc-station-market .lc-station-row { grid-template-columns: minmax(120px, 1.4fr) 1fr 1fr 1.2fr .7fr auto; }
.lc-station-head { position: sticky; top: 0; color: #d8833b; border-bottom-width: 2px; letter-spacing: .08em; background: #150a03; }
.lc-station-cell { text-align: right; }
.lc-station-delta { margin-left: 5px; color: #f0b05e; }
.lc-station-max { color: #ffe1a9; font-weight: normal; letter-spacing: .06em; cursor: help; }
.lc-station-section { margin: 14px 0 6px; color: #cb8c51; font-size: 11px; letter-spacing: .08em; }
.lc-station-equipment { flex: 1; overflow: auto; margin-top: 8px; }
.lc-outfitting { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 7px; font-size: 11px; }
.lc-outfit-panes { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; flex: 1; min-height: 0; }
.lc-outfit-panes > section { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
.lc-outfitting h3 { margin: 4px 0 7px; color: #d8833b; font-size: 10px; letter-spacing: .1em; }
.lc-outfit-scroll { overflow-y: auto; min-height: 0; scrollbar-width: thin; }
.lc-outfit-slot { display: grid; grid-template-columns: 1fr auto; align-items: center; border-bottom: 1px solid #754421; padding: 3px; gap: 4px; }
.lc-outfit-pick { display: flex; flex-direction: column; gap: 3px; text-align: left; border: 1px solid transparent; background: transparent; color: #ffe1a9; font: inherit; padding: 6px; cursor: pointer; min-width: 0; }
.lc-outfit-pick small { color: #c19667; font-size: 9px; }
.lc-outfit-pick b { font-weight: 500; }
.lc-outfit-pick:disabled { opacity: .55; cursor: default; }
.lc-outfit-pick:hover, .lc-outfit-pick:focus-visible { border-color: #d8833b; outline: none; }
.lc-outfit-slot[data-selected="true"], .lc-outfit-stock[data-selected="true"] { background: #67381155; box-shadow: inset 2px 0 #f4b362; }
.lc-outfit-stock { width: 100%; border-bottom: 1px solid #754421; }
.lc-outfit-stock b { display: flex; justify-content: space-between; gap: 8px; width: 100%; }
.lc-outfit-stock em { white-space: nowrap; font-style: normal; }
.lc-outfit-preview { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; border: 1px solid #8d5529; background: #150a03; padding: 8px; }
.lc-outfit-preview > small { color: #c19667; }
.lc-outfit-deltas { display: flex; gap: 14px; flex-wrap: wrap; font-size: 10px; color: #c19667; }
.lc-outfit-deltas b { color: #ffe1a9; }
.lc-outfit-deltas i { font-style: normal; color: #fff4dc; }
.lc-fitting-library { color: #ffe1a9; border-top: 1px solid #754421; padding: 4px; }
.lc-fitting-library summary { cursor: pointer; }
.lc-fitting-library[open] { flex: 1; overflow: auto; }
.lc-outfitting:has(.lc-fitting-library[open]) > :is(.lc-outfit-panes,.lc-outfit-preview) { display: none; }
seelite-fitting-browser { display: block; margin-top: 8px; }
seelite-fitting-browser select { background: #150a03; color: #ffe1a9; border: 1px solid #8d5529; font: inherit; padding: 4px; }
seelite-fitting-browser > div { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
seelite-fitting-browser p { white-space: pre-line; line-height: 1.5; }
.lc-outfit-services { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; font-size: 9px; color: #c19667; }
.lc-outfit-fuel > div { display: flex; flex-direction: column; gap: 3px; padding: 6px; color: #ffe1a9; }
.lc-outfit-fuel small { color: #c19667; font-size: 9px; }
.lc-outfit-fuel b { font-weight: 500; }
/* A fixed action column: each row is its own grid, so BUY, OWNED and LOCKED at their own widths moved the price column (#564). */
.lc-station-equipment .lc-station-row { grid-template-columns: minmax(120px, 1.4fr) 1fr 1fr 64px; }
.lc-station-equipment .lc-station-row > :nth-child(4) { justify-self: end; }
.lc-station-action { border: 1px solid rgba(229, 170, 82, .52); border-radius: 3px; padding: 2px 6px; background: rgba(223, 122, 20, .16); color: #ffe1a9; cursor: pointer; font: inherit; font-size: 10px; }
.lc-station-action:hover { background: rgba(223, 122, 20, .32); }
.lc-refinery { flex: 1; overflow: auto; margin-top: 8px; }
.lc-refinery-columns { display: grid; grid-template-columns: minmax(240px, 1fr) 1.2fr; gap: 24px; align-items: start; }
.lc-refinery label { display: block; margin-bottom: 10px; }
.lc-refinery label span { display: block; color: #cb8c51; font-size: 10px; letter-spacing: .08em; margin-bottom: 4px; }
.lc-refinery select, .lc-refinery input { font: inherit; font-size: 11px; color: #ffd48c; background: #17120e; border: 1px solid #846039; border-radius: 3px; padding: 4px 6px; }
.lc-refinery-quote { border: 1px solid rgba(229, 170, 82, .35); border-radius: 4px; padding: 12px; background: rgba(0, 0, 0, .22); }
.lc-refinery-quote h3 { margin: 0 0 8px; color: #cb8c51; font-size: 11px; letter-spacing: .1em; }
.lc-refinery-quote strong { display: block; color: #ffe1a9; font-size: 18px; margin-bottom: 8px; }
.lc-refinery-note { color: #ad9a82; font-size: 10px; margin: 6px 0 0; }
.lc-refinery-warn { color: #ffb898; font-size: 11px; margin: 8px 0; }
.lc-refinery-notice { margin: 8px 0; padding: 8px 10px; border-left: 3px solid #d79b50; background: rgba(171, 100, 20, .13); color: #ffe1a9; font-size: 11px; }
.lc-refinery-status { margin: 8px 0; color: #cb8c51; font-size: 10px; letter-spacing: .08em; }
.lc-refinery-jobs .lc-station-row { grid-template-columns: minmax(160px, 1.3fr) 1fr 1fr; }
.lc-refinery [data-live-refinery-collectable] { grid-template-columns: minmax(160px, 1.3fr) 1fr auto; }
.lc-refinery .lc-station-action:disabled { opacity: .4; cursor: default; }
.lc-station-owned { color: #9ed89b; font-size: 10px; letter-spacing: .06em; }
.lc-station-shipyard .lc-station-row { grid-template-columns: minmax(96px, 1fr) .9fr 1fr 1.8fr 64px; }
.lc-station-shipyard .lc-station-row > :nth-child(5) { justify-self: end; }
.lc-station-locked { color: #a9814f; font-size: 10px; letter-spacing: .06em; }
.lc-station-commander { margin: 9px 0 0; color: #f5bd78; font-size: 11px; }
.lc-station-hold { margin: 6px 0 0; color: #f5bd78; font-size: 11px; letter-spacing: .06em; }
/* Red is refusal (hud-and-scanner.md section 4), which is exactly what this
   is, and it is the colour the held launch already uses. An empty live region
   is collapsed rather than left as a gap above the rows. */
.lc-station-message { margin: 4px 0 0; color: #ff8a73; font-size: 11px; }
/* An empty region keeps its place in the document and in the accessibility
   tree; only its margin goes, so there is no gap above the rows. display:none
   would take it out of both, which is the one thing a live region may not do. */
.lc-station-message:empty { margin: 0; }
/* #408: station control's line to a guided pilot. Amber is the actionable
   prompt (hud-and-scanner.md section 4). */
.lc-station-control { margin: 8px 0 0; color: #ffd17a; font-size: 12px; letter-spacing: .02em; }
.lc-station-control b { margin-right: 8px; color: #f5bd78; font-size: 10px; letter-spacing: .12em; }
.lc-first-day-steps { margin: 4px 0 0; padding-left: 18px; font-size: 12px; line-height: 1.9; }
.lc-first-day-step[data-first-day-state="done"] { color: #9ed89b; }
.lc-first-day-step[data-first-day-state="current"] { color: #ffd17a; font-weight: 600; }
.lc-first-day-step[data-first-day-state="ahead"] { color: #a8837f; }
.lc-launch { margin-top: 12px; border: 1px solid #ffe0a2; background: rgba(223, 122, 20, .28); color: #fff0c9; cursor: pointer; font: inherit; font-size: 13px; letter-spacing: .12em; padding: 8px 18px; }
.lc-launch-hold { margin-top: 12px; }
.lc-launch-hold p { margin: 0 0 4px; color: #ff8a73; font-size: 12px; letter-spacing: .08em; }
.lc-launch-hold .lc-launch { margin-top: 4px; border-color: #ff8a73; background: rgba(190, 48, 30, .28); }
@media (max-width: 600px) { .lc-station-console { inset: 8px; padding: 13px; } .lc-station-row { grid-template-columns: minmax(90px, 1.3fr) 1fr .8fr auto; gap: 6px; font-size: 10px; } .lc-station-market .lc-station-row { grid-template-columns: minmax(84px, 1.3fr) .9fr .9fr .9fr .6fr auto; } }
@media (max-width: 600px) { .lc-panel { inset: 8px; padding: 13px; clip-path: none; } .lc-panel h2 { font-size: 14px; } .lc-panel-body { grid-template-columns: .45fr 1fr; gap: 8px; min-height: 0; } .lc-rail, .lc-panel-copy { padding-top: 7px; } .lc-panel-copy p { font-size: 11px; line-height: 1.4; } .lc-readout { display: none; } .lc-nav-list { max-height: 148px; } .lc-chart-host { min-height: 190px; } }
`;

function installStyle() {
	if (document.getElementById(STYLE_ID)) return;
	const style = document.createElement("style");
	style.id = STYLE_ID;
	style.textContent = STYLE;
	document.head.append(style);
}

const shownRequestsKey = (state: LiveCockpitState): string => {
	if (state.headLook === "forward" && state.stationConsole?.tab === "Board")
		return requestsPageKey("Board", state.requests);
	return state.headLook === "left" && state.leftTab === "Journal"
		? requestsPageKey("Journal", state.requests)
		: "";
};

/** What the cockpit's markup is built from; a change rebuilds it, anything else is patched in place. */
export function cockpitStructureKey(state: LiveCockpitState): string {
	return `${shownRequestsKey(state)}|${state.rightTab === "Hold" ? JSON.stringify(state.hold) : ""}|${state.stationConsole?.outfitting?.epoch}|${state.sweep?.fitted}|${state.leftTab === "Sweep" ? JSON.stringify(state.sweep) : ""}|${state.visible}|${state.dockPhase}|${!!state.courier}|${state.headLook}|${state.leftTab}|${state.rightTab}|${state.stationConsole?.label ?? ""}|${state.stationConsole?.tab ?? ""}|${state.stationConsole?.revision ?? 0}|${state.stationConsole?.message ?? ""}|${state.launchHold ? "held" : ""}|${!!state.requests}|${state.requests?.revision ?? 0}|${JSON.stringify(state.requests?.shipments ?? null)}|${JSON.stringify(state.requests?.handoffs?.filter((h) => h.closedAtS === undefined) ?? null)}|${state.firstDay?.current ?? ""}|${state.firstDay?.text ?? ""}|${state.firstDay?.stationLine ?? ""}|${state.firstDay?.controls.keyboard ?? ""}|${state.firstDay?.controls.controller ?? ""}|${state.firstDay?.eject ?? ""}|${state.rightTab === "Commander" ? ladderViewKey(state.ladders) : ""}|${JSON.stringify(state.stationConsole?.refinery ?? null)}|${state.ladders?.unseen}|${state.rungNotice ? JSON.stringify(state.rungNotice) : ""}`;
}

/** The hold line above the station console's rows. */
export function holdLine(hold: HoldSummary): string {
	const n = (value: number) => String(Number(value));
	return `<p class="lc-station-hold" data-live-station-hold>HOLD ${n(hold.usedT)} / ${n(hold.capacityT)} t · ${n(hold.freeT)} t free${entrustedClause(hold.entrustedT, " · ")}</p>`;
}

function outfittingButtonOwnsKey(event: KeyboardEvent): boolean {
	return (
		(event.key === "Enter" || event.key === " ") &&
		event.target instanceof HTMLButtonElement &&
		event.target.closest("[data-live-outfitting]") !== null
	);
}

// Inline display, because the hidden attribute loses to the display .lc-readout sets: https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Global_attributes/hidden
function showReadout(readout: HTMLElement, shown: boolean): void {
	readout.style.display = shown ? "" : "none";
}

/** The station console's Market tab body. */
export function marketRows(rows: readonly ConsoleMarketRow[]): string {
	const row = (entry: ConsoleMarketRow) => {
		const display = marketDisplayValues(entry);
		const name = escapeHtml(display.name);
		const held = escapeHtml(display.held ?? "");
		if (!entry.listed)
			return `<div class="lc-station-row" data-live-market-row="${name}" data-live-listed="false"><span>${name}</span><span class="lc-station-cell">—</span><span class="lc-station-cell">—</span><span class="lc-station-cell">—</span><span class="lc-station-cell" data-live-held>${held}</span></div>`;
		const buy = display.buy;
		const sell = display.sell;
		const stock = escapeHtml(display.shelf ?? "");
		const shelfMark =
			display.shelfMark === null
				? ""
				: `<b class="lc-station-max" data-live-shelf-max title="${escapeHtml(SHELF_MAX_TITLE)}"> ${display.shelfMark}</b>`;
		const priceDelta =
			display.priceDelta === null
				? ""
				: `<small class="lc-station-delta">${display.priceDelta}</small>`;
		const stockDelta =
			display.quantityDelta === null
				? ""
				: `<small class="lc-station-delta">${display.quantityDelta}</small>`;
		const actions = entry.commodity.sellOnly
			? `<button class="lc-station-action" type="button" data-live-station-action="sell-commodity" data-live-station-name="${name}">SELL</button>`
			: `<button class="lc-station-action" type="button" data-live-station-action="buy-commodity" data-live-station-name="${name}">BUY</button><button class="lc-station-action" type="button" data-live-station-action="sell-commodity" data-live-station-name="${name}">SELL</button>`;
		return `<div class="lc-station-row" data-live-market-row="${name}" data-live-listed="true"><span>${name}</span><span class="lc-station-cell" data-live-buy>${buy}${priceDelta}</span><span class="lc-station-cell lc-station-bid" data-live-sell>${sell}</span><span class="lc-station-cell" data-live-shelf>${stock}${shelfMark}${stockDelta}</span><span class="lc-station-cell" data-live-held>${held}</span><span>${actions}</span></div>`;
	};
	return `<div class="lc-station-market" data-live-station-market><div class="lc-station-row lc-station-head"><span>GOOD</span><span class="lc-station-cell">BUY</span><span class="lc-station-cell">SELL</span><span class="lc-station-cell">SHELF</span><span class="lc-station-cell">HELD</span><span>ACTION</span></div>${rows.map(row).join("")}</div>`;
}

export class LiveCockpit {
	private readonly root: HTMLElement;
	private lastKey = "";
	private lastValueKey = "";
	private lastNavKey = "";
	private commsView: CommsPageView | null = null;
	private lastRelayKey = "";
	private lastWreckKey = "";
	private lastConsoleLine: string | null | undefined = undefined;
	private readonly navRowsById = new Map<
		string,
		{
			item: HTMLLIElement;
			button: HTMLButtonElement;
			name: HTMLSpanElement;
			kind: HTMLElement;
			range: HTMLElement;
			detail?: HTMLSpanElement;
			disabledReason?: HTMLSpanElement;
		}
	>();
	private elements: CockpitElements | null = null;
	private chartHost: HTMLElement | null = null;
	private controlsCollapsed: ReadonlySet<TaskGroup> = new Set();
	private controls: ControlsCatalogue = CONTROLS;

	setControls(catalogue: ControlsCatalogue) {
		this.controls = catalogue;
		this.lastKey = "";
	}

	constructor(private readonly callbacks: LiveCockpitCallbacks) {
		installStyle();
		this.root = document.createElement("section");
		this.root.id = "live-cockpit";
		this.root.setAttribute("data-live-cockpit", "true");
		this.root.addEventListener("keydown", (event) => {
			if (outfittingButtonOwnsKey(event)) event.stopPropagation();
		});
		this.root.addEventListener("click", (event) => {
			const element = event.target as HTMLElement;
			if (event.detail > 1 && element.closest("[data-live-request-action]"))
				return;
			this.syncFocusToPointer(
				element.closest<HTMLElement>(LiveCockpit.FOCUSABLE),
				() => this.handleClick(element),
			);
			this.applyFocusRing();
		});
		this.root.addEventListener("input", (event) => {
			const field = event.target as HTMLElement;
			if (field.matches("[data-live-nav-query]"))
				this.callbacks.onNavFilter(
					{ ...this.filter, query: (field as HTMLInputElement).value },
					"query",
				);
			if (field.matches("[data-live-refinery-tonnes]"))
				this.callbacks.onRefineryTonnes?.(
					Number.parseInt((field as HTMLInputElement).value, 10),
				);
		});
		this.root.addEventListener("change", (event) => {
			const field = event.target as HTMLElement;
			this.callbacks.onConsolePress?.();
			if (field.matches("[data-live-refinery-good]"))
				this.callbacks.onRefineryGood?.((field as HTMLSelectElement).value);
		});
		this.root.addEventListener("pointerover", (event) => {
			const row = (event.target as HTMLElement).closest(
				LiveCockpit.OWN_FOCUSABLE,
			);
			if (row === this.hovered) return;
			this.hovered = row;
			if (row && !row.matches("[data-live-comms-scroll]"))
				this.callbacks.onHover?.();
		});
		this.root.addEventListener("pointerleave", () => {
			this.hovered = null;
		});
		this.root.addEventListener("focusin", (event) => {
			const element = event.target as HTMLElement;
			if (!element.matches("[data-live-request-action]")) return;
			this.syncFocusToPointer(element, () => {});
			this.applyFocusRing();
		});
		document.body.append(this.root);
	}

	private pressing = false;

	private handleClick(element: HTMLElement) {
		this.pressing = true;
		try {
			this.dispatchClick(element);
		} finally {
			this.pressing = false;
		}
	}

	private dispatchClick(element: HTMLElement) {
		if (element.closest("button")) this.callbacks.onConsolePress?.();
		const outfit = element.closest<HTMLElement>(
			"[data-outfit-slot], [data-outfit-candidate]",
		);
		if (outfit) {
			this.callbacks.onOutfittingSelect?.(
				outfit.dataset.outfitSlot ? "slot" : "candidate",
				outfit.dataset.outfitSlot ?? outfit.dataset.outfitCandidate!,
			);
			return;
		}
		const request = element.closest<HTMLElement>("[data-live-request-action]");
		if (request) {
			const { liveRequestAction, liveRequestId } = request.dataset;
			if (liveRequestAction && liveRequestId)
				this.callbacks.onRequestAction?.(liveRequestAction, liveRequestId);
			return;
		}
		const stationTab = element.closest<HTMLElement>("[data-live-station-tab]");
		const stationAction = element.closest<HTMLElement>(
			"[data-live-station-action]",
		);
		if (stationAction) {
			const action = stationAction.dataset.liveStationAction;
			const name = stationAction.dataset.liveStationName;
			if (
				name &&
				(action === "buy-commodity" ||
					action === "buy-module" ||
					action === "remove-module" ||
					action === "buy-missiles" ||
					action === "sell-commodity" ||
					action === "buy-equipment" ||
					action === "fit-recovered" ||
					action === "sell-recovered" ||
					action === "buy-fuel" ||
					action === "buy-hull" ||
					isYardActionType(action))
			)
				this.callbacks.onStationAction(action, name);
			return;
		}
		if (stationTab) {
			const value = stationTab.dataset.liveStationTab;
			if (
				value === "Market" ||
				value === "Equipment" ||
				value === "Shipyard" ||
				value === "Board" ||
				value === "Refinery"
			)
				this.callbacks.onStationTab(value);
			return;
		}
		const refineryAction = element.closest<HTMLElement>(
			"[data-live-refinery-action]",
		);
		const refineryCollect = element.closest<HTMLElement>(
			"[data-live-refinery-collect]",
		);
		if (refineryCollect) {
			const product = refineryCollect.dataset.liveRefineryCollect;
			if (product) this.callbacks.onRefineryCollect?.(product);
			return;
		}
		if (refineryAction) {
			const value = refineryAction.dataset.liveRefineryAction;
			if (
				value === "view-submit" ||
				value === "view-jobs" ||
				value === "quote" ||
				value === "submit"
			)
				this.callbacks.onRefineryAction?.(value);
			return;
		}
		if (element.closest("[data-live-launch-cancel]")) {
			this.callbacks.onCancelLaunch();
			return;
		}
		if (element.closest("[data-live-launch], [data-station-launch]")) {
			this.callbacks.onLaunch();
			return;
		}
		const group = element.closest<HTMLElement>("[data-live-controls-group]");
		if (group) {
			this.foldControlsGroup(group.dataset.liveControlsGroup as TaskGroup);
			return;
		}
		const door = element.closest<HTMLElement>("[data-live-controls-action]");
		if (door) {
			this.callbacks.onControlsAction(
				door.dataset.liveControlsAction as ControlsAction,
			);
			return;
		}
		const control = element.closest<HTMLElement>("[data-live-controls-row]");
		if (control) {
			this.callbacks.onRebindRow(control.dataset.liveControlsRow as string);
			return;
		}
		const right = element.closest<HTMLElement>("[data-live-right-tab]");
		if (right) {
			const value = right.dataset.liveRightTab;
			if (RIGHT_TABS.includes(value as RightTab))
				this.callbacks.onRightTab(value as RightTab);
			return;
		}
		const left = element.closest<HTMLElement>("[data-live-left-tab]");
		if (left) {
			const value = left.dataset.liveLeftTab as LeftTab | undefined;
			if (value && LEFT_TABS.includes(value)) this.callbacks.onLeftTab(value);
			return;
		}
		const pressed = element.closest<HTMLElement>(COMMS_CONTROLS);
		const comms = pressed && commsControl(pressed);
		if (comms) {
			if (comms.kind !== "scroll")
				this.callbacks.onComms?.(comms.kind, comms.id);
			return;
		}
		const chip = element.closest<HTMLElement>("[data-live-nav-kind]");
		if (element.closest("[data-live-sweep-action]")) {
			this.callbacks.onSweep?.();
			return;
		}
		if (chip) {
			this.toggleKind(chip.dataset.liveNavKind as string);
			return;
		}
		const row = element.closest<HTMLElement>("[data-live-nav-target]");
		if (row) this.callbacks.onSelectTarget(row.dataset.liveNavTarget as string);
	}

	private static readonly OWN_FOCUSABLE = [
		COMMS_CONTROLS,
		"[data-live-sweep-action]",
		"[data-live-request-action]",
		"[data-live-station-action]",
		"[data-outfit-slot]",
		"[data-outfit-candidate]:not(:disabled)",
		"[data-live-launch]",
		"[data-station-launch]",
		"[data-live-launch-cancel]",
		"[data-live-nav-kind]",
		"[data-live-nav-target]:not(:disabled)",
		"[data-live-left-tab]:not(.lc-tab)",
		"[data-live-controls-group]",
		"[data-live-controls-row]",
		"[data-live-controls-action]",
	].join(",");

	private static readonly FOREIGN_FOCUSABLE = [
		"[data-map-haze]",
		"[data-map-course]",
		"[data-map-clear]",
		"[data-map-finder-economy]",
		"[data-map-finder-budget-down]",
		"[data-map-finder-budget-up]",
		"[data-map-finder-row]",
		"[data-map-finder-centre]",
	].join(",");

	private static readonly FOCUSABLE =
		`${LiveCockpit.OWN_FOCUSABLE},${LiveCockpit.FOREIGN_FOCUSABLE}`;

	private focusCursor: FocusCursor = NO_FOCUS;
	private hovered: Element | null = null;

	private revealOnNextRing = false;

	private focusScope(): HTMLElement | null {
		return (
			this.root.querySelector<HTMLElement>(
				'[data-live-panel][data-active="true"]',
			) ?? this.root.querySelector<HTMLElement>("[data-live-station-console]")
		);
	}

	private focusElements(): HTMLElement[] {
		const scope = this.focusScope();
		if (!scope) return [];
		const actions = [
			...scope.querySelectorAll<HTMLElement>(LiveCockpit.FOCUSABLE),
		];
		if (actions[0]?.hasAttribute("data-station-launch"))
			actions.push(actions.shift()!);
		if (!scope.querySelector("[data-live-comms]")) return actions;
		return commsWalk(
			actions.filter(
				(el) =>
					!el.closest("[data-comms-part][hidden]") &&
					(el.dataset.liveCommsScroll === undefined ||
						el.scrollHeight > el.clientHeight + 1),
			),
			(el) => el.matches('[data-live-comms-person][aria-current="true"]'),
			(el) => el.closest('[data-comms-part="talk"]') !== null,
		);
	}

	private focusIds(elements: readonly HTMLElement[]): string[] {
		const seen = new Map<string, number>();
		return elements.map((el) => {
			const base = LiveCockpit.focusIdOf(el);
			const count = (seen.get(base) ?? 0) + 1;
			seen.set(base, count);
			return count === 1 ? base : `${base}#${count}`;
		});
	}

	private static focusIdOf(el: HTMLElement): string {
		if (el.dataset.liveRequestAction)
			return `request:${el.dataset.liveRequestAction}:${el.dataset.liveRequestId}`;
		const d = el.dataset;
		const comms = commsControl(el);
		if (comms) return `comms-${comms.kind}:${comms.id}`;
		if (d.outfitSlot !== undefined) return `outfit-slot:${d.outfitSlot}`;
		if (d.outfitCandidate !== undefined)
			return `outfit-candidate:${d.outfitCandidate}`;
		if (d.liveStationAction !== undefined)
			return `station-action:${d.liveStationAction}:${d.liveStationName}`;
		if (d.liveStationTab !== undefined)
			return `station-tab:${d.liveStationTab}`;
		if (d.stationLaunch !== undefined || d.liveLaunch !== undefined)
			return "launch";
		if (d.liveRightTab !== undefined) return `right-tab:${d.liveRightTab}`;
		if (d.liveLeftTab !== undefined) return `left-tab:${d.liveLeftTab}`;
		if (d.liveSweepAction !== undefined) return "sweep-action";
		if (d.liveNavKind !== undefined) return `nav-kind:${d.liveNavKind}`;
		if (d.liveNavTarget !== undefined) return `nav-target:${d.liveNavTarget}`;
		if (d.liveControlsGroup !== undefined)
			return groupFocusId(d.liveControlsGroup as TaskGroup);
		if (d.liveControlsRow !== undefined) return rowFocusId(d.liveControlsRow);
		return LiveCockpit.foreignFocusId(el);
	}

	private static readonly NATIVE_HELD =
		"[data-live-request-action], [data-live-station-tab], [data-live-left-tab]";

	private requestsPlace() {
		const scope = this.focusScope();
		const page = scope?.querySelector("[data-live-requests]");
		if (!scope || !page) return null;
		const active = document.activeElement;
		return {
			page: page.matches("[data-live-board]")
				? "[data-live-board]"
				: "[data-live-journal]",
			scrollTop: page.scrollTop,
			held:
				active instanceof HTMLElement &&
				scope.contains(active) &&
				active.matches(LiveCockpit.NATIVE_HELD)
					? LiveCockpit.focusIdOf(active)
					: null,
		};
	}

	private restoreRequestsPlace(
		place: ReturnType<LiveCockpit["requestsPlace"]>,
	) {
		const scope = this.focusScope();
		const page = place && scope?.querySelector(place.page);
		if (!scope || !page) return;
		this.keepRingOnRequests();
		if (this.pressing) return;
		page.scrollTop = place.scrollTop;
		if (place.held !== null) this.restoreNativeFocus(scope, place.held);
	}

	private static readonly STATION_HELD = [
		"[data-live-station-tab]",
		"[data-live-station-action]",
		"[data-outfit-slot]",
		"[data-outfit-candidate]",
		"[data-station-launch]",
	].join(",");

	private stationControls(): HTMLElement[] {
		const scope = this.root.querySelector("[data-live-station-console]");
		if (!scope || scope.querySelector("[data-live-requests]")) return [];
		return [...scope.querySelectorAll<HTMLElement>(LiveCockpit.STATION_HELD)];
	}

	private heldStationControl(): string | null {
		if (this.pressing) return null;
		const held = this.stationControls().find(
			(el) => el === document.activeElement,
		);
		return held ? LiveCockpit.focusIdOf(held) : null;
	}

	private restoreStationControl(held: string | null) {
		if (held === null) return;
		this.stationControls()
			.find((el) => LiveCockpit.focusIdOf(el) === held)
			?.focus({ preventScroll: true });
	}

	private keepRingOnRequests() {
		this.focusCursor = keepFocusAmong(
			this.focusIds(this.focusElements()).map((id) => ({ id })),
			this.focusCursor,
			(id) => id.startsWith("request:"),
		);
	}

	private restoreNativeFocus(scope: HTMLElement, held: string) {
		const again = [
			...scope.querySelectorAll<HTMLElement>(LiveCockpit.NATIVE_HELD),
		].find((el) => LiveCockpit.focusIdOf(el) === held);
		const ringed = this.focusedElement();
		const next =
			again ??
			(ringed?.matches("[data-live-request-action]")
				? ringed
				: scope.querySelector<HTMLElement>('.lc-tab[aria-selected="true"]'));
		next?.focus({ preventScroll: true });
	}

	hasFocusScope(): boolean {
		return this.focusScope() !== null;
	}

	private ringed: HTMLElement | null = null;

	private markPadScope(
		holds: boolean,
		scope: HTMLElement | null,
		elements: readonly HTMLElement[],
	) {
		const wanted = holds ? scope : null;
		const text = wanted
			? padHintFor(this.controls.bindings, {
					station: wanted.matches("[data-live-station-console]"),
					walkable: elements.length > 0,
				})
			: "";
		if (wanted === this.padScope && text === this.padHint?.textContent) return;
		if (this.padScope) delete this.padScope.dataset.livePadScope;
		this.padHint?.remove();
		this.padHint = null;
		this.padScope = wanted;
		if (!wanted) return;
		wanted.dataset.livePadScope = "true";
		const hint = document.createElement("p");
		hint.className = "lc-pad-hint";
		hint.dataset.livePadHint = "";
		hint.textContent = text;
		wanted.append(hint);
		this.padHint = hint;
	}

	private padScope: HTMLElement | null = null;
	private padHint: HTMLElement | null = null;

	private padHolds = false;

	setPadHolds(holds: boolean) {
		if (this.padHolds === holds) return;
		this.padHolds = holds;
		const elements = this.focusElements();
		this.markPadScope(holds, this.focusScope(), elements);
	}

	private applyFocusRing(scroll = false) {
		const reveal = scroll || this.revealOnNextRing;
		this.revealOnNextRing = false;
		if (this.ringed) delete this.ringed.dataset.liveFocus;
		this.ringed = null;
		const elements = this.focusElements();
		const scope = this.focusScope();
		this.markPadScope(this.padHolds, scope, elements);
		const element = this.focusedElement(elements);
		if (!element) return;
		element.dataset.liveFocus = "true";
		this.ringed = element;
		if (reveal) element.scrollIntoView({ block: "nearest", inline: "nearest" });
	}

	stepFocus(delta: number): boolean {
		const at = this.focusedElement();
		if (at?.dataset.liveCommsScroll !== undefined && scrollStep(at, delta))
			return true;
		const ids = this.focusIds(this.focusElements()).map((id) => ({ id }));
		const from = this.focusCursor.id;
		this.focusCursor = moveFocus(ids, this.focusCursor, delta);
		this.applyFocusRing(true);
		return this.focusCursor.id !== from;
	}

	activateFocus(): boolean {
		const element = this.focusedElement();
		if (!element) return false;
		if (!element.closest(LiveCockpit.OWN_FOCUSABLE)) return false;
		this.handleClick(element);
		this.revealOnNextRing = true;
		return true;
	}

	focusedElement(scanned?: readonly HTMLElement[]): HTMLElement | null {
		const elements = scanned ?? this.focusElements();
		if (elements.length === 0) return null;
		const items = this.focusIds(elements).map((id) => ({ id }));
		this.focusCursor = refreshFocus(items, this.focusCursor);
		const item = focusedItem(items, this.focusCursor);
		if (!item) return null;
		const at = items.findIndex((each) => each.id === item.id);
		return at === -1 ? null : (elements[at] ?? null);
	}

	private static foreignFocusId(el: HTMLElement): string {
		const d = el.dataset;
		if (d.mapHaze !== undefined) return "map-haze";
		if (d.mapCourse !== undefined) return "map-course";
		if (d.mapClear !== undefined) return "map-clear";
		if (d.mapFinderEconomy !== undefined)
			return `finder-economy:${d.mapFinderEconomy}`;
		if (d.mapFinderBudgetDown !== undefined) return "finder-budget-down";
		if (d.mapFinderBudgetUp !== undefined) return "finder-budget-up";
		if (d.mapFinderCentre !== undefined)
			return `finder-centre:${d.mapFinderCentre}`;
		return `finder-row:${d.mapFinderRow}`;
	}

	stepTab(delta: number) {
		const scope = this.focusScope();
		if (!scope || delta === 0) return;
		const tabs = [...scope.querySelectorAll<HTMLElement>(".lc-tab")];
		if (tabs.length === 0) return;
		const current = tabs.findIndex(
			(tab) => tab.getAttribute("aria-selected") === "true",
		);
		const from = current === -1 ? 0 : current;
		const next = (((from + delta) % tabs.length) + tabs.length) % tabs.length;
		const tab = tabs[next];
		if (tab) this.handleClick(tab);
	}

	private foldControlsGroup(group: TaskGroup) {
		this.controlsCollapsed = toggleGroup(this.controlsCollapsed, group);
		const tree = this.root.querySelector<HTMLElement>(
			"[data-live-controls-tree]",
		);
		if (!tree) return;
		tree.innerHTML = controlsTreeMarkup(this.controls, this.controlsCollapsed);
		const ids = this.focusIds(this.focusElements()).map((id) => ({ id }));
		this.focusCursor = focusAfterFold(ids, this.focusCursor, group);
		this.applyFocusRing(true);
	}

	walkedSurfaceOpen(): boolean {
		return !!this.focusScope()?.querySelector(
			"[data-live-requests],[data-live-comms]",
		);
	}

	activateKeyboardFocus(target: EventTarget | null): void {
		if (
			target instanceof HTMLButtonElement &&
			this.focusScope()?.contains(target)
		)
			target.click();
		else this.activateFocus();
	}

	private syncFocusToPointer(
		element: HTMLElement | null,
		dispatch: () => void,
	) {
		const before = this.focusElements();
		const at = element ? before.indexOf(element) : -1;
		const id = at === -1 ? null : (this.focusIds(before)[at] ?? null);
		dispatch();
		if (id === null) return;
		this.focusCursor = setFocus(
			this.focusIds(this.focusElements()).map((each) => ({ id: each })),
			this.focusCursor,
			id,
		);
	}

	private filter: NavFilter = { kinds: [], query: "" };

	private toggleKind(kind: string) {
		const kinds = this.filter.kinds.includes(kind)
			? this.filter.kinds.filter((k) => k !== kind)
			: [...this.filter.kinds, kind];
		this.callbacks.onNavFilter({ ...this.filter, kinds }, "chip");
	}

	setVisible(visible: boolean) {
		const next = String(visible);
		if (this.root.dataset.liveActive !== next)
			this.root.dataset.liveActive = next;
	}

	update(state: LiveCockpitState) {
		const view = cockpitView(state.headLook);
		this.filter = state.navFilter;
		const key = cockpitStructureKey(state);
		this.setVisible(state.visible);
		this.root.dataset.liveHeadLook = state.headLook;
		this.root.dataset.liveDocked = String(state.dockPhase === "docked");
		this.root.dataset.liveLeftView = state.leftTab;
		this.root.dataset.liveTargetDirector = String(view.targetDirectorVisible);
		if (key !== this.lastKey) {
			this.lastKey = key;
			this.lastValueKey = "";
			this.lastNavKey = "";
			this.commsView = null;
			this.lastRelayKey = "";
			this.lastWreckKey = "";
			this.lastConsoleLine = undefined;
			this.navRowsById.clear();
			this.releaseChartHost();
			const place = this.requestsPlace();
			const held = this.heldStationControl();
			this.root.innerHTML = this.markup(state);
			this.restoreRequestsPlace(place);
			this.restoreStationControl(held);
			const find = (selector: string) =>
				this.root.querySelector<HTMLElement>(selector);
			this.elements = {
				requestAges: [
					...this.root.querySelectorAll<HTMLElement>("[data-live-request-age]"),
				],
				director: find("[data-live-director] > strong"),
				leftPanelCopy: find("[data-live-left-copy]"),
				rightPanelCopy: find('[data-live-panel="right"] .lc-panel-copy > p'),
				contactCount: find("[data-live-contact-count]"),
				legalStatus: find("[data-live-legal-status]"),
				hails: find("[data-live-hails]"),
				assistReadout: find("[data-live-assist]"),
				chargeReadout: find("[data-live-charge]"),
				duel: find("[data-live-duel]"),
				duelFore: find("[data-live-duel-fore]"),
				duelAft: find("[data-live-duel-aft]"),
				duelHull: find("[data-live-duel-hull]"),
				duelBank: find("[data-live-duel-bank]"),
				duelHeat: find("[data-live-duel-heat]"),
				scanReadout: find("[data-live-scan]"),
				scanName: find("[data-live-scan-name]"),
				scanRegistry: find("[data-live-scan-registry]"),
				scanStanding: find("[data-live-scan-standing]"),
				scanManifest: find("[data-live-scan-manifest]"),
				scanAge: find("[data-live-scan-age]"),
				relayCue: find("[data-live-relay-cue]"),
				navList: find("[data-live-nav-list]"),
				navQuery: this.root.querySelector<HTMLInputElement>(
					"[data-live-nav-query]",
				),
				arrow: find(".lc-target-arrow"),
				launchNotices: [
					...this.root.querySelectorAll<HTMLElement>(
						"[data-live-launch-notice]",
					),
				],
			};
			const host = this.root.querySelector<HTMLElement>(
				"[data-live-chart-host]",
			);
			if (host) {
				this.chartHost = host;
				this.callbacks.onChartHost(host);
			}
		}
		const elements = this.elements;
		if (!elements) return;
		for (const age of elements.requestAges) {
			const text = ageText(
				state.requests?.now ?? 0,
				Number(age.dataset.liveRequestAge),
			);
			if (age.textContent !== text) age.textContent = text;
		}
		if (elements.director)
			elements.director.textContent = state.targetName ?? "NO TARGET SELECTED";
		if (elements.navQuery && elements.navQuery.value !== state.navFilter.query)
			elements.navQuery.value = state.navFilter.query;
		this.renderNav(state, elements);
		if (state.comms) {
			this.commsView ??= new CommsPageView(this.root);
			this.commsView.draw(state.comms, {
				clearance: state.clearance,
				hails: state.hails,
				standing: state.legalStatus,
			});
		}
		this.applyFocusRing();
		const duelKey = state.duel ? Object.values(state.duel).join(",") : "";
		const valueKey = `${state.speed}|${state.mode}|${state.throttle}|${state.assist}|${state.charge}|${duelKey}|${state.target}|${state.rightTab}|${state.tuning}|${state.contacts.length}|${launchHoldText(state.launchHold)}|${state.legalStatus}|${state.hails}`;
		if (elements.relayCue) {
			const relayKey = relayCueKey(state.relay);
			if (relayKey !== this.lastRelayKey) {
				this.lastRelayKey = relayKey;
				elements.relayCue.hidden = !state.relay;
				elements.relayCue.innerHTML = state.relay
					? relayCueMarkup(state.relay)
					: "";
			}
		}
		const wreckAside = this.root.querySelector<HTMLElement>(
			"[data-live-wreck-cue]",
		);
		const wreckMarkup = state.wreck ? wreckCueMarkup(state.wreck) : "";
		if (wreckAside && wreckMarkup !== this.lastWreckKey) {
			this.lastWreckKey = wreckMarkup;
			wreckAside.hidden = !state.wreck;
			wreckAside.innerHTML = wreckMarkup;
		}
		const consoleLine = state.firstDay?.consoleLine ?? null;
		if (consoleLine !== this.lastConsoleLine) {
			this.lastConsoleLine = consoleLine;
			const line = this.root.querySelector<HTMLElement>(
				"[data-live-console-control]",
			);
			if (line) {
				line.hidden = consoleLine === null;
				const text = line.querySelector("span");
				if (text) text.textContent = consoleLine ?? "";
			}
		}
		if (valueKey === this.lastValueKey) return;
		this.lastValueKey = valueKey;
		for (const notice of elements.launchNotices)
			notice.textContent = launchHoldText(state.launchHold);
		if (elements.leftPanelCopy)
			elements.leftPanelCopy.textContent = state.target;
		if (elements.rightPanelCopy)
			elements.rightPanelCopy.textContent =
				state.rightTab === "Tuning"
					? state.tuning
					: `${state.mode} · ${state.speed} · throttle ${state.throttle}`;
		if (elements.contactCount)
			elements.contactCount.textContent = String(state.contacts.length);
		if (elements.legalStatus)
			elements.legalStatus.textContent = state.legalStatus;
		if (elements.hails) elements.hails.textContent = state.hails;
		if (elements.assistReadout)
			elements.assistReadout.textContent = state.assist;
		if (elements.chargeReadout)
			elements.chargeReadout.textContent = state.charge;
		if (elements.duel) {
			showReadout(elements.duel, !!state.duel);
			const duel = state.duel;
			if (duel) {
				if (elements.duelFore) elements.duelFore.textContent = duel.fore;
				if (elements.duelAft) elements.duelAft.textContent = duel.aft;
				if (elements.duelHull) elements.duelHull.textContent = duel.hull;
				if (elements.duelBank) elements.duelBank.textContent = duel.bank;
				if (elements.duelHeat) elements.duelHeat.textContent = duel.heat;
			}
		}
		if (elements.scanReadout) {
			showReadout(elements.scanReadout, !!state.scan);
			const scan = state.scan;
			if (scan) {
				if (elements.scanName) elements.scanName.textContent = scan.name;
				if (elements.scanRegistry)
					elements.scanRegistry.textContent = scan.registry;
				if (elements.scanStanding)
					elements.scanStanding.textContent = scan.standing;
				if (elements.scanManifest)
					elements.scanManifest.textContent = scan.manifest;
				if (elements.scanAge) elements.scanAge.textContent = scan.age;
			}
		}
		if (elements.arrow) {
			elements.arrow.hidden = state.targetBearingDeg === null;
			if (state.targetBearingDeg !== null)
				elements.arrow.style.setProperty(
					"--target-bearing",
					`${-state.targetBearingDeg}deg`,
				);
		}
	}

	private renderNav(state: LiveCockpitState, elements: CockpitElements) {
		const navList = elements.navList;
		if (!navList) return;
		const cells = state.navRows.map((row) => ({
			row,
			range: range(row.distanceKm),
			eta: navEta(row.etaSeconds),
		}));
		const key = cells
			.map(({ row, range, eta }) =>
				JSON.stringify([
					row.id,
					row.selected,
					row.name,
					row.displayKind,
					range,
					eta,
					row.detail,
					row.disabledReason,
				]),
			)
			.join("|");
		if (key === this.lastNavKey) return;
		this.lastNavKey = key;
		if (cells.length === 0) {
			this.navRowsById.clear();
			if (!navList.querySelector(".lc-nav-empty")) {
				const empty = document.createElement("li");
				empty.className = "lc-nav-empty";
				empty.textContent = "NO TARGETS MATCH";
				navList.replaceChildren(empty);
			}
			return;
		}

		navList.querySelector(".lc-nav-empty")?.remove();
		const liveIds = new Set(cells.map(({ row }) => row.id));
		for (const [id, rowElements] of this.navRowsById)
			if (!liveIds.has(id)) {
				rowElements.item.remove();
				this.navRowsById.delete(id);
			}

		for (const [index, { row, range: rangeText, eta }] of cells.entries()) {
			let rowElements = this.navRowsById.get(row.id);
			if (!rowElements) {
				const item = document.createElement("li");
				const button = document.createElement("button");
				const name = document.createElement("span");
				const kind = document.createElement("i");
				const range = document.createElement("em");
				button.className = "lc-nav-row";
				button.type = "button";
				button.dataset.liveNavTarget = row.id;
				button.append(name, kind, range);
				item.append(button);
				rowElements = { item, button, name, kind, range };
				this.navRowsById.set(row.id, rowElements);
			}
			rowElements.button.setAttribute("aria-current", String(row.selected));
			rowElements.button.disabled = row.disabledReason !== undefined;
			rowElements.button.title = row.disabledReason ?? "";
			rowElements.name.textContent = row.name;
			rowElements.kind.textContent = row.displayKind.toUpperCase();
			rowElements.range.textContent = `${rangeText} · ${eta}`;
			if (row.detail !== undefined) {
				if (!rowElements.detail) {
					rowElements.detail = document.createElement("span");
					rowElements.detail.className = "lc-nav-detail";
					rowElements.button.append(rowElements.detail);
				}
				rowElements.detail.textContent = row.detail;
			} else if (rowElements.detail) {
				rowElements.detail.remove();
				delete rowElements.detail;
			}
			if (row.disabledReason !== undefined) {
				if (!rowElements.disabledReason) {
					rowElements.disabledReason = document.createElement("span");
					rowElements.disabledReason.className = "lc-nav-detail";
					rowElements.disabledReason.dataset.liveNavDisabled = "";
					rowElements.button.append(rowElements.disabledReason);
				}
				rowElements.disabledReason.textContent = row.disabledReason;
			} else if (rowElements.disabledReason) {
				rowElements.disabledReason.remove();
				delete rowElements.disabledReason;
			}
			const current = navList.children.item(index);
			if (current !== rowElements.item)
				navList.insertBefore(rowElements.item, current);
		}
	}

	private releaseChartHost() {
		if (!this.chartHost) return;
		this.chartHost = null;
		this.callbacks.onChartHost(null);
	}

	private markup(state: LiveCockpitState) {
		const view = cockpitView(state.headLook);
		const targetName = escapeHtml(state.targetName ?? "NO TARGET SELECTED");
		const leftTabs = LEFT_TABS.filter(
			(tab) =>
				(tab !== "Journal" || !!state.requests) &&
				(tab !== "Sweep" || !!state.sweep?.fitted),
		)
			.map(
				(tab) =>
					`<button class="lc-tab" type="button" data-live-left-tab="${tab}" aria-selected="${state.leftTab === tab}">${tab}</button>`,
			)
			.join("");
		const rightTabs = RIGHT_TABS.map(
			(tab) =>
				`<button class="lc-tab" type="button" data-live-right-tab="${tab}" aria-selected="${state.rightTab === tab}">${tab}${tab === "Commander" && state.ladders?.unseen ? '<em class="lc-rung-new" data-live-tab-new>new</em>' : ""}</button>`,
		).join("");
		const launchHoldNotice = this.launchHoldBlock(state);
		const launch =
			state.dockPhase !== "docked"
				? ""
				: launchHoldNotice ||
					(!state.courier && state.rightTab === "Flight"
						? '<button class="lc-launch" type="button" data-live-launch>LAUNCH</button>'
						: "");
		return `<main class="lc-director" data-live-director><i class="lc-target-arrow" data-live-target-arrow aria-label="turn toward selected target">➤</i><strong>${targetName}</strong></main>${this.stationConsole(state)}${requestCue(state.requests)}<aside class="lc-relay-cue" data-live-relay-cue hidden></aside><aside class="lc-wreck-cue" data-live-wreck-cue hidden></aside><aside class="lc-panel" data-live-panel="left" data-active="${view.activePanel === "left"}"><header><h2>${state.leftTab.toUpperCase()}</h2><small>LOCAL · 24</small></header><nav class="lc-tabs" aria-label="left console tabs">${leftTabs}</nav><p class="lc-station-control lc-console-control" data-live-console-control hidden><b>STATION CONTROL</b> <span></span></p>${this.leftBody(state)}${launchHoldNotice}</aside><aside class="lc-panel" data-live-panel="right" data-active="${view.activePanel === "right"}"><header><h2>${state.rightTab.toUpperCase()}</h2><small>CMDR · SEELITE</small></header><nav class="lc-tabs" aria-label="right console tabs">${rightTabs}</nav>${this.rightBody(state)}${launch}</aside>`;
	}

	private launchHoldBlock(state: LiveCockpitState) {
		return state.dockPhase === "docked" && state.launchHold
			? '<div class="lc-launch-hold" data-live-launch-hold><p data-live-launch-notice></p><button class="lc-launch" type="button" data-live-launch-cancel>CANCEL LAUNCH</button></div>'
			: "";
	}

	private stationMessage(message: string | null) {
		return `<p class="lc-station-message" data-live-station-message role="status">${message === null ? "" : escapeHtml(message)}</p>`;
	}

	private stationControl(line: string | null) {
		return line === null
			? ""
			: `<p class="lc-station-control" data-live-station-control><b>STATION CONTROL</b> ${escapeHtml(line)}</p>`;
	}

	private stationConsole(state: LiveCockpitState) {
		const stationConsole = state.stationConsole;
		if (!stationConsole || state.dockPhase !== "docked") return "";
		const tabs = (
			["Market", "Equipment", "Shipyard", "Board", "Refinery"] as const
		)
			.filter((tab) => tab !== "Board" || !!state.requests)
			.filter((tab) => tab !== "Shipyard" || !!stationConsole.shipyard)
			.filter((tab) => tab !== "Refinery" || !!stationConsole.refinery)
			.map(
				(tab) =>
					`<button class="lc-tab" type="button" data-live-station-tab="${tab}" aria-selected="${stationConsole.tab === tab}">${tab}</button>`,
			)
			.join("");
		let body: string;
		if (stationConsole.tab === "Board") body = boardBody(state.requests);
		else if (stationConsole.tab === "Market")
			body = marketRows(stationConsole.market);
		else if (stationConsole.tab === "Refinery" && stationConsole.refinery)
			body = this.refinery(stationConsole.refinery);
		else if (stationConsole.tab === "Shipyard" && stationConsole.shipyard)
			body = this.shipyard(stationConsole.shipyard, stationConsole.credits);
		else if (stationConsole.outfitting)
			body = outfittingBody(stationConsole.outfitting, stationConsole.hold, {
				ly: stationConsole.fuelLy,
				capacityLy: stationConsole.fuelCapacityLy,
			});
		else
			body = this.equipment(
				stationConsole.equipment,
				stationConsole.ownedEquipment,
				stationConsole.recoveredFittings ?? [],
				{
					ly: stationConsole.fuelLy,
					capacityLy: stationConsole.fuelCapacityLy,
				},
			);
		return `<section class="lc-station-console${state.courier ? " courier-station" : ""}" data-live-station-console data-live-station-tab-active="${stationConsole.tab}"><header><h2>STATION</h2><small>${escapeHtml(stationConsole.label)}</small>${state.courier && !state.launchHold ? '<button type="button" class="lc-launch" data-station-launch>LAUNCH</button>' : ""}</header><nav class="lc-tabs" aria-label="station console tabs">${tabs}</nav>${state.rungNotice ? rungNoticeBody(state.rungNotice) : ""}${this.stationControl(state.firstDay?.stationLine ?? null)}${holdLine(stationConsole.hold)}${stationConsole.serviceNotice ? `<p class="lc-station-message" data-live-service-status role="status">${escapeHtml(stationConsole.serviceNotice)}</p>` : ""}${this.stationMessage(stationConsole.message)}${body}${this.launchHoldBlock(state)}<p class="lc-station-commander" data-live-commander>${this.commanderLine(stationConsole)}</p></section>`;
	}

	private commanderLine(stationConsole: {
		tab: StationConsoleTab;
		credits: number;
		cargo: readonly string[];
	}) {
		const credits = `${stationConsole.credits.toFixed(1)} Cr`;
		return stationConsole.tab === "Market"
			? credits
			: `${credits} · HOLD ${escapeHtml(stationConsole.cargo.join(", ") || "EMPTY")}`;
	}

	private refinery(view: RefineryConsole) {
		let status = "PROCESSING OFFLINE";
		if (view.saving) status = "SAVING…";
		else if (view.online) status = "PROCESSING ONLINE";
		const quote = view.quote;
		const oreOptions = view.ore
			.map(
				(entry) =>
					`<option value="${escapeHtml(entry.good)}" ${entry.good === view.selected ? "selected" : ""}>${escapeHtml(entry.good)} · ${entry.tonnes} t</option>`,
			)
			.join("");
		const stale =
			quote?.stale === true
				? `<p class="lc-refinery-warn" data-live-refinery-stale>The quote changed. Review it again before confirming.</p>`
				: "";
		const quoteBody = quote
			? `<div class="lc-refinery-quote" data-live-refinery-quote><h3>YOUR QUOTE</h3><strong>${escapeHtml(quote.output)}</strong><div class="lc-station-row"><span>INPUT</span><span class="lc-station-cell">${quote.tonnes} t · ${escapeHtml(quote.good)}</span></div><div class="lc-station-row"><span>FEE</span><span class="lc-station-cell" data-live-refinery-fee>${escapeHtml(quote.fee)}</span></div><div class="lc-station-row"><span>QUEUE POSITION</span><span class="lc-station-cell">${quote.position}</span></div><div class="lc-station-row"><span>WORK AHEAD</span><span class="lc-station-cell">${quote.workS}s</span></div>${stale}<button class="lc-station-action" type="button" data-live-refinery-action="submit" ${view.saving || !view.online ? "disabled" : ""}>SUBMIT & PAY</button><p class="lc-refinery-note">Final after saving · no cancellation</p></div>`
			: `<div class="lc-refinery-quote"><h3>BEFORE YOU COMMIT</h3><p>Your quote shows the output, the fee and the queue-inclusive work ahead.</p><p class="lc-refinery-note">No ore or credits move until you confirm and the save lands.</p></div>`;
		const reviewReason = refineryQuoteBlock(view);
		const submit = `<div class="lc-refinery-columns"><div><label><span>ORE ABOARD</span><select data-live-refinery-good ${view.saving ? "disabled" : ""}>${oreOptions || `<option value="">no ore aboard</option>`}</select></label><label><span>QUANTITY · WHOLE TONNES</span><input type="number" min="1" step="1" value="${view.tonnes}" data-live-refinery-tonnes ${view.saving ? "disabled" : ""}></label><button class="lc-station-action" type="button" data-live-refinery-action="quote" ${refineryQuoteBlock(view) ? "disabled" : ""}>REVIEW QUOTE</button>${reviewReason ? `<p class="lc-refinery-note" data-live-refinery-reason>${reviewReason}</p>` : ""}</div>${quoteBody}</div>`;
		const jobs = view.jobs.length
			? `<div class="lc-refinery-jobs" data-live-refinery-jobs>${view.jobs
					.map(
						(job) =>
							`<div class="lc-station-row" data-live-refinery-job="${job.id}"><span>J${job.id} · ${job.tonnes} t<br>${escapeHtml(job.good)}</span><span class="lc-station-cell">${escapeHtml(job.output)}</span><span class="lc-station-cell">${escapeHtml(job.status)}${job.workLeft > 0 ? ` · ${job.percent}%` : ""}</span></div>`,
					)
					.join("")}</div>`
			: `<p class="lc-refinery-note">No outstanding jobs. Submit ore to start processing.</p>`;
		const collectRows = view.collectable
			.map(
				(row) =>
					`<div class="lc-station-row" data-live-refinery-collectable="${escapeHtml(row.product)}"><span>COLLECTABLE · ${escapeHtml(row.product)}</span><span class="lc-station-cell">${escapeHtml(row.text)}</span><button class="lc-station-action" type="button" data-live-refinery-collect="${escapeHtml(row.product)}" ${view.saving || (row.units < 1 && !row.finished) ? "disabled" : ""}>COLLECT</button></div>`,
			)
			.join("");
		const pooledRows = view.pooled
			.map(
				(row) =>
					`<div class="lc-station-row" data-live-refinery-pooled="${escapeHtml(row.product)}"><span>POOLED · ${escapeHtml(row.product)}</span><span class="lc-station-cell">${escapeHtml(row.text)}</span><span></span></div>`,
			)
			.join("");
		const jobsView = `${jobs}${collectRows}${pooledRows}`;
		const body = view.view === "submit" ? submit : jobsView;
		const notice = view.notice
			? `<div class="lc-refinery-notice" data-live-refinery-notice role="status">${escapeHtml(view.notice)}</div>`
			: "";
		return `<div class="lc-refinery" data-live-refinery><nav class="lc-tabs" aria-label="refinery views"><button class="lc-tab" type="button" data-live-refinery-action="view-submit" aria-selected="${view.view === "submit"}">Submit</button><button class="lc-tab" type="button" data-live-refinery-action="view-jobs" aria-selected="${view.view === "jobs"}">Jobs & collection</button></nav><p class="lc-refinery-status" data-live-refinery-status>${status} · QUEUE ${view.queueCount}/8</p>${notice}${body}</div>`;
	}

	private shipyard(
		yard: { flown: HullId; offers: readonly HullOffer[]; projectHtml?: string },
		credits: number,
	) {
		const cr = (value: number) => Math.round(value).toLocaleString("en-US");
		const row = (offer: HullOffer, useHold = true) => {
			const name = escapeHtml(offer.hull.toUpperCase());
			const net =
				offer.netCr >= 0
					? `${cr(offer.netCr)} Cr`
					: `PAYS ${cr(-offer.netCr)} Cr`;
			let note: string;
			let action: string;
			if (offer.accepted) {
				const soldT = offer.sold.reduce((sum, lot) => sum + lot.units, 0);
				const systems = offer.reach?.ok ? offer.reach.systems : 0;
				note = `REACHES ${systems} SYSTEM${systems === 1 ? "" : "S"}${
					soldT > 0 ? ` · SELLS ${soldT} t` : ""
				}`;
				const payload = encodeHullPress(offer, useHold);
				const label = offer.fromHold?.length
					? "BUY WITH " + offer.fromHold.join(", ") + " FROM HOLD"
					: "BUY";
				action = `<button class="lc-station-action" type="button" data-live-station-action="buy-hull" data-live-station-name="${escapeHtml(payload)}">${escapeHtml(label)}</button>`;
			} else {
				note = hullRefusalNote(offer, credits);
				action =
					offer.reason === "hull-owned"
						? '<span class="lc-station-owned">FLOWN</span>'
						: offer.reason === "hull-locked"
							? '<span class="lc-station-locked">LOCKED</span>'
							: '<span class="lc-station-locked">—</span>';
			}
			return `<div class="lc-station-row" data-live-hull-row="${escapeHtml(offer.hull)}${useHold ? "" : "-without-hold"}" data-live-hull-reason="${offer.reason ?? ""}"><span>${name}${useHold ? "" : " · NO HOLD CONTRIBUTION"}${offer.manufacture ? `<small>${escapeHtml(yardTermsText(offer.manufacture))}</small>` : ""}</span><span class="lc-station-cell">${offer.listCr > 0 ? `${cr(offer.listCr)} Cr` : "—"}</span><span class="lc-station-cell" data-live-hull-net>${offer.reason === "hull-owned" ? "—" : net}</span><span class="lc-station-cell${offer.accepted ? "" : " lc-station-locked"}" data-live-hull-note>${escapeHtml(note)}</span>${action}</div>`;
		};
		const tradeIn = yard.offers.find((offer) => offer.hull !== yard.flown);
		const head = tradeIn
			? `<p class="lc-station-hold" data-live-hull-trade-in>TRADE-IN · ${escapeHtml(yard.flown.toUpperCase())} · ${cr(tradeIn.tradeInCr)} Cr</p>`
			: "";
		return `<div class="lc-station-shipyard" data-live-station-shipyard>${head}${yard.projectHtml ?? ""}<div class="lc-station-row lc-station-head"><span>HULL</span><span class="lc-station-cell">LIST</span><span class="lc-station-cell">NET</span><span class="lc-station-cell">FROM HERE</span><span>ACTION</span></div>${yard.offers.map((o) => row(o) + (o.withoutHold ? row(o.withoutHold, false) : "")).join("")}</div>`;
	}

	private equipment(
		screen: ConsoleEquipmentScreen,
		owned: readonly string[],
		recovered: NonNullable<
			NonNullable<LiveCockpitState["stationConsole"]>["recoveredFittings"]
		>,
		fuel: { ly: number; capacityLy: number },
	) {
		const salvaged = recovered
			.map((item) => {
				const name = escapeHtml(item.id);
				const index = String(item.index);
				const reason = item.locked
					? "LOCKED · " +
						item.locked.ladder.toUpperCase() +
						" " +
						item.locked.rung +
						" · " +
						escapeHtml(item.locked.name)
					: item.owned
						? "ALREADY FITTED"
						: "";
				const fit = reason
					? '<span class="lc-station-locked">' + reason + "</span>"
					: '<button class="lc-station-action" data-live-station-action="fit-recovered" data-live-station-name="' +
						index +
						'">FIT</button>';
				return (
					'<div class="lc-station-row" data-live-recovered-fitting="' +
					name +
					'"><span>' +
					name +
					"</span><span>" +
					item.tonnes +
					" t · " +
					item.priceCr +
					" Cr</span><span>" +
					fit +
					'</span><button class="lc-station-action" data-live-station-action="sell-recovered" data-live-station-name="' +
					index +
					'">SELL</button></div>'
				);
			})
			.join("");
		const available = screen.available
			.map((entry) => {
				const name = escapeHtml(entry.name);
				const row =
					entry.per === "ly"
						? ({ kind: "fill" } as const)
						: owned.includes(entry.name) && !entry.repeatable
							? ({ kind: "owned" } as const)
							: entry.locked
								? ({ kind: "locked", locked: entry.locked } as const)
								: ({ kind: "open" } as const);
				let action: string;
				let held = "";
				switch (row.kind) {
					case "fill":
						action = `<button class="lc-station-action" type="button" data-live-station-action="buy-fuel" data-live-station-name="${name}">FILL</button>`;
						held = `${fuel.ly.toFixed(1)}/${fuel.capacityLy.toFixed(1)} LY`;
						break;
					case "owned":
						action = '<span class="lc-station-owned">OWNED</span>';
						break;
					case "locked":
						action = `<span class="lc-station-locked" data-live-equipment-locked="${row.locked.ladder}:${row.locked.rung}">LOCKED</span>`;
						held = `<span class="lc-station-locked">${row.locked.ladder.toUpperCase()} ${row.locked.rung} · ${escapeHtml(row.locked.name.toUpperCase())}</span>`;
						break;
					default:
						action = `<button class="lc-station-action" type="button" data-live-station-action="buy-equipment" data-live-station-name="${name}">BUY</button>`;
				}
				return `<div class="lc-station-row" data-live-equipment="available"><span>${name}${entry.manufacture ? `<small>${escapeHtml(yardTermsText(entry.manufacture))}</small>` : ""}</span><span class="lc-station-cell">${entry.priceCr} Cr</span><span class="lc-station-cell">${held}</span>${action}</div>`;
			})
			.join("");
		const unavailable = screen.unavailable
			.map(
				(entry) =>
					`<div class="lc-station-row" data-live-equipment="unavailable"><span>${escapeHtml(entry.name)}</span><span class="lc-station-cell">—</span><span class="lc-station-cell">${escapeHtml(entry.reason)}</span></div>`,
			)
			.join("");
		return `<div class="lc-station-equipment" data-live-station-equipment>${salvaged ? "<h3 class=lc-station-section>RECOVERED · IN HOLD</h3>" + salvaged : ""}<h3 class="lc-station-section">AVAILABLE</h3>${available}<h3 class="lc-station-section">UNAVAILABLE HERE</h3>${unavailable}</div>`;
	}

	private rightBody(state: LiveCockpitState) {
		if (state.rightTab === "Controls")
			return controlsBody(this.controls, this.controlsCollapsed);
		if (state.rightTab === "Commander")
			return `<div class="lc-panel-body lc-ladders-body">${commanderBody(state.ladders)}</div>`;
		if (state.rightTab === "Hold")
			return `<div class="lc-panel-body lc-hold-body" data-live-hold-body>${holdBody(state.hold, state.holdBids)}</div>`;
		return `<div class="lc-panel-body"><div class="lc-rail"><b>SHIP</b><span>POWER</span><span>MODULES</span><span>STATUS</span></div><div class="lc-panel-copy"><h3>${state.rightTab.toUpperCase()} / CONTROL</h3><p ${state.rightTab === "Tuning" ? "data-live-tuning" : ""}></p><div class="lc-readout"><span><b>ASSIST</b><em data-live-assist></em></span><span><b>CHARGE</b><em data-live-charge></em></span></div><div class="lc-readout" data-live-duel style="display: none"><span><b>FORE</b><em data-live-duel-fore></em></span><span><b>AFT</b><em data-live-duel-aft></em></span><span><b>HULL</b><em data-live-duel-hull></em></span><span><b>ENERGY BANK</b><em data-live-duel-bank></em></span><span><b>HEAT</b><em data-live-duel-heat></em></span></div><div class="lc-readout" data-live-scan style="display: none"><span><b>NAME</b><em data-live-scan-name></em></span><span><b>REGISTRY</b><em data-live-scan-registry></em></span><span><b>STANDING</b><em data-live-scan-standing></em></span><span><b>HELD</b><em data-live-scan-manifest></em></span><span><b>READ</b><em data-live-scan-age></em></span></div></div></div>`;
	}

	private leftBody(state: LiveCockpitState) {
		if (state.leftTab === "Sweep") return sweepBody(state.sweep);
		if (state.leftTab === "First day") return firstDayBody(state.firstDay);
		if (state.leftTab === "Journal") return journalBody(state.requests);
		if (state.leftTab === "Galaxy Map")
			return `<div class="lc-panel-body" data-live-chart-body><div class="lc-chart-host" data-live-chart-host></div></div>`;
		if (state.leftTab === "Communications") return commsBody();
		const chips = NAV_FILTER_KINDS.map(
			(kind) =>
				`<button class="lc-chip" type="button" data-live-nav-kind="${kind}" aria-pressed="${state.navFilter.kinds.includes(kind)}">${kind.toUpperCase()}</button>`,
		).join("");
		return `<div class="lc-panel-body"><div class="lc-rail" data-live-contacts-rail><b>SYSTEM</b><span>${escapeHtml(state.systemName.toUpperCase())}</span><button type="button" data-live-left-tab="Galaxy Map">GALAXY MAP</button><span>SYSTEM MAP</span></div><div class="lc-panel-copy"><h3>SELECTED TARGET</h3><p data-live-left-copy></p><div class="lc-nav-filters">${chips}<input class="lc-nav-query" type="search" data-live-nav-query placeholder="FILTER" aria-label="filter navigation targets" value="${escapeHtml(state.navFilter.query)}"></div><ul class="lc-nav-list" data-live-nav-list></ul>${LEFT_READOUT}</div></div>`;
	}
}

function firstDayBody(panel: FirstDayPanel | undefined): string {
	if (!panel) return `<div class="lc-panel-body"></div>`;
	const at = FIRST_DAY_STEPS.findIndex((step) => step.id === panel.current);
	const rows = FIRST_DAY_STEPS.map((step, i) => {
		const state = i < at ? "done" : i === at ? "current" : "ahead";
		return `<li class="lc-first-day-step" data-first-day-step="${step.id}" data-first-day-state="${state}">${escapeHtml(step.title)}</li>`;
	}).join("");
	return `<div class="lc-panel-body" data-live-first-day><div class="lc-rail"><b>FIRST DAY</b><span>A SHORT JOB</span><span>ON YOUR OWN TIME</span></div><div class="lc-panel-copy"><h3>NOW</h3><p data-live-first-day-now>${escapeHtml(panel.text)}</p><h3>THE DAY</h3><ol class="lc-first-day-steps">${rows}</ol><h3>FLYING</h3><p data-live-first-day-controls>${escapeHtml(panel.controls.keyboard)}<br>CONTROLLER · ${escapeHtml(panel.controls.controller)}</p>${panel.eject === null ? "" : `<h3>ESCAPE POD</h3><p data-live-first-day-eject>${escapeHtml(panel.eject)}</p>`}</div></div>`;
}

function hullRefusalNote(offer: HullOffer, credits: number): string {
	switch (offer.reason) {
		case "insufficient-shelf":
			return "Station short " + offer.shortages?.join(", ");
		case "exclusive-damaged":
			return "EXCLUSIVE SERVICE DAMAGED";
		case "market-damaged":
			return "MARKET SERVICE DAMAGED";
		case "hull-owned":
			return "THE HULL YOU FLY";
		case "hull-locked":
			return offer.locked
				? `${offer.locked.ladder.toUpperCase()} ${offer.locked.rung} · ${offer.locked.name.toUpperCase()}`
				: "LOCKED";
		case "no-reach":
			return "NO SYSTEM IN RANGE FROM HERE";
		case "hull-mounts":
			return "TOO FEW HARDPOINTS FOR YOUR WEAPONS";
		case "hull-hold":
			return "HOLD TOO SMALL FOR WHAT MUST STAY ABOARD";
		case "insufficient-credits":
			return `${Math.ceil(offer.netCr - credits - offer.saleCr).toLocaleString("en-US")} Cr SHORT`;
		default:
			return "NOT SOLD HERE";
	}
}
