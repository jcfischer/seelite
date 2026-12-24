import type { CockpitTextLine } from "../cockpit-text";
type Readings = ReadonlyMap<string, readonly CockpitTextLine[]>;
const strip = [
	"notices",
	"missiles",
	"prototype-combat",
	"clearance",
	"radio",
	"combat",
	"prompt",
	"survey",
	"ore",
];
export function statusRows(
	readings: Readings,
	compact: boolean,
	mining = false,
) {
	const keys = compact
		? strip.filter((k) => k !== "ore" || mining || readings.has("survey"))
		: [
				...strip,
				...Array.from(readings.keys()).filter((k) => !strip.includes(k)),
			];
	return keys.flatMap((source) =>
		(readings.get(source) ?? []).map((line) => ({ ...line, source })),
	);
}
export function writeStatus(
	el: HTMLElement,
	readings: Readings,
	compact: boolean,
	mining = false,
) {
	const rows = statusRows(readings, compact, mining);
	const key = JSON.stringify(
		rows.map((r) => [r.source, r.text, r.fill, r.runs]),
	);
	if (el.dataset.lines === key) return;
	el.dataset.lines = key;
	el.replaceChildren(
		...rows.map((row) => {
			const cell = document.createElement("div");
			cell.dataset.source = row.source;
			if (!compact) {
				const label = document.createElement("small");
				label.textContent = row.source + "  ";
				cell.append(label);
			}
			for (const run of row.runs ?? [row]) {
				const text = document.createElement("span");
				text.style.color = run.fill ?? "";
				text.textContent = run.text;
				cell.append(text);
			}
			return cell;
		}),
	);
}
