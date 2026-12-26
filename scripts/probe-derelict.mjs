/** Node #732: fly the existing scoop gate and read the persisted wreck row. */
import { mkdirSync } from "node:fs";
import {
	bootedGame,
	guardedOrigin,
	launchChromium,
	installViewPlacement,
	tally,
} from "./probe-guard.mjs";
import { gameUrl } from "./lib/game-url.mjs";
import { installViewFraming } from "./lib/view-placement.mjs";
import { placeDerelict } from "./lib/derelict-state.mjs";
import { marketInService } from "./lib/market-in-service.mjs";
// Controlled range placements exercise the live step; they do not fly an approach.
async function placeNear(
	page,
	fixture,
	dx,
	{ step = false, look = null } = {},
) {
	return page.evaluate(
		({ fixture: f, dx, step, look }) => {
			const g = window.__seelite;
			const w = g.derelictsAt().find((w) => w.key === f.key);
			g.world.ship.pos = { ...w.pose.pos, x: w.pose.pos.x + dx };
			g.world.ship.vel = { ...w.pose.vel };
			if (step) g.step(1 / 60);
			g.render(0);
			if (look) g.setHeadLook(look);
			return {
				row: g.commerceWorld.galaxies[g.world.galaxy.index].knowledge[f.key],
				contact: g.contacts.some((c) => c.id === f.key),
			};
		},
		{ fixture, dx, step, look },
	);
}

const origin = await guardedOrigin(
	process.env.PROBE_ORIGIN ?? process.argv[2] ?? "http://localhost:5173",
);
const browser = await launchChromium();
const { check, watch, exit } = tally();
async function lostFreighter() {
	const context = await browser.newContext({
		viewport: { width: 1440, height: 900 },
	});
	const page = await context.newPage();
	watch(page);
	await page.goto(gameUrl(origin, { seed: 2 }));
	await bootedGame(page);
	await page.waitForFunction(() => !window.__seelite.shipmentSelection);
	const far = await page.evaluate(async () => {
		const g = window.__seelite;
		const { advanceSystem } = await import("/src/sim.ts");
		for (let i = 0; i < 10; i++) g.step(1 / 60);
		const row =
			g.commerceWorld.galaxies[g.world.galaxy.index].missingShipments[0];
		if (!row)
			throw Error("no shipment reserved in " + g.world.system.record.index);
		g.world.gameTime = row.binding.lossAtS - 0.5;
		advanceSystem(g.world.system, g.world.gameTime);
		const station = g.world.system.bodies.find((b) => b.id === row.binding.to);
		g.world.ship.pos = { ...station.pos, x: station.pos.x + 1e6 };
		g.world.ship.vel = g.stationVelocity(station.id);
		g.regime = "normal";
		g.throttle = 0;
		for (let i = 0; i < 90; i++) g.step(1 / 60);
		const lost = g.lostWreck().pose;
		g.world.ship.pos = { ...lost.pos, x: lost.pos.x + 3000 };
		g.world.ship.vel = { ...lost.vel };
		g.step(1 / 60);
		g.render(0);
		g.setHeadLook("left");
		const wreck = g.lostWreck();
		return {
			key: wreck?.key,
			contact: g.contacts.some((c) => c.id === wreck?.key),
			selectable: g.selectableIds().includes(wreck?.key),
		};
	});
	await page.locator('[data-live-left-tab="Navigation"]').click();
	const row = '[data-live-nav-target="' + far.key + '"]';
	check(
		"the lost freighter is in the world with no contact or Navigation row before a flown identification",
		!!far.key &&
			!far.contact &&
			!far.selectable &&
			(await page.locator(row).count()) === 0,
		JSON.stringify(far),
	);
	const flown = await page.evaluate(() => {
		const g = window.__seelite;
		const start = g.lostWreck().pose;
		g.world.ship.pos = { ...start.pos, x: start.pos.x + 11 };
		g.world.ship.vel = { ...start.vel, x: start.vel.x - 0.2 };
		g.proximityFrameBodyId = start.bodyId;
		g.assist = false;
		g.throttle = 0;
		const km = () => {
			const p = g.lostWreck().pose.pos;
			const s = g.world.ship.pos;
			return Math.hypot(p.x - s.x, p.y - s.y, p.z - s.z);
		};
		const from = km();
		for (let i = 0; i < 1200 && !g.lostWreck().identified; i++) g.step(1 / 60);
		g.render(0);
		const wreck = g.lostWreck();
		const drawn = g.derelictMeshes.get(
			wreck.key + ":" + wreck.row.instanceOrdinal,
		);
		return {
			from,
			to: km(),
			selectable: g.selectableIds().includes(wreck.key),
			hull: drawn?.root.userData.hullId,
			tethers: drawn?.containers.size,
		};
	});
	const nav = page.locator(row);
	await nav.waitFor({ timeout: 5_000 }).catch(() => {});
	check(
		"flying inside the visual floor makes it a selectable contact",
		flown.from > 10 &&
			flown.to <= 10 &&
			flown.selectable &&
			(await nav.count()) === 1,
		JSON.stringify(flown),
	);
	check(
		"the drawn freighter wreck carries three tethers",
		flown.hull === "freighter" && flown.tethers === 3,
		JSON.stringify(flown),
	);
	await nav.click();
	const read = await page.evaluate(() => {
		const g = window.__seelite;
		g.setHeadLook("forward");
		g.updateCockpit();
		g.render(0);
		return {
			target: g.targetBody()?.id,
			cue: document.querySelector("[data-live-wreck-cue]").innerText,
		};
	});
	check(
		"the targeted wreck reads its three tethered items in range",
		read.target === far.key &&
			["Sealed survivor pod", "t claimed", "Flight recorder"].every((s) =>
				read.cue.includes(s),
			),
		JSON.stringify(read),
	);
	const frameOf = () =>
		page.evaluate(() => {
			const g = window.__seelite;
			const { pose } = g.lostWreck();
			const body = g.world.system.byId.get(pose.bodyId);
			return {
				bodyId: pose.bodyId,
				offset: ["x", "y", "z"].map((a) => pose.pos[a] - body.pos[a]),
				identifiedAtS:
					g.commerceWorld.galaxies[g.world.galaxy.index].missingShipments[0]
						.identifiedAtS,
			};
		});
	const before = await frameOf();
	await page.evaluate(async () => {
		const g = window.__seelite;
		g.saveFlush("quit");
		await g.saveStore.settled();
	});
	await page.goto(gameUrl(origin));
	await bootedGame(page);
	const after = await frameOf();
	const reloaded = await page.evaluate(() => {
		const g = window.__seelite;
		g.render(0);
		const wreck = g.lostWreck();
		return {
			selectable: g.selectableIds().includes(wreck.key),
			tethers: g.derelictMeshes.get(wreck.key + ":" + wreck.row.instanceOrdinal)
				?.containers.size,
		};
	});
	check(
		"a reload keeps the identification, the frame and the tethers",
		after.identifiedAtS === before.identifiedAtS &&
			after.bodyId === before.bodyId &&
			after.offset.every((v, i) => Math.abs(v - before.offset[i]) < 1e-3) &&
			reloaded.selectable &&
			reloaded.tethers === 3,
		JSON.stringify({ before, after, reloaded }),
	);
	await context.close();
}

async function recoverClaimedTonne(page, late) {
	return page.evaluate(async (late) => {
		const g = window.__seelite;
		const { advanceTo, identifyMissingShipment } = await import(
			"/src/world-state.ts"
		);
		const { memoryIncidentId } = await import("/src/missing-shipment-rows.ts");
		const { claimExpiresAtS } = await import("/src/shipment-claim.ts");
		const { advanceSystem } = await import("/src/sim.ts");
		const { tetherPose } = await import("/src/derelict.ts");
		const { newCommander } = await import("/src/station-commerce.ts");
		g.clockHeld = true;
		g.assist = false;
		g.throttle = 0;
		const index = g.world.galaxy.index;
		const rowOf = (world) => world.galaxies[index].missingShipments[0];
		for (let i = 0; i < 10; i++) g.step(1 / 60);
		let world = g.commerceWorld;
		if (!rowOf(world)) throw Error("no shipment reserved");
		const row = rowOf(world);
		const at = late ? claimExpiresAtS(row) + 1 : row.binding.lossAtS + 60;
		world = advanceTo(world, at);
		world = identifyMissingShipment(
			world,
			index,
			memoryIncidentId(rowOf(world)),
			at,
			"visual identification",
		);
		g.world.gameTime = at;
		advanceSystem(g.world.system, at);
		g.adoptWorld(world);
		g.commander = newCommander("courier");
		const start = g.lostWreck().pose;
		g.world.ship.pos = { ...start.pos, x: start.pos.x + 1 };
		g.world.ship.vel = { ...start.vel };
		const seen = g.wreckReadings().find((w) => w.key === g.lostWreck().key);
		for (const i of [0, 1]) {
			const c = tetherPose(g.lostWreck().pose, i);
			const gear = g.flownCapacity();
			g.world.ship.pos = { ...c.pos, x: c.pos.x + gear.scoopRadiusKm * 1.2 };
			g.world.ship.vel = { ...c.vel, x: c.vel.x - gear.scoopSpeedKms / 2 };
			for (let n = 0; n < 180; n++) g.step(1 / 60);
		}
		const { to, good } = row.binding;
		return {
			inspected: seen.observed ?? [],
			good,
			to,
			elsewhere: g.world.system.contents.stations.find(
				(s) => s.type === "trade" && s.id !== to,
			).id,
			cargo: rowOf(g.commerceWorld).items.cargo,
		};
	}, late);
}

async function claimedTonne(late) {
	const context = await browser.newContext({
		viewport: { width: 1440, height: 900 },
	});
	const page = await context.newPage();
	watch(page);
	await installViewPlacement(page);
	await installViewFraming(page);
	await page.goto(gameUrl(origin, { seed: 2 }));
	await bootedGame(page);
	await page.waitForFunction(() => !window.__seelite.shipmentSelection);
	await marketInService(page);
	const taken = await recoverClaimedTonne(page, late);
	const tonne = () =>
		page.evaluate(() => {
			const g = window.__seelite;
			const env = g.commerceWorld.galaxies[g.world.galaxy.index];
			return {
				cargo: env.missingShipments[0].items.cargo,
				own: g.commander.cargo,
				credits: g.commander.credits,
			};
		});
	const settle = async () => {
		await page.evaluate(async () => {
			const g = window.__seelite;
			g.step(g.units.MAX_DT);
			await g.saveStore.settled();
			await new Promise((resolve) => setTimeout(resolve, 0));
			g.step(g.units.MAX_DT);
			g.updateCockpit();
		});
		await page.waitForFunction(
			() => !window.__seelite.freighterIncident.saving,
		);
	};
	const look = (where) =>
		page.evaluate((w) => {
			window.__seelite.setHeadLook(w);
			window.__seelite.updateCockpit();
		}, where);
	const dockAt = async (id) => {
		await marketInService(page, id);
		await page.evaluate(async (id) => {
			const g = window.__seelite;
			cancelAnimationFrame(g.animationFrame);
			g.clockHeld = false;
			g.assist = true;
			await window.__parkInBerth(id, g.berthIdsOfStation(id)[0]);
		}, id);
		await look("forward");
		await settle();
	};
	const left = '[data-live-panel="left"]';
	const journal = async () => {
		await look("left");
		await page.locator('[data-live-left-tab="Journal"]').click();
		const actions = await page
			.locator(`${left} [data-live-request-action^="handoff-"]`)
			.evaluateAll((all) =>
				all.map((b) => b.dataset.liveRequestAction.slice("handoff-".length)),
			);
		const lines = await page
			.locator(`${left} [data-live-shipment-outcome]`)
			.allInnerTexts();
		return { actions, lines: lines.join("\n") };
	};
	const press = async (step) => {
		await page
			.locator(`${left} [data-live-request-action="handoff-${step}"]`)
			.click();
		await settle();
	};
	const sell = async () => {
		await look("forward");
		await page.locator('[data-live-station-tab="Market"]').click();
		const button = page.locator(
			`[data-live-market-row="${taken.good}"] [data-live-station-action="sell-commodity"]`,
		);
		const offered = (await button.count()) > 0 && (await button.isEnabled());
		if (offered) await button.click();
		await settle();
		return { ...(await tonne()), offered };
	};
	return { context, taken, tonne, dockAt, journal, press, sell };
}

async function claimLifetime() {
	const live = await claimedTonne(false);
	check(
		"inspection during the claim names the surviving captain and the claimant",
		live.taken.inspected.some((l) => l.includes("surviving captain")) &&
			live.taken.inspected.some((l) => l.includes("claimant")) &&
			live.taken.cargo.state === "held" &&
			!live.taken.cargo.title,
		JSON.stringify(live.taken),
	);
	await live.dockAt(live.taken.elsewhere);
	const before = await live.tonne();
	const rejected = await live.sell();
	check(
		"a lawful market sale of the claimed tonne is rejected",
		rejected.credits === before.credits && rejected.cargo.state === "held",
		JSON.stringify({ before, rejected }),
	);
	const rescued = await live.journal();
	await live.press("cargo-release");
	const released = await live.tonne();
	const sold = await live.sell();
	const after = await live.journal();
	check(
		"the rescued captain's explicit release makes the same tonne sellable once",
		rescued.actions.includes("cargo-release") &&
			released.cargo.title === "released" &&
			released.own[live.taken.good] === 1 &&
			released.credits === before.credits &&
			sold.credits > released.credits &&
			!sold.own[live.taken.good] &&
			!after.actions.some((a) => a.startsWith("cargo")),
		JSON.stringify({ rescued, released, sold, after }),
	);
	await live.context.close();

	const expired = await claimedTonne(true);
	check(
		"after expiry the same tonne is held for the captain, not the claimant",
		expired.taken.good === live.taken.good &&
			expired.taken.cargo.title === "lapsed" &&
			expired.taken.inspected.some((l) => l.includes("until safe transfer")),
		JSON.stringify(expired.taken),
	);
	await expired.dockAt(expired.taken.to);
	const held = await expired.tonne();
	const refused = await expired.sell();
	const abandoned = await expired.journal();
	check(
		"the lapsed claim refuses the return and the market sale",
		refused.credits === held.credits &&
			refused.cargo.state === "held" &&
			!abandoned.actions.includes("cargo") &&
			abandoned.actions.includes("cargo-salvage") &&
			abandoned.lines.includes("has expired"),
		JSON.stringify({ held, refused, abandoned }),
	);
	await expired.press("cargo-salvage");
	const kept = await expired.tonne();
	check(
		"keeping the abandoned tonne makes it the pilot's cargo",
		kept.cargo.title === "salvage" && kept.own[expired.taken.good] === 1,
		JSON.stringify(kept),
	);
	await expired.context.close();
}

try {
	await lostFreighter();
	await claimLifetime();
	const page = await browser.newPage({
		viewport: { width: 1440, height: 900 },
	});
	watch(page);
	await installViewPlacement(page);
	await installViewFraming(page);
	await page.goto(gameUrl(origin, { seed: 47 }));
	await bootedGame(page);
	const fixture = await placeDerelict(page);

	// Node #733: the fixture has no identification. Opening consoles reads no
	// objective position; a sweep is a deliberate press and carries only regions.
	await page.evaluate(async () => {
		const { migrateEquipment, equipmentNames, makeModule } = await import(
			"/src/loadout.ts"
		);

		const g = window.__seelite;
		g.commander = {
			...g.commander,
			loadout: {
				...migrateEquipment(g.commander.hull, []).loadout,
				i1: makeModule("cargo-scoop", 1),
			},
		};
	});
	await placeNear(page, fixture, 3000, { look: "left" });
	check(
		"unfitted console has no Sweep tab",
		(await page.locator('[data-live-left-tab="Sweep"]').count()) === 0,
	);
	await page.locator('[data-live-left-tab="Navigation"]').click();
	const hidden = await page.evaluate(
		(f) => ({
			known:
				window.__seelite.commerceWorld.galaxies[0].knowledge[f.key] !==
				undefined,
			contact: window.__seelite.contacts.some((c) => c.id === f.key),
			cue: !document.querySelector("[data-live-wreck-cue]").hidden,
		}),
		fixture,
	);
	check(
		"unfitted outside visual floor has no knowledge, cue or Navigation row",
		!hidden.known &&
			!hidden.contact &&
			!hidden.cue &&
			(await page
				.locator('[data-live-nav-target="' + fixture.key + '"]')
				.count()) === 0,
	);
	await page.evaluate(async () => {
		const { migrateEquipment, equipmentNames, makeModule } = await import(
			"/src/loadout.ts"
		);

		const g = window.__seelite;
		const { LONG_RANGE_SCANNER } = await import("/src/market.ts");
		g.commander = {
			...g.commander,
			loadout: {
				...migrateEquipment(g.commander.hull, [LONG_RANGE_SCANNER]).loadout,
				i1: makeModule("cargo-scoop", 1),
			},
		};
		g.updateCockpit();
	});
	await page.locator('[data-live-left-tab="Sweep"]').click();
	await page.locator("[data-live-sweep-action]").click();
	const partial = await page.evaluate(() => {
		const g = window.__seelite;
		for (let i = 0; i < 300; i++) g.step(1 / 60);
		g.render(0);
		return {
			elapsed: g.world.gameTime - g.sweepCharge.startedAt,
			sweepReadings: g.sweepReadings.length,
		};
	});
	check(
		"five seconds paints sweep progress without writing leads",
		partial.elapsed > 4.9 &&
			partial.sweepReadings === 0 &&
			(await page.locator("[data-live-sweep-status]").innerText()).includes(
				"CHARGING",
			),
	);
	await page.evaluate(() => {
		const g = window.__seelite;
		for (let i = 0; i < 310; i++) g.step(1 / 60);
		g.render(0);
	});
	const leadText = await page.locator("[data-live-sweep]").innerText();
	const swept = await page.evaluate(
		(f) => ({
			lead: window.__seelite.sweepReadings.find(
				(r) =>
					r.kind === "wreck" &&
					r.systemIndex === window.__seelite.world.system.record.index &&
					r.id.endsWith(":" + f.key.split(":")[1]),
			),
			known: window.__seelite.commerceWorld.galaxies[0].knowledge[f.key],
		}),
		fixture,
	);
	check(
		"completed sweep paints a region with source and age, never discovery",
		leadText.includes("Salvage wreck signal") &&
			leadText.includes("OWN SENSORS") &&
			leadText.includes("ago") &&
			!!swept.lead &&
			!swept.known &&
			!("pos" in swept.lead),
	);
	mkdirSync("view-set/node-733", { recursive: true });
	await page.screenshot({ path: "view-set/node-733/scanner-tab.png" });
	await placeNear(page, fixture, 500, { look: "forward" });
	const signal = page.locator("[data-live-wreck-cue]");
	check(
		"passive cue paints strength and bearing without an exact range",
		(await signal.isVisible()) &&
			(await signal.innerText()).includes("SCANNER RETURN") &&
			(await signal.innerText()).includes("off nose") &&
			!(await signal.innerText()).includes(" km"),
	);
	await page.screenshot({ path: "view-set/node-733/scanner-cue.png" });
	const scannerFound = await placeNear(page, fixture, 100, { step: true });
	check(
		"fitted placement inside identification range makes a selectable wreck through the live step",
		scannerFound.row?.source === "scanner identification" &&
			scannerFound.contact,
	);
	// Clear this observation only to exercise the independent visual channel
	// in the same naturally seeded fixture. Production never deletes knowledge.
	await page.evaluate(async (f) => {
		const g = window.__seelite;
		const { emptyPending } = await import("/src/ladder.ts");
		const galaxies = [...g.commerceWorld.galaxies];
		const knowledge = { ...galaxies[0].knowledge };
		delete knowledge[f.key];
		galaxies[0] = { ...galaxies[0], knowledge };
		g.commerceWorld = { ...g.commerceWorld, galaxies };
		g.ladderPending = emptyPending();
	}, fixture);

	await page.evaluate(async () => {
		const { migrateEquipment, equipmentNames, makeModule } = await import(
			"/src/loadout.ts"
		);

		const g = window.__seelite;
		g.commander = {
			...g.commander,
			loadout: {
				...migrateEquipment(g.commander.hull, []).loadout,
				i1: makeModule("cargo-scoop", 1),
			},
		};
	});
	await placeNear(page, fixture, 9.9, { step: true, look: "left" });
	await page.locator('[data-live-left-tab="Navigation"]').click();
	const navSelector = '[data-live-nav-target="' + fixture.key + '"]';
	const nav = page.locator(navSelector);
	const paintedRowText = (selector) =>
		page.evaluate(async (s) => {
			for (let frame = 0; frame < 10; frame++) {
				const painted = document.querySelector(s)?.innerText;
				if (painted) return painted;
				await new Promise((done) => requestAnimationFrame(done));
			}
			return "";
		}, selector);
	const navText = await paintedRowText(navSelector);
	check(
		"visual floor writes knowledge and paints selectable Navigation wreck",
		(await nav.count()) === 1 && navText.includes("Derelict"),
	);
	await nav.click();
	const found = await page.evaluate((f) => {
		const g = window.__seelite;
		return {
			row: g.commerceWorld.galaxies[0].knowledge[f.key],
			target: g.targetBody()?.id,
			kinds: g.ladderPending.kinds,
			cue: !document.querySelector("[data-live-wreck-cue]").hidden,
		};
	}, fixture);
	check(
		"identified wreck is the target and earns the single pending kind without a scanner cue",
		found.row.source === "visual identification" &&
			found.target === fixture.key &&
			found.kinds?.join() === "wreck" &&
			!found.cue,
	);
	await page.screenshot({ path: "view-set/node-733/navigation.png" });
	// Restore the close framing for node #732's hull and scoop rows.
	await page.evaluate((f) => {
		const g = window.__seelite;
		const w = g.derelictsAt().find((w) => w.key === f.key);
		g.world.ship.pos = {
			x: w.pose.pos.x + 0.5,
			y: w.pose.pos.y + 0.15,
			z: w.pose.pos.z + 0.7,
		};
		g.world.ship.vel = { ...w.pose.vel };
		const forward = { x: -0.5, y: -0.15, z: -0.7 };
		g.orientation.copy(g.shotRotation({ forward, up: { x: 0, y: 1, z: 0 } }));
		g.setHeadLook("forward");
		g.render(0);
	}, fixture);
	const draw = await page.evaluate(async () => {
		const g = window.__seelite;
		const wreck = g.derelictsAt()[0];
		const drawn = [...g.derelictMeshes.values()][0];
		let lamps = 0,
			emissive = 0,
			frame = 0,
			liners = 0;
		drawn.root.traverse((o) => {
			if (o.name === "nav-lights" && o.visible) lamps++;
			if (o.material?.emissiveIntensity > 0) emissive++;
			if (o.userData.derelictFrame && o.visible) frame++;
			if (o.name.endsWith("-liner") && o.visible) liners++;
		});
		// Node #735: the wreck in the scene is the torn one, and what it draws
		// fills the box the intact hull of its kind draws.
		const { drawnHullBox } = await import("/src/derelict-tear.ts");
		const { buildShipMesh, isAuthoredHull } = await import("/src/ship-mesh.ts");
		const { HULL_SPECS } = await import("/src/hull.ts");
		const hull = wreck.pose.hull;
		const intact = drawnHullBox(
			buildShipMesh(hull, HULL_SPECS[hull].variant).root,
		);
		const torn = drawnHullBox(drawn.root);
		const envelopeError = Math.max(
			...["x", "y", "z"].flatMap((a) => [
				Math.abs(torn.min[a] - intact.min[a]),
				Math.abs(torn.max[a] - intact.max[a]),
			]),
		);
		return {
			lamps,
			emissive,
			frame,
			liners,
			sites: drawn.root.userData.torn?.sites.length ?? 0,
			torn: drawn.root.userData.torn ?? null,
			hull,
			authored: isAuthoredHull(hull, HULL_SPECS[hull].variant),
			envelopeError,
			finish: drawn.root.userData.finish,
			containers: drawn.containers.size,
			rowStored: wreck.row.stored,
			clock: g.world.gameTime,
		};
	});
	check(
		"dark worn roster hull has lamps off",
		draw.lamps === 0 && draw.emissive === 0 && draw.finish === "worn",
	);
	// The tear cuts procedural lofts (node #735), and the authored Porter
	// (node #813) has none, so a freighter wreck is darkened but whole. This
	// naturally seeded fixture's wreck may be either; the row says which it
	// measured, and `tests/derelict-tear.test.ts` holds the tear on every
	// procedural hull.
	check(
		draw.authored
			? "the drawn wreck of an authored hull is whole, untorn, inside the intact envelope"
			: "the drawn wreck is torn: an exposed frame and a liner per tear, inside the intact envelope",
		(draw.authored
			? draw.torn === null && draw.frame === 0 && draw.liners === 0
			: draw.frame > 0 && draw.sites > 0 && draw.liners === draw.sites) &&
			draw.envelopeError < 5e-5,
		`${draw.hull}: frame ${draw.frame}, tears ${draw.sites}, liners ${draw.liners}, envelope off by ${(draw.envelopeError * 1e3).toFixed(4)} m`,
	);
	check(
		"seen containers are pinned on the world row",
		draw.rowStored && draw.containers === fixture.containers.length,
	);
	mkdirSync("view-set/node-732", { recursive: true });
	await page.screenshot({ path: "view-set/node-732/derelict.png" });
	const posed = await page.evaluate((f) => {
		const g = window.__seelite;
		const root = [...g.derelictMeshes.values()][0].root;
		const before = root.quaternion.clone();
		g.step(1);
		g.render(0);
		const { pose } = g.derelictsAt().find((w) => w.key === f.key);
		const camera = g.cameraPos();
		const k = root.scale.x;
		const error = Math.hypot(
			root.position.x - (pose.pos.x - camera.x) * k,
			root.position.y - (pose.pos.y - camera.y) * k,
			root.position.z - (pose.pos.z - camera.z) * k,
		);
		return {
			error,
			rotationError: root.quaternion.angleTo(
				g.shotRotation({ forward: pose.nose, up: pose.up }),
			),
			tumble: before.angleTo(root.quaternion),
		};
	}, fixture);
	check(
		"draw follows the post-step body-frame pose and slow tumble",
		posed.error < 1e-9 && posed.rotationError < 1e-7 && posed.tumble > 0.001,
	);
	const result = await page.evaluate(async (f) => {
		const g = window.__seelite;
		const { tetherPose } = await import("/src/derelict.ts");
		const { effectiveDerelict } = await import("/src/world-state.ts");
		const { serializeSave, parseSave, newCommanderRecord } = await import(
			"/src/save-envelope.ts"
		);
		const { newCommander } = await import("/src/station-commerce.ts");
		const { CANISTER_SCOOP_RADIUS_KM } = await import("/src/raider-wreck.ts");
		const wreck = () => g.derelictsAt().find((w) => w.key === f.key);
		const index = f.containers.findIndex(
			(c) => c.kind === "good" && c.left > 1,
		);
		if (index < 0) throw Error("fixture needs a partial good");
		g.commander = { ...newCommander("courier"), cargo: { Food: 19 } };
		const initial = wreck();
		const heatBefore = g.legalRow().heat;
		const c = tetherPose(initial.pose, index);
		g.world.ship.pos = {
			...c.pos,
			x: c.pos.x + CANISTER_SCOOP_RADIUS_KM * 1.2,
		};
		g.world.ship.vel = { ...c.vel, x: c.vel.x - 0.04 };
		g.orientation.copy(
			g.shotRotation({
				forward: { x: -1, y: 0, z: 0 },
				up: { x: 0, y: 1, z: 0 },
			}),
		);
		g.proximityFrameBodyId = initial.pose.bodyId;
		g.assist = false;
		g.throttle = 0;
		const collisions = g.collisionImpacts;
		for (let i = 0; i < 150; i++) {
			g.step(1 / 60);
			if (
				wreck()?.row.containers[index].left < initial.row.containers[index].left
			)
				break;
		}
		const after = effectiveDerelict(
			g.commerceWorld,
			g.world.galaxy.index,
			f.key,
			g.world.gameTime,
		);
		if (after.condition !== "destroyed")
			throw Error("wreck unexpectedly stripped");
		g.render(0);
		const notice = g.scoop.text;
		const record = {
			...newCommanderRecord("courier", {
				systemIndex: g.world.system.record.index,
			}),
			state: g.commander,
			ladders: g.ladders,
		};
		const loaded = parseSave(
			serializeSave({ world: g.commerceWorld, commander: record }),
		);
		const savedLeft =
			loaded.world.galaxies[g.world.galaxy.index].derelicts[f.key].containers[
				index
			].left;
		g.scoop = { text: "", left: 0, accepted: true, canisterId: null };
		g.step(1 / 60);
		g.render(0);
		return {
			before: initial.row.containers[index].left,
			left: after.containers[index].left,
			savedLeft,
			notice,
			refusal: g.scoop.text,
			collisions: g.collisionImpacts - collisions,
			hold: loaded.commander.state.cargo,
			heatBefore,
			heatAfter: g.legalRow().heat,
		};
	}, fixture);

	check(
		"a flown close slow pass takes the one free tonne",
		result.left === result.before - 1 && result.notice.includes("SCOOPED"),
	);
	check(
		"tether gate is reachable without a hull collision",
		result.collisions === 0,
	);
	check(
		"reload preserves the remainder and cargo together",
		result.savedLeft === result.left &&
			Object.values(result.hold).reduce((s, t) => s + t, 0) === 20,
	);
	check(
		"a full hold names free tonnes and leaves the item",
		result.refusal.toUpperCase().includes("0 T FREE"),
	);
	check("owned salvage adds no heat", result.heatAfter === result.heatBefore);
	// A multi-tonne fitting fixture exercises the live Holdings adoption and
	// the cockpit refusal. Ordinary goods above use the naturally seeded row.
	const fitting = await page.evaluate(async (f) => {
		const g = window.__seelite;
		const { tetherPose } = await import("/src/derelict.ts");
		const { newCommander } = await import("/src/station-commerce.ts");
		const w = g.derelictsAt().find((w) => w.key === f.key);
		const galaxy = g.commerceWorld.galaxies[g.world.galaxy.index];
		const stored = galaxy.derelicts[f.key];
		const galaxies = [...g.commerceWorld.galaxies];
		galaxies[g.world.galaxy.index] = {
			...galaxy,
			derelicts: {
				...galaxy.derelicts,
				[f.key]: {
					...stored,
					containers: stored.containers.map((c, i) =>
						i === 0
							? { kind: "fitting", id: "Military Laser", tonnes: 3, left: 3 }
							: c,
					),
				},
			},
		};
		g.adoptWorld({ ...g.commerceWorld, galaxies });
		const c = tetherPose(w.pose, 0);
		g.world.ship.pos = { ...c.pos };
		g.world.ship.vel = { ...c.vel };
		g.commander = { ...newCommander("courier"), cargo: { Food: 18 } };
		g.scoop = { text: "", left: 0, accepted: true, canisterId: null };
		g.stepDerelictScoops();
		const refusedLeft =
			g.commerceWorld.galaxies[g.world.galaxy.index].derelicts[f.key]
				.containers[0].left;
		const refusal = g.scoop.text;
		const refusedItems = g.commander.recoveredFittings?.length ?? 0;
		g.commander = { ...g.commander, cargo: { Food: 17 } };
		g.stepDerelictScoops();
		g.stepDerelictScoops();
		return {
			refusedLeft,
			refusal,
			refusedItems,
			items: g.commander.recoveredFittings,
			left: g.commerceWorld.galaxies[g.world.galaxy.index].derelicts[f.key]
				.containers[0].left,
			notice: g.scoop.text,
		};
	}, fixture);
	check(
		"a fitting with too little room stays whole and names the free tonnes",
		fitting.refusedLeft === 3 &&
			fitting.refusedItems === 0 &&
			fitting.refusal.toUpperCase().includes("2 T FREE") &&
			fitting.refusal.toUpperCase().includes("3 T MILITARY LASER"),
	);
	check(
		"room for a fitting recovers one whole item through Holdings",
		fitting.left === 0 &&
			fitting.items?.length === 1 &&
			fitting.items[0].tonnes === 3 &&
			fitting.notice.includes("SCOOPED"),
	);
	const hit = await page.evaluate((f) => {
		const g = window.__seelite;
		const w = g.derelictsAt().find((w) => w.key === f.key);
		const before = g.collisionImpacts;
		g.commander = { ...g.commander, cargo: {} };
		g.assist = false;
		g.throttle = 0;
		g.world.ship.pos = { ...w.pose.pos, x: w.pose.pos.x + 0.4 };
		g.world.ship.vel = { ...w.pose.vel, x: w.pose.vel.x - 0.1 };
		for (let i = 0; i < 600 && g.collisionImpacts === before; i++)
			g.step(1 / 60);
		return {
			hit: g.collisionImpacts > before,
			body: g.lastCollisionImpact?.bodyId,
		};
	}, fixture);
	check(
		"flying into the derelict meets its built hull proxy",
		hit.hit && hit.body === fixture.key,
	);
	// UI fixture: a carried fitting above this commander's rung. The pure tests
	// cover its scoop and the commerce transaction; this checks the painted row.
	await page.goto(gameUrl(origin, { seed: 42, system: 1 }));
	await bootedGame(page);
	await page.evaluate(async () => {
		const g = window.__seelite;
		const station = g.world.system.bodies.find(
			(s) => s.kind === "station" && s.stationType === "shipyard",
		);
		await window.__parkInBerth(station.id, g.berthIdsOfStation(station.id)[0]);
		g.clockHeld = true;
		g.commander = {
			...g.commander,
			recoveredFittings: [{ id: "Military Laser", tonnes: 1 }],
			cargo: {},
		};
		g.stationConsoleRevision += 1;
		g.stationConsoleTab = "Equipment";
		g.setHeadLook("forward");
		g.updateCockpit();
		g.render(0);
	});
	const row = page.locator("[data-live-recovered-fitting]", {
		hasText: "Military laser",
	});
	check(
		"Equipment shows carried tonnage and the fitting's locked rung",
		(await row.innerText()).includes("1 t") &&
			(await row.innerText()).includes("LOCKED") &&
			(await row.innerText()).includes("COMBAT 6"),
	);
	check(
		"a locked fitting can be sold and has no FIT control",
		(await row
			.locator('[data-live-station-action="sell-recovered"]')
			.count()) === 1 &&
			(await row
				.locator('[data-live-station-action="fit-recovered"]')
				.count()) === 0,
	);
	await page.screenshot({ path: "view-set/node-732/equipment.png" });
	const credits = await page.evaluate(() => window.__seelite.commander.credits);
	await row.locator('[data-live-station-action="sell-recovered"]').click();
	const sale = await page.evaluate(() => ({
		credits: window.__seelite.commander.credits,
		items: window.__seelite.commander.recoveredFittings ?? [],
	}));
	check(
		"the Equipment SELL press removes the fitting and credits its sale",
		sale.items.length === 0 && sale.credits > credits,
	);

	await page.goto(gameUrl(origin, { seed: 47, system: 2 }));
	await bootedGame(page);
	const shipment = await page.evaluate(async () => {
		const { memoryIncidentId } = await import("/src/missing-shipment-rows.ts");
		const g = window.__seelite;
		const { reserveMissingShipment, advanceTo, identifyMissingShipment } =
			await import("/src/world-state.ts");
		const { buildHaulerPlans } = await import("/src/inter-system-traffic.ts");
		const { generateContents } = await import("/src/system.ts");
		const { advanceSystem } = await import("/src/sim.ts");
		const { tetherPose } = await import("/src/derelict.ts");
		const { newCommander, commanderHold } = await import(
			"/src/station-commerce.ts"
		);
		const { custodyTonnesAboard } = await import(
			"/src/missing-shipment-hold.ts"
		);
		const { serializeSave, parseSave, newCommanderRecord } = await import(
			"/src/save-envelope.ts"
		);
		g.clockHeld = true;
		g.assist = false;
		g.throttle = 0;
		const roster = buildHaulerPlans(
			g.world.galaxy,
			g.world.system.record.index,
			(i) => generateContents(g.world.galaxy.systems[i]),
		).map((p) => p.actor);
		let world = reserveMissingShipment(
			g.commerceWorld,
			g.world.system.record,
			roster,
		);
		const at =
			world.galaxies[g.world.galaxy.index].missingShipments[0].binding.lossAtS +
			60;
		world = identifyMissingShipment(
			advanceTo(world, at),
			g.world.galaxy.index,
			memoryIncidentId(
				world.galaxies[g.world.galaxy.index].missingShipments[0],
			),
			at,
			"visual identification",
		);
		g.world.gameTime = at;
		advanceSystem(g.world.system, at);
		g.adoptWorld(world);
		const capacity = commanderHold(g.commander, 0).capacityT;
		g.commander = { ...newCommander("courier"), cargo: { Food: capacity } };
		const approach = (index) => {
			const c = tetherPose(g.lostWreck().pose, index);
			const gear = g.flownCapacity();
			g.world.ship.pos = { ...c.pos, x: c.pos.x + gear.scoopRadiusKm * 1.2 };
			g.world.ship.vel = { ...c.vel, x: c.vel.x - gear.scoopSpeedKms / 2 };
			for (let n = 0; n < 180; n++) g.step(1 / 60);
		};
		approach(0);
		const refused =
			g.commerceWorld.galaxies[g.world.galaxy.index].missingShipments[0].items
				.pod.state;
		g.commander = { ...g.commander, cargo: { Food: capacity - 1 } };
		approach(0);
		approach(1);
		approach(2);
		const loaded = parseSave(
			serializeSave({
				world: g.commerceWorld,
				commander: {
					...newCommanderRecord("courier", {
						systemIndex: g.world.system.record.index,
					}),
					state: g.commander,
					requests: g.requests,
				},
			}),
		);
		g.commander = loaded.commander.state;
		g.requests = loaded.commander.requests;
		g.adoptWorld(loaded.world);
		const hold = commanderHold(
			g.commander,
			custodyTonnesAboard(g.requests, g.commerceWorld),
		);
		return {
			refused,
			states: Object.values(
				g.commerceWorld.galaxies[g.world.galaxy.index].missingShipments[0]
					.items,
			).map((i) => i.state),
			hold,
			left: g.lostWreck().row.containers.map((c) => c.left),
			cargo: g.commander.cargo,
		};
	});
	check(
		"missing shipment refuses a full hold then recovers only what fits",
		shipment.refused === "wreck" &&
			shipment.states.join() === "held,wreck,held",
	);
	check(
		"reload retains one entrusted tonne and the remaining tether",
		shipment.hold.usedT === shipment.hold.capacityT &&
			shipment.cargo.Food === shipment.hold.capacityT - 1 &&
			shipment.left.join() === "0,1,0",
	);
	await browser.close();
	exit();
} catch (error) {
	await browser.close();
	throw error;
}
