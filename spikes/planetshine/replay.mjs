import { mkdir, writeFile } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { performance } from "node:perf_hooks";
import {
	bootedGame,
	guardedOrigin,
	launchChromium,
} from "../../scripts/probe-guard.mjs";
import { holdProbeLockOrExit } from "../../scripts/lib/probe-lock.mjs";
import { gameUrl } from "../../scripts/lib/game-url.mjs";
import { assertPlayersRenderer } from "../../scripts/lib/players-renderer.mjs";
import { rollingStatistics } from "../../src/frame-statistics.js";

const [origin, output] = process.argv.slice(2);
if (!origin || !output)
	throw new Error("Supply the Vite origin and an external evidence directory");
const directory = resolve(output);
if (directory === process.cwd() || directory.startsWith(process.cwd() + sep))
	throw new Error("Keep evidence outside the checkout");
await mkdir(directory, { recursive: true });
let browser;
const release = await holdProbeLockOrExit("1497 courier baseline", {
	stopFirst: () => browser?.close(),
});
const measureFrames = 90;
const viewport = { width: 1440, height: 900 };
const url = gameUrl(origin, {
	seed: 42,
	system: 4,
	"no-save": true,
	"coriolis-start": "approach",
});
try {
	await guardedOrigin(origin);
	browser = await launchChromium();
	for (const [run, quality] of [
		"high",
		"low",
		"low",
		"high",
		"high",
		"low",
	].entries()) {
		const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
		await page.exposeFunction("__baselineCapture", (name) =>
			page
				.screenshot({
					path: resolve(directory, `run-${run}-${quality}-${name}.png`),
				})
				.then(() => undefined),
		);
		await page.addInitScript((arm) => {
			localStorage.setItem(
				"seelite:settings:v1",
				JSON.stringify({ quality: arm, renderScale: 1 }),
			);
		}, quality);
		const started = performance.now();
		await page.goto(url);
		await bootedGame(page, 120000);
		const readyMs = performance.now() - started;
		const loading = await page.evaluate(() => {
			const entries = performance
				.getEntriesByType("navigation")
				.concat(performance.getEntriesByType("resource"));
			return {
				entries: entries.length,
				transferBytes: entries.reduce(
					(sum, entry) => sum + entry.transferSize,
					0,
				),
			};
		});
		const renderer = await assertPlayersRenderer(page, "courier baseline");
		const data = await page.evaluate(
			async ({ quality, measureFrames }) => {
				const g = window.__seelite;
				const { advanceSystem, markShipPlaced, bodyVelocity } = await import(
					"/src/sim.ts"
				);
				const { equipmentNames, migrateEquipment } = await import(
					"/src/loadout.ts"
				);
				const station = g.world.system.contents.stations.find(
					(s) => s.type === "trade" && s.formId === "a",
				);
				if (!station || g.commander.hull !== "courier")
					throw new Error("Missing courier or Coriolis");
				const body = g.world.system.byId.get(station.id);
				const parent = g.world.system.byId.get(station.parentId);
				const star = g.world.system.byId.get("star");
				const add = (a, b, k = 1) => ({
					x: a.x + k * b.x,
					y: a.y + k * b.y,
					z: a.z + k * b.z,
				});
				const magnitude = (a) => Math.hypot(a.x, a.y, a.z);
				const unit = (a) => add({ x: 0, y: 0, z: 0 }, a, 1 / magnitude(a));
				const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
				const cross = (a, b) => ({
					x: a.y * b.z - a.z * b.y,
					y: a.z * b.x - a.x * b.z,
					z: a.x * b.y - a.y * b.x,
				});
				const angle = () =>
					dot(
						unit(add(star.pos, parent.pos, -1)),
						unit(add(body.pos, parent.pos, -1)),
					);
				const frame = () => new Promise((r) => requestAnimationFrame(r));
				if (
					g.settings.value.quality !== quality ||
					g.settings.value.renderScale !== 1
				)
					throw new Error("Playback booted with unexpected graphics settings");
				g.clockHeld = true;
				g.view = "cockpit";
				g.setHeadLook("forward");
				g.regime = "normal";
				const seek = (time) => {
					g.world.gameTime = time;
					advanceSystem(g.world.system, time);
				};
				const position = (pos, vel, nose, up) => {
					g.world.ship.pos = pos;
					g.world.ship.vel = vel;
					markShipPlaced(g.world);
					g.setThrottle(0);
					g.setAttitude(nose, up);
				};
				const pose = () => ({
					time: g.world.gameTime,
					ship: structuredClone(g.world.ship),
					orientation: g.orientation.toArray(),
					camera: g.view,
					headLook: g.headLook,
					fovDegrees: g.nearCamera.fov,
					throttle: g.throttle,
					regime: g.regime,
					rates: { ...g.rates },
					collisionImpacts: g.collisionImpacts,
					dock: g.dockingSnapshot(station.id),
					parentLightCosine: angle(),
				});
				const savedFrames = {};
				const measure = async (name, tick, preview) => {
					await g.enableFrameAttribution();
					for (let i = 0; i < 20; i++) await frame();
					const before = pose();
					const marks = [];
					for (let i = 0; i <= measureFrames; i++) {
						marks.push(await frame());
						tick?.(i);
					}
					savedFrames[name] = {
						before,
						after: pose(),
						periods: marks.slice(1).map((t, i) => t - marks[i]),
						attribution: g.attributionSnapshot(),
					};
					g.disableFrameAttribution();
					preview?.(23);
					await frame();
					savedFrames[name].capture = pose();
					await window.__baselineCapture(name);
				};
				for (let t = 0; t <= 100000; t += 20) {
					seek(t);
					if (angle() < -0.9) break;
				}
				const sunDirection = unit(add(star.pos, body.pos, -1));
				const towardParent = add(parent.pos, body.pos, -1);
				const eclipseAxisKm = magnitude(cross(sunDirection, towardParent));
				if (
					dot(towardParent, sunDirection) <= 0 ||
					eclipseAxisKm >= parent.radiusKm
				)
					throw new Error("The parent does not block the station-to-sun ray");
				const nightTime = g.world.gameTime;
				const dock = g.dockingSnapshot(station.id);
				const dockNose = unit(add({ x: 0, y: 0, z: 0 }, dock.axis, -1));
				g.targetId = station.id;
				position(
					add(body.pos, dock.axis, dock.planeKm + 3.2),
					add(g.stationVelocity(station.id), dockNose, 0.06),
					dockNose,
					dock.basis.up,
				);
				await measure("shadow-approach", () => g.step(g.units.MAX_DT));
				g.commander = {
					...g.commander,
					loadout: migrateEquipment(g.commander.hull, [
						...equipmentNames(g.commander.loadout ?? {}),
						g.dockingComputerName,
					]).loadout,
				};
				g.requestDockingClearance();
				g.toggleDockingComputer();
				const impacts = g.collisionImpacts;
				const dt = g.units.MAX_DT;
				for (let t = 0; t < 200 && g.dockPhase === "flying"; t += dt)
					g.step(dt);
				if (g.dockPhase !== "arriving" || g.collisionImpacts !== impacts)
					throw new Error("Docking flight did not cross the slot safely");
				const traversalDt = Math.min(
					dt,
					(g.dock.law.durationS * 0.75) / (measureFrames + 1),
				);
				await measure("slot-traversal", () => g.step(traversalDt));
				for (let t = 0; t < 200 && g.dockPhase === "arriving"; t += dt)
					g.step(dt);
				if (g.dockPhase !== "docked")
					throw new Error("Slot traversal did not finish at a berth");
				const berth = g.dockingSnapshot(station.id);
				g.resetDock();
				seek(nightTime);
				const lateral = dock.basis.up;
				const passOffset = body.radiusKm * 2;
				position(
					add(add(body.pos, lateral, passOffset), dock.axis, 0.12),
					add(g.stationVelocity(station.id), dockNose, 0.08),
					unit(
						add(
							body.pos,
							add(add(body.pos, lateral, passOffset), dock.axis, 0.12),
							-1,
						),
					),
					dock.axis,
				);
				await measure("safe-close-pass", () => g.step(dt));
				if (g.collisionImpacts !== impacts)
					throw new Error("Close pass collided");
				seek(nightTime);
				const sunlight = unit(add(star.pos, parent.pos, -1));
				const rollAxis = unit(cross(sunlight, { x: 0, y: 0, z: 1 }));
				const orbit = add(parent.pos, sunlight, parent.radiusKm * 1.35);
				const orbitVelocity = bodyVelocity(
					g.world.system,
					parent.id,
					g.world.gameTime,
				);
				const nose = unit(add(rollAxis, sunlight, -0.85));
				const up = unit(cross(nose, cross(nose, sunlight)));
				position(orbit, orbitVelocity, nose, up);
				await measure("sunlit-orbit", () => g.step(dt));
				const side = cross(nose, up);
				const roll = (i) => {
					const radians = (i * Math.PI) / 45;
					g.setAttitude(
						nose,
						add(
							add({ x: 0, y: 0, z: 0 }, up, Math.cos(radians)),
							side,
							Math.sin(radians),
						),
					);
				};
				await measure("planet-roll", roll, roll);
				return {
					record: g.world.system.record,
					station: { id: station.id, form: station.formId, name: body.name },
					parent: {
						id: parent.id,
						name: parent.name,
						radiusKm: parent.radiusKm,
					},
					hull: g.commander.hull,
					view: g.view,
					settings: g.settings.value,
					berth,
					eclipseAxisKm,
					buffer: {
						width: g.renderer.domElement.width,
						height: g.renderer.domElement.height,
					},
					savedFrames,
				};
			},
			{ quality, measureFrames },
		);
		for (const frame of Object.values(data.savedFrames))
			frame.frameMs = rollingStatistics(frame.periods);
		const result = {
			run,
			quality,
			url,
			viewport,
			readyMs,
			loading,
			renderer,
			...data,
		};
		await writeFile(
			resolve(directory, `run-${run}-${quality}.json`),
			JSON.stringify(result, null, 2),
		);
		await page.close();
	}
} finally {
	try {
		await browser?.close();
	} finally {
		release();
	}
}
