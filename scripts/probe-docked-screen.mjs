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
		const galaxy = g.world.system.record.galaxy;
		const loads = () => g.commerceWorld.galaxies[galaxy].freight?.loads;
		const watch = (selector) => {
			const control = () => screen()?.querySelector(selector);
			const seen = { steps: 0, freightMoves: 0, redraws: 0, gone: 0, lost: 0 };
			const from = g.world.gameTime;
			control().focus();
			seen.focusedFirst = document.activeElement === control();
			while (g.world.gameTime - from < 900) {
				const before = loads();
				const drawn = screen();
				g.step(g.units.MAX_DT);
				g.updateCockpit();
				seen.steps++;
				if (loads() !== before) seen.freightMoves++;
				if (!screen()) seen.gone++;
				if (screen() !== drawn) seen.redraws++;
				if (!control() || document.activeElement !== control()) {
					seen.lost++;
					control()?.focus();
				}
			}
			return { ...seen, phase: g.dockPhase };
		};
		const buys = [
			...screen().querySelectorAll(
				'[data-live-station-action="buy-commodity"]',
			),
		].map((el) => el.dataset.liveStationName);
		const good = buys.at(-1);
		return {
			rows: buys.length,
			good,
			tab: watch('[data-live-station-tab="Market"]'),
			button: watch(
				`[data-live-station-action="buy-commodity"][data-live-station-name="${good}"]`,
			),
		};
	});
	const both = [run.tab, run.button];
	const detail = JSON.stringify(run);
	check(
		"freight moves and the screen is redrawn while the ship stays docked",
		both.every(
			(r) => r.phase === "docked" && r.freightMoves > 0 && r.redraws > 0,
		),
		detail,
	);
	check(
		"the station screen is there after every step",
		both.every((r) => r.gone === 0),
		detail,
	);
	check(
		"a focused station tab and the last row's buy button keep their focus",
		run.rows > 1 && both.every((r) => r.focusedFirst && r.lost === 0),
		detail,
	);
} finally {
	await browser.close();
}
exit();
