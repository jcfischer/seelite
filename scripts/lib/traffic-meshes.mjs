/**
 * Give a page `window.__settleTrafficMeshes()`: present Traffic until every
 * carrier with a contact has its hull in the scene, and throw if that never
 * happens. The game builds one hull per presentation and adds it once its
 * programs are ready, so a probe that holds the clock and presents once reads
 * a hull that is still on its way (#1658). Neither the clock nor a route moves.
 *
 * @param {import("playwright").Page} page
 */
export async function installTrafficSettle(page) {
	await page.addInitScript(() => {
		window.__settleTrafficMeshes = async (timeoutMs = 30000) => {
			const g = window.__seelite;
			const started = performance.now();
			for (;;) {
				g.updateTrafficPresentation(g.world.ship.pos);
				const missing = [...g.trafficContacts.keys()].filter(
					(key) => !g.trafficMeshes.get(key)?.parent,
				);
				if (missing.length === 0) return;
				if (performance.now() - started > timeoutMs)
					throw new Error(
						`traffic hulls never joined the scene: ${missing.join(", ")}`,
					);
				await new Promise((resolve) => setTimeout(resolve, 10));
			}
		};
	});
}
