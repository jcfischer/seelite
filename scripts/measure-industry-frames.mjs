import { appendFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { cpus, loadavg } from "node:os";
import { createServer } from "vite";
import { summary, summarizeBlock } from "./lib/refinery-frame-summary.mjs";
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

async function prepareScene({ fixture, scene }) {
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
		stamps.push(await new Promise((resolve) => requestAnimationFrame(resolve)));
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
}

async function sampleReplay({
	frames,
	refineries,
	replay,
	fixture,
	scene,
	pose,
}) {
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
				if (g.world.gameTime !== target || g.dockedStationContext() !== null)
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
	if (replay && steps.filter((s) => !s.done).length !== refineries * 30 * 48)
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
			!!settled && JSON.stringify(serializeWorld(settled)) === expectedBytes,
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
}

async function sampleFlush({ frames, refineries, arm, fixture }) {
	const { advanceSystem } = await import("/src/sim.ts");
	const { parseWorld, advanceWorldSteps, advanceTo, serializeWorld } =
		await import("/src/world-state.ts");
	const { parseSave, serializeSave, savedClock } = await import(
		"/src/save-envelope.ts"
	);
	const { SaveStore, indexedDbSaveBackend, memorySlotLocks } = await import(
		"/src/save-store.ts"
	);
	const { MARKET_PERIOD_MIN } = await import("/src/market.ts");
	const g = window.__seelite;
	const start = parseWorld(fixture.start);
	const target =
		arm === "short" ? start.gameTime + MARKET_PERIOD_MIN * 60 : fixture.target;
	const backend = indexedDbSaveBackend(indexedDB, "industry-flush");
	const store = new SaveStore({
		backend,
		locks: memorySlotLocks(),
		slot: "industry-flush",
		schedule: (fn, ms) => {
			const id = window.setTimeout(fn, ms);
			return () => window.clearTimeout(id);
		},
		current: () =>
			arm === "old"
				? { world: g.worldAtClock(), commander: g.commanderRecord() }
				: g.saveEnvelope(),
	});
	const tick = () => new Promise((resolve) => requestAnimationFrame(resolve));
	const traffic = g.updateTrafficAuthority.bind(g);
	const prototype = Object.getPrototypeOf(advanceWorldSteps(start, target)),
		next = prototype.next;
	const flushes = [],
		pending = [],
		intervals = [];
	let runs = 0,
		authorityCalls = 0,
		readyMs,
		inFlush = false,
		requested = [];
	const flush = (point) => {
		inFlush = true;
		const before = runs,
			at = performance.now();
		const written = store.flush("quit");
		const ms = performance.now() - at;
		inFlush = false;
		const row = { point, ms, runs: runs - before };
		flushes.push(row);
		requested.push(row);
		pending.push(
			written.then(() => {
				row.writtenMs = performance.now() - at;
			}),
		);
		return written;
	};
	let previous = await tick();
	const began = performance.now();
	prototype.next = function (...args) {
		const value = next.apply(this, args);
		if (!value.done) {
			runs++;
			if (!inFlush && !flushes.some((f) => f.point === "during"))
				flush("during");
		}
		return value;
	};
	g.updateTrafficAuthority = () => {
		const ready = traffic();
		authorityCalls++;
		if (authorityCalls === 1) flush("after");
		if (ready && readyMs === undefined) readyMs = performance.now() - began;
		return ready;
	};
	g.commerceWorld = start;
	g.world.gameTime = target;
	advanceSystem(g.world.system, target);
	let bytes, record;
	try {
		await flush("before");
		for (let i = 0; i < frames; i++) {
			const covered = requested;
			requested = [];
			const now = await tick();
			intervals.push(now - previous);
			for (const row of covered) row.nextFrameMs = now - previous;
			previous = now;
		}
		await Promise.all(pending);
		const raw = await backend.read("industry-flush", "live");
		bytes = new TextEncoder().encode(JSON.stringify(raw)).length;
		record = parseSave(raw);
	} finally {
		delete prototype.next;
		g.updateTrafficAuthority = traffic;
		await store.deleteSlot?.("industry-flush").catch(() => {});
	}
	const resumed = (world, at) =>
		JSON.stringify(serializeWorld(advanceTo(world, at)));
	const failures = [];
	if (readyMs === undefined) failures.push("authority never became ready");
	const clock = savedClock(record);
	if (
		clock < target ||
		resumed(record.world, clock) !== resumed(parseWorld(fixture.start), clock)
	)
		failures.push("saved record does not resume to the uninterrupted world");
	if (arm === "long" && flushes.some((f) => f.runs !== 0))
		failures.push("a deferred flush replayed production");
	if (arm === "long" && flushes.length !== 3)
		failures.push("an interruption point was missed");
	return {
		arm,
		refineries,
		flushes,
		intervals,
		readyMs,
		runs,
		bytes,
		failures,
		serializedBytes: new TextEncoder().encode(
			JSON.stringify(serializeSave(record)),
		).length,
	};
}

async function flushBlock(browser, { refineries, arm, fixture, scene, pair }) {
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
	await page.evaluate(prepareScene, { fixture, scene });
	const loadBefore = loadavg();
	const result = await page.evaluate(sampleFlush, {
		frames,
		refineries,
		arm,
		fixture,
	});
	await page.close();
	if (t.failures || errors.length)
		result.failures.push("page or shader errors " + errors.join(", "));
	return { scene, pair, renderer, loadBefore, loadAfter: loadavg(), ...result };
}

async function measureFlushes(browser, fixtures) {
	const rows = [];
	for (let pair = 0; pair < 3; pair++)
		for (const scene of ["flight", "docked"])
			for (const refineries of [1, 4])
				for (const arm of ["long", "short", "old"]) {
					const row = await flushBlock(browser, {
						refineries,
						arm,
						scene,
						pair,
						fixture: fixtures[refineries],
					});
					rows.push(row);
					appendFileSync(rawLog + ".flush", JSON.stringify(row) + "\n");
					if (row.failures.length)
						throw Error(row.failures.join("; ") + "; raw: " + rawLog);
				}
	return ["flight", "docked"].flatMap((scene) =>
		[1, 4].flatMap((refineries) =>
			["long", "short", "old"].map((arm) => {
				const selected = rows.filter(
					(r) =>
						r.scene === scene && r.refineries === refineries && r.arm === arm,
				);
				const all = selected.flatMap((r) => r.flushes);
				return {
					scene,
					refineries,
					arm,
					flushMs: summary(all.map((f) => f.ms)),
					nextFrameMs: summary(
						all.map((f) => f.nextFrameMs).filter((ms) => ms !== undefined),
					),
					flushRuns: Math.max(...all.map((f) => f.runs)),
					readyMs: summary(selected.map((r) => r.readyMs)),
					bytes: [...new Set(selected.map((r) => r.bytes))],
				};
			}),
		),
	);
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
	const prepared = await page.evaluate(prepareScene, { fixture, scene });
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
	const result = await page.evaluate(sampleReplay, {
		frames,
		refineries,
		replay,
		fixture,
		scene,
		pose: prepared.pose,
	});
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
		...summarizeBlock(prepared, result),
	};
}

const fixtures = Object.fromEntries(
	[1, 4].map((count) => {
		return [
			count,
			JSON.parse(
				execFileSync(
					"bun",
					["scripts/lib/refinery-frame-fixture.ts", String(count)],
					{ encoding: "utf8" },
				),
			),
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
	if (process.argv.includes("--flush")) {
		console.log(
			JSON.stringify({
				revision: execFileSync("git", ["rev-parse", "HEAD"], {
					encoding: "utf8",
				}).trim(),
				hardware: cpus()[0].model,
				referenceMs: NAV_FRAME_BUDGET_MS,
				flushes: await measureFlushes(browser, fixtures),
			}),
		);
	} else {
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
							throw Error(
								result.failures.join("; ") + "; raw block: " + rawLog,
							);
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
	}
} finally {
	await browser?.close();
	await server?.close();
	release();
}
