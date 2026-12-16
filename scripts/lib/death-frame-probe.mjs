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

export function installDeathFrameObserver() {
	window.__deathFrameHistory = { insertions: 0, removed: null };
	new MutationObserver((records) => {
		for (const record of records)
			for (const node of record.addedNodes) {
				if (
					node instanceof HTMLElement &&
					node.hasAttribute("data-death-frame")
				)
					window.__deathFrameHistory.insertions++;
			}
		for (const record of records)
			for (const node of record.removedNodes) {
				if (
					node instanceof HTMLElement &&
					node.hasAttribute("data-death-frame")
				) {
					window.__deathFrameHistory.removed = {
						elapsed: Date.now() - Number(node.dataset.startedAt),
						consoleDrawn: !!document.querySelector(
							"[data-live-station-console]",
						),
					};
				}
			}
	}).observe(document, { childList: true, subtree: true });
}

async function captureFrame(page, name) {
	const dir = process.env.DEATH_FRAME_CAPTURE_DIR ?? "/tmp/seelite-death-frame";
	await mkdir(dir, { recursive: true });
	const path = `${dir}/${name}.png`;
	return { shot: PNG.sync.read(await page.screenshot({ path })), path };
}

function countPixels(shot, predicate) {
	let count = 0;
	for (let i = 0; i < shot.data.length; i += 4)
		if (predicate(shot.data[i], shot.data[i + 1], shot.data[i + 2])) count++;
	return count;
}

export async function inspectDeathReload(page, check, label) {
	let before = null;
	await page.exposeFunction("reportDeathFrame", (snapshot) => {
		before = snapshot;
	});
	await page.evaluate(
		`window.__readDeathFrame = (${readDeathFrame.toString()})`,
	);
	await page.evaluate(() => {
		window.addEventListener("beforeunload", () => {
			window.reportDeathFrame(window.__readDeathFrame());
		});
	});
	await page.addInitScript(installDeathFrameObserver);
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
			const { shot, path } = await captureFrame(page, label);
			const black = countPixels(
				shot,
				(r, g, b) => r === 0 && g === 0 && b === 0,
			);
			const text = countPixels(
				shot,
				(r, g, b) => r > 100 && g > 100 && b > 100,
			);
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
		removed: window.__deathFrameHistory.removed,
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
	const { shot } = await captureFrame(page, `${label}-dock`);
	const painted = countPixels(shot, (r, g, b) => r + g + b > 0);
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
