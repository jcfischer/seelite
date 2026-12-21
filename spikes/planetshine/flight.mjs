import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve, sep } from "node:path";
import {
	bootedGame,
	guardedOrigin,
	launchChromium,
} from "../../scripts/probe-guard.mjs";
import { gameUrl } from "../../scripts/lib/game-url.mjs";
import { holdProbeLockOrExit } from "../../scripts/lib/probe-lock.mjs";
import { installCompositeFrame } from "../../scripts/lib/composite-frame.mjs";
import { assertPlayersRenderer } from "../../scripts/lib/players-renderer.mjs";
import { rollingStatistics } from "../../src/frame-statistics.js";

const [givenOrigin, output, baseOrigin] = process.argv.slice(2);
if (!givenOrigin || !output)
	throw new Error(
		"Supply the flight server, external output directory and optional base server",
	);
const out = resolve(output);
if (out === process.cwd() || out.startsWith(process.cwd() + sep))
	throw new Error("Keep evidence outside the checkout");
await mkdir(out, { recursive: true });
const viewport = { width: 1440, height: 900 };
const seed = 42;
const system = 4;
const litTime = 1580;
const eclipseTime = 4780;
const slotStandOffKm = 1.1;
const runInKms = 0.055;
const samples = 90;
const repeats = 5;
let browser;
const release = await holdProbeLockOrExit("1498 Coriolis planetshine flight", {
	stopFirst: () => browser?.close(),
});
const errors = [];
const favicon404s = [];

async function open(url) {
	const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
	page.on("pageerror", (error) => errors.push(error.message));
	const faviconUrl = new URL("/favicon.ico", url).href;
	page.on("console", (line) => {
		if (line.type() !== "error") return;
		const location = line.location().url;
		const message = line.text();
		if (location === faviconUrl && message.includes("status of 404")) {
			favicon404s.push(location);
			return;
		}
		errors.push(`${location}: ${message}`);
	});
	await installCompositeFrame(page);
	await page.addInitScript(() => {
		localStorage.setItem(
			"seelite:settings:v1",
			JSON.stringify({ quality: "high", renderScale: 1 }),
		);
	});
	await page.goto(
		gameUrl(url, {
			seed,
			system,
			"no-save": true,
			"coriolis-start": "approach",
			raider: "off",
		}),
	);
	await bootedGame(page, 120000);
	const renderer = await assertPlayersRenderer(page, "Coriolis planetshine");
	await page.evaluate(
		async ({ litTime, slotStandOffKm, runInKms }) => {
			const g = window.__seelite;
			g.clockHeld = true;
			const sim = await import("/src/sim.ts");
			const v = await import("/src/vec3.ts");
			const station = () =>
				g.world.system.contents.stations.find(
					(s) => s.type === "trade" && s.formId === "a",
				);
			if (!station() || g.commander.hull !== "courier")
				throw new Error("Expected a Coriolis and stock courier");
			const bodies = () => {
				const entry = station();
				const { byId } = g.world.system;
				return {
					entry,
					body: byId.get(entry.id),
					parent: byId.get(entry.parentId),
				};
			};
			const frame = () => new Promise((r) => requestAnimationFrame(r));
			const place = (time, range) => {
				const { entry, body, parent } = bodies();
				g.world.gameTime = time;
				sim.advanceSystem(g.world.system, time);
				const dock = g.dockingSnapshot(entry.id);
				const radial = v.normalizeOr(v.sub(parent.pos, body.pos), v.v3());
				const tangent = v.cross(dock.axis, v.cross(radial, dock.axis));
				const lateral =
					v.length(tangent) > 1e-8
						? v.normalizeOr(tangent, dock.basis.up)
						: dock.basis.up;
				const relative = v.add(
					v.scale(dock.axis, dock.planeKm + range),
					v.scale(lateral, range * 0.32),
				);
				const nose = v.normalizeOr(
					v.scale(relative, -1),
					v.scale(dock.axis, -1),
				);
				g.world.ship.pos = v.add(body.pos, relative);
				g.world.ship.vel = v.add(
					g.stationVelocity(entry.id),
					v.scale(nose, runInKms),
				);
				sim.markShipPlaced(g.world);
				g.targetId = entry.id;
				g.view = "cockpit";
				g.setHeadLook("forward");
				g.setThrottle(runInKms / sim.ASSIST_CAP_KMS);
				g.setAttitude(nose, dock.basis.up);
			};
			const state = () => {
				const { entry, body, parent } = bodies();
				const star = g.world.system.byId.get("star");
				const light = g.stationVisuals.get(entry.id).planetshine;
				return {
					time: g.world.gameTime,
					system: g.world.system.record.index,
					pos: g.world.ship.pos,
					vel: g.world.ship.vel,
					orientation: g.orientation.toArray(),
					quality: g.settings.value.quality,
					dock: g.dockingSnapshot(entry.id),
					surface: parent?.appearance.surface,
					phaseCosine: v.dot(
						v.normalizeOr(v.sub(star.pos, parent.pos), v.v3()),
						v.normalizeOr(v.sub(body.pos, parent.pos), v.v3()),
					),
					layer: g.layers.get(entry.id),
					rays: light?.rays.map((r) => r.toArray()),
					tint: light?.tint.toArray(),
					drawingBuffer: [
						g.renderer.domElement.width,
						g.renderer.domElement.height,
					],
					impacts: g.collisionImpacts,
				};
			};
			const poseLit = (gain) => {
				g.coriolisPlanetshineGain = gain;
				place(litTime, slotStandOffKm);
			};
			window.flight1498 = { g, sim, bodies, place, poseLit, frame, state };
			place(litTime, slotStandOffKm);
			g.render(0);
			const limit = performance.now() + 120000;
			const detail = () => g.stationVisuals.get(bodies().entry.id)?.lateDetail;
			while (!g.modelsSettled() || !detail()?.attached || !g.environmentMap) {
				if (detail()?.failure) throw detail().failure;
				if (performance.now() > limit)
					throw new Error("Local flight models did not settle");
				await frame();
			}
			await g.whenSkyReady();
		},
		{ litTime, slotStandOffKm, runInKms },
	);
	const lifecycle = await page.context().newCDPSession(page);
	return { page, renderer, lifecycle };
}

async function configure(page, quality, gain, time) {
	return page.evaluate(
		async ({ quality, gain, time, range }) => {
			const { g, place, frame, state } = window.flight1498;
			g.settings.set("quality", quality);
			g.coriolisPlanetshineGain = gain;
			place(time, range);
			for (let i = 0; i < 12; i++) await frame();
			return state();
		},
		{ quality, gain, time, range: slotStandOffKm },
	);
}

async function comparePixels(page) {
	return page.evaluate(() => {
		const { g, state } = window.flight1498;
		const gain = g.coriolisPlanetshineGain;
		const read = () =>
			window.__compositeFrame(720, 450, {
				x: 210,
				y: 130,
				width: 300,
				height: 150,
			}).data;
		g.coriolisPlanetshineGain = 0;
		const off = read();
		g.coriolisPlanetshineGain = gain;
		const on = read();
		let changed = 0;
		const lift = [0, 0, 0];
		for (let i = 0; i < off.length; i += 4) {
			const dr = on[i] - off[i];
			const dg = on[i + 1] - off[i + 1];
			const db = on[i + 2] - off[i + 2];
			if (Math.max(Math.abs(dr), Math.abs(dg), Math.abs(db)) >= 2) changed++;
			lift[0] += dr;
			lift[1] += dg;
			lift[2] += db;
		}
		return { changed, lift, state: state() };
	});
}

async function motion(page, name, quality, gain, time) {
	const start = await configure(page, quality, gain, time);
	const shots = [];
	for (let shot = 0; shot < 9; shot++) {
		shots.push(
			await page.evaluate(async (shot) => {
				const { g, frame, state } = window.flight1498;
				if (shot) {
					for (let tick = 0; tick < 10; tick++) g.step(g.units.MAX_DT);
				}
				await frame();
				return state();
			}, shot),
		);
		await page.screenshot({
			path: resolve(out, `${name}-${String(shot).padStart(2, "0")}.png`),
		});
	}
	assert.equal(shots.at(-1).impacts, start.impacts, "approach collision");
	assert.ok(shots.at(-1).time > start.time, "world advanced during approach");
	assert.ok(
		shots.at(-1).dock.rangeKm < start.dock.rangeKm,
		"courier closed on the station",
	);
	await writeFile(resolve(out, `${name}.json`), JSON.stringify(shots, null, 2));
}

async function timing(page, quality, gain) {
	await configure(page, quality, gain, litTime);
	const data = await page.evaluate(async (samples) => {
		const { g, frame, state } = window.flight1498;
		await g.enableFrameAttribution();
		for (let i = 0; i < 24; i++) await frame();
		const start = state();
		const marks = [];
		for (let i = 0; i <= samples; i++) {
			marks.push(await frame());
			g.step(g.units.MAX_DT);
		}
		const end = state();
		const attribution = g.attributionSnapshot();
		g.disableFrameAttribution();
		return {
			start,
			end,
			attribution,
			periods: marks.slice(1).map((t, i) => t - marks[i]),
		};
	}, samples);
	assert.equal(
		data.start.drawingBuffer.join("x"),
		data.end.drawingBuffer.join("x"),
	);
	assert.equal(data.end.impacts, data.start.impacts);
	assert.ok(data.end.time > data.start.time);
	assert.ok(
		data.end.dock.rangeKm < data.start.dock.rangeKm,
		"timed flight closed on the station",
	);
	return { ...data, cadence: rollingStatistics(data.periods) };
}

async function verifyLighting(page, gain) {
	const verification = {};
	for (const quality of ["high", "low"]) {
		await configure(page, quality, gain, litTime);
		const cool = await comparePixels(page);
		assert.ok(
			cool.changed > 0 && cool.lift[2] > cool.lift[0],
			`cool ${quality} light missing`,
		);
		await configure(page, quality, gain, eclipseTime);
		const eclipse = await comparePixels(page);
		assert.equal(eclipse.changed, 0, "eclipse control should be unchanged");
		verification[quality] = { cool, eclipse };
	}
	for (const arm of [0, gain / 2, gain])
		await motion(page, `cool-high-gain-${arm}`, "high", arm, litTime);
	for (const arm of [0, gain])
		await motion(page, `cool-low-gain-${arm}`, "low", arm, litTime);
	await motion(page, "eclipse-control", "high", gain, eclipseTime);
	const originalSurface = await page.evaluate(() => {
		const appearance = window.flight1498.bodies().parent.appearance;
		const original = appearance.surface;
		appearance.surface = "desert";
		return original;
	});
	await configure(page, "high", gain, litTime);
	verification.warmClassFixture = await comparePixels(page);
	assert.ok(
		verification.warmClassFixture.lift[0] >
			verification.warmClassFixture.lift[2],
		"warm light missing",
	);
	for (const arm of [0, gain])
		await motion(
			page,
			`warm-class-fixture-high-gain-${arm}`,
			"high",
			arm,
			litTime,
		);
	await page.evaluate((surface) => {
		window.flight1498.bodies().parent.appearance.surface = surface;
	}, originalSurface);

	verification.layer = await page.evaluate((gain) => {
		const { g, place, poseLit, state } = window.flight1498;
		poseLit(gain);
		g.render(0);
		const near = state();
		place(state().time, g.units.HANDOFF_KM * g.units.HANDOFF_HYSTERESIS * 2);
		g.render(0);
		return { near, far: state() };
	}, gain);
	assert.equal(verification.layer.near.layer, "near");
	assert.equal(verification.layer.far.layer, "far");
	assert.deepEqual(verification.layer.far.rays, verification.layer.near.rays);
	assert.deepEqual(verification.layer.far.tint, verification.layer.near.tint);

	verification.distantParentFixture = await page.evaluate((gain) => {
		const { g, bodies, poseLit, state } = window.flight1498;
		poseLit(gain);
		g.render(0);
		const normal = state();
		const { body, parent } = bodies();
		const original = { ...parent.pos };
		for (const key of ["x", "y", "z"])
			parent.pos[key] = body.pos[key] + 10 * (original[key] - body.pos[key]);
		g.render(0);
		const distant = state();
		Object.assign(parent.pos, original);
		return { normal, distant };
	}, gain);
	const rayLength = (sample) =>
		sample.rays.reduce((sum, ray) => sum + Math.hypot(...ray), 0);
	const { normal, distant } = verification.distantParentFixture;
	assert.ok(
		rayLength(distant) > 0 && rayLength(distant) < rayLength(normal) / 50,
	);

	verification.noParentFixture = await page.evaluate((gain) => {
		const { g, poseLit, bodies } = window.flight1498;
		poseLit(gain);
		const { entry, body } = bodies();
		const station = g.stationVisuals.get(entry.id);
		const star = g.world.system.byId.get("star");
		g.updateStationPlanetshine(
			station,
			{ ...body, id: "test-no-parent" },
			star.pos,
		);
		const binding = station.planetshine;
		return {
			tint: binding.tint.toArray(),
			rays: binding.rays.map((ray) => ray.toArray()),
		};
	}, gain);
	assert.equal(rayLength(verification.noParentFixture), 0);
	assert.deepEqual(verification.noParentFixture.tint, [0, 0, 0]);
	verification.systemChange = await page.evaluate(async (slotStandOffKm) => {
		const { g, sim, place, state, bodies, frame } = window.flight1498;
		const old = g.stationVisuals.get(bodies().entry.id).planetshine;
		sim.jumpWorldTo(g.world, g.world.galaxy.systems[11]);
		g.rebuildSystem();
		await frame();
		const { entry, parent } = bodies();
		const fresh = g.stationVisuals.get(entry.id).planetshine;
		const start = g.world.gameTime;
		for (let t = start; t < start + 100000; t += 100) {
			place(t, slotStandOffKm);
			if (state().phaseCosine > 0.5) break;
		}
		g.render(0);
		return {
			newBinding: fresh !== old,
			host: parent?.id ?? null,
			sample: state(),
		};
	}, slotStandOffKm);
	assert.equal(verification.systemChange.sample.system, 11);
	assert.ok(verification.systemChange.newBinding);
	assert.ok(verification.systemChange.host);
	assert.ok(rayLength(verification.systemChange.sample) > 0);
	return verification;
}

async function openBaseline() {
	if (!baseOrigin) return null;
	const { root } = await (await fetch(`${baseOrigin}/__seelite/tree`)).json();
	const baseHead = execFileSync("git", ["-C", root, "rev-parse", "HEAD"])
		.toString()
		.trim();
	const target = execFileSync("git", ["rev-parse", "origin/main"])
		.toString()
		.trim();
	assert.equal(
		baseHead,
		target,
		"baseline checkout HEAD must equal origin/main",
	);
	assert.equal(
		execFileSync("git", [
			"-C",
			root,
			"status",
			"--porcelain",
			"--untracked-files=no",
		]).toString(),
		"",
	);
	const base = await open(baseOrigin);
	console.log(`Baseline ${baseHead}, ${base.renderer}`);
	return base;
}

async function runTimings(flightHead, base, gain) {
	const timings = [];
	for (const quality of ["high", "low"]) {
		for (let i = 0; i < repeats; i++) {
			const arms = [
				{ name: "off", ...flightHead, gain: 0 },
				{ name: "on", ...flightHead, gain },
			];
			if (base) arms.splice(1, 0, { name: "base", ...base, gain: 0 });
			if (i % 2) arms.reverse();
			for (const arm of arms) {
				const other = arm.name === "base" ? flightHead : base;
				await other?.lifecycle.send("Page.setWebLifecycleState", {
					state: "frozen",
				});
				await arm.lifecycle.send("Page.setWebLifecycleState", {
					state: "active",
				});
				await arm.page.bringToFront();
				const result = await timing(arm.page, quality, arm.gain);
				const { medianMs, p95Ms } = result.cadence;
				console.log(`${quality} ${i} ${arm.name}: ${medianMs} / ${p95Ms} ms`);
				timings.push({ quality, run: i, arm: arm.name, ...result });
			}
		}
	}
	return timings;
}

try {
	const origin = await guardedOrigin(givenOrigin);
	browser = await launchChromium();
	const head = await open(origin);
	const { page } = head;
	const gain = await page.evaluate(
		() => window.flight1498.g.coriolisPlanetshineGain,
	);
	const verification = await verifyLighting(page, gain);
	await writeFile(
		resolve(out, "verification.json"),
		JSON.stringify(verification, null, 2),
	);
	await page.close();
	const flightHead = await open(origin);
	const base = await openBaseline();
	const timings = await runTimings(flightHead, base, gain);

	await writeFile(
		resolve(out, "flight.json"),
		JSON.stringify(
			{
				renderer: head.renderer,
				viewport,
				seed,
				system,
				gain,
				errors,
				favicon404s,
				verification,
				timings,
			},
			null,
			2,
		),
	);
	assert.deepEqual(errors, [], "browser errors");
} finally {
	await browser?.close();
	release();
}
