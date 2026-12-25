import { writeFileSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build, preview } from "vite";
import { gameUrl } from "./lib/game-url.mjs";
import { assertPlayersRenderer } from "./lib/players-renderer.mjs";
import { bootedGame, guardedOrigin, launchChromium } from "./probe-guard.mjs";

const ORIGIN = process.env.PROBE_ORIGIN ?? "http://localhost:5173";
const VIEWPORT = { width: 1440, height: 900 };
const LONG_MS = Number(process.env.LONG_MS ?? 25);
const SEED = Number(process.env.SEED ?? 47);
const arg = (name) => {
	const i = process.argv.indexOf(name);
	return i < 0 ? undefined : process.argv[i + 1];
};
const tracePath = arg("--trace");
const phases = (arg("--phases") ?? "boot,jump,flyby").split(",");

const production = process.argv.includes("--production");
let server;
let origin;
if (production) {
	const root = fileURLToPath(new URL("..", import.meta.url));
	const outDir = await mkdtemp(join(tmpdir(), "seelite-entry-hitches-"));
	await build({
		root,
		logLevel: "error",
		build: { outDir, emptyOutDir: true, minify: false },
	});
	server = await preview({
		root,
		logLevel: "error",
		build: { outDir },
		preview: { host: "127.0.0.1", port: 0, open: false },
	});
	origin = `http://127.0.0.1:${server.httpServer.address().port}`;
} else origin = await guardedOrigin(ORIGIN);
const browser = await launchChromium({ headless: false });
const page = await browser.newPage({ viewport: VIEWPORT });

await page.addInitScript((spawns) => {
	const log = [];
	const marks = [];
	window.__hitch = { log, marks };
	let last = 0;
	const tick = (t) => {
		const g = window.__seelite;
		const info = g?.renderer?.info;
		log.push([
			t,
			last ? t - last : 0,
			info?.programs?.length ?? -1,
			info?.memory?.textures ?? -1,
			info?.memory?.geometries ?? -1,
		]);
		last = t;
		const detail = g?.stationVisuals
			? [...g.stationVisuals].map(([id, m]) => `${id}:${m.detail}`).join(",")
			: "";
		if (detail !== window.__hitch.detail) {
			if (window.__hitch.detail) marks.push([`lod ${detail}`, t]);
			window.__hitch.detail = detail;
		}
		if (g?.nearScene && spawns) {
			const names = new Set();
			for (const a of g.nearScene.children) {
				if (a.name.startsWith("traffic-")) names.add(`${a.name}#${a.id}`);
				for (const b of a.children)
					if (b.name.startsWith("traffic-")) names.add(`${b.name}#${b.id}`);
			}
			const seen = window.__hitch.hulls;
			if (seen)
				for (const n of names) if (!seen.has(n)) marks.push([`spawn ${n}`, t]);
			window.__hitch.hulls = names;
		}
		window.__hitchFly?.(t);
		requestAnimationFrame(tick);
	};
	requestAnimationFrame(tick);
	const slow = [];
	window.__hitch.slow = slow;
	const proto = WebGL2RenderingContext.prototype;
	for (const name of [
		"texSubImage2D",
		"texImage2D",
		"texSubImage3D",
		"texStorage2D",
		"generateMipmap",
		"getProgramParameter",
		"bufferData",
		"copyTexSubImage2D",
		"getProgramInfoLog",
	]) {
		const original = proto[name];
		proto[name] = function (...args) {
			const started = performance.now();
			const out = original.apply(this, args);
			const ms = performance.now() - started;
			if (ms > 3) {
				const dims = args
					.map((a) => {
						if (typeof a === "number") return a;
						if (a?.byteLength === undefined) return null;
						return `${(a.byteLength / 1048576).toFixed(2)}MB`;
					})
					.filter((a) => a !== null)
					.slice(0, 8)
					.join(",");
				const r = window.__seelite?.renderer;
				if (r && !r.__drawHooked) {
					r.__drawHooked = true;
					const direct = r.renderBufferDirect;
					r.renderBufferDirect = function (...draw) {
						window.__lastDraw = [draw[1], draw[4]];
						return direct.apply(this, draw);
					};
				}
				const program =
					name === "getProgramInfoLog"
						? window.__seelite?.renderer?.info?.programs?.find(
								(p) => p.program === args[0],
							)
						: null;
				const src = args.find(
					(a) => a && typeof a === "object" && "width" in a,
				);
				const stack = (new Error().stack ?? "")
					.split("\n")
					.slice(2, 16)
					.map((l) =>
						l
							.trim()
							.replace(/^at /, "")
							.replace(/\(?https?:\/\/[^/]+\/(assets\/)?/, "")
							.replace(/\)$/, ""),
					)
					.filter((l) => !/three\.module/.test(l))
					.slice(0, 6)
					.join(" < ");
				slow.push([started, ms, name, dims, describe(program, src), stack]);
			}
			return out;
		};
	}
	const drawnBy = () => {
		const [scene, object] = window.__lastDraw ?? [];
		const chain = [];
		for (let o = object; o && chain.length < 5; o = o.parent)
			chain.push(o.name || o.type);
		const g = window.__seelite;
		const label =
			[
				"backdropScene",
				"farScene",
				"approachScene",
				"nearScene",
				"cabinScene",
			].find((k) => g?.[k] === scene) ?? scene?.uuid?.slice(0, 6);
		return `${label}:${chain.join("<")}`;
	};
	const describe = (program, src) => {
		if (program) {
			const key = String(program.cacheKey);
			const mine = key.split(",");
			let diff = "";
			let fewest = Number.POSITIVE_INFINITY;
			for (const other of window.__seelite?.renderer?.info?.programs ?? []) {
				if (other === program || other.name !== program.name) continue;
				const theirs = String(other.cacheKey).split(",");
				const at = [];
				for (let i = 0; i < Math.max(mine.length, theirs.length); i++)
					if (mine[i] !== theirs[i]) at.push(`[${i}]${theirs[i]}->${mine[i]}`);
				if (at.length < fewest) {
					fewest = at.length;
					diff = ` key${at.slice(0, 5).join(" ")}`;
				}
			}
			return `${program.name} @${drawnBy()}${diff}`;
		}
		return src ? `${src.width}x${src.height}` : "";
	};
	window.__hitchMark = (name) => {
		performance.mark(`hitch:${name}`);
		marks.push([name, performance.now()]);
	};
}, process.argv.includes("--spawns"));

const cpu = arg("--cpu");
const startCpu = () =>
	browser.startTracing(page, {
		categories: [
			"devtools.timeline",
			"disabled-by-default-devtools.timeline",
			"disabled-by-default-v8.cpu_profiler",
			"blink.user_timing",
			"v8.execute",
		],
	});
if (cpu === "boot") await startCpu();

const frames = () => page.evaluate(() => window.__seelite?.frames ?? 0);
const waitFrames = async (n) => {
	const start = await frames();
	await page.waitForFunction(
		(target) => window.__seelite.frames >= target,
		start + n,
		{
			timeout: 120_000,
		},
	);
};

await page.goto(gameUrl(origin, { seed: SEED }), { waitUntil: "commit" });
await page.evaluate(() => window.__hitchMark("boot"));
await page.waitForFunction(() => window.__seelite?.frames > 0, undefined, {
	timeout: 120_000,
});
await page.evaluate(() => window.__hitchMark("first-frame"));
if (cpu === "newgame") await startCpu();
console.log(
	"default-layout probe (#381 D11): Enter starts the game in the shipped layout",
);
await page.keyboard.press("Enter");
await page.evaluate(() => window.__hitchMark("new-game"));
await page.waitForTimeout(cpu === "newgame" ? 12_000 : 20_000);
if (cpu === "newgame") phases.length = 0;
else await bootedGame(page, 120_000);
const renderer = await assertPlayersRenderer(page, "measure entry hitches");
if (cpu !== "newgame") await page.waitForTimeout(4_000);

if (phases.includes("jump")) {
	const plan = await page.evaluate(() => {
		const g = window.__seelite;
		const from = g.world.system.record.index;
		const to = g.world.galaxy.systems
			.filter((s) => s.index !== from && g.jumpDecision(s).ok)
			.sort(
				(a, b) =>
					g.jumpDecision(a).plan.fuelLeftLy - g.jumpDecision(b).plan.fuelLeftLy,
			)
			.at(-1);
		if (!to || !g.commitCourseTo(to.index)) return { error: "no course" };
		if (!g.chargeJump()) return { error: g.jumpNotice };
		return { from, to: to.index, name: to.name };
	});
	if (plan.error) throw new Error(`jump fixture: ${plan.error}`);
	if (cpu === "jump") await startCpu();
	await page.evaluate(() => window.__hitchMark("jump-charge"));
	await page.waitForFunction(
		(to) => window.__seelite.world.system.record.index === to,
		plan.to,
		{
			timeout: 60_000,
		},
	);
	await page.evaluate(() => window.__hitchMark("jump-arrived"));
	await page.waitForTimeout(cpu === "jump" ? 4_000 : 12_000);
}

if (phases.includes("flyby")) {
	const fly = await page.evaluate(() => {
		const g = window.__seelite;
		const [id, mesh] = [...g.stationVisuals][0] ?? [];
		if (!id) return { error: "no station" };
		const body = g.world.system.byId.get(id);
		const s = mesh.silhouetteKm;
		const d = {
			x: g.world.ship.pos.x - body.pos.x,
			y: g.world.ship.pos.y - body.pos.y,
			z: g.world.ship.pos.z - body.pos.z,
		};
		const l = Math.hypot(d.x, d.y, d.z);
		const u = { x: d.x / l, y: d.y / l, z: d.z / l };
		const fromR = 700;
		const toR = 15;
		const seconds = 20;
		let t0 = null;
		window.__hitchMark("flyby");
		window.__hitchFly = (t) => {
			t0 ??= t;
			const k = Math.min(1, (t - t0) / 1000 / seconds);
			const r = s * fromR * Math.pow(toR / fromR, k);
			const p = g.world.system.byId.get(id).pos;
			g.world.ship.pos = {
				x: p.x + u.x * r,
				y: p.y + u.y * r,
				z: p.z + u.z * r,
			};
			g.world.ship.vel = g.velocityOf ? g.velocityOf(id) : g.world.ship.vel;
			g.leg.throttle = 0;
			if (k >= 1) window.__hitchFly = null;
		};
		return { id, silhouetteKm: s };
	});
	if (fly.error) throw new Error(fly.error);
	console.log(`flyby: ${fly.id}, silhouette ${fly.silhouetteKm} km`);
	await page.waitForFunction(() => !window.__hitchFly, undefined, {
		timeout: 60_000,
	});
	await page.waitForTimeout(3000);
}

if (phases.includes("approach")) {
	const ok = await page.evaluate(() => {
		const g = window.__seelite;
		window.__hitchMark("approach");
		g.engageCruise();
		return g.leg.spoolLeftS > 0 || g.leg.regime === "cruise";
	});
	if (ok) {
		await page
			.waitForFunction(
				() => {
					const g = window.__seelite;
					return (
						g.leg.regime === "normal" &&
						g.leg.spoolLeftS === 0 &&
						g.leg.lastExit
					);
				},
				undefined,
				{ timeout: 90_000 },
			)
			.catch(() => {});
		await page.evaluate(() => window.__hitchMark("approach-dropped"));
		await page.evaluate(() => {
			const g = window.__seelite;
			g.leg.throttle = 1;
		});
		await page.waitForTimeout(15_000);
	}
}

await waitFrames(2);
const { log, marks, slow } = await page.evaluate(() => window.__hitch);
const traceBuffer = cpu ? await browser.stopTracing() : null;
await browser.close();
await server?.close();
if (tracePath && traceBuffer) writeFileSync(tracePath, traceBuffer);

const trace = traceBuffer
	? JSON.parse(traceBuffer.toString())
	: { traceEvents: [] };
const events = trace.traceEvents ?? trace;

const markEvent = events.find(
	(e) => e.name?.startsWith("hitch:") && e.cat?.includes("user_timing"),
);
const markAt = marks.find(([n]) => `hitch:${n}` === markEvent?.name)?.[1];
const offsetUs =
	markEvent && markAt !== undefined ? markEvent.ts - markAt * 1000 : null;

const profiles = new Map();
for (const e of events) {
	if (e.name === "Profile")
		profiles.set(e.id, {
			start: e.args.data.startTime,
			nodes: new Map(),
			samples: [],
		});
	if (e.name !== "ProfileChunk") continue;
	const p = profiles.get(e.id);
	if (!p) continue;
	const cpu = e.args.data.cpuProfile ?? {};
	for (const n of cpu.nodes ?? []) p.nodes.set(n.id, n);
	let t = p.lastT ?? p.start;
	const deltas = e.args.data.timeDeltas ?? [];
	(cpu.samples ?? []).forEach((id, i) => {
		t += deltas[i] ?? 0;
		p.samples.push([t, id]);
	});
	p.lastT = t;
}
const main = [...profiles.values()].sort(
	(a, b) => b.samples.length - a.samples.length,
)[0];

const frameName = (n) => {
	const f = n?.callFrame;
	if (!f) return "?";
	const file = (f.url ?? "").split("/").pop()?.split("?")[0];
	return `${f.functionName || "(anon)"}${file ? ` ${file}:${f.lineNumber + 1}` : ""}`;
};
const stackOf = (id) => {
	const out = [];
	let n = main.nodes.get(id);
	while (n) {
		out.push(n);
		n = n.parent ? main.nodes.get(n.parent) : null;
	}
	return out;
};
if (main)
	for (const n of main.nodes.values())
		for (const c of n.children ?? []) {
			const child = main.nodes.get(c);
			if (child) child.parent = n.id;
		}

const attribute = (fromMs, toMs) => {
	if (!main || offsetUs === null) return null;
	const a = fromMs * 1000 + offsetUs;
	const b = toMs * 1000 + offsetUs;
	const self = new Map();
	const inclusive = new Map();
	let total = 0;
	for (let i = 0; i < main.samples.length; i++) {
		const [t, id] = main.samples[i];
		if (t < a || t > b) continue;
		const next = main.samples[i + 1]?.[0] ?? t;
		const dt = Math.min(next - t, 5000) / 1000;
		const stack = stackOf(id);
		const top = frameName(stack[0]);
		if (top.startsWith("(idle)")) continue;
		total += dt;
		self.set(top, (self.get(top) ?? 0) + dt);
		const seen = new Set();
		for (const n of stack) {
			const name = frameName(n);
			if (
				/chunk-|three|node_modules/.test(n.callFrame?.url ?? "") ||
				!n.callFrame?.url ||
				seen.has(name)
			)
				continue;
			seen.add(name);
			inclusive.set(name, (inclusive.get(name) ?? 0) + dt);
		}
	}
	const top = (m, k) =>
		[...m]
			.sort((x, y) => y[1] - x[1])
			.slice(0, k)
			.map(([n, ms]) => `${ms.toFixed(1)} ${n}`);
	return { total, self: top(self, 8), inclusive: top(inclusive, 14) };
};

const phaseOf = (t) => {
	let name = "pre";
	for (const [n, at] of marks) if (t >= at) name = n;
	return name;
};
console.log(`renderer: ${renderer}`);
console.log(
	`marks: ${marks.map(([n, t]) => `${n}@${(t / 1000).toFixed(2)}s`).join(" ")}`,
);
const summary = new Map();
for (const [t, dt] of log.slice(1)) {
	const p = phaseOf(t);
	const s = summary.get(p) ?? { n: 0, long: 0, worst: 0, sumLong: 0 };
	s.n++;
	if (dt > LONG_MS) {
		s.long++;
		s.sumLong += dt;
	}
	s.worst = Math.max(s.worst, dt);
	summary.set(p, s);
}
for (const [p, s] of summary)
	console.log(
		`phase ${p}: ${s.n} frames, ${s.long} over ${LONG_MS} ms (${s.sumLong.toFixed(0)} ms), worst ${s.worst.toFixed(1)} ms`,
	);
for (let i = 1; i < log.length; i++) {
	const [t, dt, programs, textures, geometries] = log[i];
	if (dt <= LONG_MS) continue;
	const [, , p0, t0, g0] = log[i - 1];
	const att = attribute(t - dt, t);
	console.log(
		`\n[${phaseOf(t)}] t=${(t / 1000).toFixed(3)}s interval ${dt.toFixed(1)} ms  programs ${p0}->${programs}  textures ${t0}->${textures}  geometries ${g0}->${geometries}`,
	);
	for (const [st, ms, name, dims, size, stack] of slow)
		if (st >= t - dt - 1 && st <= t)
			console.log(
				`  gl ${name} ${ms.toFixed(1)} ms [${dims}] ${size} <- ${stack}`,
			);
	if (att) {
		console.log(
			`  sampled ${att.total.toFixed(1)} ms; self: ${att.self.join(" | ")}`,
		);
		for (const line of att.inclusive) console.log(`    ${line}`);
	}
}
