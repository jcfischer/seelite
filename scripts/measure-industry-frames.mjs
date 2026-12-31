import { loadavg } from "node:os";
import { createServer } from "vite";
import { gameUrl } from "./lib/game-url.mjs";
import {
	NAV_FRAME_BUDGET_MS,
	LATE_FRAME_MS,
} from "./lib/mining-nav-budget.mjs";
import { assertPlayersRenderer } from "./lib/players-renderer.mjs";
import { holdProbeLockOrExit } from "./lib/probe-lock.mjs";
import {
	bootedGame,
	guardedOrigin,
	installViewPlacement,
	launchChromium,
	tally,
} from "./probe-guard.mjs";

const seed = 47,
	system = 2,
	frames = 120,
	port = 5286;
const origin = "http://127.0.0.1:" + port;
async function block(browser, active) {
	const page = await browser.newPage({
		viewport: { width: 1440, height: 900 },
		deviceScaleFactor: 2,
	});
	const t = tally();
	t.watchShaders(page, "industry");
	const errors = [];
	page.on("pageerror", (e) => errors.push(e.message));
	await installViewPlacement(page);
	await page.bringToFront();
	await page.goto(
		gameUrl(origin, {
			seed,
			system,
			"no-save": true,
			"models-full": true,
			voices: "formant",
			raider: "off",
			cinematic: false,
		}),
	);
	await bootedGame(page, 180000);
	const renderer = await assertPlayersRenderer(page, "industry");
	await page.waitForFunction(
		() => window.__seelite.modelsSettled(),
		undefined,
		{ timeout: 180000 },
	);
	const result = await page.evaluate(
		async ({ active, frames }) => {
			const { freightVoyage } = await import(
				"/tests/helpers/freight-voyage.ts"
			);
			const { dispatchFreight } = await import("/src/load-freight.ts");
			const { advanceSystem } = await import("/src/sim.ts");
			const f = freightVoyage(1);
			const g = window.__seelite;
			if (
				g.world.seed !== f.before.seed ||
				g.world.system.record.index !== f.record.index
			)
				throw Error("wrong industry frame system");
			g.settings.set("quality", "high");
			g.settings.set("antialias", 0);
			g.industryPolicy = active
				? { freight: true, manufacture: true, recovery: true }
				: undefined;
			g.yardManufacture = active;
			g.world.gameTime = f.before.gameTime;
			advanceSystem(g.world.system, g.world.gameTime);
			g.clearTrafficPresentation();
			g.trafficSystemIndex = -1;
			g.commerceWorld = active
				? dispatchFreight(f.before, f.galaxy, g.industryPolicy, [f.voyage])
						.world
				: f.before;
			g.updateTrafficAuthority();
			const tick = () =>
				new Promise((r) => requestAnimationFrame(() => r(performance.now())));
			for (let i = 0; i < 60; i++) await tick();
			const from = g.world.gameTime,
				drawn = g.frames;
			const samples = [];
			let last = await tick();
			for (let i = 0; i < frames; i++) {
				const now = await tick();
				samples.push(now - last);
				last = now;
			}
			const loads = g.commerceWorld.galaxies[0].freight?.loads ?? [];
			if (
				active !== loads.some((l) => l.carrier === f.voyage.key) ||
				!(g.frames - drawn >= frames && g.world.gameTime > from)
			)
				throw Error("inactive frame sample");
			const to = g.world.gameTime,
				drawCount = g.frames - drawn;
			let catchup;
			if (active) {
				const { advanceTo, serializeWorld } = await import(
					"/src/world-state.ts"
				);
				const { unloadFreight } = await import("/src/unload-freight.ts");
				const start = unloadFreight(
					advanceTo(
						dispatchFreight(f.before, f.galaxy, g.industryPolicy, [f.voyage])
							.world,
						f.leg.completedAtS,
					),
					f.record,
					[{ route: f.route, instance: 0 }],
				);
				const target = start.gameTime + 30 * 86400;
				g.clockHeld = true;
				g.commerceWorld = start;
				g.world.gameTime = target;
				advanceSystem(g.world.system, target);
				const slices = [],
					intervals = [];
				let previous = await tick();
				const began = previous;
				let ready = false;
				while (!ready) {
					const begin = performance.now();
					ready = g.updateTrafficAuthority();
					slices.push(performance.now() - begin);
					if (!ready && !g.freightPending()) throw Error("stale quote");
					const next = await tick();
					intervals.push(next - previous);
					previous = next;
					if (slices.length > 2000) throw Error("refinery replay stalled");
				}
				const expected = advanceTo(start, target);
				const actual = g.commerceWorld;
				const equivalent =
					JSON.stringify(serializeWorld(actual)) ===
					JSON.stringify(serializeWorld(expected));
				if (!equivalent) throw Error("refinery replay diverged");
				catchup = { slices, intervals, wallMs: previous - began, equivalent };
			}
			return {
				catchup,
				from,
				to,
				drawn: drawCount,
				samples,
				loads: loads.length,
				renderScale: g.settings.value.renderScale,
			};
		},
		{ active, frames },
	);
	await page.close();
	if (
		t.failures ||
		errors.length ||
		result.samples.length !== frames ||
		result.samples.some((x) => !Number.isFinite(x) || x <= 0)
	)
		throw Error("invalid frame block " + errors.join(", "));
	const xs = result.samples.slice().sort((a, b) => a - b);
	return {
		active,
		renderer,
		load: loadavg(),
		...result,
		meanMs: xs.reduce((a, b) => a + b) / frames,
		p95Ms: xs[Math.ceil(frames * 0.95) - 1],
		late: xs.filter((x) => x > LATE_FRAME_MS).length,
	};
}
const release = await holdProbeLockOrExit("industry frames");
let server, browser;
try {
	server = await createServer({
		server: {
			host: "127.0.0.1",
			port,
			strictPort: true,
			hmr: false,
			watch: null,
		},
		cacheDir: "node_modules/.vite-industry",
	});
	await server.listen();
	await guardedOrigin(origin);
	browser = await launchChromium({ headless: false });
	const blocks = [];
	for (const active of [false, true, true, false])
		blocks.push(await block(browser, active));
	console.log(
		JSON.stringify({
			version: 1,
			seed,
			system,
			frames,
			referenceMs: NAV_FRAME_BUDGET_MS,
			lateMs: LATE_FRAME_MS,
			blocks,
		}),
	);
} finally {
	await browser?.close();
	await server?.close();
	release();
}
