import { appendFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { cpus, loadavg } from "node:os";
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
	FRAMING_TOLERANCE,
	FRAMING_TOLERANCE_DEG,
	guardedOrigin,
	installViewPlacement,
	launchChromium,
	tally,
} from "./probe-guard.mjs";

const frames = 240;
const pairs = 6;
const port = 5286;
const origin = "http://127.0.0.1:" + port;

function summary(samples) {
	if (!samples.length || samples.some((x) => !Number.isFinite(x) || x < 0))
		throw Error("invalid timing samples");
	const sorted = samples.toSorted((a, b) => a - b);
	return {
		count: samples.length,
		p50Ms: sorted[Math.ceil(sorted.length * 0.5) - 1],
		p95Ms: sorted[Math.ceil(sorted.length * 0.95) - 1],
		maxMs: sorted.at(-1),
		overReference: samples.filter((x) => x > NAV_FRAME_BUDGET_MS).length,
		overLate: samples.filter((x) => x > LATE_FRAME_MS).length,
	};
}

async function block(
	browser,
	{ refineries, replay, pair, fixture, scene, profile = false },
) {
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
			seed: fixture.seed,
			system: fixture.system,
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
	const prepared = await page.evaluate(
		async ({ fixture, scene }) => {
			const { parseWorld } = await import("/src/world-state.ts");
			const { advanceSystem } = await import("/src/sim.ts");
			const { LIVE_INDUSTRY } = await import("/src/load-freight.ts");
			const g = window.__seelite;
			if (
				g.world.seed !== fixture.seed ||
				g.world.system.record.index !== fixture.system
			)
				throw Error("wrong industry frame system");
			g.settings.set("quality", "high");
			g.settings.set("antialias", 0);
			g.industryPolicy = LIVE_INDUSTRY;
			g.commerceWorld = parseWorld(fixture.expected);
			g.world.gameTime = fixture.target;
			advanceSystem(g.world.system, fixture.target);
			g.clearTrafficPresentation();
			g.trafficSystemIndex = -1;
			g.updateTrafficAuthority();
			if (scene === "docked" && !g.restoreDockedAt(fixture.station))
				throw Error("could not dock for trade sample");
			let framing;
			if (scene === "flight") {
				const station = g.world.system.byId.get("station-refinery");
				const snap = g.dockingSnapshot(station.id);
				g.clockHeld = true;
				try {
					framing = await window.__viewAlongAxis(
						station.id,
						snap.planeKm + station.radiusKm * 8,
						{ comoving: true },
					);
				} finally {
					g.clockHeld = false;
				}
			}
			const pose = {
				pos: { ...g.world.ship.pos },
				vel: { ...g.world.ship.vel },
				orientation: g.orientation.toArray(),
			};
			g.stationConsoleTab = "Market";
			g.setHeadLook("forward");
			const stamps = [];
			for (let i = 0; i < 120; i++)
				stamps.push(
					await new Promise((resolve) => requestAnimationFrame(resolve)),
				);
			if (
				scene === "docked" &&
				(!g.dockedStationContext() || !g.stationConsoleState()?.market?.length)
			)
				throw Error("no live docked quote before sample");
			return {
				pose,
				framing,
				warmIntervals: stamps.slice(1).map((at, i) => at - stamps[i]),
			};
		},
		{ fixture, scene },
	);
	if (
		scene === "flight" &&
		(Math.abs(prepared.framing.actualKm / prepared.framing.askedKm - 1) >
			FRAMING_TOLERANCE ||
			prepared.framing.offAxisDeg > FRAMING_TOLERANCE_DEG)
	)
		throw Error("flight framing drifted");
	const loadBefore = loadavg();
	let profiler;
	if (profile) {
		profiler = await page.context().newCDPSession(page);
		await profiler.send("Profiler.enable");
		await profiler.send("Profiler.start");
	}
	const result = await page.evaluate(
		async ({ frames, refineries, replay, fixture, scene, pose }) => {
			const { advanceSystem, markShipPlaced } = await import("/src/sim.ts");
			const { parseWorld, advanceWorldSteps, serializeWorld } = await import(
				"/src/world-state.ts"
			);
			const g = window.__seelite;
			const start = parseWorld(fixture.start),
				expected = parseWorld(fixture.expected);
			const target = fixture.target;
			const expectedBytes = JSON.stringify(serializeWorld(expected));
			const tick = () =>
				new Promise((resolve) =>
					requestAnimationFrame((stamp) =>
						resolve({ stamp, at: performance.now() }),
					),
				);
			const advance = g.advanceShipmentClock.bind(g),
				traffic = g.updateTrafficAuthority.bind(g);
			const prototype = Object.getPrototypeOf(advanceWorldSteps(start, target)),
				next = prototype.next;
			const steps = [],
				calls = [],
				intervals = [],
				callbackIntervals = [],
				frameCalls = [];
			let settled, resumedMs, tradingReadyMs, authorityReadyMs, readyFrame;
			const failures = [];
			let stepCount = 0,
				callOffset = 0;
			let previous = await tick();
			const began = previous.at,
				drawn = g.frames;
			prototype.next = function (...args) {
				const before = performance.now();
				const value = next.apply(this, args);
				steps.push({ ms: performance.now() - before, done: !!value.done });
				stepCount++;
				return value;
			};
			g.advanceShipmentClock = (...args) => {
				const complete = advance(...args);
				if (complete && !settled) settled = g.commerceWorld;
				return complete;
			};
			g.updateTrafficAuthority = () => {
				const before = performance.now(),
					count = stepCount;
				const ready = traffic();
				calls.push({
					ms: performance.now() - before,
					steps: stepCount - count,
					ready,
					frame: g.frames,
				});
				return ready;
			};
			g.commerceWorld = replay ? start : expected;
			g.world.gameTime = target;
			advanceSystem(g.world.system, target);
			if (scene === "flight") {
				g.world.ship.pos = { ...pose.pos };
				g.world.ship.vel = { ...pose.vel };
				g.orientation.fromArray(pose.orientation);
				markShipPlaced(g.world);
			}
			try {
				for (let i = 0; i < frames; i++) {
					const now = await tick();
					intervals.push(now.stamp - previous.stamp);
					callbackIntervals.push(now.at - previous.at);
					frameCalls.push(calls.slice(callOffset));
					callOffset = calls.length;
					previous = now;
					if (g.freightPending()) {
						if (
							g.world.gameTime !== target ||
							g.dockedStationContext() !== null
						)
							throw Error("stale quote or moving replay target");
					} else if (settled && authorityReadyMs === undefined) {
						const context = g.dockedStationContext();
						if (
							scene === "docked" &&
							(!context || !g.stationConsoleState()?.market?.length)
						)
							throw Error("no quote after replay");
						authorityReadyMs = performance.now() - began;
						if (scene === "docked") tradingReadyMs = authorityReadyMs;
						readyFrame = i;
					}
					if (g.world.gameTime > target && resumedMs === undefined)
						resumedMs = now.at - began;
				}
			} catch (error) {
				failures.push(String(error));
			} finally {
				delete prototype.next;
				g.advanceShipmentClock = advance;
				g.updateTrafficAuthority = traffic;
			}
			if (
				!settled ||
				resumedMs === undefined ||
				authorityReadyMs === undefined ||
				(scene === "flight" && g.frames - drawn < frames) ||
				calls.length < frames
			)
				failures.push("replay did not complete and resume in sample window");
			if (settled && JSON.stringify(serializeWorld(settled)) !== expectedBytes)
				failures.push("refinery replay diverged");
			if (
				replay &&
				steps.filter((s) => !s.done).length !== refineries * 30 * 48
			)
				failures.push("missing replay work");
			if (g.dead || (scene === "flight" && g.dock.stationId !== null))
				failures.push("flight fixture is not alive and flying");
			const position = g.world.ship.pos;
			const nearest = g.world.system.bodies
				.map((body) => ({
					id: body.id,
					surfaceKm:
						Math.hypot(
							position.x - body.pos.x,
							position.y - body.pos.y,
							position.z - body.pos.z,
						) - body.radiusKm,
				}))
				.sort((a, b) => a.surfaceKm - b.surfaceKm)[0];
			return {
				seed: g.world.seed,
				system: fixture.system,
				target,
				days: 30,
				intervals,
				callbackIntervals,
				frameCalls,
				calls,
				steps,
				tradingReadyMs,
				authorityReadyMs,
				resumedMs,
				readyFrame,
				equivalent:
					!!settled &&
					JSON.stringify(serializeWorld(settled)) === expectedBytes,
				failures,
				drawn: g.frames - drawn,
				alive: !g.dead,
				view: g.view,
				nearest,
				lastPassDrawCalls: g.renderer.info.render.calls,
				renderScale: g.settings.value.renderScale,
				crossOriginIsolated: globalThis.crossOriginIsolated,
				dock: g.dock.stationId,
			};
		},
		{ frames, refineries, replay, fixture, scene, pose: prepared.pose },
	);
	const loadAfter = loadavg();
	if (profiler) {
		const { profile: cpuProfile } = await profiler.send("Profiler.stop");
		writeFileSync(rawLog + ".cpuprofile", JSON.stringify(cpuProfile));
		await profiler.detach();
		await page.screenshot({ path: rawLog + ".png" });
	}
	await page.close();
	if (t.failures || errors.length || result.intervals.length !== frames)
		result.failures.push("invalid frame block " + errors.join(", "));
	if (result.readyFrame + 1 >= frames)
		result.failures.push("missing final replay interval");
	const production = result.steps.filter((s) => !s.done);
	return {
		pair,
		scene,
		refineries,
		arm: replay ? "replay" : "control",
		renderer,
		loadBefore,
		loadAfter,
		errors: errors.length,
		shaderFailures: t.failures,
		...prepared,
		...result,
		frame: summary(result.intervals),
		callback: summary(result.callbackIntervals),
		warmFrame: summary(prepared.warmIntervals),
		work: summary(result.calls.map((s) => s.ms)),
		step: production.length ? summary(production.map((s) => s.ms)) : null,
		finalStep: result.steps.filter((s) => s.done),
		overruns: result.intervals.flatMap((ms, index) =>
			ms > NAV_FRAME_BUDGET_MS
				? [
						{
							index,
							ms,
							calls: result.frameCalls[index - 1] ?? [],
							setup: index === 0,
						},
					]
				: [],
		),
		callbackOverruns: result.callbackIntervals.flatMap((ms, index) =>
			ms > NAV_FRAME_BUDGET_MS
				? [{ index, ms, calls: result.frameCalls[index] }]
				: [],
		),
	};
}
const fixtures = Object.fromEntries(
	[1, 4].map((count) => {
		const source =
			'import { refineryFrameWorld } from "./tests/helpers/refinery-frame-world.ts"; import { advanceTo, serializeWorld } from "./src/world-state.ts"; const {world,record,target}=refineryFrameWorld(' +
			count +
			'); console.log(JSON.stringify({seed:world.seed,system:record.index,station:record.index+":station-refinery",target,start:serializeWorld(world),expected:serializeWorld(advanceTo(world,target))}));';
		return [
			count,
			JSON.parse(execFileSync("bun", ["-e", source], { encoding: "utf8" })),
		];
	}),
);
const rawLog =
	process.env.INDUSTRY_FRAME_LOG ??
	"/tmp/seelite-industry-frames-" + process.pid + ".jsonl";
console.error("raw blocks: " + rawLog);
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
	const diagnostic = await block(browser, {
		refineries: 4,
		replay: true,
		pair: -1,
		fixture: fixtures[4],
		profile: true,
		scene: "flight",
	});
	appendFileSync(rawLog + ".diagnostic", JSON.stringify(diagnostic) + "\n");
	if (diagnostic.failures.length) throw Error(diagnostic.failures.join("; "));
	const blocks = [];
	for (let pair = 0; pair < pairs; pair++) {
		for (const scene of pair % 2
			? ["docked", "flight"]
			: ["flight", "docked"]) {
			for (const refineries of pair % 2 ? [4, 1] : [1, 4]) {
				for (const replay of pair % 2 ? [true, false] : [false, true]) {
					const result = await block(browser, {
						refineries,
						replay,
						pair,
						fixture: fixtures[refineries],
						scene,
					});
					blocks.push(result);
					appendFileSync(rawLog, JSON.stringify(result) + "\n");
					if (result.failures.length)
						throw Error(result.failures.join("; ") + "; raw block: " + rawLog);
					console.error(
						JSON.stringify({
							refineries,
							scene,
							pair,
							arm: result.arm,
							frame: result.frame,
							tradingReadyMs: result.tradingReadyMs,
							load: result.loadAfter,
						}),
					);
				}
			}
		}
	}
	console.log(
		JSON.stringify({
			version: 2,
			revision: execFileSync("git", ["rev-parse", "HEAD"], {
				encoding: "utf8",
			}).trim(),
			hardware: cpus()[0].model,
			cpus: cpus().length,
			frames,
			pairs,
			referenceMs: NAV_FRAME_BUDGET_MS,
			lateMs: LATE_FRAME_MS,
			comparisons: ["flight", "docked"].flatMap((scene) =>
				[1, 4].map((refineries) => {
					const selected = blocks.filter(
						(b) => b.refineries === refineries && b.scene === scene,
					);
					const arms = ["control", "replay"].map((arm) => {
						const rows = selected.filter((b) => b.arm === arm);
						return {
							arm,
							frame: summary(rows.flatMap((b) => b.intervals)),
							authorityReady: summary(rows.map((b) => b.authorityReadyMs)),
							tradingReady:
								scene === "docked"
									? summary(rows.map((b) => b.tradingReadyMs))
									: null,
						};
					});
					return {
						scene,
						refineries,
						arms,
						pairs: Array.from({ length: pairs }, (_, pair) => {
							const control = selected.find(
								(b) => b.pair === pair && b.arm === "control",
							);
							const replay = selected.find(
								(b) => b.pair === pair && b.arm === "replay",
							);
							return {
								pair,
								extraOverReference:
									replay.frame.overReference - control.frame.overReference,
								extraOverLate: replay.frame.overLate - control.frame.overLate,
								p95DeltaMs: replay.frame.p95Ms - control.frame.p95Ms,
								replayPhase: summary(
									replay.intervals.slice(1, replay.readyFrame + 2),
								),
								controlPhase: summary(
									control.intervals.slice(1, replay.readyFrame + 2),
								),
								authorityDelayMs:
									replay.authorityReadyMs - control.authorityReadyMs,
							};
						}),
					};
				}),
			),
			blocks,
		}),
	);
} finally {
	await browser?.close();
	await server?.close();
	release();
}
