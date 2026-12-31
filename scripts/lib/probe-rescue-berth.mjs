import { waitForYardCommit } from "./await-yard.mjs";
import { installViewFraming } from "./view-placement.mjs";
import { bootedGame, installViewPlacement, tally } from "../probe-guard.mjs";
import { openJournal } from "./destination-run.mjs";
import { gameUrl } from "./game-url.mjs";

export async function probeRescueBerth(browser, origin, check) {
	const page = await browser.newPage({
		viewport: { width: 1440, height: 900 },
	});
	page.on("pageerror", (error) =>
		console.log(`rescue fixture browser error: ${error}`),
	);
	const t = tally();
	t.watchShaders(page, "rescue-berth");
	await installViewPlacement(page);
	await installViewFraming(page);
	await page.goto(gameUrl(origin, { seed: 47, system: 2 }));
	await bootedGame(page);
	await page.evaluate(async () => {
		const g = window.__seelite;
		cancelAnimationFrame(g.animationFrame);
		const station = g.world.system.bodies.find(
			(b) => b.kind === "station" && b.stationType === "trade",
		);
		await window.__parkInBerth(station.id, g.berthIdsOfStation(station.id)[0]);
		(await import("/scripts/lib/commander-fixture.ts")).setCommanderFixture(g, {
			credits: 100000,
			cargo: {},
		});
		g.stationConsoleRevision++;
		g.setHeadLook("forward");
		g.updateCockpit();
	});
	await page.evaluate(async () => {
		const g = window.__seelite;
		const blob = g.save.serialize(g.saveEnvelope());
		await g.save.backend.writeMany(
			g.save.defaultSlot,
			["live", "lastDocked"],
			blob,
		);
	});
	await page.goto(gameUrl(origin));
	try {
		await bootedGame(page);
	} catch (error) {
		console.log(
			await page.evaluate(() => ({
				game: !!window.__seelite,
				frames: window.__seelite?.frames,
				fault: window.__seelite?.saveFault,
				text: document.body.innerText.slice(-1500),
			})),
		);
		throw error;
	}
	await page.evaluate(() => {
		const g = window.__seelite;
		cancelAnimationFrame(g.animationFrame);
		g.clockHeld = true;
		g.setHeadLook("forward");
		g.updateCockpit();
	});
	await page.locator('[data-live-station-tab="Equipment"]').click();
	await page.locator('[data-outfit-slot="u1"]').click();
	await page
		.locator('[data-outfit-candidate="stock:rescue-berth/1/E"]')
		.click();
	await page.locator('[data-live-station-action="buy-module"]').click();
	await waitForYardCommit(page);
	check(
		"rescue berth bought and fitted through Equipment",
		await page.evaluate(
			() => window.__seelite.commander.loadout.u1.module === "rescue-berth",
		),
	);
	const baseline = await page.evaluate(async () => {
		const g = window.__seelite;
		g.launch();
		g.skipDockTraversal();
		for (let i = 0; i < 60000 && g.dockPhase !== "flying"; i++) {
			g.skipDockTraversal();
			g.step(g.units.MAX_DT);
		}
		const { incident } = await import("/tests/helpers/shipment-incident.ts");
		const { identifyMissingShipment } = await import("/src/world-state.ts");
		const { memoryIncidentId } = await import("/src/missing-shipment-rows.ts");
		const f = incident(g.world.seed, g.world.system.record.index);
		const id = memoryIncidentId(f.lost.galaxies[0].missingShipments[0]);
		g.commerceWorld = identifyMissingShipment(
			f.lost,
			0,
			id,
			f.due + 60,
			"visual",
		);
		g.commerceWorld.galaxies[0].missingShipments[0].items.pod.state = "held";
		g.world.gameTime = g.commerceWorld.gameTime;
		g.clockHeld = true;
		g.requestRevision++;
		g.updateCockpit();
		const { holdSummary } = await import("/src/hold.ts");
		const freeT = holdSummary(g.commander, g.requests, g.commerceWorld).freeT;
		g.saveStore.markDirty();
		await g.saveStore.flush("quit");
		await g.saveStore.settled();
		return {
			id,
			freeT,
			name: g.commerceWorld.galaxies[0].missingShipments[0].items.pod.name,
		};
	});
	await openJournal(page);
	await page
		.locator('[data-live-request-action="handoff-berth-board"]')
		.click();
	await page.waitForFunction(
		() =>
			window.__seelite.commerceWorld.galaxies[0].missingShipments[0].items.pod
				.berth === "u1",
	);
	check(
		"transfer frees one cargo tonne and names the occupied berth",
		await page.evaluate(async ({ freeT, name }) => {
			const g = window.__seelite;
			const { holdSummary } = await import("/src/hold.ts");
			const h = holdSummary(g.commander, g.requests, g.commerceWorld);
			return (
				h.freeT === freeT + 1 &&
				h.lines.some((l) => l.goodName === `Rescue berth — ${name}`)
			);
		}, baseline),
	);
	check(
		"repeat boarding control is absent",
		(await page
			.locator('[data-live-request-action="handoff-berth-board"]')
			.count()) === 0,
	);
	await page.evaluate(async () => {
		const g = window.__seelite;
		await g.saveStore.settled();
		g.saveStore.markDirty();
		await g.saveStore.flush("quit");
		await g.saveStore.settled();
	});
	await page.reload();
	await bootedGame(page);
	await installViewFraming(page);
	await page.evaluate(() => {
		const g = window.__seelite;
		cancelAnimationFrame(g.animationFrame);
		g.clockHeld = true;
	});
	check(
		"reload preserves the survivor and occupied fitting",
		await page.evaluate((name) => {
			const g = window.__seelite,
				pod = g.commerceWorld.galaxies[0].missingShipments[0].items.pod;
			return (
				pod.name === name &&
				pod.berth === "u1" &&
				g.commander.loadout.u1.module === "rescue-berth"
			);
		}, baseline.name),
	);
	await page.evaluate(async () => {
		const g = window.__seelite;
		const automaticHandoff = g.stepShipmentHandoff;
		g.stepShipmentHandoff = () => {};
		const s = g.world.system.bodies.find(
			(b) => b.kind === "station" && b.stationType === "trade",
		);
		try {
			await window.__parkInBerth(s.id, g.berthIdsOfStation(s.id)[0]);
		} finally {
			g.stepShipmentHandoff = automaticHandoff;
		}
		g.clockHeld = true;
		g.setHeadLook("forward");
		g.updateCockpit();
	});
	await page.locator('[data-live-station-tab="Equipment"]').click();
	check(
		"occupied fitting cannot be removed through Equipment",
		await page
			.locator('[data-live-slot="u1"]')
			.innerText()
			.then((t) => t.includes("BERTH OCCUPIED")),
	);
	check(
		"occupied removal action is withheld",
		(await page
			.locator(
				'[data-live-slot="u1"] [data-live-station-action="remove-module"]',
			)
			.count()) === 0,
	);
	await openJournal(page);
	await page.locator('[data-live-request-action="handoff-pod"]').click();
	await page.waitForFunction(
		() =>
			window.__seelite.commerceWorld.galaxies[0].missingShipments[0].items.pod
				.state === "handed-over",
	);
	check(
		"lawful arrival frees the occupied berth",
		await page.evaluate(
			() =>
				!window.__seelite.commerceWorld.galaxies[0].missingShipments[0].items
					.pod.berth,
		),
	);
	await page.evaluate(() => {
		const g = window.__seelite;
		g.setHeadLook("forward");
		g.updateCockpit();
	});
	await page.locator('[data-live-station-tab="Equipment"]').click();
	await page
		.locator('[data-live-slot="u1"] [data-live-station-action="remove-module"]')
		.click();
	check(
		"empty berth can be removed after disembarkation",
		await page.evaluate(() => !window.__seelite.commander.loadout.u1),
	);
	if (t.failures) throw new Error("rescue berth browser diagnostics failed");
	await page.close();
}
