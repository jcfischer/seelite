import { isDeepStrictEqual } from "node:util";
import { bootGuidedNewGame } from "./lib/destination-run.mjs";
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
			const { industrialJourney } = await import(
				"/scripts/lib/industrial-journey.ts"
			);
			const save = industrialJourney()[key];
			await g.save.backend.writeMany(
				g.commanderBoot.attached(),
				["live", "lastDocked"],
				g.save.serialize(save),
			);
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
		const { accountOf, encodeAccount } = await import(
			"/src/commodity-pools.ts"
		);
		return {
			station: g.dockedStationContext().stationKey,
			hull: g.playerHull.id,
			cargo: g.commander.cargo,
			cash: g.commander.credits,
			account: encodeAccount(accountOf(g.commander)),
			projects: g.commander.yardProjects ?? [],
		};
	});
	const { account, projects, ...summary } = got;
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
		"guided berth reserves a voyage before the pilot takes a project",
		guided.firstDay === "guided" &&
			guided.phase === "docked" &&
			!guided.computerFitted &&
			!!guidedState.voyage &&
			!guidedState.projects,
		guidedState,
	);
	const { trace, expected } = await page.evaluate(async () => {
		const { industrialJourney } = await import(
			"/scripts/lib/industrial-journey.ts"
		);
		const { accountOf, encodeAccount } = await import(
			"/src/commodity-pools.ts"
		);
		const { trace, ...saves } = industrialJourney();
		const expected = {};
		for (const [key, { commander }] of Object.entries(saves)) {
			const { state } = commander;
			expected[key] = {
				station: commander.dockedAt,
				hull: state.hull,
				cargo: state.cargo,
				cash: state.credits,
				account: encodeAccount(accountOf(state)),
				projects: state.yardProjects ?? [],
			};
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
} finally {
	await browser.close();
}
t.exit();
