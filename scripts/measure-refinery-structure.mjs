import {
	mkdirSync,
	writeFileSync,
	rmSync,
	readFileSync,
	readdirSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { cpus, loadavg } from "node:os";
import { build, preview } from "vite";
import { treeDeclaration } from "./lib/tree-declaration.mjs";
import { holdProbeLockOrExit } from "./lib/probe-lock.mjs";
import { gameUrl } from "./lib/game-url.mjs";
import { median, seededShuffler } from "./lib/measurement.mjs";
import { assertRefineryStructureWork } from "./lib/refinery-structure-work.mjs";
import { assertPlayersRenderer } from "./lib/players-renderer.mjs";
import {
	bootedGame,
	guardedOrigin,
	installViewPlacement,
	launchChromium,
	tally,
} from "./probe-guard.mjs";

const out = resolve(
	process.env.OUT ?? "/Users/fischer/work/cyphr/spark/seelite-looks/1539",
);
const port = Number(process.env.PORT ?? 5239);
const frames = 60;
const blocks = 5;
const orderSeed = 1539;
const shuffle = seededShuffler(orderSeed);
const t = tally();
mkdirSync(out, { recursive: true });
await build({ logLevel: "error" });
const release = await holdProbeLockOrExit("node 1539 focused refinerys");
let server, browser;
const report = {
	started: new Date().toISOString(),
	load: loadavg(),
	cpu: cpus()[0]?.model,
	cores: cpus().length,
	frames,
	blocks,
	orderSeed,
	build: {
		kind: "Vite production bundle",
		scripts: readdirSync("dist/assets")
			.filter((f) => f.endsWith(".js"))
			.map((name) => ({
				name,
				sha256: createHash("sha256")
					.update(readFileSync(join("dist/assets", name)))
					.digest("hex"),
			})),
	},
	fixtures: [],
	errors: [],
	passed: false,
};

async function motion(page, label, after) {
	const session = await page.context().newCDPSession(page);
	const dir = join(out, ".frames-" + label);
	mkdirSync(dir, { recursive: true });
	const shots = [];
	const acknowledgements = new Set();
	const onFrame = (event) => {
		const path = join(dir, `${String(shots.length).padStart(5, "0")}.jpg`);
		writeFileSync(path, Buffer.from(event.data, "base64"));
		shots.push({ path, at: event.metadata.timestamp });
		const acknowledgement = session.send("Page.screencastFrameAck", {
			sessionId: event.sessionId,
		});
		acknowledgements.add(acknowledgement);
		acknowledgement.then(
			() => acknowledgements.delete(acknowledgement),
			(error) => {
				acknowledgements.delete(acknowledgement);
				report.errors.push(error.message);
			},
		);
	};
	session.on("Page.screencastFrame", onFrame);
	await page.evaluate((on) => {
		window.__refineryArm(on);
		window.__refineryPlace(0);
	}, after);
	await session.send("Page.startScreencast", {
		format: "jpeg",
		quality: 90,
		maxWidth: 1440,
		maxHeight: 900,
		everyNthFrame: 1,
	});
	const cadence = await page.evaluate(async () => {
		const intervals = [];
		let start, previous;
		await new Promise((done) => {
			const step = (now) => {
				start ??= now;
				if (previous !== undefined) intervals.push(now - previous);
				previous = now;
				const t = Math.min(1, (now - start) / 12000);
				window.__refineryPlace(t);
				if (t < 1) requestAnimationFrame(step);
				else done();
			};
			requestAnimationFrame(step);
		});
		return intervals;
	});
	await session.send("Page.stopScreencast");
	session.off("Page.screencastFrame", onFrame);
	await Promise.allSettled([...acknowledgements]);
	await session.detach();
	if (shots.length < 20) throw Error("No usable motion frames for " + label);
	const list = shots.flatMap((s, i) => [
		`file '${s.path}'`,
		`duration ${Math.max(0.001, (shots[i + 1]?.at ?? s.at + 1 / 30) - s.at)}`,
	]);
	writeFileSync(join(dir, "frames.txt"), list.join("\n"));
	const file = join(out, label + ".mp4");
	const ffmpeg = spawnSync(
		"ffmpeg",
		[
			"-hide_banner",
			"-loglevel",
			"error",
			"-f",
			"concat",
			"-safe",
			"0",
			"-i",
			join(dir, "frames.txt"),
			"-fps_mode",
			"vfr",
			"-c:v",
			"libx264",
			"-pix_fmt",
			"yuv420p",
			"-y",
			file,
		],
		{ encoding: "utf8" },
	);
	if (ffmpeg.status !== 0) throw Error(ffmpeg.stderr || "ffmpeg failed");
	rmSync(dir, { recursive: true });
	return {
		file,
		capturedFrames: shots.length,
		cadenceMs: { median: median(cadence), max: Math.max(...cadence) },
		note: "Capture overhead is included in this cadence; use the separate fenced blocks for cost.",
	};
}

const viewWaypoints = {
	a: [
		[
			[1720, 1550, 2470],
			[60, 140, 0],
		],
		[
			[638, 767, 825],
			[76, 394, 0],
		],
		[
			[27, 589, 395],
			[74, 441, 90],
		],
		[
			[-500, 700, 300],
			[50, 430, 0],
		],
	],
	b: [
		[
			[1890, 1450, 2560],
			[0, 0, -154],
		],
		[
			[1385, 605, 560],
			[555, 148, 32],
		],
		[
			[923, 367, 190],
			[609, 215, 51],
		],
		[
			[700, 500, -700],
			[300, 100, -230],
		],
	],
	c: [
		[
			[2700, 905, 1820],
			[0, 0, -348],
		],
		[
			[1120, 330, 107],
			[342, 0, -433],
		],
		[
			[695, 80, -536],
			[358, 0, -563],
		],
		[
			[600, 300, -950],
			[250, 0, -650],
		],
	],
	d: [
		[
			[1430, 2110, 2380],
			[68, 94, -50],
		],
		[
			[630, 973, 673],
			[90, 332, -50],
		],
		[
			[106, 590, 223],
			[95, 356, -69],
		],
		[
			[-550, 600, 250],
			[50, 350, -69],
		],
	],
};

async function openFixture(browser, origin, { system, name, quality }) {
	const page = await browser.newPage({
		viewport: { width: 1440, height: 900 },
		deviceScaleFactor: 1,
	});
	t.watchShaders(page, `${name}-${quality}`);
	await page.route(
		"https://counterscale.jens-christian-66c.workers.dev/**",
		(route) =>
			route.fulfill({
				status: 200,
				contentType: "application/javascript",
				body: "",
			}),
	);
	page.on("pageerror", (e) => report.errors.push(e.message));
	page.on("console", (msg) => {
		if (msg.type() === "error") report.errors.push(msg.text());
	});
	await installViewPlacement(page);
	await page.goto(
		gameUrl(origin, {
			seed: 42,
			system,
			"no-save": true,
			"models-full": true,
		}),
		{ waitUntil: "load" },
	);
	await bootedGame(page, 180000);
	await page.waitForFunction(
		() => window.__seelite.modelsSettled(),
		undefined,
		{ timeout: 180000 },
	);
	const renderer = await assertPlayersRenderer(
		page,
		"measure refinery structure",
	);
	return { page, renderer };
}

async function installRefineryControls(page, form, quality) {
	return page.evaluate(
		async ({ form, quality, views }) => {
			const g = window.__seelite;
			g.clockHeld = true;
			g.settings.set("quality", quality);
			g.clearTrafficPresentation();
			g.trafficSystemIndex = g.world.system.record.index;
			g.trafficActors = [];
			g.trafficInbound = [];
			const station = g.world.system.contents.stations.find(
				(s) => s.type === "refinery",
			);
			if (station?.formId !== form) throw Error("Wrong refinery fixture");
			const body = g.world.system.bodies.find((b) => b.id === station.id);
			const mesh = g.stationVisuals.get(station.id);
			const structure = mesh.root.getObjectByName("refinery-structure");
			if (structure?.children.length !== 4)
				throw Error("Structure not installed");
			const V = g.nearScene.position.constructor;
			await window.__viewAlongAxis(station.id, 2);
			g.render(0);
			structure.updateWorldMatrix(true, false);
			const modelFrame = structure.matrixWorld.clone();
			const camera = g.cameraPos();
			const sourceEye = new V(camera.x, camera.y, camera.z);
			const world = (p) =>
				new V(p.x / 1000, p.y / 1000, p.z / 1000)
					.applyQuaternion(mesh.root.quaternion)
					.add(new V(body.pos.x, body.pos.y, body.pos.z));
			const fromModel = (a) =>
				new V(...a).applyMatrix4(modelFrame).add(sourceEye);
			const up = fromModel([0, 1, 0])
				.sub(fromModel([0, 0, 0]))
				.normalize();
			const aim = (eye, target, roll) => {
				g.world.ship.pos = { x: eye.x, y: eye.y, z: eye.z };
				g.world.ship.vel = g.stationVelocity(station.id);
				const matrix = new g.nearCamera.matrixWorld.constructor().lookAt(
					eye,
					target,
					up,
				);
				g.orientation.setFromRotationMatrix(matrix);
				g.orientation.multiply(
					new g.orientation.constructor().setFromAxisAngle(
						new V(0, 0, 1),
						roll,
					),
				);
				g.render(0);
			};
			window.__refineryPlace = (t) => {
				const f = Math.min(2.999999, t * 3),
					i = Math.floor(f),
					alpha = f - i;
				const eye = fromModel(views[i][0]).lerp(
					fromModel(views[i + 1][0]),
					alpha,
				);
				const target = fromModel(views[i][1]).lerp(
					fromModel(views[i + 1][1]),
					alpha,
				);
				aim(eye, target, (Math.sin(t * Math.PI * 2) * Math.PI) / 6);
			};
			window.__refineryApproach = () => {
				const eye = world({ x: 0, y: 0, z: 900 });
				aim(eye, world({ x: 0, y: 0, z: 0 }), 0);
			};
			window.__refineryArm = (after) => {
				structure.visible = after;
				g.renderer.shadowMap.needsUpdate = true;
				g.render(0);
			};
			const maps = new Set();
			mesh.root.traverse((o) => {
				if (o.isMesh)
					for (const m of [o.material].flat())
						if (m.lightMap) maps.add(m.lightMap.uuid);
			});
			if (maps.size || mesh.planetshine)
				throw Error("Unexpected refinery lightmap or planetshine");
			return {
				id: station.id,
				workMaps: maps.size,
				parent: body.parentId,
				structureBatches: structure.children.length,
				preset: g.settings.value.quality,
			};
		},
		{ form, quality, views: viewWaypoints[form] },
	);
}

async function measureView(page, view, { form, name, quality }) {
	await page.evaluate((view) => {
		if (view === "structure") window.__refineryPlace(0.5);
		else window.__refineryApproach();
	}, view);
	const row = { view, before: [], after: [], captures: [] };
	for (const after of [false, true]) {
		await page.evaluate((on) => window.__refineryArm(on), after);
		await page.evaluate(
			() =>
				new Promise((r) =>
					requestAnimationFrame(() => requestAnimationFrame(r)),
				),
		);
		const path = join(
			out,
			`${name}-${quality}-${view}-${after ? "after" : "before"}.png`,
		);
		await page.screenshot({ path });
		row.captures.push(path);
	}
	for (let block = 0; block < blocks; block++)
		for (const after of shuffle([false, true])) {
			const sample = await page.evaluate(
				({ after, frames }) => {
					const g = window.__seelite,
						gl = g.renderer.getContext(),
						pixel = new Uint8Array(4);
					window.__refineryArm(after);
					for (let i = 0; i < 12; i++) g.render(0);
					gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
					const start = performance.now();
					for (let i = 0; i < frames; i++) g.render(0);
					const submitted = performance.now();
					gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
					const end = performance.now();
					const reset = g.renderer.info.autoReset;
					g.renderer.info.autoReset = false;
					g.renderer.info.reset();
					g.render(0);
					const { calls, triangles } = g.renderer.info.render;
					g.renderer.info.autoReset = reset;
					return {
						ms: (end - start) / frames,
						submitMs: (submitted - start) / frames,
						calls,
						triangles,
						glError: gl.getError(),
					};
				},
				{ after, frames },
			);
			if (sample.glError) throw Error("WebGL error " + sample.glError);
			row[after ? "after" : "before"].push(sample);
		}
	for (const arm of ["before", "after"])
		row[arm + "Summary"] = {
			medianMs: median(row[arm].map((s) => s.ms)),
			minMs: Math.min(...row[arm].map((s) => s.ms)),
			maxMs: Math.max(...row[arm].map((s) => s.ms)),
			calls: row[arm][0].calls,
			triangles: row[arm][0].triangles,
		};
	for (let block = 0; block < blocks; block++)
		assertRefineryStructureWork(form, row.before[block], row.after[block]);
	console.log(
		name,
		quality,
		view,
		JSON.stringify({
			before: row.beforeSummary,
			after: row.afterSummary,
		}),
	);
	return row;
}

try {
	server = await preview({
		plugins: [
			{
				name: "refinery-measurement-tree",
				configurePreviewServer(s) {
					treeDeclaration().configureServer(s);
				},
			},
		],
		preview: {
			host: "127.0.0.1",
			port,
			strictPort: true,
		},
	});
	const origin = `http://127.0.0.1:${port}`;
	await guardedOrigin(origin);
	browser = await launchChromium({ headless: false });
	for (const quality of ["high", "low"])
		for (const [form, system, name] of [
			["a", 0, "warren"],
			["b", 3, "collar"],
			["c", 11, "spar"],
			["d", 8, "works"],
		]) {
			const { page, renderer } = await openFixture(browser, origin, {
				system,
				name,
				quality,
			});
			try {
				const setup = await installRefineryControls(page, form, quality);
				const fixture = {
					form,
					system,
					name,
					quality,
					renderer,
					setup,
					views: [],
					motion: [],
				};
				report.fixtures.push(fixture);
				for (const view of ["structure", "docking-axis"])
					fixture.views.push(await measureView(page, view, fixture));
				for (const after of [false, true])
					fixture.motion.push(
						await motion(
							page,
							`${name}-${quality}-roll-flyby-${after ? "after" : "before"}`,
							after,
						),
					);
				writeFileSync(
					join(out, "measurement.json"),
					JSON.stringify(report, null, 2),
				);
			} finally {
				await page.close();
			}
		}
	if (report.errors.length || t.failures)
		throw Error("Page errors or shader tally failed");
	report.passed = true;
	console.log(
		"PASS: focused refinery captures, motion and cost on both quality presets; no page or WebGL errors.",
	);
} catch (error) {
	report.errors.push(String(error?.message ?? error));
	throw error;
} finally {
	await browser?.close();
	await new Promise((done) =>
		server ? server.httpServer.close(done) : done(),
	);
	report.ended = new Date().toISOString();
	report.endLoad = loadavg();
	writeFileSync(join(out, "measurement.json"), JSON.stringify(report, null, 2));
	release();
}
