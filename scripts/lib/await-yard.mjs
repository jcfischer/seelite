export async function waitForYardCommit(page) {
	await page.waitForFunction(() => {
		const g = window.__seelite;
		if (g.stationCommits.pending) return false;
		if (g.clockHeld && g.freightPending()) {
			if (!g.updateTrafficAuthority()) return false;
			g.updateCockpit();
		}
		return !g.freightPending();
	});
}
