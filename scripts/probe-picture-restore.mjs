/**
 * The picture after the graphics process is lost:
 * https://github.com/jcfischer/seelite/issues/1793
 *
 * Playwright cannot end that process in its own browser, so this blanks what
 * the process would have taken, every decoded bitmap and painted canvas a
 * scene draws with, and then loses and restores the WebGL context. The run
 * against a real loss is manual, in WebKit.
 *
 * This is a default-layout probe (#381 D11): `v` is the view toggle in the
 * shipped layout, and a dead key leaves the cockpit view, which fails a row.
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
const LIT_AGAIN = 0.9;
const DARKENED = 0.6;

await guardedOrigin(ORIGIN);
const browser = await launchChromium();
const { check, watch, exit } = tally();
const page = await browser.newPage({ viewport: { width: 900, height: 620 } });
watch(page);
await page.goto(URL, { waitUntil: "load" });
await bootedGame(page, 90000);
await page.waitForFunction(() => {
	const g = window.__seelite;
	return !g.nebulaPending && g.shipyardModelsSettled;
});
await page.keyboard.press("v");

const result = await page.evaluate(async () => {
	const g = window.__seelite;
	const canvas = g.renderer.domElement;
	const frames = async (n) => {
		for (let i = 0; i < n; i++)
			await new Promise((r) => requestAnimationFrame(r));
	};
	const station = g.world.system.contents.stations.find(
		(s) => s.type === "shipyard",
	).id;
	const hold = async () => {
		for (let i = 0; i < 20; i++) {
			const body = g.world.system.bodies.find((b) => b.id === station);
			const { axis } = g.poseOfStation(station);
			const away = body.radiusKm * 5;
			g.world.ship.pos = {
				x: body.pos.x + axis.x * away,
				y: body.pos.y + axis.y * away,
				z: body.pos.z + axis.z * away,
			};
			g.world.ship.vel = g.stationVelocity(station);
			const v = g.nearScene.position;
			g.orientation.setFromUnitVectors(
				v.clone().set(0, 0, -1),
				v.clone().set(-axis.x, -axis.y, -axis.z),
			);
			await frames(1);
		}
	};
	const small = document.createElement("canvas");
	small.width = 90;
	small.height = 62;
	const ctx = small.getContext("2d", { willReadFrequently: true });
	const brightness = () => {
		g.render(0);
		ctx.drawImage(canvas, 0, 0, small.width, small.height);
		const { data } = ctx.getImageData(0, 0, small.width, small.height);
		let sum = 0;
		for (let i = 0; i < data.length; i += 4)
			sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
		return sum / (data.length / 4);
	};
	const sources = () => {
		const found = new Set();
		for (const { scene } of g.layerLights)
			scene.traverse((o) => {
				for (const material of [o.material ?? []].flat())
					for (const value of Object.values(material))
						if (
							value?.isTexture &&
							(value.source.data instanceof ImageBitmap ||
								value.source.data instanceof HTMLCanvasElement)
						)
							found.add(value.source);
			});
		return [...found];
	};
	const blank = ({ data }) => {
		if (!data) return true;
		ctx.clearRect(0, 0, small.width, small.height);
		ctx.drawImage(data, 0, 0, small.width, small.height);
		return !ctx
			.getImageData(0, 0, small.width, small.height)
			.data.some((v) => v);
	};
	const context = g.renderer.getContext();
	const lightmaps = new Set();
	const findLightmaps = () => {
		for (const { scene } of g.layerLights)
			scene.traverse((o) => {
				for (const material of [o.material ?? []].flat())
					if (material.lightMap?.userData.streamed)
						lightmaps.add(material.lightMap);
			});
	};
	const emptyLightmaps = () => {
		const gl = context;
		const target = gl.createFramebuffer();
		const bound = gl.getParameter(gl.FRAMEBUFFER_BINDING);
		gl.bindFramebuffer(gl.FRAMEBUFFER, target);
		let empty = 0;
		for (const map of lightmaps) {
			const handle = g.renderer.properties.get(map).__webglTexture;
			const { width, height } = map.image;
			const row = new Uint8Array(width * 4);
			let lit = false;
			if (handle) {
				gl.framebufferTexture2D(
					gl.FRAMEBUFFER,
					gl.COLOR_ATTACHMENT0,
					gl.TEXTURE_2D,
					handle,
					0,
				);
				for (let y = 0; y < height && !lit; y += height >> 5) {
					gl.readPixels(0, y, width, 1, gl.RGBA, gl.UNSIGNED_BYTE, row);
					lit = row.some((v, i) => i % 4 < 3 && v > 0);
				}
			}
			if (!lit) empty++;
		}
		gl.bindFramebuffer(gl.FRAMEBUFFER, bound);
		gl.deleteFramebuffer(target);
		return empty;
	};
	const lose = async () => {
		const loss = context.getExtension("WEBGL_lose_context");
		const event = (name) =>
			new Promise((r) => canvas.addEventListener(name, r, { once: true }));
		const lost = event("webglcontextlost");
		loss.loseContext();
		await lost;
		const held = g.simulationHeld;
		await new Promise((r) => setTimeout(r));
		const restored = event("webglcontextrestored");
		loss.restoreContext();
		await restored;
		return held;
	};

	await hold();
	const before = brightness();
	findLightmaps();
	const emptyBefore = emptyLightmaps();
	const kept = sources().filter((s) => !blank(s));
	const nothing = await createImageBitmap(new ImageData(4, 4));
	for (const source of kept) {
		if (source.data instanceof ImageBitmap) source.data = nothing;
		else source.data.width = source.data.width;
	}
	const { restore } = g.picture.sources;
	const restoreNothing = async () => true;
	g.picture.sources.restore = restoreNothing;
	await lose();
	await hold();
	const damaged = brightness();
	const emptyDamaged = emptyLightmaps();
	g.picture.sources.restore = restore;
	const held = await lose();
	const deadline = performance.now() + 60000;
	while ((g.simulationHeld || g.nebulaPending) && performance.now() < deadline)
		await frames(1);
	await g.picture.sources.settled();
	await hold();
	await frames(30);
	const after = brightness();
	const { view } = g;
	for (const type of ["keydown", "keyup"])
		window.dispatchEvent(
			new KeyboardEvent(type, { key: "v", code: "KeyV", bubbles: true }),
		);
	await frames(30);
	return {
		lightmaps: lightmaps.size,
		emptyBefore,
		emptyDamaged,
		emptyAfter: emptyLightmaps(),
		before,
		damaged,
		after,
		images: kept.length,
		blank: kept.filter(blank).length,
		held,
		stillHeld: g.simulationHeld,
		view,
	};
});

const {
	before,
	lightmaps,
	emptyBefore,
	emptyDamaged,
	emptyAfter,
	damaged,
	after,
	images,
	blank,
	held,
	stillHeld,
	view,
} = result;
const figures = `before ${before.toFixed(1)}, blanked ${damaged.toFixed(1)}, after ${after.toFixed(1)}`;
check("the chase view is on", view === "chase", view);
check(
	"blanking the images takes the light out of the view",
	images > 0 && damaged < before * DARKENED,
	figures,
);
check(
	"every image and canvas is readable again",
	blank === 0,
	`${blank} of ${images} blank`,
);
check("the view is as bright as before", after > before * LIT_AGAIN, figures);
check(
	"the yard's lightmap is emptied by the loss and filled again",
	lightmaps > 0 &&
		emptyBefore === 0 &&
		emptyDamaged === lightmaps &&
		emptyAfter === 0,
	`of ${lightmaps}: ${emptyBefore} empty before, ${emptyDamaged} blanked, ${emptyAfter} after`,
);
check("the clock is held from the loss", held === true);
check("the clock runs again", stillHeld === false);

await browser.close();
exit();
