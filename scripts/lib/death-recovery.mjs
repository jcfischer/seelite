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

/** The first notice's words, without the row's orange border; null if none. */
export async function warningClip(page) {
	const words = page
		.locator('#mfd-alerts > [data-source="notices"] > span')
		.first();
	return (await words.count()) ? words.boundingBox() : null;
}

/** The painted pixels inside `clip`, or null without one. */
export async function shootClip(page, clip) {
	if (!clip) return null;
	return PNG.sync.read(await page.screenshot({ clip })).data;
}
