import { FreighterIncident } from "../../src/freighter-incident";

/** A freighter incident for a `Game` that hands nothing over. */
export const idleIncident = () =>
	new FreighterIncident(
		{ run: () => null, isSaving: () => false },
		{ adopt() {}, say() {}, repaint() {} },
	);
