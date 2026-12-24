import { readFile } from "node:fs/promises";
/**
 * Node 696, #473's ruling on the live Market tab: `MAX` on a capped shelf and
 * a HELD column, with the per-good list taken off the Market tab's bottom line.
 *
 * Every assertion about the tab reads rendered text or a rendered attribute.
 * The cap and the hover sentence are read off the page's own modules rather
 * than restated here, because #689 may move the cap and a probe carrying its
 * own 63 would go falsely red when it does.
 *
 * Four checks are setup gates — the dock phase, a tonne good with two or more
 * on its shelf, a job posting entrusted cargo, and that consignment aboard —
 * and each reads the thing it gates.
 */
import {
	bootedGame,
	guardedOrigin,
	installViewPlacement,
	launchChromium,
	tally,
} from "./probe-guard.mjs";
import { installViewFraming } from "./lib/view-placement.mjs";
import { gameUrl, workbenchUrl } from "./lib/game-url.mjs";
import { marketInService } from "./lib/market-in-service.mjs";

const origin = process.env.PROBE_ORIGIN ?? "http://127.0.0.1:5343";
const headed = process.env.HEADED === "1";
await guardedOrigin(origin);
const browser = await launchChromium({ headless: !headed });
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
	t.watchShaders(page, "market-shelf");
	page.on("pageerror", (e) => {
		throw e;
	});
	await installViewPlacement(page);
	await installViewFraming(page);
	await page.goto(gameUrl(origin, { seed: 42, "no-save": true }), {
		waitUntil: "load",
	});
	await bootedGame(page);

	const migration = await page.evaluate(async () => {
		const g = window.__seelite;
		const { serializeSave } = await import("/src/save-envelope.ts");
		const { indexedDbSaveBackend, DEFAULT_SLOT } = await import(
			"/src/save-store.ts"
		);
		const { fnv1a } = await import("/src/rng.ts");
		const env = g.saveEnvelope();
		const legacy = (credits) => {
			const raw = serializeSave({
				...env,
				commander: {
					...env.commander,
					state: { ...env.commander.state, credits, accounting: undefined },
				},
			});
			const { integrity, ...body } = raw;
			body.saveSchemaVersion = 19;
			body.world.worldSchemaVersion = 4;
			const { integrity: _worldIntegrity, ...worldBody } = body.world;
			body.world.integrity = fnv1a(JSON.stringify(worldBody));
			delete body.commander.state.accounting;
			delete body.commander.requests.arcsById;
			return { ...body, integrity: fnv1a(JSON.stringify(body)) };
		};
		const backend = indexedDbSaveBackend();
		await backend.writeMany(
			DEFAULT_SLOT,
			["live", "lastDocked"],
			legacy(100000),
			{ lastDocked: legacy(99999) },
		);
		return true;
	});
	await page.goto(gameUrl(origin, { seed: 42 }), { waitUntil: "load" });
	await bootedGame(page);
	const migrated = await page.evaluate(async () => {
		const g = window.__seelite;
		const { SAVE_SCHEMA_VERSION } = await import("/src/save-envelope.ts");
		const live = await g.save.backend.read("default", "live"),
			dock = await g.save.backend.read("default", "lastDocked");
		return {
			currentVersion: SAVE_SCHEMA_VERSION,
			liveVersion: live.saveSchemaVersion,
			dockVersion: dock.saveSchemaVersion,
			liveCash: live.commander.state.credits,
			dockCash: dock.commander.state.credits,
		};
	});
	check(
		"schema19 migrates live and distinct launch before gameplay",
		migration &&
			migrated.liveVersion === migrated.currentVersion &&
			migrated.dockVersion === migrated.currentVersion &&
			migrated.liveCash === 100000 &&
			migrated.dockCash === 99999,
		JSON.stringify(migrated),
	);

	await marketInService(page);
	const station = await page.evaluate(async () => {
		const g = window.__seelite;
		const id =
			g.world.system.bodies.find(
				(b) => b.kind === "station" && b.stationType === "trade",
			)?.id ?? g.world.system.bodies.find((b) => b.kind === "station")?.id;
		if (!id) throw Error("no station");
		await window.__parkInBerth(id, g.berthIdsOfStation(id)[0]);
		g.setHeadLook("forward");
		g.updateCockpit();
		return id;
	});
	const dockPhase = await page.evaluate(() => window.__seelite.dock.phase);
	check(
		"the ship is docked with the station console up",
		dockPhase === "docked" &&
			(await page.locator("[data-live-station-console]").isVisible()),
		`${station} · ${dockPhase}`,
	);
	await page.locator('[data-live-station-tab="Market"]').click();

	// The page's own figures: the cap and the sentence built from it.
	const rule = await page.evaluate(async () => {
		const { QUANTITY_CAP, CARGO_COMMODITIES } = await import("/src/market.ts");
		const { SHELF_MAX_MARK, SHELF_MAX_TITLE } = await import(
			"/src/station-console.ts"
		);
		return {
			cap: QUANTITY_CAP,
			mark: SHELF_MAX_MARK,
			title: SHELF_MAX_TITLE,
			goods: CARGO_COMMODITIES.length,
		};
	});

	/** Every listed row as the glass draws it. */
	const readRows = () =>
		page.evaluate(() =>
			[...document.querySelectorAll("[data-live-market-row]")].map((row) => {
				const shelf = row.querySelector("[data-live-shelf]");
				const mark = row.querySelector("[data-live-shelf-max]");
				const held = row.querySelector("[data-live-held]");
				return {
					name: row.getAttribute("data-live-market-row"),
					listed: row.getAttribute("data-live-listed") === "true",
					count: shelf?.firstChild?.textContent ?? null,
					shelf: shelf?.textContent ?? null,
					mark: mark?.textContent ?? null,
					title: mark?.getAttribute("title") ?? null,
					held: held?.textContent ?? null,
				};
			}),
		);

	// ---------------------------------------------------------------------
	// MAX: on a capped shelf, with its hover text, and nowhere else.
	// ---------------------------------------------------------------------
	const rows = await readRows();
	const capped = rows.filter((row) => row.mark !== null);
	const gold = rows.find((row) => row.name === "Gold");
	// Gold's generated quantity is always the cap (#473 D2), so with no trade
	// at this station it is the row that must carry the mark.
	check(
		"an untraded Gold row reads its count, then MAX",
		gold?.listed === true &&
			gold.count === `${rule.cap} kg` &&
			gold.shelf?.startsWith(`${rule.cap} kg ${rule.mark}`) === true &&
			gold.mark?.trim() === rule.mark,
		JSON.stringify(gold),
	);
	check(
		"the MAX mark carries the hover text, with the cap read off QUANTITY_CAP",
		gold?.title === rule.title && rule.title.includes(`${rule.cap}-unit`),
		`${gold?.title} || ${rule.title}`,
	);
	// Keyed on the count and nothing else: every marked row reads the cap, and
	// no listed row at the cap goes unmarked.
	const misplaced = rows.filter(
		(row) =>
			row.listed &&
			(row.mark !== null) !== (row.count?.startsWith(`${rule.cap} `) ?? false),
	);
	check(
		"MAX is on exactly the rows whose shelf reads the cap",
		capped.length > 0 && misplaced.length === 0,
		`marked ${capped.map((row) => row.name).join(", ")} · misplaced ${JSON.stringify(misplaced)}`,
	);

	// ---------------------------------------------------------------------
	// HELD: blank with nothing aboard, the units after a real buy.
	// ---------------------------------------------------------------------
	check(
		"with an empty hold every HELD cell is drawn and blank",
		rows.length === rule.goods && rows.every((row) => row.held === ""),
		JSON.stringify(rows.filter((row) => row.held !== "")),
	);
	const header = await page
		.locator("[data-live-station-market] .lc-station-head")
		.innerText();
	check(
		"the header reads GOOD BUY SELL SHELF HELD ACTION",
		/^GOOD\s+BUY\s+SELL\s+SHELF\s+HELD\s+ACTION$/.test(header.trim()),
		header,
	);

	const mine = await page.evaluate(() => {
		const row = [...document.querySelectorAll("[data-live-market-row]")].find(
			(el) =>
				el.getAttribute("data-live-listed") === "true" &&
				el.querySelector('[data-live-station-action="buy-commodity"]') &&
				// Two buys follow, so the shelf must hold at least two: a 1 t
				// shelf would refuse the second for a setup reason.
				Number(
					/^(\d+)\s*t\b/.exec(
						el.querySelector("[data-live-shelf]")?.textContent ?? "",
					)?.[1] ?? 0,
				) >= 2,
		);
		const good = row?.getAttribute("data-live-market-row") ?? null;
		if (!good) return null;

		window.__seelite.stationConsoleRevision += 1;
		window.__seelite.updateCockpit();
		return good;
	});
	check(
		"a tonne good with two or more on the shelf is on the board to buy",
		mine !== null,
	);
	const buy = page.locator(
		`[data-live-station-action="buy-commodity"][data-live-station-name="${mine}"]`,
	);
	await buy.click();
	await buy.click();
	const afterBuy = await readRows();
	const bought = afterBuy.find((row) => row.name === mine);
	check(
		"after two bought tonnes the good's HELD cell reads 2 t",
		bought?.held === "2 t",
		JSON.stringify(bought),
	);
	check(
		"every other HELD cell stays blank",
		afterBuy.every((row) => row.name === mine || row.held === ""),
		JSON.stringify(afterBuy.filter((row) => row.name !== mine && row.held)),
	);

	// ---------------------------------------------------------------------
	// The bottom line: credits only on Market, the whole line elsewhere.
	// Read with cargo aboard, which is the state where the list would show.
	// ---------------------------------------------------------------------
	const marketLine = (
		await page.locator("[data-live-commander]").innerText()
	).trim();
	check(
		"the Market tab's bottom line is the credits and no per-good list",
		/^\d+\.\d Cr$/.test(marketLine) && !marketLine.includes(mine),
		marketLine,
	);
	await page.locator('[data-live-station-tab="Equipment"]').click();
	const equipmentLine = (
		await page.locator("[data-live-commander]").innerText()
	).trim();
	check(
		"the Equipment tab keeps the whole line, goods included",
		new RegExp(`^\\d+\\.\\d Cr · HOLD .*${mine} 2\\b`).test(equipmentLine),
		equipmentLine,
	);

	// ---------------------------------------------------------------------
	// A consignment aboard: dropping the Market tab's per-good list hides
	// nothing entrusted. The list never carried a job's lot; the hold line
	// above the rows carries its tonnes, on Market as on every tab.
	// ---------------------------------------------------------------------
	await page.locator('[data-live-station-tab="Board"]').click();
	const offerId = await page.evaluate(
		() =>
			window.__seelite.requestsView().offers.find((o) => o.operand?.entrusted)
				?.id ?? null,
	);
	check("the board posts a job with entrusted cargo", offerId !== null);
	await page
		.locator(
			`[data-live-station-console] [data-live-request-action="details"][data-live-request-id="${offerId}"]`,
		)
		.click();
	await page
		.locator('[data-live-station-console] [data-live-request-action="accept"]')
		.click();
	const entrustedT = await page.evaluate(() =>
		Object.values(
			window.__seelite.commanderRecord().requests.entrustedByLotId,
		).reduce((sum, lot) => sum + lot.aboardT, 0),
	);
	check("the consignment is aboard", entrustedT > 0, `${entrustedT} t`);
	await page.locator('[data-live-station-tab="Market"]').click();
	const holdLine = (
		await page.locator("[data-live-station-hold]").innerText()
	).trim();
	check(
		"on Market the hold line says a job's cargo is aboard",
		holdLine.includes(`${entrustedT} t entrusted`),
		holdLine,
	);
	const withLot = await readRows();
	check(
		"the consignment moves no HELD cell: it is the requester's, not the pilot's",
		withLot.every(
			(row) => row.held === afterBuy.find((r) => r.name === row.name)?.held,
		),
		JSON.stringify(withLot.filter((row) => row.held)),
	);
	const lotLine = (
		await page.locator("[data-live-commander]").innerText()
	).trim();
	check(
		"with a consignment aboard the Market bottom line is still the credits",
		/^\d+\.\d Cr$/.test(lotLine),
		lotLine,
	);

	const creditBefore = await page.evaluate(async () => {
		const g = window.__seelite;
		const { recoverWreckCargo } = await import("/src/station-commerce.ts");
		const result = recoverWreckCargo(g.commander, "Gold", 1, 0);
		if (!result.accepted) throw Error("known-zero recovery refused");
		g.commander = result.commander;
		g.stationConsoleRevision++;
		g.updateCockpit();
		return g.commander.accounting.bankedTrade.toString();
	});
	await page.locator('[data-live-station-tab="Market"]').click();
	await page
		.locator(
			'[data-live-station-action="sell-commodity"][data-live-station-name="Gold"]',
		)
		.click();
	const credited = await page.evaluate(
		(before) =>
			window.__seelite.commander.accounting.bankedTrade > BigInt(before),
		creditBefore,
	);
	check(
		"a real market sale banks exact trading credit after migration",
		credited,
	);
	const refusedContext = await browser.newContext({ acceptDownloads: true });
	try {
		const seed = await refusedContext.newPage();
		t.watchShaders(seed, "refused-save seed");
		await seed.goto(workbenchUrl(origin, { "galaxy-map": true }), {
			waitUntil: "load",
		});
		const expectedExport = await seed.evaluate(async () => {
			const { newWorld } = await import("/src/world-state.ts");
			const { serializeSave, newCommanderRecord } = await import(
				"/src/save-envelope.ts"
			);
			const { indexedDbSaveBackend } = await import("/src/save-store.ts");
			const { fnv1a } = await import("/src/rng.ts");
			const raw = serializeSave({
				world: newWorld(42),
				commander: newCommanderRecord("courier"),
			});
			const { integrity, ...body } = raw;
			body.saveSchemaVersion = 19;
			delete body.commander.state.accounting;
			delete body.commander.requests.arcsById;
			body.commander.state.cargo = { Food: -1 };
			body.world.worldSchemaVersion = 4;
			const { integrity: _worldIntegrity, ...worldBody } = body.world;
			body.world.integrity = fnv1a(JSON.stringify(worldBody));
			const refused = { ...body, integrity: fnv1a(JSON.stringify(body)) };
			const backend = indexedDbSaveBackend();
			await backend.write("default", "live", refused);
			return JSON.stringify({ live: refused, lastDocked: null }, null, "\t");
		});
		await seed.close();
		const refused = await refusedContext.newPage();
		t.watchShaders(refused, "refused-save export");
		await refused.goto(gameUrl(origin, { seed: 42 }, { boot: null }), {
			waitUntil: "load",
		});
		await refused
			.locator('[data-kind="export-fault"]')
			.waitFor({ state: "visible", timeout: 90000 });
		const reason = await refused.locator("[data-commander-fault]").innerText();
		check(
			"invalid legacy cargo gets a named refusal and an Export action",
			reason.includes("nonnegative") && reason.includes("Export"),
			reason,
		);
		const download = refused.waitForEvent("download");
		await refused.locator('[data-kind="export-fault"]').click();
		const file = await download;
		const path = await file.path();
		check(
			"the real refusal Export downloads the original record byte-for-byte",
			(await readFile(path, "utf8")) === expectedExport,
		);
	} finally {
		await refusedContext.close();
	}

	const shortageContext = await browser.newContext({
		viewport: { width: 1440, height: 900 },
	});
	try {
		const flight = await shortageContext.newPage();
		t.watchShaders(flight, "shipment shortage");
		flight.on("pageerror", (e) => {
			throw e;
		});
		await installViewPlacement(flight);
		await installViewFraming(flight);
		const url = gameUrl(origin, { seed: 2 });
		await flight.goto(url, { waitUntil: "load" });
		await bootedGame(flight);
		await flight.waitForFunction(() => !window.__seelite.shipmentSelection);
		await flight.waitForFunction(() => window.__seelite.saveStore !== null);
		const refinery = await flight.evaluate(async () => {
			const g = window.__seelite;
			for (let i = 0; i < 10; i++) g.step(1 / 60);
			const row =
				g.commerceWorld.galaxies[g.world.galaxy.index].missingShipments[0];
			if (!row) throw Error("no shipment reserved");
			window.__probeRoster = [...g.trafficActors];
			return row.binding.to;
		});
		await marketInService(flight, refinery);
		await flight.evaluate(async (id) => {
			const g = window.__seelite;
			await window.__parkInBerth(id, g.berthIdsOfStation(id)[0]);
			g.setHeadLook("forward");
			g.updateCockpit();
		}, refinery);
		const binding = await flight.evaluate(async () => {
			const g = window.__seelite;
			const { advanceWorldClock } = await import("/src/sim.ts");
			const W = await import("/src/world-state.ts");
			const C = await import("/src/capability-slots.ts");
			const record = g.world.system.record;
			const inService = (to, atS) => {
				const station = g.world.system.contents.stations.find(
					(s) => s.id === to,
				);
				const key = C.capabilitySlots(record.index, station).find(
					(slot) => slot.service === "market",
				).key;
				return W.capabilityAvailability(
					g.commerceWorld,
					record.galaxy,
					key,
					atS,
				).operational;
			};
			for (let attempt = 0; attempt < 20; attempt++) {
				const now = g.worldAtClock();
				g.adoptWorld(
					W.reserveMissingShipment(
						{
							...now,
							galaxies: now.galaxies.map((env) => ({
								...env,
								missingShipments: [],
								deficits: {},
							})),
						},
						record,
						window.__probeRoster,
					),
				);
				const row = g.commerceWorld.galaxies[record.galaxy].missingShipments[0];
				if (!row) throw Error("no shipment reserved from the berth");
				const { to, lossAtS, arrivalAtS } = row.binding;
				if (
					arrivalAtS - lossAtS > 15 &&
					inService(to, lossAtS) &&
					inService(to, arrivalAtS + 10)
				) {
					advanceWorldClock(g.world, lossAtS + 1 - g.world.gameTime);
					g.adoptWorld(W.advanceTo(g.commerceWorld, g.world.gameTime));
					return row.binding;
				}
				advanceWorldClock(g.world, 300);
			}
			throw Error("no shipment arrives at a working market");
		});
		const readShipment = () =>
			flight.evaluate(async (to) => {
				const g = window.__seelite;
				const { readDeficit } = await import("/src/deficits.ts");
				const env = g.commerceWorld.galaxies[g.world.galaxy.index];
				const good = env.missingShipments[0].binding.good;
				const row = document.querySelector(`[data-live-market-row="${good}"]`);
				const station = g.world.system.contents.stations.find(
					(s) => s.id === to,
				);
				return {
					atS: g.world.gameTime,
					phase: env.missingShipments[0].phase,
					appliedAtS: env.missingShipments[0].marketAppliedAtS ?? null,
					deficit: readDeficit(
						env.deficits,
						g.stationKey(station),
						good,
						g.world.gameTime / 60,
					),
					shelf: Number.parseInt(
						row?.querySelector("[data-live-shelf]")?.textContent ?? "",
						10,
					),
					buy: Number(
						row
							?.querySelector("[data-live-buy]")
							?.firstChild?.textContent?.replace(/[^\d.]/g, "") || Number.NaN,
					),
					text: row?.textContent ?? null,
				};
			}, binding.to);
		await flight.locator('[data-live-station-tab="Market"]').click();
		const toTime = (atS) =>
			flight.evaluate(async (at) => {
				const g = window.__seelite;
				const { advanceWorldClock } = await import("/src/sim.ts");
				if (at < g.world.gameTime) throw Error(`clock is past ${at}`);
				advanceWorldClock(g.world, at - g.world.gameTime);
				g.step(1 / 60);
				g.stationConsoleRevision++;
				g.updateCockpit();
			}, atS);
		await toTime(binding.arrivalAtS - 5);
		const before = await readShipment();
		check(
			"before the due time the lost line's refinery quote is untouched",
			before.phase === "lost" &&
				before.appliedAtS === null &&
				before.deficit === 0 &&
				before.atS < binding.arrivalAtS,
			JSON.stringify(before),
		);
		await toTime(binding.arrivalAtS + 1);
		const after = await readShipment();
		check(
			"at the due time the Market tab shows a thinner, dearer shelf",
			after.appliedAtS === binding.arrivalAtS &&
				after.shelf < before.shelf &&
				after.deficit > 0 &&
				after.deficit <= binding.tonnes &&
				after.buy > before.buy,
			`${before.text} -> ${after.text}`,
		);
		await flight.evaluate(async (good) => {
			const g = window.__seelite;
			const { recoverWreckCargo } = await import("/src/station-commerce.ts");
			const result = recoverWreckCargo(g.commander, good, 1, 0);
			if (!result.accepted) throw Error("could not load one tonne");
			g.commander = result.commander;
			g.stationConsoleRevision++;
			g.updateCockpit();
		}, binding.good);
		await flight
			.locator(
				`[data-live-station-action="sell-commodity"][data-live-station-name="${binding.good}"]`,
			)
			.click();
		const sold = await readShipment();
		check(
			"one sold tonne relieves the shortage by one tonne",
			after.deficit - sold.deficit > 0.9 && after.deficit - sold.deficit < 1.1,
			`${after.deficit} -> ${sold.deficit}`,
		);
		await flight.evaluate(async () => {
			const g = window.__seelite;
			g.saveFlush("quit");
			await g.saveStore.settled();
		});
		await flight.goto(url, { waitUntil: "load" });
		await bootedGame(flight);
		await flight.locator('[data-live-station-tab="Market"]').click();
		const reloaded = await readShipment();
		check(
			"a reload keeps the marker and does not apply the shortage again",
			reloaded.appliedAtS === binding.arrivalAtS &&
				reloaded.deficit > 0 &&
				reloaded.deficit <= sold.deficit,
			`${sold.deficit} -> ${reloaded.deficit}`,
		);
	} finally {
		await shortageContext.close();
	}

	await page.close();
} finally {
	await browser.close();
}
// `check` throws, so reaching here means every check passed; a shader that
// fails to link is a `console.error`, and `watchShaders` is what counts it.
console.log(`\n${passed}/${passed} checks passed`);
if (t.failures) process.exit(1);
