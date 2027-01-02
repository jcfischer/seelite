import { isDeepStrictEqual } from "node:util";
import { installDestinationHooks } from "./lib/destination-hooks.mjs";
import {
	flyOffer,
	openBoard,
	bootGuidedNewGame,
} from "./lib/destination-run.mjs";
import { publicUrl } from "./lib/game-url.mjs";
import { clickYardOrder } from "./lib/await-yard.mjs";
import {
	bootedGame,
	guardedOrigin,
	launchChromium,
	tally,
} from "./probe-guard.mjs";

const origin = await guardedOrigin(
	process.env.PROBE_ORIGIN ?? "http://localhost:5173",
);
const browser = await launchChromium();
const context = await browser.newContext({
	viewport: { width: 1440, height: 900 },
});
const t = tally();
function check(name, ok, detail) {
	t.check(name, ok, JSON.stringify(detail));
	if (!ok) throw Error(name);
}
const open = async () => {
	const page = await context.newPage();
	t.watch(page);
	return page;
};
let page = await open();
async function resume(checkpoint) {
	await page.evaluate(async (key) => {
		const g = window.__seelite;
		cancelAnimationFrame(g.animationFrame);
		g.saveFlush("quit");
		await g.saveStore.settled();
		if (key) {
			const { industrialJourney, marketSeedCheckpoint } = await import(
				"/scripts/lib/industrial-journey.ts"
			);
			const save =
				key === "marketSeed"
					? marketSeedCheckpoint().save
					: industrialJourney()[key];
			await g.save.backend.writeMany(
				key,
				["live", "lastDocked"],
				g.save.serialize(save),
			);
			await g.save.backend.writeMeta({ active: key });
		}
	}, checkpoint);
	await page.close();
	page = await open();
	await page.goto(publicUrl(origin));
	await page.locator("a.button--primary").click();
	await bootedGame(page, 120000);
	await page.locator('#seelite-commander [data-kind="continue"]').click();
	await page.waitForFunction(
		() => {
			const g = window.__seelite;
			return !g.clockHeld && !g.freightPending() && g.dockPhase === "docked";
		},
		null,
		{ timeout: 60000 },
	);
}
async function state(label, expected) {
	const got = await page.evaluate(async () => {
		const g = window.__seelite;
		const { pilotSnapshot } = await import(
			"/scripts/lib/industrial-journey.ts"
		);
		return pilotSnapshot(
			g.commander,
			g.dockedStationContext().stationKey,
			g.playerHull.id,
		);
	});
	const { account, projects, ...summary } = got;
	summary.mismatches = Object.keys(got).filter(
		(k) => !isDeepStrictEqual(got[k], expected[k]),
	);
	check(label, isDeepStrictEqual(got, expected), summary);
}
const tab = (name) => page.locator(`[data-live-station-tab="${name}"]`).click();
const press = (name) =>
	clickYardOrder(page, page.getByRole("button", { name, exact: true }));
async function minerals(quantity) {
	await page.evaluate(async (n) => {
		const g = window.__seelite;
		if (
			!g.transactStation({
				type: n > 0 ? "buy-commodity" : "sell-commodity",
				commodity: "Minerals",
				quantity: Math.abs(n),
			})
		)
			throw Error(g.stationConsoleMessage);
		await g.saveStore.settled();
	}, quantity);
	await page.waitForFunction(() => !window.__seelite.freightPending());
}
try {
	const guided = await bootGuidedNewGame(page, origin, {
		seed: 1,
		name: "Yard pilot",
	});
	await page.waitForFunction(() => !window.__seelite.shipmentSelection);
	const guidedState = await page.evaluate(() => {
		const g = window.__seelite;
		return {
			voyage: g.commerceWorld.galaxies[0].missingShipments[0]?.binding?.key,
			projects: g.commander.yardProjects,
		};
	});
	check(
		"the guided control pilot starts without a project or docking computer",
		guided.firstDay === "guided" &&
			guided.phase === "docked" &&
			!guided.computerFitted &&
			!!guidedState.voyage &&
			!guidedState.projects,
		guidedState,
	);
	await page.evaluate(installDestinationHooks);
	const { step, offer } = await page.evaluate(async () => {
		const g = window.__seelite;
		const { LOCAL_RUN_ROW_ID } = await import("/src/jobs.ts");
		const { firstDayStep } = await import("/src/first-day.ts");
		const job = g
			.requestsView()
			.offers.find((row) => row.rowId === LOCAL_RUN_ROW_ID);
		return {
			step: firstDayStep(g.firstDayFacts()),
			offer: job && {
				id: job.id,
				reportAt: job.reportAt.carrierKey,
				rewardCr: job.rewardCr,
			},
		};
	});
	check(
		"guided pilot sees the local run",
		step === "take-work" && offer && (await openBoard(page)),
		offer,
	);
	const receipt = await flyOffer(page, offer);
	const stepAfter = await page.evaluate(async () => {
		const { firstDayStep } = await import("/src/first-day.ts");
		return firstDayStep(window.__seelite.firstDayFacts());
	});
	check(
		"the first job pays the posted reward and advances the guided pilot to trade",
		receipt.status === "completed" &&
			receipt.paid === offer.rewardCr &&
			stepAfter === "trade",
		{ stepAfter, receipt },
	);
	const { trace, expected } = await page.evaluate(async () => {
		const { industrialJourney, pilotSnapshot } = await import(
			"/scripts/lib/industrial-journey.ts"
		);
		const { trace, ...saves } = industrialJourney();
		const expected = {};
		for (const [key, { commander }] of Object.entries(saves)) {
			const { state } = commander;
			expected[key] = pilotSnapshot(state, commander.dockedAt, state.hull);
		}
		return { trace, expected };
	});
	check(
		"missed load reduces Alloys at the yard and a sale restores the delivery",
		trace.missed.available < trace.intact.available &&
			isDeepStrictEqual(trace.intact, trace.repaired),
		trace,
	);
	await resume("restored");
	await state("the refinery has the paid pilot and ore", expected.restored);
	await tab("Refinery");
	await page
		.locator("[data-live-refinery-tonnes]")
		.fill(String(expected.restored.cargo["Metallic ore RICH"]));
	await page.locator('[data-live-refinery-action="quote"]').click();
	await page.locator('[data-live-refinery-action="submit"]').click();
	await page
		.locator('[data-live-refinery-collect="Alloys"]')
		.click({ timeout: 60000 });
	await page.waitForFunction(() => window.__seelite.commander.cargo.Alloys > 0);
	await state("ore and fee become the first lot of Alloys", {
		...expected.firstDock,
		station: expected.restored.station,
	});
	await resume("firstDock");
	await tab("Shipyard");
	await state("the first delivery arrives at the yard", expected.firstDock);
	await press("START PROJECT · MINER");
	const deposit = `DEPOSIT ${expected.firstDock.cargo.Alloys} t Alloys · MINER`;
	await press(deposit);
	await state("the Miner holds the first lot", expected.initialDeposit);
	await resume("secondDock");
	await tab("Shipyard");
	await state(
		"the return trip brings the second lot to the same project",
		expected.secondDock,
	);
	await press(deposit);
	await state("both refinery lots are deposited", expected.deposited);
	await minerals(expected.loaded.cargo.Minerals);
	await page.getByText("CHANGE TO FREIGHTER", { exact: true }).click();
	await press("CONFIRM FREIGHTER");
	await state(
		"the surplus that fits returns with its basis",
		expected.switched,
	);
	await minerals(-1);
	await press("RECLAIM 1 t Alloys");
	await state("the last tonne is back aboard", expected.reclaimed);
	const row = page.locator('[data-live-hull-row="freighter"]');
	const amount = await row.locator("[data-live-hull-net]").innerText();
	const bill = trace.ledger.at(-1);
	check(
		"the displayed hull price agrees with the saved debit",
		amount === (-bill.delta).toLocaleString("en-US") + " Cr",
		amount,
	);
	await clickYardOrder(page, row.locator("button").first());
	await state("the purchased Freighter keeps the surplus", expected.finish);
	await resume();
	await state(
		"a fresh boot flies that Freighter with one debit",
		expected.finish,
	);
	await resume("marketSeed");
	await page.evaluate(() =>
		cancelAnimationFrame(window.__seelite.animationFrame),
	);
	await tab("Market");
	const machinery = () =>
		page.locator('[data-live-market-row="Machinery"] [data-live-shelf]');
	const shelfBefore = Number.parseInt(await machinery().innerText(), 10);
	const debit = await page.evaluate(async () => {
		const g = window.__seelite;
		const { marketSeedCheckpoint } = await import(
			"/scripts/lib/industrial-journey.ts"
		);
		const { dispatchFreight, LIVE_INDUSTRY } = await import(
			"/src/load-freight.ts"
		);
		const { generateGalaxy } = await import("/src/galaxy.ts");
		const { freightStockNow } = await import("/src/world-state.ts");
		const { voyage } = marketSeedCheckpoint();
		const world = { ...g.commerceWorld, gameTime: voyage.departureAtS };
		const stock = (w) =>
			freightStockNow(w, g.world.system.record).ports[voyage.from].goods
				.Machinery.stock;
		const before = stock(world);
		const out = dispatchFreight(
			world,
			generateGalaxy(world.seed, 0),
			LIVE_INDUSTRY,
			[voyage],
		);
		const loaded =
			out.committed[0].manifest.find((l) => l.good === "Machinery")?.tonnes ??
			0;
		g.world.gameTime = world.gameTime;
		g.adoptWorld(out.world);
		let steps = 0;
		while (!g.updateTrafficAuthority() || g.freightPending()) {
			if (++steps > 10000) throw Error("market stock did not settle");
			await new Promise(requestAnimationFrame);
		}
		g.updateCockpit();
		return {
			before,
			loaded,
			after: stock(g.commerceWorld),
			pending: g.freightPending(),
		};
	});
	check(
		"the freight clock has settled before reading the visible shelf",
		!debit.pending,
		debit,
	);
	const shelfAfter = Number.parseInt(await machinery().innerText(), 10);
	check(
		"the visible Machinery shelf and freight ledger spend the same three tonnes",
		shelfBefore === 3 &&
			debit.before === 3 &&
			debit.loaded === 3 &&
			debit.after === 0 &&
			shelfAfter === 0,
		{ shelfBefore, ...debit, shelfAfter },
	);
	await resume();
	await page.evaluate(() =>
		cancelAnimationFrame(window.__seelite.animationFrame),
	);
	await tab("Market");
	check(
		"the spent shelf remains empty after a real reload",
		Number.parseInt(await machinery().innerText(), 10) === 0,
		await machinery().innerText(),
	);
} finally {
	await browser.close();
}
t.exit();
