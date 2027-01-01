import { PNG } from "pngjs";

const RELOAD_TIMEOUT_MS = 20000;

/** Runs `trigger` with the reload already awaited; null when none came. */
export async function awaitReload(page, trigger, say = console.log) {
	const seconds = () => `+${(performance.now() / 1000).toFixed(1)} s`;
	say(`     death at ${seconds()}`);
	const reloaded = page
		.waitForEvent("load", { timeout: RELOAD_TIMEOUT_MS })
		.then(
			() => {
				say(`     reload at ${seconds()}`);
				return true;
			},
			(error) => {
				say(
					`no reload after the death within ${RELOAD_TIMEOUT_MS} ms: ${error.message}`,
				);
				return false;
			},
		);
	const result = await trigger();
	return (await reloaded) ? result : null;
}

/** Where the deck draws the first notice row, or null when it draws none. */
export async function warningClip(page) {
	const row = page.locator('#mfd-alerts > [data-source="notices"]').first();
	return (await row.count()) ? row.boundingBox() : null;
}

/** The painted pixels inside `clip`, or null without one. */
export async function shootClip(page, clip) {
	if (!clip) return null;
	return PNG.sync.read(await page.screenshot({ clip })).data;
}
