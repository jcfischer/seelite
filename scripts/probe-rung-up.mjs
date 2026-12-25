import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	bootedGame,
	guardedOrigin,
	installViewPlacement,
	launchChromium,
	tally,
} from "./probe-guard.mjs";
import { installViewFraming } from "./lib/view-placement.mjs";
import { gameUrl } from "./lib/game-url.mjs";

const origin = process.env.PROBE_ORIGIN ?? "http://127.0.0.1:5343";
const out =
	process.env.RUNG_EVIDENCE ?? mkdtempSync(join(tmpdir(), "seelite-rung-up-"));
mkdirSync(out, { recursive: true });
await guardedOrigin(origin);
const browser = await launchChromium({ headless: process.env.HEADED !== "1" });
const t = tally();
let passed = 0;
const check = (name, ok, detail = "") => {
	console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` · ${detail}` : ""}`);
	if (!ok) throw new Error(name);
	passed += 1;
};
try {
	const page = await browser.newPage({
		viewport: { width: 1440, height: 900 },
	});
	t.watchShaders(page, "rung-up");
	page.on("pageerror", (e) => {
		throw e;
	});
	await installViewPlacement(page);
	await installViewFraming(page);
	await page.goto(gameUrl(origin, { seed: 42, system: 1 }), {
		waitUntil: "load",
	});
	await bootedGame(page);

	const click = (selector) =>
		page.evaluate((s) => {
			const element = document.querySelector(s);
			if (!(element instanceof HTMLElement)) throw new Error(`no ${s}`);
			element.click();
		}, selector);
	const look = (head) =>
		page.evaluate((h) => {
			window.__seelite.setHeadLook(h);
			window.__seelite.updateCockpit();
		}, head);
	const count = (selector) => page.locator(selector).count();
	const heard = async (lines) => {
		const rendered = await page.evaluate(async (ids) => {
			const V = await import("/src/comms-voice.ts");
			window.__segments = [];
			for (const id of ids) {
				const said = [];
				await V.sayLine({ speak: (samples) => said.push(samples.slice()) }, id);
				if (said.length !== 1 || said[0].length === 0) return false;
				window.__segments.push(said[0]);
			}
			return true;
		}, lines);
		if (!rendered) return false;
		return page
			.waitForFunction(
				() => {
					const endOf = (buffer, segment, from) => {
						for (let at = from; at + segment.length <= buffer.length; at++)
							if (segment.every((x, i) => buffer[at + i] === x))
								return at + segment.length;
						return Number.POSITIVE_INFINITY;
					};
					return window.__spoken.some((buffer) =>
						Number.isFinite(
							window.__segments.reduce(
								(from, segment) => endOf(buffer, segment, from),
								0,
							),
						),
					);
				},
				null,
				{ timeout: 10000 },
			)
			.then(
				() => true,
				() => false,
			);
	};
	const notice = page.locator("[data-live-rung-notice]");
	const noticeText = async () =>
		(await notice.count()) ? await notice.innerText() : "";

	const start = await page.evaluate(async () => {
		const L = await import("/src/ladder.ts");
		const R = await import("/src/rung-up.ts");
		const g = window.__seelite;
		window.__spoken = [];
		const speak = g.audio.speak.bind(g.audio);
		g.audio.speak = (samples, ...rest) => {
			window.__spoken.push(samples.slice());
			return speak(samples, ...rest);
		};
		g.ladders = {
			...g.ladders,
			banked: {
				...g.ladders.banked,
				combat: L.threshold("combat", 1) - 0.1,
				exploration: Math.ceil(L.threshold("exploration", 1)) - 1,
			},
		};
		window.__pendKill = (credit) =>
			g.adopt(
				"world",
				{
					holdings: {
						...g.holdings(),
						ladderPending: L.pendingKill(g.ladderPending, credit),
					},
					world: g.commerceWorld,
				},
				null,
			);
		window.__pendKill(0.2);
		window.__pendKill(0.1);
		return {
			hint: R.pendingHintText("combat", 1),
			from: L.RUNG_NAMES.combat[0],
			to: L.RUNG_NAMES.combat[1],
		};
	});

	await look("left");
	await click('[data-live-left-tab="Communications"]');
	await click('[data-live-comms-view="Events"]');
	await page.locator("[data-live-raider-log] li").first().waitFor();
	const log = await page.locator("[data-live-raider-log]").innerText();
	check(
		"the comms rail prints the pending hint, once for one rung",
		log.split(start.hint).length === 2,
		log.replaceAll("\n", " | "),
	);
	check(
		"and the ship's computer says it once",
		(await heard(["ratingPending"])) &&
			(await page.evaluate(() => window.__spoken.length)) === 1,
	);
	await page.screenshot({ path: `${out}/00-pending-hint-rail.png` });

	await look("right");
	await click('[data-live-right-tab="Commander"]');
	const combat = '[data-live-panel="right"] [data-live-ladder="combat"]';
	check(
		"the Commander tab shows the pending rung on its ladder's row",
		(
			await page
				.locator(`${combat} [data-live-ladder-pending-rung]`)
				.innerText()
		).includes(`${start.from} → ${start.to} (dock to bank)`),
	);
	await page.screenshot({ path: `${out}/01-commander-pending.png` });
	await click('[data-live-right-tab="Flight"]');

	const docked = await page.evaluate(async () => {
		const g = window.__seelite;
		const id = g.world.system.bodies.find(
			(b) => b.kind === "station" && b.stationType === "shipyard",
		)?.id;
		if (!id) throw Error("no shipyard in this system");
		await window.__parkInBerth(id, g.berthIdsOfStation(id)[0]);
		g.setHeadLook("forward");
		g.updateCockpit();
		const R = await import("/src/rung-up.ts");
		return {
			phase: g.dock.phase,
			rungs: g.rungs(),
			combat: R.unlockedBy({ ladder: "combat", from: 0, to: 1 }),
			exploration: R.unlockedBy({ ladder: "exploration", from: 0, to: 1 }),
		};
	});
	check(
		"a real dock banks both ladders across a rung",
		docked.phase === "docked" &&
			docked.rungs.combat === 1 &&
			docked.rungs.exploration === 1,
		JSON.stringify(docked.rungs),
	);
	const both = await noticeText();
	check(
		"one notice lists both steps and what each opened",
		(await count("[data-live-rung-step]")) === 2 &&
			[...docked.combat, ...docked.exploration].every((n) => both.includes(n)),
		both.replaceAll("\n", " | "),
	);
	check(
		"the ship's computer announces both steps",
		await heard(["rating_combat_1", "rating_exploration_1"]),
	);
	check(
		"the Commander tab is marked new before it is opened",
		(await count('[data-live-right-tab="Commander"] [data-live-tab-new]')) ===
			1,
	);
	await page.screenshot({ path: `${out}/02-notice-two-ladders.png` });
	await page.keyboard.press("Escape");
	check("Esc dismisses the notice", (await notice.count()) === 0);

	await page.evaluate(async () => {
		const L = await import("/src/ladder.ts");
		window.__pendKill(
			L.threshold("combat", 2) - window.__seelite.ladders.banked.combat,
		);
	});
	await look("right");
	await click('[data-live-right-tab="Commander"]');
	check(
		"opening the tab shows the stepped rows as new and clears the tab mark",
		(await count('[data-live-panel="right"] [data-live-ladder-new]')) === 2 &&
			(await count("[data-live-tab-new]")) === 0,
	);
	await page.screenshot({ path: `${out}/03-commander-new.png` });
	await click('[data-live-right-tab="Flight"]');
	await click('[data-live-right-tab="Commander"]');
	check(
		"and the mark is gone the next time",
		(await count("[data-live-ladder-new]")) === 0,
	);
	await click('[data-live-right-tab="Flight"]');
	await look("forward");

	await click('[data-live-station-tab="Market"]');
	const good = await page
		.locator('[data-live-market-row][data-live-listed="true"]')
		.first()
		.getAttribute("data-live-market-row");
	const sell = `[data-live-market-row="${good}"] [data-live-station-action="sell-commodity"]`;
	const stageSale = (rung, others = null) =>
		page.evaluate(
			async ({ rung, others, good }) => {
				const L = await import("/src/ladder.ts");
				const P = await import("/src/commodity-pools.ts");
				const g = window.__seelite;
				if (others === "top")
					g.ladders = {
						...g.ladders,
						banked: {
							...g.ladders.banked,
							combat: L.threshold("combat", L.TOP_RUNG),
							exploration: L.threshold("exploration", L.TOP_RUNG),
						},
					};
				const cargo = { [good]: 1 };
				const account = P.migrateAccount(
					g.commander.credits,
					L.threshold("trade", rung) - 0.5,
					cargo,
					{ [good]: { units: 1, cr: 0 } },
				);
				g.commander = P.withAccount({ ...g.commander, cargo }, account);
				g.ladders = L.ladderFromAccount(g.ladders, account);
				g.stationConsoleRevision += 1;
				g.updateCockpit();
				return {
					unlocks: (await import("/src/rung-up.ts")).unlockedBy({
						ladder: "trade",
						from: rung - 1,
						to: rung,
					}),
					name: L.RUNG_NAMES.trade[rung],
				};
			},
			{ rung, others, good },
		);
	const words = await page.evaluate(async () => {
		const R = await import("/src/rung-up.ts");
		return {
			nothing: R.NOTHING_NEW,
			top: R.TOP_OF_LADDER,
			capstone: R.ALL_AT_TOP,
			topRung: (await import("/src/ladder.ts")).TOP_RUNG,
		};
	});

	const first = await stageSale(1);
	check("no notice before the sale", (await notice.count()) === 0);
	await click(sell);
	const sold = await noticeText();
	check(
		"a sale at the console raises the trade step and its unlock list",
		sold.includes(first.name) && first.unlocks.every((n) => sold.includes(n)),
		sold.replaceAll("\n", " | "),
	);
	check(
		"and the ship's computer announces the trade step",
		await heard(["rating_trade_1"]),
	);
	await page.screenshot({ path: `${out}/04-notice-one-step.png` });
	await click('[data-live-station-tab="Equipment"]');
	check(
		"a console action works while it shows, and dismisses it",
		(await count('[data-live-station-tab-active="Equipment"]')) === 1 &&
			(await notice.count()) === 0,
	);
	await click('[data-live-station-tab="Market"]');

	const quiet = await stageSale(words.topRung - 1);
	await click(sell);
	check(
		"a step that opened nothing says so",
		quiet.unlocks.length === 0 && (await noticeText()).includes(words.nothing),
	);
	await page.screenshot({ path: `${out}/05-notice-nothing-new.png` });

	await stageSale(words.topRung, "top");
	await click(sell);
	const topped = await noticeText();
	check(
		"the top rung and the capstone are named",
		topped.includes(words.top) && topped.includes(words.capstone),
		topped.replaceAll("\n", " | "),
	);
	await page.screenshot({ path: `${out}/06-notice-top-rung.png` });

	await click("[data-live-station-console] [data-station-launch]");
	await page.waitForFunction(() => window.__seelite.dock.phase !== "docked");
	check("launching works while it shows", true);
	check(
		"and the notice is gone",
		await page.evaluate(() => window.__seelite.rungNotice === null),
	);
	await page.close();
} finally {
	await browser.close();
}
console.log(`\n${passed}/${passed} checks passed · captures in ${out}`);
if (t.failures) process.exit(1);
