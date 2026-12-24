import { bootBudgetMs } from "../probe-guard.mjs";

/**
 * Wait until the Courier A deck has loaded and is drawn, so a probe measures the
 * cabin a Courier pilot sees rather than the cabin shown while the model loads
 * (https://github.com/jcfischer/seelite/issues/1547).
 */
export async function courierDeckDrawn(page) {
	await page.waitForFunction(
		() => {
			const g = window.__seelite;
			return (
				!!g.mfd?.dashboard.mesh.visible &&
				!document.getElementById("mfd-frame")?.hidden
			);
		},
		null,
		{ timeout: bootBudgetMs(page) },
	);
}
