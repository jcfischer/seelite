/** https://github.com/jcfischer/seelite/issues/1807 */
import { installDestinationHooks } from "./lib/destination-hooks.mjs";
import { dockAt } from "./lib/destination-run.mjs";
import { gameUrl } from "./lib/game-url.mjs";
import {
	bootedGame,
	guardedOrigin,
	installViewPlacement,
	launchChromium,
	tally,
} from "./probe-guard.mjs";

const origin = await guardedOrigin(
	process.env.PROBE_ORIGIN ?? process.argv[2] ?? "http://localhost:5173",
);
const browser = await launchChromium();
const { check, watch, exit } = tally();

try {
	const page = await browser.newPage({
		viewport: { width: 1280, height: 800 },
	});
	watch(page);
	await installViewPlacement(page);
	await page.goto(gameUrl(origin, { seed: 47, raider: "off" }));
	await bootedGame(page, 180000);
	await page.evaluate(installDestinationHooks);
	await dockAt(
		page,
		await page.evaluate(
			() => window.__seelite.world.system.contents.stations[0].id,
		),
	);
	await page.waitForSelector("[data-live-station-console]");
	const run = await page.evaluate(() => {
		const g = window.__seelite;
		cancelAnimationFrame(g.animationFrame);
		const screen = () => document.querySelector("[data-live-station-console]");
		const tab = () =>
			document.querySelector('[data-live-station-tab="Market"]');
		const galaxy = g.world.system.record.galaxy;
		const loads = () => g.commerceWorld.galaxies[galaxy].freight?.loads;
		const from = g.world.gameTime;
		const seen = { steps: 0, freightMoves: 0, gone: 0, focusLost: 0 };
		tab().focus();
		seen.focusedFirst = document.activeElement === tab();
		while (g.world.gameTime - from < 1800) {
			const before = loads();
			g.step(g.units.MAX_DT);
			g.updateCockpit();
			seen.steps++;
			if (loads() !== before) seen.freightMoves++;
			if (!screen()) seen.gone++;
			if (!tab() || document.activeElement !== tab()) {
				seen.focusLost++;
				tab()?.focus();
			}
		}
		return { ...seen, phase: g.dockPhase };
	});
	const detail = JSON.stringify(run);
	check(
		"freighters come and go while the ship stays docked",
		run.phase === "docked" && run.freightMoves > 0,
		detail,
	);
	check("the station screen is there after every step", run.gone === 0, detail);
	check(
		"a focused tab keeps its focus",
		run.focusedFirst && run.focusLost === 0,
		detail,
	);
} finally {
	await browser.close();
}
exit();
