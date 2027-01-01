import { bootedGame } from "../probe-guard.mjs";
import { gameUrl } from "./game-url.mjs";
import { isDeepStrictEqual } from "node:util";

/** One live launch, its scan, and a real en-route IndexedDB reload. */
export async function loadFreightProbe(page, origin, check) {
	await page.goto(gameUrl(origin, { seed: 47 }), {
		waitUntil: "load",
	});
	await bootedGame(page);
	const launched = await page.evaluate(async () => {
		const g = window.__seelite;
		cancelAnimationFrame(g.animationFrame);
		const W = await import("/src/world-state.ts");
		const sim = await import("/src/sim.ts");
		const { migrateEquipment } = await import("/src/loadout.ts");
		const { SCAN_MODULE } = await import("/src/market.ts");
		const defaults = g.industryPolicy;
		const prepare = (policy) => {
			g.world = sim.makeWorldAtSystem(g.world.seed, 2);
			g.commerceWorld = W.newWorld(g.world.seed);
			g.clearTrafficPresentation();
			g.trafficSystemIndex = -1;
			g.industryPolicy = policy;
			g.updateTrafficAuthority();
			for (let i = 0; !g.trafficAuthorityReady() && i < 2000; i++)
				g.updateTrafficAuthority();
			const actor = g.trafficActors.find(
				(a) => a.vocation === "local" && a.hullId === "freighter",
			);
			if (!actor) throw new Error("freight fixture has no local freighter");
			const record = g.world.system.record;
			return { actor, record };
		};
		const { actor, record } = prepare();
		let offBefore;
		let offLaunch;
		for (
			let tick = 1;
			tick < Math.ceil((actor.schedule.departureAtS + 30) * 10);
			tick++
		) {
			g.world.gameTime = tick / 10;
			sim.advanceSystem(g.world.system, g.world.gameTime);
			offBefore = W.freightStockNow(g.worldAtClock(), record);
			g.updateTrafficAuthority();
			const route = g.trafficRouteByKey(actor.key);
			if (route?.phase === "departing") {
				offLaunch = route.departureStartedAtS;
				break;
			}
		}
		const offAfter = W.freightStockNow(g.worldAtClock(), record);
		const noPolicy =
			offLaunch !== undefined &&
			g.commerceWorld.galaxies[record.galaxy].freight === undefined &&
			JSON.stringify(offBefore?.ports) === JSON.stringify(offAfter.ports);
		prepare(defaults);
		g.world.gameTime = Math.max(
			0,
			Math.floor(actor.schedule.departureAtS * 10) / 10 - 0.1,
		);
		sim.advanceSystem(g.world.system, g.world.gameTime);
		g.updateTrafficAuthority();
		let load, before;
		for (
			let tick = Math.floor(g.world.gameTime * 10) + 1;
			tick < Math.ceil((actor.schedule.departureAtS + 30) * 10);
			tick++
		) {
			g.world.gameTime = tick / 10;
			sim.advanceSystem(g.world.system, g.world.gameTime);
			const stock = W.freightStockNow(g.worldAtClock(), record);
			g.updateTrafficAuthority();
			load = g.commerceWorld.galaxies[record.galaxy].freight?.loads.find(
				(l) => l.carrier === actor.key,
			);
			if (load) {
				before = stock;
				break;
			}
		}
		if (!load || !before) throw new Error("real freight launch did not commit");
		const after = W.freightStockNow(g.worldAtClock(), record);
		const balance = load.lines.map((l) => ({
			good: l.good,
			before: before.ports[load.from].goods[l.good].stock,
			after: after.ports[load.from].goods[l.good].stock,
			aboard: l.units,
		}));
		const launchRoute = g.trafficRouteByKey(actor.key);
		g.world.gameTime = launchRoute.laneEndsAtS + 1;
		sim.advanceSystem(g.world.system, g.world.gameTime);
		g.updateTrafficAuthority();
		const route = g.trafficRouteByKey(actor.key);
		Object.assign(g.world.ship.pos, {
			x: route.pos.x,
			y: route.pos.y,
			z: route.pos.z + 100,
		});
		g.setAttitude({ x: 0, y: 0, z: -1 }, g.shipUp());
		g.updateTrafficPresentation(g.world.ship.pos);
		g.targetId = actor.key;
		g.commander.loadout = migrateEquipment(g.commander.hull, [
			SCAN_MODULE,
		]).loadout;
		for (let i = 0; i < g.fireGroups.length; i++) {
			if (g.armedFireGroup.current(g.fireGroups)?.kind === "scanner") break;
			g.cycleFireGroup();
		}
		const stockBeforeScan = JSON.stringify(
			g.commerceWorld.galaxies[record.galaxy].freight,
		);
		g.holdKey(" ");
		for (let i = 0; i < 200; i++) g.stepScan(g.units.MAX_DT);
		g.releaseKey(" ");
		const reading = g.recordedReading(actor);
		const scanned =
			g.commerceWorld.galaxies[record.galaxy].knowledge[actor.key]?.scan;
		const unchangedByScan =
			JSON.stringify(g.commerceWorld.galaxies[record.galaxy].freight) ===
			stockBeforeScan;
		const save = g.saveEnvelope();
		await g.save.backend.write(
			g.save.defaultSlot,
			"live",
			g.save.serialize(save),
		);
		return {
			fixture: {
				seed: g.world.seed,
				system: record.index,
				carrier: actor.key,
				voyage: load.voyage,
				from: load.from,
				departedAtS: load.departedAtS,
			},
			noPolicy,
			offLaunch,
			balance,
			phase: route.phase,
			manifest: load.manifest,
			scan: reading?.manifest,
			scanned: !!scanned,
			unchangedByScan,
			freight: save.world.galaxies[record.galaxy].freight,
		};
	});
	check(
		"a real industry-off launch leaves stock unchanged and freight absent",
		launched.noPolicy,
		JSON.stringify({ departedAtS: launched.offLaunch }),
	);
	check(
		"one real launch conserves origin plus carrier mass",
		launched.balance.length > 0 &&
			launched.balance.every((l) => l.before === l.after + l.aboard),
		JSON.stringify(launched.fixture) + " " + JSON.stringify(launched.balance),
	);
	check(
		"the live scanner reads that committed hold without moving stock",
		launched.scanned &&
			launched.unchangedByScan &&
			JSON.stringify(launched.scan) === JSON.stringify(launched.manifest),
		JSON.stringify({ manifest: launched.manifest, scan: launched.scan }),
	);
	await page.reload({ waitUntil: "load" });
	await bootedGame(page);
	const restored = await page.evaluate((key) => {
		const g = window.__seelite;
		cancelAnimationFrame(g.animationFrame);
		g.updateTrafficAuthority();
		for (let i = 0; !g.trafficAuthorityReady() && i < 2000; i++)
			g.updateTrafficAuthority();
		const actor = g.trafficActorByKey(key);
		return {
			freight: g.commerceWorld.galaxies[g.world.system.record.galaxy].freight,
			system: g.world.system.record.index,
			reading: actor && g.recordedReading(actor)?.manifest,
			fault: g.saveFault,
			policy: g.industryPolicy,
		};
	}, launched.fixture.carrier);
	check(
		"an en-route reload retains the load and dated scan with freight active",
		restored.fault === null &&
			restored.system === launched.fixture.system &&
			restored.policy?.freight &&
			restored.policy.manufacture &&
			restored.policy.recovery &&
			JSON.stringify(restored.freight) === JSON.stringify(launched.freight) &&
			JSON.stringify(restored.reading) === JSON.stringify(launched.manifest),
		JSON.stringify({
			fixture: launched.fixture,
			phase: launched.phase,
			fault: restored.fault,
		}),
	);
	const unloaded = await page.evaluate(async (key) => {
		const g = window.__seelite;
		const W = await import("/src/world-state.ts");
		const sim = await import("/src/sim.ts");
		const record = g.world.system.record;
		g.industryPolicy = undefined;
		const actor = g.trafficActorByKey(key);
		const load = g.commerceWorld.galaxies[record.galaxy].freight.loads.find(
			(l) => l.carrier === key,
		);
		const end = g.world.gameTime + actor.schedule.cycleS * 2;
		let balance;
		for (
			let tick = Math.floor(g.world.gameTime * 10) + 1;
			tick <= Math.ceil(end * 10);
			tick++
		) {
			g.world.gameTime = tick / 10;
			sim.advanceSystem(g.world.system, g.world.gameTime);
			const before = W.freightStockNow(g.worldAtClock(), record);
			g.updateTrafficAuthority();
			const state = g.commerceWorld.galaxies[record.galaxy].freight;
			if (state.cursors[key]?.outcome !== "delivered") continue;
			const after = W.freightStockNow(g.worldAtClock(), record);
			balance = load.lines.map((line) => ({
				good: line.good,
				units: line.units,
				before: before.ports[load.to].goods[line.good].stock,
				after: after.ports[load.to].goods[line.good].stock,
			}));
			break;
		}
		const freight = g.commerceWorld.galaxies[record.galaxy].freight;
		const save = g.saveEnvelope();
		await g.save.backend.write(
			g.save.defaultSlot,
			"live",
			g.save.serialize(save),
		);
		return { balance, freight, checkpoint: save.world };
	}, launched.fixture.carrier);
	check(
		"the real docking callback unloads the saved hold with the policy off",
		unloaded.balance?.length > 0 &&
			unloaded.balance.every((l) => l.after === l.before + l.units),
		JSON.stringify(unloaded.balance),
	);
	await page.reload({ waitUntil: "load" });
	await bootedGame(page);
	const replayed = await page.evaluate(async (checkpoint) => {
		const g = window.__seelite;
		const W = await import("/src/world-state.ts");
		cancelAnimationFrame(g.animationFrame);
		g.updateTrafficAuthority();
		for (let i = 0; !g.trafficAuthorityReady() && i < 2000; i++)
			g.updateTrafficAuthority();
		const galaxy = g.world.system.record.galaxy;
		return {
			beforeAtS: checkpoint.gameTime,
			afterAtS: g.world.gameTime,
			actual: g.commerceWorld.galaxies[galaxy].freight,
			expected: W.advanceTo(checkpoint, g.world.gameTime).galaxies[galaxy]
				.freight,
		};
	}, unloaded.checkpoint);
	check(
		"a docking checkpoint replay does not credit freight again",
		isDeepStrictEqual(replayed.actual, replayed.expected),
		JSON.stringify(replayed),
	);
	await page.close();
}
