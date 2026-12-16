import { mkdir } from "node:fs/promises";
import { PNG } from "pngjs";

export const readDeathFrame = () => {
	const frame = document.querySelector("[data-death-frame]");
	return {
		lines: frame ? [...frame.children].map((line) => line.textContent) : [],
		gameLoaded: !!window.__seelite,
		onTop: !!document
			.elementFromPoint(innerWidth / 2, innerHeight / 2)
			?.closest("[data-death-frame]"),
	};
};

export async function inspectDeathReload(page, check, label) {
	let before = null;
	await page.exposeFunction("reportDeathFrame", (snapshot) => {
		before = snapshot;
	});
	await page.evaluate(() => {
		window.addEventListener("beforeunload", () => {
			const frame = document.querySelector("[data-death-frame]");
			window.reportDeathFrame({
				lines: frame ? [...frame.children].map((line) => line.textContent) : [],
				onTop: !!document
					.elementFromPoint(innerWidth / 2, innerHeight / 2)
					?.closest("[data-death-frame]"),
			});
		});
	});
	await page.addInitScript(() => {
		window.__deathFrameInsertions = 0;
		new MutationObserver((records) => {
			for (const record of records)
				for (const node of record.addedNodes) {
					if (
						node instanceof HTMLElement &&
						node.hasAttribute("data-death-frame")
					)
						window.__deathFrameInsertions++;
				}
			for (const record of records)
				for (const node of record.removedNodes) {
					if (
						node instanceof HTMLElement &&
						node.hasAttribute("data-death-frame")
					) {
						window.__deathFrameRemoved = {
							elapsed: Date.now() - Number(node.dataset.startedAt),
							consoleDrawn: !!document.querySelector(
								"[data-live-station-console]",
							),
						};
					}
				}
		}).observe(document, { childList: true, subtree: true });
	});
	let release;
	const held = new Promise((resolve) => {
		release = resolve;
	});
	let reached;
	const requested = new Promise((resolve) => {
		reached = resolve;
	});
	await page.route("**/src/main.ts*", async (route) => {
		reached();
		await held;
		await route.continue();
	});
	return async (lines) => {
		try {
			await Promise.race([
				requested,
				new Promise((_, reject) =>
					setTimeout(() => reject(Error("game import never reached")), 20000),
				),
			]);
			await page.waitForSelector("[data-death-frame]", { timeout: 5000 });
			const next = await page.evaluate(readDeathFrame);
			check(
				`${label}: the cause and beacon are on top before reload`,
				before?.onTop && JSON.stringify(before.lines) === JSON.stringify(lines),
				JSON.stringify(before),
			);
			check(
				`${label}: the same text draws before the next game import`,
				!next.gameLoaded &&
					next.onTop &&
					JSON.stringify(next.lines) === JSON.stringify(lines),
				JSON.stringify(next),
			);
			const dir =
				process.env.DEATH_FRAME_CAPTURE_DIR ?? "/tmp/seelite-death-frame";
			await mkdir(dir, { recursive: true });
			const path = `${dir}/${label}.png`;
			const shot = PNG.sync.read(await page.screenshot({ path }));
			let black = 0;
			let text = 0;
			for (let i = 0; i < shot.data.length; i += 4) {
				if (
					shot.data[i] === 0 &&
					shot.data[i + 1] === 0 &&
					shot.data[i + 2] === 0
				)
					black++;
				if (
					shot.data[i] > 100 &&
					shot.data[i + 1] > 100 &&
					shot.data[i + 2] > 100
				)
					text++;
			}
			check(
				`${label}: the capture paints text on black`,
				black / (shot.width * shot.height) > 0.98 && text > 100,
				`${path}: black ${black}, text ${text}`,
			);
		} finally {
			release();
		}
	};
}

export async function inspectDockHandoff(page, check, label) {
	await page.waitForSelector("[data-death-frame]", {
		state: "detached",
		timeout: 10000,
	});
	const after = await page.evaluate(() => ({
		docked: window.__seelite.dockPhase === "docked",
		onTop: !!document
			.elementFromPoint(innerWidth / 2, innerHeight / 2)
			?.closest("[data-live-station-console]"),
		overlay: window.__seelite.commanderOverlay.isOpen(),
		removed: window.__deathFrameRemoved,
	}));
	const minimum = await page.evaluate(
		async () => (await import("/src/death-frame.ts")).DEATH_FRAME_MIN_MS,
	);
	check(
		`${label}: after the first dock paint the console owns the page`,
		after.docked && after.onTop && !after.overlay,
		JSON.stringify(after),
	);
	check(
		`${label}: removal follows the dock draw and the total minimum reading time`,
		after.removed?.consoleDrawn && after.removed.elapsed >= minimum,
		JSON.stringify(after.removed),
	);
	const dir = process.env.DEATH_FRAME_CAPTURE_DIR ?? "/tmp/seelite-death-frame";
	const shot = PNG.sync.read(
		await page.screenshot({ path: `${dir}/${label}-dock.png` }),
	);
	let painted = 0;
	for (let i = 0; i < shot.data.length; i += 4)
		if (shot.data[i] + shot.data[i + 1] + shot.data[i + 2] > 0) painted++;
	check(
		`${label}: the dock paints beyond the dark frame's text`,
		painted / (shot.width * shot.height) > 0.02,
		`${painted} painted pixels`,
	);
}

export async function inspectMinimumTime(page, check, lines) {
	const minimum = await page.evaluate(async (lines) => {
		const { DEATH_FRAME_MIN_MS } = await import("/src/death-frame.ts");
		const { deathFrameView } = await import("/src/death-frame-view.ts");
		deathFrameView.show({ lines, startedAt: Date.now() }, true);
		deathFrameView.finishBoot(true, false);
		return DEATH_FRAME_MIN_MS;
	}, lines);
	await page.waitForTimeout(minimum / 2);
	check(
		"a dock already drawing its console still waits for the minimum reading time",
		(await page.evaluate(readDeathFrame)).onTop,
	);
	await inspectDockHandoff(page, check, "minimum-time");
}
