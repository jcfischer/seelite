import type { LeftTab, RightTab } from "../live-cockpit";
type Page = {
	title: string;
	label: string;
	next: string;
	left?: LeftTab;
	right?: RightTab;
};
export const pages: Record<"left" | "right", Page[]> = {
	left: [
		{ title: "Flight", label: "FLT", next: "Systems", right: "Flight" },
		{ title: "Systems", label: "SYS", next: "Flight", right: "Flight" },
		{ title: "Drive", label: "DRV", next: "Tuning", right: "Drive" },
		{ title: "Commander", label: "CMDR", next: "Flight", right: "Commander" },
		{ title: "Tuning", label: "TUNE", next: "Drive", right: "Tuning" },
		{ title: "Controls", label: "CTRL", next: "Guide", right: "Controls" },
		{ title: "Guide", label: "HELP", next: "Controls", left: "First day" },
	],
	right: [
		{ title: "Target", label: "TGT", next: "Contacts", left: "Navigation" },
		{ title: "Contacts", label: "LIST", next: "Target", left: "Navigation" },
		{ title: "Comms", label: "COMM", next: "Target", left: "Communications" },
		{ title: "Sweep", label: "SWP", next: "Contacts", left: "Sweep" },
		{ title: "Galaxy Map", label: "MAP", next: "Contacts", left: "Galaxy Map" },
		{ title: "Hold", label: "HOLD", next: "Journal", right: "Hold" },
		{ title: "Journal", label: "LOG", next: "Hold", left: "Journal" },
	],
};
/** Under `?expedition` the prototype's log takes the Journal's key: the deck model has seven key planes a side. */
export function addExpeditionPage(): void {
	for (const page of pages.right) {
		if (page.next === "Journal") page.next = "Expedition";
		if (page.title !== "Journal") continue;
		page.title = "Expedition";
		page.left = "Expedition";
	}
}
export function step(
	side: keyof typeof pages,
	slot: number,
	delta: number,
	sweep: boolean,
) {
	const bank = pages[side];
	const next = (slot + delta + bank.length) % bank.length;
	if (!sweep && bank[next].left === "Sweep")
		return (next + delta + bank.length) % bank.length;
	return next;
}

export const pageSize = { width: 1240, height: 818 } as const;
