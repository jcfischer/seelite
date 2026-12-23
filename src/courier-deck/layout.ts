import type { LeftTab, RightTab } from "../live-cockpit";
type Page = { title: string; left?: LeftTab; right?: RightTab };
export const pages: Record<"left" | "right", Page[]> = {
	left: [
		{ title: "Flight", right: "Flight" },
		{ title: "Systems", right: "Flight" },
		{ title: "Drive", right: "Drive" },
		{ title: "Commander", right: "Commander" },
		{ title: "Tuning", right: "Tuning" },
		{ title: "Controls", right: "Controls" },
		{ title: "Guide", left: "First day" },
	],
	right: [
		{ title: "Target", left: "Navigation" },
		{ title: "Contacts", left: "Navigation" },
		{ title: "Comms", left: "Communications" },
		{ title: "Sweep", left: "Sweep" },
		{ title: "Galaxy Map", left: "Galaxy Map" },
		{ title: "Hold", right: "Hold" },
		{ title: "Journal", left: "Journal" },
	],
};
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
