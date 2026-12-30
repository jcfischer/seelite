import { readFileSync } from "node:fs";
import { gameUrl } from "./game-url.mjs";
import { installViewFraming } from "./view-placement.mjs";
import { bootedGame, installViewPlacement } from "../probe-guard.mjs";

export async function yardSaveProbe(page, origin, check) {
	const started = Date.now();
	const phase = (name) =>
		console.log(`  yard save: ${name} (${Date.now() - started} ms)`);
	phase("load legacy fixture");
	const legacy = JSON.parse(
		readFileSync(
			new URL(
				"../../tests/fixtures/save-generator-v7-relocated-shipyard.json",
				import.meta.url,
			),
			"utf8",
		),
	);
	await installViewPlacement(page);
	await installViewFraming(page);
	await page.goto(gameUrl(origin, { seed: legacy.world.seed }), {
		waitUntil: "load",
	});
	await bootedGame(page);
	await page.evaluate(async (raw) => {
		const g = window.__seelite;
		await g.save.backend.write(g.save.defaultSlot, "live", raw);
	}, legacy);
	await page.reload({ waitUntil: "load" });
	await bootedGame(page);
	const old = await page.evaluate(() => ({
		fault: window.__seelite.saveFault,
		hull: window.__seelite.commander.hull,
		projects: window.__seelite.commander.yardProjects ?? null,
	}));
	check(
		"pre-feature v7 commander boots without yard conversion",
		old.fault === null &&
			old.hull === legacy.commander.state.hull &&
			old.projects === null,
		JSON.stringify(old),
	);
	phase("prepare funded yard commander");
	const fixture = await page.evaluate(async () => {
		const g = window.__seelite;
		const { generateGalaxy } = await import("/src/galaxy.ts");
		const { generateContents } = await import("/src/system.ts");
		const { carrierKey } = await import("/src/carrier-key.ts");
		const { accountOf, acquire, withAccount } = await import(
			"/src/commodity-pools.ts"
		);
		const { money, signedMoney } = await import("/src/exact-amount.ts");
		const save = g.saveEnvelope();
		const records = generateGalaxy(save.world.seed, 0).systems;
		const home = records.find(
			(r) =>
				generateContents(r).stations.some((s) => s.type === "shipyard") &&
				records.some(
					(to) =>
						to.index !== r.index &&
						Math.hypot(
							to.pos.x - r.pos.x,
							to.pos.y - r.pos.y,
							to.pos.z - r.pos.z,
						) < 3,
				),
		);
		if (!home) throw Error("no yard voyage fixture");
		const station = generateContents(home).stations.find(
			(s) => s.type === "shipyard",
		);
		let account = {
			...accountOf(save.commander.state),
			cash: signedMoney.fromNumber(200000),
		};
		account = acquire(account, "Alloys", 1.5, money.fromNumber(17.3));
		const state = withAccount(save.commander.state, account);
		const commander = {
			...save.commander,
			state,
			galaxyIndex: 0,
			systemIndex: home.index,
			dockedAt: carrierKey(home.index, station.localCarrierId),
		};
		await g.save.backend.writeMany(
			g.save.defaultSlot,
			["live", "lastDocked"],
			g.save.serialize({ ...save, commander }),
		);
		return { home: home.index, station: commander.dockedAt };
	});
	phase(`reload yard ${fixture.station}`);
	await page.reload({ waitUntil: "load" });
	await bootedGame(page);
	phase("open shipyard controls");
	await page.evaluate(async ({ station }) => {
		const g = window.__seelite;
		const { TOP_RUNGS } = await import("/src/ladder.ts");
		g.yardManufacture = true;
		g.rungs = () => TOP_RUNGS;
		if (
			g.dockPhase !== "docked" ||
			g.dockedStationContext()?.stationKey !== station
		)
			throw Error(`yard fixture did not restore docked at ${station}`);
		g.stationConsoleTab = "Shipyard";
		g.stationConsoleRevision++;
		g.updateCockpit();
	}, fixture);
	for (const quantity of [1, 0.5]) {
		phase(`deposit ${quantity} t`);
		const button = page
			.locator('[data-live-station-action="yard-deposit"]')
			.filter({ hasText: `DEPOSIT ${quantity} t Alloys · FREIGHTER` });
		await button.click({ timeout: 30000 });
		await page.waitForFunction(
			() => window.__seelite.stationConsoleMessage === "Yard materials saved.",
		);
	}
	const partial = await page.evaluate(async () => {
		const g = window.__seelite;
		const { encodeYardProjects } = await import("/src/yard-custody.ts");
		const { encodeAccount, accountOf } = await import(
			"/src/commodity-pools.ts"
		);
		await g.saveStore.flush("quit");
		return {
			projects: encodeYardProjects(g.commander.yardProjects),
			account: encodeAccount(accountOf(g.commander)),
			text: document.querySelector("[data-live-yard-project]").textContent,
		};
	});
	check(
		"cockpit deposits a partial 1.5 t project with a visible saved balance",
		partial.text.includes("Alloys: 1.5 t deposited") &&
			partial.projects.length === 1,
		partial.text,
	);
	phase("reload partial project");
	await page.reload({ waitUntil: "load" });
	await bootedGame(page);
	phase("fly return voyage");
	const voyage = await page.evaluate(async ({ home }) => {
		const g = window.__seelite;
		const { encodeYardProjects } = await import("/src/yard-custody.ts");
		const { encodeAccount, accountOf } = await import(
			"/src/commodity-pools.ts"
		);
		const { commodity } = await import("/src/market.ts");
		if (g.dockPhase !== "docked")
			throw Error("partial project did not restore docked");
		g.launch();
		for (let n = 0; n < 3600 && g.dockPhase !== "flying"; n++) {
			g.skipDockTraversal();
			g.step(1 / 60);
		}
		if (g.dockPhase !== "flying") throw Error("yard voyage could not launch");
		const target = g.world.galaxy.systems.find(
			(r) =>
				r.index !== home &&
				g.jumpDecision(r).ok &&
				g.jumpDecision(r).plan.fuelLeftLy >= g.jumpDecision(r).plan.distanceLy,
		);
		if (!target) throw Error("no round-trip jump from fixture yard");
		g.performJump(target);
		const away = g.world.system.record.index;
		g.performJump(g.world.galaxy.systems[home]);
		const returned = g.world.system.record.index;
		const yardId = g.world.system.bodies.find(
			(b) => b.kind === "station" && b.stationType === "shipyard",
		).id;
		await window.__parkInBerth(yardId, g.berthIdsOfStation(yardId)[0]);
		const account = encodeAccount(accountOf(g.commander));
		return {
			away,
			returned,
			projects: encodeYardProjects(g.commander.yardProjects),
			cash: account.cash,
			basis: account.basis,
			pools: account.pools,
			bankedTrade: account.bankedTrade,
			unit: commodity("Alloys").unit,
		};
	}, fixture);
	phase("returned to yard");
	check(
		"reloaded yard shares and exact acquisition basis survive a system voyage and return",
		voyage.away !== fixture.home &&
			voyage.returned === fixture.home &&
			JSON.stringify(voyage.projects) === JSON.stringify(partial.projects) &&
			JSON.stringify(voyage.basis) === JSON.stringify(partial.account.basis) &&
			JSON.stringify(voyage.pools) === JSON.stringify(partial.account.pools) &&
			voyage.bankedTrade === partial.account.bankedTrade &&
			voyage.cash === partial.account.cash &&
			voyage.unit === "t",
		JSON.stringify({
			home: fixture.home,
			away: voyage.away,
			returned: voyage.returned,
			projects: voyage.projects,
		}),
	);
}
