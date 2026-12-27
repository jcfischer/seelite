import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
	bootedGame,
	guardedOrigin,
	installViewPlacement,
	launchChromium,
	tally,
} from "./probe-guard.mjs";
import { gameUrl } from "./lib/game-url.mjs";
import { installViewFraming } from "./lib/view-placement.mjs";
import {
	GAME_TIME_S,
	MODEL_BOOT_PARAMS,
	SEED,
	VIEWPORT,
} from "./lib/view-set.mjs";
import {
	hasRoundStarGlow,
	measureStarGlow,
	STAR_GLOW,
} from "./lib/star-glow.mjs";

const origin = await guardedOrigin(
	process.env.PROBE_ORIGIN ?? "http://localhost:5173",
);
const evidence = process.env.STAR_GLOW_EVIDENCE_DIR;
if (evidence) await mkdir(evidence, { recursive: true });
const browser = await launchChromium();
const t = tally();
try {
	const page = await browser.newPage({ viewport: VIEWPORT });
	t.watch(page);
	await installViewPlacement(page);
	await installViewFraming(page);
	await page.goto(
		gameUrl(origin, { seed: SEED, raider: "off", ...MODEL_BOOT_PARAMS }),
	);
	await bootedGame(page);
	await page.evaluate((time) => window.__startClockAt(time), GAME_TIME_S);
	const fixture = await page.evaluate(async () => {
		const g = window.__seelite;
		const { DEATH_TIMING } = await import("/src/death-sequence.ts");
		g.resetDock();
		g.resetFlightToStart();
		g.onDeath = null;
		g.takeDamage(1e6, "fore", "view", { kind: "gunfire", name: "a raider" });
		void g.beginDeathSequence();
		g.deathWriteSettled = true;
		g.death.step(DEATH_TIMING.powerLossS);
		g.death.step(DEATH_TIMING.hullS + 0.4);
		g.death.step = () => {};
		g.render(0);
		window.__starGlowKernels = g.bloom.separableBlurMaterials.map((m) =>
			m.uniforms.gaussianCoefficients.value.slice(),
		);
		return {
			quality: g.settings.value.quality,
			bloom: g.bloom.enabled,
			width: g.renderer.domElement.width,
			height: g.renderer.domElement.height,
		};
	});
	t.check(
		"the reported star is measured at default High with bloom on",
		fixture.quality === "high" &&
			fixture.bloom &&
			fixture.width === VIEWPORT.width &&
			fixture.height === VIEWPORT.height,
		JSON.stringify(fixture),
	);

	const capture = async (kernel, bloom, stars) => {
		const image = await page.evaluate(
			({ kernel, bloom, stars, target }) => {
				const g = window.__seelite;
				g.bloom.separableBlurMaterials.forEach((m, i) => {
					const vendor = g.bloom.getSeperableBlurMaterial(
						m.defines.KERNEL_RADIUS,
					);
					m.uniforms.gaussianCoefficients.value =
						kernel === "vendor"
							? vendor.uniforms.gaussianCoefficients.value
							: window.__starGlowKernels[i].slice();
					vendor.dispose();
				});
				g.bloom.enabled = bloom;
				g.starGroup.visible = stars;
				g.render(0);
				const canvas = document.createElement("canvas");
				canvas.width = g.renderer.domElement.width;
				canvas.height = g.renderer.domElement.height;
				const ctx = canvas.getContext("2d", { willReadFrequently: true });
				ctx.drawImage(g.renderer.domElement, 0, 0);
				if (!window.__starGlowCenter) {
					const full = ctx.getImageData(0, 0, canvas.width, canvas.height);
					let best = { x: target.x, y: target.y, blue: -1 };
					for (
						let y = target.y - target.searchRadius;
						y <= target.y + target.searchRadius;
						y++
					)
						for (
							let x = target.x - target.searchRadius;
							x <= target.x + target.searchRadius;
							x++
						) {
							const blue = full.data[(y * full.width + x) * 4 + 2];
							if (blue > best.blue) best = { x, y, blue };
						}
					window.__starGlowCenter = best;
				}
				const center = window.__starGlowCenter;
				const width = target.halfWidth * 2 + 1;
				const crop = ctx.getImageData(
					center.x - target.halfWidth,
					center.y - target.halfWidth,
					width,
					width,
				);
				return {
					width,
					height: width,
					data: Array.from(crop.data),
					center,
					gameTime: g.world.gameTime,
					camera: g.backdropCamera.matrixWorld.toArray(),
				};
			},
			{ kernel, bloom, stars, target: STAR_GLOW },
		);
		if (evidence)
			await page.screenshot({
				path: join(
					evidence,
					`${kernel}-${bloom ? "on" : "off"}-${stars ? "star" : "background"}.png`,
				),
			});
		return image;
	};

	const shipped = await capture("shipped", true, true);
	const background = await capture("shipped", true, false);
	const vendor = await capture("vendor", true, true);
	const vendorBackground = await capture("vendor", true, false);
	const off = await capture("vendor", false, true);
	const offBackground = await capture("vendor", false, false);
	const readings = {
		shipped: measureStarGlow(shipped, background),
		vendor: measureStarGlow(vendor, vendorBackground),
		off: measureStarGlow(off, offBackground),
	};
	t.check(
		"the bright star has a visible halo that fades without a square",
		hasRoundStarGlow(readings.shipped),
		JSON.stringify(readings.shipped),
	);
	t.check(
		"restoring the vendor kernel reproduces the square and fails the same glow check",
		!hasRoundStarGlow(readings.vendor) &&
			readings.vendor.outerSpread > STAR_GLOW.maxOuterSpread,
		JSON.stringify(readings.vendor),
	);
	t.check(
		"switching bloom off removes the patch while keeping the star core",
		readings.off.coreBlue >= STAR_GLOW.minCoreBlue &&
			readings.off.innerMean <= 1 &&
			readings.off.outerSpread <= 2,
		JSON.stringify(readings.off),
	);
	t.check(
		"all stage comparisons hold the same camera star and world clock",
		[background, vendor, vendorBackground, off, offBackground].every(
			(image) =>
				image.gameTime === shipped.gameTime &&
				image.center.x === shipped.center.x &&
				image.center.y === shipped.center.y &&
				image.camera.every((value, i) => value === shipped.camera[i]),
		),
		JSON.stringify({ center: shipped.center, gameTime: shipped.gameTime }),
	);
	if (evidence)
		await writeFile(
			join(evidence, "readings.json"),
			`${JSON.stringify({ fixture, readings, images: { shipped, background, vendor, vendorBackground, off, offBackground } }, null, 2)}\n`,
		);
} finally {
	await browser.close();
}
t.exit();
