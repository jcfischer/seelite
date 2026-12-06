import {
	FINDER_MAX_BUDGET,
	type FinderFilter,
	type FinderResults,
	type FinderRow,
	finderIsNarrowed,
	finderSessionFilter,
	projectFinder,
	rememberFinderBudget,
	finderReachLabel,
} from "./galaxy-finder";
import {
	FACILITY_CHIPS,
	type FacilityAnnotation,
	type FacilityChip,
	type LastKnownState,
	facilityAnnotationLabel,
	worldMinute,
} from "./knowledge-labels";
import { ECONOMY_NAMES, type SystemRecord } from "./galaxy";

const FINDER_WIDTH_PX = 268;

const FINDER_DRAWN_ROWS = 60;

const FINDER_MIN_CHART_PX = 360;

const PANEL_OVER_CHART = "rgba(6,12,20,0.88)";
const PANEL_OPAQUE = "#060c14";

const LAYOUT_STYLES: Record<
	"closed" | "column" | "cover",
	Partial<CSSStyleDeclaration>
> = {
	closed: {
		background: PANEL_OVER_CHART,
		position: "absolute",
		right: "12px",
		top: "12px",
		bottom: "auto",
		left: "auto",
		flex: "0 0 auto",
		width: `min(${FINDER_WIDTH_PX}px, calc(100% - 24px))`,
		maxHeight: "none",
	},
	column: {
		background: PANEL_OVER_CHART,
		position: "relative",
		right: "auto",
		top: "auto",
		bottom: "auto",
		left: "auto",
		flex: `0 1 ${FINDER_WIDTH_PX}px`,
		width: "auto",
		maxHeight: "100%",
	},
	cover: {
		background: PANEL_OPAQUE,
		position: "absolute",
		right: "12px",
		top: "12px",
		bottom: "12px",
		left: "12px",
		flex: "0 0 auto",
		width: "auto",
		maxHeight: "none",
	},
};

/**
 * @property root - The chart's root. The panel appends itself and is removed with it.
 *
 * @property tankLy - The flown hull's `tankLy`: both lists are what this hull reaches
 *  (#554). Required, for `FlightPerformance`'s reason.
 *
 * @property knowledge - Last-known station intelligence, read on every render.
 *
 * **A getter, and required.** Held as a value it froze at mount, and
 * `observeSystemRelay` replaces the envelope immutably — so a jump with the
 * map open left the destination's just-relayed stations reading
 * `STATUS UNKNOWN` until a tab remount, while `now` ticked their ages up
 * beside them. Required for the reason `FlightPerformance` is: a default
 * empty map is indistinguishable in a diff from a caller that forgot, and
 * it renders a plausible galaxy nobody has ever visited.
 *
 * @property now - The world clock, read on every render for the same reason as
 *  `currentSystem`: §5.2.1's row age is relative, and a value captured at
 *  mount would freeze it.
 *
 * @property currentSystem - Where the ship is — read on every render, because a jump moves it.
 *
 * @property selectedIndex - The chart's selection, which the panel highlights and never owns.
 *
 * @property onSelect - A row was clicked. D2: this selects, and moves no camera.
 *
 * @property onCentre - A row's centre control was clicked. D2: this moves the camera, and
 *  selects nothing — the row click already did.
 *
 * @property onLayoutChange - The open/closed layout changed, so the chart's canvas box did too.
 */
export interface FinderPanelOptions {
	root: HTMLElement;
	systems: readonly SystemRecord[];
	tankLy: number;
	knowledge: () => LastKnownState;
	now: () => number;
	currentSystem: () => SystemRecord;
	selectedIndex: () => number | null;
	onSelect: (index: number) => void;
	onCentre: (index: number) => void;
	onLayoutChange: () => void;
}

/**
 * @property drawn - How many rows of each group are actually in the DOM, so a probe can tell
 *  a cap from a short list.
 *
 * @property uncheckedFence - §5.2.1's unchecked-refinery count under the current narrowing. Exposed
 *  for the same reason as `drawn`: a probe must read the number the panel
 *  printed, not compute a second one and compare it with itself.
 */
export interface FinderPanelState {
	expanded: boolean;
	filter: FinderFilter;
	inBudget: FinderRow[];
	beyondRange: FinderRow[];
	drawn: { inBudget: number; beyondRange: number };
	uncheckedFence: number;
}

/**
 * @property dispose - Stop watching the chart's box. The chart's own `dispose` calls this;
 *  without it the observer keeps a removed root alive for the session.
 *
 * @property render - Redraw against the current selection and ship position.
 */
export interface FinderPanel {
	element: HTMLElement;
	dispose(): void;
	render(): void;
	setQuery(query: string): void;
	toggleEconomy(economy: number): void;
	setBudget(jumps: number): void;
	readonly state: FinderPanelState;
}

const paintChip = (chip: HTMLButtonElement, on: boolean): void => {
	chip.setAttribute("aria-pressed", String(on));
	chip.style.color = on ? "#ffe1a9" : "#8fb2c9";
	chip.style.borderColor = on ? "#ffb347" : "#26506e";
	chip.style.background = on ? "rgba(255,179,71,.18)" : "transparent";
};

const el = <K extends keyof HTMLElementTagNameMap>(
	tag: K,
): HTMLElementTagNameMap[K] => document.createElement(tag);

export function mountFinderPanel({
	root,
	systems,
	tankLy,
	knowledge,
	now,
	currentSystem,
	selectedIndex,
	onSelect,
	onCentre,
	onLayoutChange,
}: FinderPanelOptions): FinderPanel {
	let filter: FinderFilter = finderSessionFilter();
	let results: FinderResults = {
		inBudget: [],
		beyondRange: [],
		uncheckedFence: 0,
	};

	let appliedMode: "closed" | "column" | "cover" | null = null;

	const rowElements = new Map<number, HTMLElement>();

	const annotationLines: Array<{
		line: HTMLElement;
		annotation: FacilityAnnotation;
	}> = [];

	let labelledMinute: number | null = null;

	let paintedIndex: number | null = null;

	let listKey = "";

	let projectionKey = "";

	let projectionKnowledge: LastKnownState | null = null;
	let drawn = { inBudget: 0, beyondRange: 0 };

	const element = el("aside");
	element.setAttribute("data-map-finder", "");
	Object.assign(element.style, {
		display: "flex",
		flexDirection: "column",
		gap: "8px",
		padding: "10px",
		background: PANEL_OVER_CHART,
		border: "1px solid #1d3247",
		borderRadius: "3px",
		fontSize: "11px",
		zIndex: "3",
	});
	root.appendChild(element);

	const controls = el("div");
	Object.assign(controls.style, {
		display: "flex",
		flexDirection: "column",
		gap: "7px",
	});
	element.appendChild(controls);

	const query = el("input");
	query.type = "search";
	query.placeholder = "FIND SYSTEM";
	query.setAttribute("aria-label", "find a system by name");
	query.setAttribute("data-map-finder-query", "");
	Object.assign(query.style, {
		font: "inherit",
		color: "#cfe6f5",
		background: "rgba(4,8,14,0.9)",
		border: "1px solid #26506e",
		borderRadius: "3px",
		padding: "5px 7px",
		width: "100%",
	});
	controls.appendChild(query);

	const chipRow = el("div");
	Object.assign(chipRow.style, {
		display: "flex",
		flexWrap: "wrap",
		gap: "4px",
	});
	controls.appendChild(chipRow);

	const chips = ECONOMY_NAMES.map((label, economy) => {
		const chip = el("button");
		chip.type = "button";
		chip.textContent = label.toUpperCase();
		chip.setAttribute("data-map-finder-economy", String(economy));
		Object.assign(chip.style, {
			font: "inherit",
			fontSize: "9px",
			letterSpacing: "0.06em",
			color: "#8fb2c9",
			background: "transparent",
			border: "1px solid #26506e",
			borderRadius: "3px",
			padding: "3px 6px",
			cursor: "pointer",
		});
		chip.addEventListener("click", () => toggleEconomy(economy));
		chipRow.appendChild(chip);
		return chip;
	});
	const facilityChips = FACILITY_CHIPS.map((facility) => {
		const chip = el("button");
		chip.type = "button";
		chip.textContent = facility;
		chip.setAttribute("data-map-finder-facility", facility);
		Object.assign(chip.style, {
			font: "inherit",
			fontSize: "9px",
			letterSpacing: "0.06em",
			color: "#8fb2c9",
			background: "transparent",
			border: "1px solid #26506e",
			borderRadius: "3px",
			padding: "3px 6px",
			cursor: "pointer",
		});
		chip.addEventListener("click", () => toggleFacility(facility));
		chipRow.appendChild(chip);
		return chip;
	});

	const budgetRow = el("div");
	Object.assign(budgetRow.style, {
		display: "flex",
		alignItems: "center",
		gap: "6px",
		color: "#8fb2c9",
	});
	controls.appendChild(budgetRow);

	const stepButton = (label: string, attr: string): HTMLButtonElement => {
		const b = el("button");
		b.type = "button";
		b.textContent = label;
		b.setAttribute(attr, "");
		Object.assign(b.style, {
			font: "inherit",
			color: "#cfe6f5",
			background: "rgba(10,20,32,0.9)",
			border: "1px solid #26506e",
			borderRadius: "3px",
			padding: "2px 8px",
			cursor: "pointer",
		});
		budgetRow.appendChild(b);
		return b;
	};
	const budgetLabel = el("span");
	budgetLabel.textContent = "JUMPS";
	budgetRow.appendChild(budgetLabel);
	const budgetDown = stepButton("−", "data-map-finder-budget-down");
	const budgetValue = el("b");
	budgetValue.setAttribute("data-map-finder-budget", "");
	Object.assign(budgetValue.style, { color: "#cfe6f5", minWidth: "12px" });
	budgetRow.appendChild(budgetValue);
	const budgetUp = stepButton("+", "data-map-finder-budget-up");

	const resultsEl = el("div");
	resultsEl.setAttribute("data-map-finder-results", "");
	Object.assign(resultsEl.style, {
		display: "none",
		flex: "1 1 auto",
		minHeight: "0",
		overflow: "auto",
	});
	element.appendChild(resultsEl);

	const resizeWatch =
		typeof ResizeObserver === "undefined"
			? null
			: new ResizeObserver(() => render());
	resizeWatch?.observe(root);

	const applyLayout = (expanded: boolean): void => {
		let mode: "closed" | "column" | "cover" = "closed";
		if (expanded) {
			if (root.clientWidth - FINDER_WIDTH_PX >= FINDER_MIN_CHART_PX) {
				mode = "column";
			} else {
				mode = "cover";
			}
		}
		if (mode === appliedMode) return;
		appliedMode = mode;
		element.setAttribute("data-map-finder-expanded", String(expanded));
		element.setAttribute("data-map-finder-layout", mode);
		resultsEl.style.display = expanded ? "block" : "none";
		Object.assign(element.style, LAYOUT_STYLES[mode]);
		onLayoutChange();
	};

	const paintRow = (button: HTMLElement, on: boolean): void => {
		button.setAttribute("aria-current", String(on));
		button.style.background = on ? "rgba(255,179,71,.22)" : "transparent";
		button.style.color = on ? "#ffd9a2" : "#cfe6f5";
	};

	const buildRow = (row: FinderRow, dim: boolean): HTMLLIElement => {
		const item = el("li");
		Object.assign(item.style, {
			display: "flex",
			gap: "4px",
			alignItems: "stretch",
			opacity: dim ? "0.55" : "1",
		});

		const pick = el("button");
		pick.type = "button";
		pick.setAttribute("data-map-finder-row", String(row.index));
		Object.assign(pick.style, {
			flex: "1 1 auto",
			display: "grid",
			gridTemplateColumns: "1fr auto",
			gap: "6px",
			textAlign: "left",
			font: "inherit",
			fontSize: "11px",
			padding: "4px 5px",
			cursor: "pointer",
			border: "0",
			borderBottom: "1px solid rgba(38,80,110,.5)",
		});
		paintRow(pick, row.index === selectedIndex());

		const name = el("span");
		name.textContent = row.name;
		const reach = el("em");
		Object.assign(reach.style, { fontStyle: "normal", color: "#8fb2c9" });
		reach.textContent = finderReachLabel(row);
		const detail = el("span");
		Object.assign(detail.style, {
			gridColumn: "1/3",
			color: "#7fa8c4",
			fontSize: "9px",
			letterSpacing: ".05em",
		});
		detail.textContent = [
			row.economy.toUpperCase(),
			row.government.toUpperCase(),
			`TL ${row.displayTL}`,
		].join(" · ");
		pick.append(name, reach, detail);

		for (const annotation of row.matchedFacilities) {
			const line = el("span");
			line.setAttribute("data-map-finder-facility-row", annotation.facility);
			Object.assign(line.style, {
				gridColumn: "1/3",
				color: "#8fb2c9",
				fontSize: "9px",
				letterSpacing: ".05em",
			});

			annotationLines.push({ line, annotation });
			pick.append(line);
		}

		const centre = el("button");
		centre.type = "button";
		centre.setAttribute("data-map-finder-centre", String(row.index));
		centre.setAttribute("aria-label", `centre the chart on ${row.name}`);
		centre.title = "centre";
		centre.textContent = "⊙";
		Object.assign(centre.style, {
			flex: "0 0 auto",
			font: "inherit",
			fontSize: "11px",
			color: "#8fb2c9",
			background: "transparent",
			border: "0",
			borderBottom: "1px solid rgba(38,80,110,.5)",
			padding: "0 6px",
			cursor: "pointer",
		});

		item.append(pick, centre);
		rowElements.set(row.index, pick);
		return item;
	};

	const buildGroup = (rows: FinderRow[], dim: boolean): HTMLElement[] => {
		const list = el("ul");
		Object.assign(list.style, { listStyle: "none", margin: "0", padding: "0" });
		const shown = rows.slice(0, FINDER_DRAWN_ROWS);
		for (const row of shown) list.append(buildRow(row, dim));
		if (rows.length <= shown.length) return [list];
		const more = el("p");
		more.setAttribute(
			"data-map-finder-more",
			String(rows.length - shown.length),
		);
		Object.assign(more.style, {
			margin: "5px 2px",
			color: "#7fa8c4",
			fontSize: "9px",
			letterSpacing: ".1em",
		});
		more.textContent = `+${rows.length - shown.length} MORE — NARROW THE SEARCH`;
		return [list, more];
	};

	const render = (): void => {
		budgetValue.textContent = String(filter.budgetJumps);
		budgetDown.disabled = filter.budgetJumps <= 1;
		budgetUp.disabled = filter.budgetJumps >= FINDER_MAX_BUDGET;
		chips.forEach((chip, economy) =>
			paintChip(chip, filter.economies.includes(economy)),
		);
		facilityChips.forEach((chip, i) =>
			paintChip(chip, filter.facilities.includes(FACILITY_CHIPS[i])),
		);

		const expanded = finderIsNarrowed(filter);
		applyLayout(expanded);
		if (!expanded) {
			results = { inBudget: [], beyondRange: [], uncheckedFence: 0 };
			resultsEl.replaceChildren();
			rowElements.clear();
			annotationLines.length = 0;
			labelledMinute = null;
			paintedIndex = null;
			listKey = "";
			projectionKey = "";

			projectionKnowledge = null;
			drawn = { inBudget: 0, beyondRange: 0 };
			return;
		}

		const here = currentSystem();
		const inputKey = `${here.index}|${filter.budgetJumps}|${filter.query.trim().toLowerCase()}|${[...filter.economies].sort((a, b) => a - b).join(",")}|${[...filter.facilities].sort().join(",")}`;

		const rows = knowledge();
		if (inputKey !== projectionKey || rows !== projectionKnowledge) {
			projectionKey = inputKey;
			projectionKnowledge = rows;
			results = projectFinder(systems, here, filter, {
				maxJump: tankLy,
				knowledge: rows,
			});
		}
		const { inBudget, beyondRange, uncheckedFence } = results;

		const key = [inBudget, beyondRange]
			.map(
				(rows) =>
					`${rows.length}#${rows
						.slice(0, FINDER_DRAWN_ROWS)
						.map(
							(r) =>
								`${r.index}:${r.jumps}:${r.routeLy?.toFixed(1)}:${r.matchedFacilities
									.map((a) => `${a.facility}=${a.condition}@${a.observedAt}`)
									.join("+")}`,
						)
						.join(",")}`,
			)
			.join("|")

			.concat(
				`|fence${filter.facilities.includes("KNOWN FENCE") ? uncheckedFence : "-"}`,
			);
		if (key !== listKey) {
			listKey = key;
			rowElements.clear();
			annotationLines.length = 0;
			labelledMinute = null;
			paintedIndex = null;
			const parts: HTMLElement[] = [];
			if (inBudget.length === 0) {
				const empty = el("p");
				Object.assign(empty.style, { margin: "6px 2px", color: "#7fa8c4" });
				empty.textContent = "NOTHING WITHIN BUDGET";
				parts.push(empty);
			} else {
				parts.push(...buildGroup(inBudget, false));
			}

			if (beyondRange.length > 0) {
				const heading = el("h3");
				heading.setAttribute("data-map-finder-beyond", "");
				Object.assign(heading.style, {
					margin: "9px 2px 3px",
					fontSize: "9px",
					letterSpacing: ".12em",
					color: "#7fa8c4",
				});
				heading.textContent = "BEYOND RANGE";
				parts.push(heading, ...buildGroup(beyondRange, true));
			}
			if (filter.facilities.includes("KNOWN FENCE")) {
				const unchecked = el("p");
				unchecked.setAttribute(
					"data-map-finder-unchecked-fence",
					String(uncheckedFence),
				);
				Object.assign(unchecked.style, {
					margin: "6px 2px",
					color: "#7fa8c4",
					fontSize: "9px",
					letterSpacing: ".08em",
				});
				unchecked.textContent = `${uncheckedFence} REFINER${uncheckedFence === 1 ? "Y" : "IES"} UNCHECKED`;
				parts.push(unchecked);
			}
			resultsEl.replaceChildren(...parts);
			drawn = {
				inBudget: Math.min(inBudget.length, FINDER_DRAWN_ROWS),
				beyondRange: Math.min(beyondRange.length, FINDER_DRAWN_ROWS),
			};
		}

		const next = selectedIndex();
		if (next !== paintedIndex) {
			const before =
				paintedIndex === null ? null : rowElements.get(paintedIndex);
			if (before) paintRow(before, false);
			const after = next === null ? null : rowElements.get(next);
			if (after) paintRow(after, true);
			paintedIndex = next;
		}

		const minute = worldMinute(now());
		if (minute !== labelledMinute) {
			labelledMinute = minute;
			for (const { line, annotation } of annotationLines)
				line.textContent = `${annotation.facility} · ${facilityAnnotationLabel(annotation, now())}`;
		}
	};

	const setFilter = (next: FinderFilter): void => {
		filter = rememberFinderBudget(next);
		if (query.value !== filter.query) query.value = filter.query;
		render();
	};
	const patch = (over: Partial<FinderFilter>): void =>
		setFilter({ ...filter, ...over });

	function toggleEconomy(economy: number): void {
		patch({
			economies: filter.economies.includes(economy)
				? filter.economies.filter((e) => e !== economy)
				: [...filter.economies, economy],
		});
	}

	function toggleFacility(facility: FacilityChip): void {
		patch({
			facilities: filter.facilities.includes(facility)
				? filter.facilities.filter((value) => value !== facility)
				: [...filter.facilities, facility],
		});
	}

	query.addEventListener("input", () => patch({ query: query.value }));

	query.addEventListener("search", () => patch({ query: query.value }));
	budgetDown.addEventListener("click", () =>
		patch({ budgetJumps: filter.budgetJumps - 1 }),
	);
	budgetUp.addEventListener("click", () =>
		patch({ budgetJumps: filter.budgetJumps + 1 }),
	);

	resultsEl.addEventListener("click", (event) => {
		const target = event.target as HTMLElement;
		const centre = target.closest<HTMLElement>("[data-map-finder-centre]");
		if (centre) {
			onCentre(Number(centre.dataset.mapFinderCentre));
			return;
		}
		const row = target.closest<HTMLElement>("[data-map-finder-row]");
		if (row) onSelect(Number(row.dataset.mapFinderRow));
	});

	return {
		element,
		dispose: () => resizeWatch?.disconnect(),
		render,
		setQuery: (value: string) => patch({ query: value }),
		toggleEconomy,
		setBudget: (jumps: number) => patch({ budgetJumps: jumps }),
		get state(): FinderPanelState {
			return {
				expanded: finderIsNarrowed(filter),
				filter,
				inBudget: results.inBudget,
				beyondRange: results.beyondRange,
				drawn,
				uncheckedFence: results.uncheckedFence,
			};
		},
	};
}
