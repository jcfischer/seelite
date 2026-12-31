export async function waitForYardCommit(page) {
	await page.waitForFunction(() => !window.__seelite.stationCommits.pending);
}
