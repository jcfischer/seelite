import { isDeepStrictEqual } from "node:util";
import { bootedGame, installViewPlacement, tally } from "../probe-guard.mjs";
import { gameUrl } from "./game-url.mjs";
import { installViewFraming } from "./view-placement.mjs";

export async function moduleOrderProbe(browser, origin, check) {
	const page = await browser.newPage({
		viewport: { width: 1440, height: 900 },
	});
	const t = tally();
	t.watchShaders(page, "module-order");
	const errors = [];
	page.on("pageerror", (error) => errors.push(String(error)));
	await installViewPlacement(page);
	await installViewFraming(page);
	await page.goto(gameUrl(origin, { seed: 1, system: 2 }));
	await bootedGame(page);
	await page.evaluate(async () => {
		const g = window.__seelite;
		const { carrierKey } = await import("/src/carrier-key.ts");
		const { newCommanderRecord } = await import("/src/save-envelope.ts");
		const { generateContents } = await import("/src/system.ts");
		const { commitFreight, newWorld } = await import("/src/world-state.ts");
		const { QUANTITY_CAP } = await import("/src/market.ts");
		const r = g.world.system.record;
		const refinery = generateContents(r).stations.find(
			(s) => s.type === "refinery",
		);
		const station = carrierKey(r.index, refinery.localCarrierId);
		const commander = {
			...newCommanderRecord("courier", { systemIndex: r.index }),
			dockedAt: station,
		};
		commander.state.credits = 100000;
		const { threshold } = await import("/src/ladder.ts");
		commander.ladders.banked.exploration = threshold("exploration", 1);
		let world = newWorld(g.world.seed);
		for (const good of ["Alloys", "Computers"])
			world = commitFreight(world, 0, undefined, {
				kind: "trade",
				station,
				good,
				units: -QUANTITY_CAP,
			}).world;
		await g.save.backend.writeMany(
			g.save.defaultSlot,
			["live", "lastDocked"],
			g.save.serialize({ world, commander }),
		);
	});
	await page.goto(gameUrl(origin));
	await bootedGame(page);
	const fixture = await page.evaluate(async () => {
		const g = window.__seelite;
		const { outfittingScreen } = await import("/src/outfitting.ts");
		cancelAnimationFrame(g.animationFrame);
		g.clockHeld = true;
		g.setHeadLook("forward");
		g.stationConsoleRevision++;
		g.updateCockpit();
		const i = g.consoleInput(g.dockedStationContext());
		const upgrade = outfittingScreen(i, "u1", "").stock.find(
			(c) => c.id === "stock:docking-computer/1/A",
		);
		return {
			seed: g.world.seed,
			gameTimeMin: i.gameTimeMin,
			services: i.services,
			station: i.stationKey,
			id: upgrade.id,
			module: upgrade.module,
			materials: Object.fromEntries(
				upgrade.manufacture.components.map((c) => [c.good, c.tonnes]),
			),
		};
	});
	console.log("Module order", JSON.stringify(fixture));
	await page.locator('[data-live-station-tab="Equipment"]').click();
	const select = async (slot, id) => {
		await page.locator('[data-outfit-slot="' + slot + '"]').click();
		await page.locator('[data-outfit-candidate="' + id + '"]').click();
	};
	const buy = page.locator('[data-live-station-action="buy-module"]');
	const confirm = async () => {
		check(
			"the quoted fitting can be confirmed",
			(await buy.count()) === 1,
			await page.locator("[data-live-outfit-preview]").innerText(),
		);
		await buy.click();
		await page.waitForFunction(
			() => window.__seelite.stationConsoleMessage === "Fitting installed.",
		);
	};
	const state = () =>
		page.evaluate((station) => {
			const g = window.__seelite;
			return {
				cash: g.commander.credits,
				hold: g.commander.cargo,
				utility: g.commander.loadout.u1,
				starter: g.commander.loadout.i2,
				stock: g.commerceWorld.galaxies[0].freight.stations[station].goods,
			};
		}, fixture.station);
	const before = await state();
	await select("i2", "stock:cargo-scoop/1/E");
	await confirm();
	const starter = await state();
	check(
		"empty shelves still fit an essential starter without replenishing public stock",
		starter.starter?.module === "cargo-scoop" &&
			starter.cash < before.cash &&
			JSON.stringify(starter.stock) === JSON.stringify(before.stock),
	);
	await select("u1", fixture.id);
	const reason = await page.locator("[data-live-outfit-preview]").innerText();
	check(
		"unsupported upgrade shows a shortage and cannot charge the pilot",
		reason.includes("Station short") &&
			(await buy.count()) === 0 &&
			JSON.stringify(await state()) === JSON.stringify(starter),
		reason,
	);
	await page.evaluate(async (cargo) => {
		const g = window.__seelite;
		(await import("/scripts/lib/commander-fixture.ts")).setCommanderFixture(g, {
			cargo,
		});
		g.stationConsoleRevision++;
		g.updateCockpit();
	}, fixture.materials);
	await confirm();
	const fitted = await state();
	check(
		"a personally supplied upgrade installs and spends only the quoted hold inputs",
		fitted.utility?.module === fixture.module.module &&
			fitted.utility.grade === fixture.module.grade &&
			Object.keys(fitted.hold).length === 0 &&
			fitted.cash < starter.cash &&
			JSON.stringify(fitted.stock) === JSON.stringify(before.stock),
		JSON.stringify(fitted),
	);
	await page.reload({ waitUntil: "load" });
	await bootedGame(page);
	check(
		"the installed fitting and payment survive reload",
		isDeepStrictEqual(await state(), fitted),
	);
	check(
		"no module order browser errors",
		errors.length === 0,
		errors.join(", "),
	);
	if (t.failures) throw Error("module order browser diagnostics failed");
	await page.close();
}
