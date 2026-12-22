import type { LeftTab, RightTab } from "../live-cockpit";
import { focalPx } from "../relief-bands";
import { COCKPIT_FOV_DEG } from "../settings";
type Page = { title: string; left?: LeftTab; right?: RightTab };
export const pages: Record<"left" | "right", Page[]> = {
	left: [
		{ title: "Flight", right: "Flight" },
		{ title: "Systems", right: "Flight" },
		{ title: "Drive", right: "Drive" },
		{ title: "Tuning", right: "Tuning" },
		{ title: "Commander", right: "Commander" },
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
export function forwardDeck(width: number, height: number, fov: number) {
	const ratio = focalPx(height, fov) / focalPx(height, COCKPIT_FOV_DEG.normal);
	const sx = (width / 1672) * ratio;
	const sy = Math.min(height / 1080, (width / 1672) * 1.18) * ratio;
	return {
		sx,
		sy,
		x: (width * (1 - ratio)) / 2,
		y: (height * (1 + ratio)) / 2 - 941 * sy,
	};
}
