/**
 * The shipyard lightmaps on the GPU, counted across jumps:
 * https://github.com/jcfischer/seelite/issues/1804
 *
 * Counts the textures of a lightmap's size that the WebGL context holds, so
 * it reads the same on a build that loads them any other way.
 */
import {
	bootedGame,
	guardedOrigin,
	launchChromium,
	tally,
} from "./probe-guard.mjs";
import { gameUrl } from "./lib/game-url.mjs";

const ORIGIN =
	process.env.PROBE_ORIGIN ?? process.argv[2] ?? "http://localhost:5173";
const URL = gameUrl(
	ORIGIN,
	{ seed: 47, raider: "off", "models-full": false, "shipyards-full": true },
	{ override: process.env.PROBE_URL },
);

await guardedOrigin(ORIGIN);
const browser = await launchChromium();
const { check, watch, exit } = tally();
const page = await browser.newPage({ viewport: { width: 900, height: 620 } });
watch(page);
await page.addInitScript(() => {
	const proto = WebGL2RenderingContext.prototype;
	const live = new Map();
	const counted = { now: 0, peak: 0, made: 0 };
	const recount = () => {
		counted.now = [...live.values()].filter(
			(size) => size === "4096x4096",
		).length;
		counted.peak = Math.max(counted.peak, counted.now);
	};
	const wrap = (name, after) => {
		const original = proto[name];
		proto[name] = function (...args) {
			const result = original.apply(this, args);
			after(this, args);
			return result;
		};
	};
	const size = (gl, target, width, height) => {
		if (target !== gl.TEXTURE_2D) return;
		live.set(gl.getParameter(gl.TEXTURE_BINDING_2D), `${width}x${height}`);
		if (width === 4096 && height === 4096) counted.made++;
		recount();
	};
	wrap("texStorage2D", (gl, [target, , , width, height]) =>
		size(gl, target, width, height),
	);
	wrap("deleteTexture", (_gl, [texture]) => {
		live.delete(texture);
		recount();
	});
	window.__lightmapsOnGpu = counted;
	window.__forgetGpu = () => {
		live.clear();
		recount();
	};
});
await page.goto(URL, { waitUntil: "load" });
await bootedGame(page, 90000);
await page.waitForFunction(() => window.__seelite.shipyardModelsSettled);

const result = await page.evaluate(async () => {
	const { makeSystem } = await import("/src/sim.ts");
	const g = window.__seelite;
	const gpu = window.__lightmapsOnGpu;
	const frame = () => new Promise((r) => requestAnimationFrame(r));
	const formsIn = (stations) =>
		[
			...new Set(
				stations.filter((s) => s.type === "shipyard").map((s) => s.formId),
			),
		]
			.sort()
			.join("");
	const byForms = new Map();
	for (const record of g.world.galaxy.systems) {
		const forms = formsIn(makeSystem(record, 0).contents.stations);
		if (!byForms.has(forms)) byForms.set(forms, []);
		byForms.get(forms).push(record);
	}
	g.jumpDecision = () => ({ ok: true, plan: { fuelLeftLy: 7 } });
	const settled = async () => {
		const deadline = performance.now() + 30000;
		do await frame();
		while (
			(g.arrivalWarm || !g.shipyardModelsSettled) &&
			performance.now() < deadline
		);
	};
	const yardMaps = () =>
		[...g.stationVisuals.values()]
			.filter((s) => s.type === "shipyard")
			.map((s) => {
				const widths = new Set();
				s.root.traverse((o) => {
					for (const m of [o.material ?? []].flat())
						if (m.lightMap) widths.add(m.lightMap.image.width);
				});
				return [...widths].join("+");
			});
	const visits = [];
	const visit = async (record) => {
		gpu.peak = gpu.now;
		const from = performance.now();
		g.performJump(record);
		await settled();
		const forms = formsIn(g.world.system.contents.stations);
		visits.push({
			system: g.world.system.record.index,
			arrived: g.world.system.record.index === record.index,
			forms,
			onGpu: gpu.now,
			peak: gpu.peak,
			seconds: (performance.now() - from) / 1000,
			yards: yardMaps(),
		});
	};
	const boot = {
		forms: formsIn(g.world.system.contents.stations),
		onGpu: gpu.now,
	};
	const here = g.world.system.record.index;
	const order = [...byForms]
		.sort(([a], [b]) => a.length - b.length || (a < b ? -1 : 1))
		.map(([, records]) => records.find((r) => r.index !== here))
		.filter(Boolean);
	for (let round = 0; round < 2; round++)
		for (const record of order) await visit(record);

	const canvas = g.renderer.domElement;
	const context = g.renderer.getContext();
	const loss = context.getExtension("WEBGL_lose_context");
	const event = (name) =>
		new Promise((r) => canvas.addEventListener(name, r, { once: true }));
	const single = byForms.get("a") ?? byForms.get("b") ?? byForms.get("c");
	await visit(single[0]);
	const made = gpu.made;
	await visit(single[1]);
	const madeAgain = gpu.made - made;
	const lost = event("webglcontextlost");
	loss.loseContext();
	await lost;
	window.__forgetGpu();
	await new Promise((r) => setTimeout(r));
	const restored = event("webglcontextrestored");
	loss.restoreContext();
	await restored;
	while (g.simulationHeld || g.nebulaPending) await frame();
	await g.picture.sources.settled();
	for (let i = 0; i < 30; i++) await frame();
	return {
		boot,
		visits,
		madeAgain,
		kinds: [...byForms].map(([forms, records]) => [forms, records.length]),
		afterLoss: { onGpu: gpu.now, yards: yardMaps() },
	};
});
await browser.close();

const { boot, visits, madeAgain, kinds, afterLoss } = result;
console.log("systems by yard forms:", JSON.stringify(kinds));
for (const v of visits)
	console.log(
		`system ${v.system}, yards "${v.forms}": ${v.onGpu} on the GPU, at most ${v.peak}, settled after ${v.seconds.toFixed(1)} s`,
	);
check(
	"the boot system holds the lightmaps of its own yards",
	boot.onGpu === boot.forms.length,
	`yards "${boot.forms}": ${boot.onGpu}`,
);
check(
	"the jumps reach a system without a yard and systems with each form",
	visits.every((v) => v.arrived) &&
		visits.some((v) => v.forms === "") &&
		["a", "b", "c"].every((form) => visits.some((v) => v.forms.includes(form))),
	visits.map((v) => v.forms || "none").join(" "),
);
check(
	"each system holds the lightmaps of its own yards and no others",
	visits.every((v) => v.onGpu === v.forms.length),
	visits.map((v) => `${v.forms || "none"}:${v.onGpu}`).join(" "),
);
check(
	"a jump never holds more than one system's lightmaps",
	visits.every(
		(v, i) =>
			v.peak <=
			Math.max(v.forms.length, (i ? visits[i - 1] : boot).forms.length),
	),
	visits.map((v) => v.peak).join(" "),
);
check(
	"a jump between two systems with the same yard form keeps its lightmap",
	visits.at(-1).forms === visits.at(-2).forms &&
		visits.at(-1).system !== visits.at(-2).system &&
		madeAgain === 0,
	`yards "${visits.at(-2).forms}" then "${visits.at(-1).forms}": ${madeAgain} made again`,
);
check(
	"every yard draws with its lightmap once it is there",
	visits.every((v) => v.yards.every((width) => width === "4096")),
	visits.map((v) => v.yards.join(",") || "-").join(" "),
);
check(
	"after a lost context only the lightmaps in use come back",
	afterLoss.onGpu === 1 && afterLoss.yards.every((w) => w === "4096"),
	`${afterLoss.onGpu} on the GPU`,
);
exit();
