/**
 * The sky cubes on the GPU, counted whenever the sky is replaced:
 * https://github.com/jcfischer/seelite/issues/1823
 *
 * three.js turns the equirectangular sky into a cube of the picture's height.
 * This counts the cubes of that size, and the depth buffers of their faces,
 * that the WebGL context holds.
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
	{ seed: 47, raider: "off", "models-full": false },
	{ override: process.env.PROBE_URL },
);

await guardedOrigin(ORIGIN);
const browser = await launchChromium();
const { check, watch, exit } = tally();
const page = await browser.newPage({ viewport: { width: 900, height: 620 } });
watch(page);
await page.addInitScript(() => {
	const proto = WebGL2RenderingContext.prototype;
	const cubes = new Map();
	const buffers = new Map();
	const after = (name, then) => {
		const original = proto[name];
		proto[name] = function (...args) {
			const result = original.apply(this, args);
			then(this, args);
			return result;
		};
	};
	after("texImage2D", (gl, [target, level, format, width]) => {
		if (
			target === gl.TEXTURE_CUBE_MAP_POSITIVE_X &&
			level === 0 &&
			format === gl.RGBA16F
		)
			cubes.set(gl.getParameter(gl.TEXTURE_BINDING_CUBE_MAP), width);
	});
	after("deleteTexture", (_gl, [texture]) => cubes.delete(texture));
	after("renderbufferStorage", (gl, [, , width, height]) => {
		if (width === height)
			buffers.set(gl.getParameter(gl.RENDERBUFFER_BINDING), width);
	});
	after("deleteRenderbuffer", (_gl, [buffer]) => buffers.delete(buffer));
	window.addEventListener(
		"webglcontextlost",
		() => {
			cubes.clear();
			buffers.clear();
		},
		true,
	);
	const of = (held, size) =>
		[...held.values()].filter((width) => width === size).length;
	window.__skyOnGpu = (size) => ({
		cubes: of(cubes, size),
		buffers: of(buffers, size),
	});
});
await page.goto(URL, { waitUntil: "load" });
await bootedGame(page, 90000);

const { readings: result, tookPrepared } = await page.evaluate(async () => {
	const g = window.__seelite;
	const frames = async (n) => {
		for (let i = 0; i < n; i++)
			await new Promise((r) => requestAnimationFrame(r));
	};
	const settled = async () => {
		const deadline = performance.now() + 30000;
		do await frames(5);
		while (
			(g.arrivalWarm || g.nebulaPending || g.simulationHeld) &&
			performance.now() < deadline
		);
		await frames(10);
	};
	const lowAndBack = async () => {
		for (const quality of ["low", "high"]) {
			g.settings.set("quality", quality);
			await settled();
		}
	};
	const small = document.createElement("canvas");
	small.width = 90;
	small.height = 62;
	const ctx = small.getContext("2d", { willReadFrequently: true });
	const readings = [];
	const gl = g.renderer.getContext();
	const read = (after) => {
		gl.getError();
		g.render(0);
		ctx.drawImage(g.renderer.domElement, 0, 0, small.width, small.height);
		const { data } = ctx.getImageData(0, 0, small.width, small.height);
		readings.push({
			after,
			nebula: g.nebulaTarget !== null,
			shown: g.backdropScene.background === g.environmentSource,
			lit: data.some((v, i) => i % 4 < 3 && v > 16),
			error: gl.getError(),
			...window.__skyOnGpu(g.environmentSource.image.height),
		});
	};
	await settled();
	read("boot");
	g.jumpDecision = () => ({ ok: true, plan: { fuelLeftLy: 7 } });
	const here = g.world.system.record.index;
	const others = g.world.galaxy.systems.filter((s) => s.index !== here);
	for (const record of others.slice(0, 3)) {
		g.performJump(record);
		await settled();
		read("jump");
	}
	const bakeSky = g.bakeSky;
	let prepared = null;
	let tookPrepared = false;
	g.bakeSky = (sky) => {
		prepared = g.preparedSky?.image.data ?? null;
		bakeSky.call(g, sky);
		tookPrepared =
			prepared !== null && g.environmentSource.image.data === prepared;
	};
	g.nextHop = () => others[5];
	if (!g.chargeJump()) throw new Error(`no charge: ${g.jumpNotice}`);
	const arrival = performance.now() + 60000;
	while (g.world.system.record.index !== others[5].index) {
		if (performance.now() > arrival)
			throw new Error("the charged jump never arrived");
		await frames(1);
	}
	await settled();
	delete g.nextHop;
	g.bakeSky = bakeSky;
	read("charged jump");
	g.performJump(others[3]);
	const deadline = performance.now() + 30000;
	while (!g.nebulaPending) {
		if (performance.now() > deadline)
			throw new Error("the nebula bake never started after a jump");
		await frames(1);
	}
	await frames(3);
	await lowAndBack();
	read("quality changed during the bake");
	await lowAndBack();
	read("quality changed after the bake");
	const canvas = g.renderer.domElement;
	const loss = gl.getExtension("WEBGL_lose_context");
	const event = (name) =>
		new Promise((r) => canvas.addEventListener(name, r, { once: true }));
	for (let i = 0; i < 2; i++) {
		const lost = event("webglcontextlost");
		loss.loseContext();
		await lost;
		await new Promise((r) => setTimeout(r));
		const restored = event("webglcontextrestored");
		loss.restoreContext();
		await restored;
		await settled();
		read("restored context");
	}
	g.performJump(others[4]);
	await settled();
	read("jump after the restore");
	return { readings, tookPrepared };
});
await browser.close();

const ways = [...new Set(result.map((r) => r.after))];
for (const way of ways) {
	const readings = result.filter((r) => r.after === way);
	check(
		`${way}: one sky cube and its six depth buffers`,
		readings.every((r) => r.cubes === 1 && r.buffers === 6),
		readings.map((r) => `${r.cubes} cubes, ${r.buffers} buffers`).join("; "),
	);
}
check(
	"the charged jump arrives under the sky prepared during its charge",
	tookPrepared,
	String(tookPrepared),
);
check(
	"every reading is of a finished nebula, drawn without a WebGL error",
	result.every((r) => r.nebula && r.shown && r.lit && r.error === 0),
	result.map((r) => `${r.nebula}/${r.shown}/${r.lit}/${r.error}`).join(" "),
);
exit();
