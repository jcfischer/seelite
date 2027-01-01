/**
 * One voyage flown twice from one exported pre-incident checkpoint: the pilot
 * fights off the attack, or stays docked and follows up the loss. The pilot
 * steers, cruises and fires through the game's own controls. Docking and the
 * tether approach are the same hooks the first freighter flight uses, and jumps
 * are `flyToStation`'s. https://github.com/jcfischer/seelite/issues/1464
 */
import { readFile, writeFile } from "node:fs/promises";
import { bootedGame } from "../probe-guard.mjs";
import {
	acceptFromBoard,
	bootGuidedNewGame,
	flyToStation,
	handOverAndReport,
	offerStatus,
	openBoard,
	openJournal,
} from "./destination-run.mjs";
import { publicUrl } from "./game-url.mjs";

const SEED = 41;
const COMMANDER = "Incident replay";
export const CHECKPOINT = "/tmp/node-1464-checkpoint.seelite-save.json";
const LATE_S = 20 * 60;
const VIEWPORT = { width: 1440, height: 900 };

async function armCheckpoint({ browser, origin, watch, game }) {
	const context = await browser.newContext({ viewport: VIEWPORT });
	const page = await context.newPage();
	watch(page);
	try {
		await bootGuidedNewGame(page, origin, { seed: SEED, name: COMMANDER });
		await page.waitForFunction(
			() =>
				window.__seelite.commerceWorld.galaxies[0].missingShipments.length > 0,
		);
		await game.prepare(page);
		const to = (await game.snapshot(page)).row.binding.to;
		await game.dock(page, to);
		const armed = await page.evaluate(async () => {
			const g = window.__seelite;
			const ws = await import("/src/world-state.ts");
			const { causeOf } = await import("/src/incident-cause.ts");
			const { record } = g.world.system;
			const world = g.worldAtClock();
			const later = {
				...world,
				galaxies: world.galaxies.map((env) =>
					env.galaxyIndex === record.galaxy
						? {
								...env,
								missingShipments: [],
								shipmentCadence: { heard: 1, jumpsLeft: 0 },
							}
						: env,
				),
			};
			const next = ws.reserveMissingShipment(
				ws.recordShipmentDeparture(later, record.galaxy, record.index),
				record,
				g.trafficActors,
				g.industryPolicy,
			);
			g.adoptWorld(next);
			const row = next.galaxies[record.galaxy].missingShipments[0];
			return {
				cause: row && causeOf(row),
				attack: !!row?.attack,
				binding: row?.binding,
			};
		});
		game.requireStep(
			"the checkpoint arms a later voyage that pirates will attack",
			armed.cause === "piracy" && armed.attack,
			JSON.stringify(armed),
		);
		await game.save(page);
		await page.reload({ waitUntil: "load" });
		await bootedGame(page, 120000);
		const download = page.waitForEvent("download");
		await page
			.locator(`[data-commander="${COMMANDER}"] [data-action="export"]`)
			.click();
		const text = await readFile(await (await download).path(), "utf8");
		await writeFile(CHECKPOINT, text);
		return armed.binding;
	} finally {
		await context.close();
	}
}

async function fromCheckpoint({ browser, origin, watch, game }, text) {
	const context = await browser.newContext({ viewport: VIEWPORT });
	const page = await context.newPage();
	watch(page);
	await page.goto(publicUrl(origin), { waitUntil: "load" });
	await page.locator("a.button--primary").click();
	await bootedGame(page, 120000);
	await page.setInputFiles("[data-commander-import]", {
		name: "Replay.seelite-save.json",
		mimeType: "application/json",
		buffer: Buffer.from(text),
	});
	const imported = page.waitForEvent("load", { timeout: 60000 });
	await page
		.locator('#seelite-commander [data-kind="button"]', { hasText: "Import" })
		.click();
	await imported;
	await bootedGame(page, 120000);
	await page.waitForFunction(() => !window.__seelite.shipmentSelection);
	await page.waitForFunction(() => !window.__seelite.clockHeld, null, {
		timeout: 60000,
	});
	await game.prepare(page);
	const at = await page.evaluate(() => window.__seelite.world.gameTime);
	console.log(`IMPORTED at ${at.toFixed(0)} s`);
	return { context, page };
}

const waitDocked = (page, phase, limitS) =>
	page.evaluate(
		({ phase, limitS }) => {
			const g = window.__seelite;
			const row = () => g.commerceWorld.galaxies[0].missingShipments[0];
			const from = g.world.gameTime;
			const ready = () =>
				row().phase === phase &&
				(phase !== "lost" ||
					row().observations.some((o) => o.channel === "report")) &&
				!g.freightPending();
			while (!ready() && g.world.gameTime - from < limitS)
				g.step(g.units.MAX_DT);
			g.updateCockpit();
			return {
				ready: ready(),
				phase: row().phase,
				dock: g.dockPhase,
				waitedS: g.world.gameTime - from,
			};
		},
		{ phase, limitS },
	);

async function selectBeacon(page) {
	await page.evaluate(() => {
		const g = window.__seelite;
		g.setHeadLook("left");
		g.mfd.last = 0;
		g.render(g.units.MAX_DT);
		g.updateCockpit();
	});
	const beacon = page.locator('[data-live-nav-target$=":missing-freighter"]');
	const row = await beacon.textContent();
	await beacon.click();
	await page.evaluate(() => window.__seelite.setHeadLook("forward"));
	return row;
}

const fightOff = (page) =>
	page.evaluate(() => {
		const g = window.__seelite;
		const dt = g.units.MAX_DT;
		const row = () => g.commerceWorld.galaxies[0].missingShipments[0];
		const raider = () => g.leg.encounter?.raider?.flight.ship;
		const beacon = () =>
			g.wreckReadings().find((w) => w.key.endsWith(":missing-freighter"))?.pose
				.pos;
		const toward = (pos) => ({
			x: pos.x - g.world.ship.pos.x,
			y: pos.y - g.world.ship.pos.y,
			z: pos.z - g.world.ship.pos.z,
		});
		const km = (pos) => Math.hypot(...Object.values(toward(pos)));
		const from = g.world.gameTime;
		g.setAttitude(toward(beacon()), g.shipUp());
		g.engageCruise();
		let cruised = false;
		for (let s = 0; s < 200; s += dt) {
			g.step(dt);
			cruised ||= g.regime === "cruise";
			if (cruised && g.regime !== "cruise") break;
		}
		const cruiseS = g.world.gameTime - from;
		g.step(dt);
		const met = raider() ? km(raider().pos) : null;
		let firedS = 0;
		while (row().phase === "attacked" && !g.dead && raider()) {
			const range = km(raider().pos);
			g.setAttitude(toward(raider().pos), g.shipUp());
			g.setThrottle(Math.min(1, Math.max(0, (range - 3) / 3)));
			const fire = range < 8;
			if (fire) g.holdKey(" ");
			g.step(dt);
			if (fire) {
				g.releaseKey(" ");
				firedS += dt;
			}
		}
		g.setThrottle(0);
		g.step(dt);
		g.updateCockpit();
		return {
			phase: row().phase,
			dead: g.dead,
			cruiseS,
			metKm: met,
			firedS,
			flownS: g.world.gameTime - from,
			arrivesAtS: row().attack.arrivesAtS,
		};
	});

const outcome = (page) =>
	page.evaluate(async () => {
		const g = window.__seelite;
		g.render(g.units.MAX_DT);
		const env = g.commerceWorld.galaxies[0];
		const row = env.missingShipments[0];
		const { findLoad } = await import("/src/freight-state.ts");
		const load = findLoad(env.freight?.loads, row.binding);
		const line = load?.lines.find((l) => l.good === row.binding.good);
		const { readDeficit } = await import("/src/deficits.ts");
		const station = g.world.system.contents.stations.find(
			(s) => s.id === row.binding.to,
		);
		return {
			row: structuredClone(row),
			credits: g.commander.credits,
			lostTonnes: load?.loss && line ? line.units - line.recovered : 0,
			shortTonnes:
				station &&
				readDeficit(
					env.deficits,
					`${row.binding.system}:${station.localCarrierId}`,
					row.binding.good,
					g.world.gameTime / 60,
				),
			arcs: structuredClone(g.requests.arcsById),
			listed: g
				.selectable()
				.filter((c) => c.id.endsWith(":missing-freighter"))
				.map((c) => c.name),
		};
	});

const durable = ({ row, credits, arcs }) =>
	JSON.stringify({ row, credits, arcs: Object.keys(arcs) });

async function defence(tools, text) {
	const { game } = tools;
	const { context, page } = await fromCheckpoint(tools, text);
	try {
		const start = await outcome(page);
		const onset = await waitDocked(page, "attacked", 600);
		game.requireStep(
			"docked at the refinery, the attack starts on ordinary game time",
			onset.phase === "attacked" && onset.dock === "docked",
			JSON.stringify(onset),
		);
		await game.launch(page);
		const listed = await selectBeacon(page);
		const fight = await fightOff(page);
		game.requireStep(
			"a cruise to the beacon and the stock laser drive the raider off",
			listed.startsWith("Distress beacon") &&
				fight.phase === "freed" &&
				!fight.dead,
			JSON.stringify(fight),
		);
		const waited = await page.evaluate((at) => {
			const g = window.__seelite;
			const from = g.world.gameTime;
			while (g.world.gameTime <= at) g.step(g.units.MAX_DT);
			return g.world.gameTime - from;
		}, fight.arrivesAtS);
		await game.dock(page, start.row.binding.to);
		const home = await outcome(page);
		await openJournal(page);
		const past = await page.locator("[data-live-shipment-past]").innerText();
		await page.screenshot({ path: "/tmp/node-1464-defended.png" });
		game.requireStep(
			"the freighter delivers: no wreck, no shortage, nothing to recover or follow up",
			home.row.resolvedAtS !== undefined &&
				home.row.loss === undefined &&
				home.shortTonnes === 0 &&
				home.lostTonnes === 0 &&
				home.listed.length === 0 &&
				Object.keys(home.arcs).length === 0 &&
				past.includes("got away") &&
				(await page
					.locator('[data-live-request-action^="handoff-"]')
					.count()) === 0,
			JSON.stringify({
				past,
				resolvedAtS: home.row.resolvedAtS,
				loss: home.row.loss,
				short: home.shortTonnes,
				listed: home.listed,
				arcs: home.arcs,
			}),
		);
		await game.reload(page);
		const after = await outcome(page);
		await openJournal(page);
		game.requireStep(
			"reload adds no reward, sighting, target or second line",
			durable(after) === durable(home) &&
				after.listed.length === 0 &&
				(await page.locator("[data-live-shipment-past]").count()) === 1,
			JSON.stringify({ home, after }),
		);
		console.log(
			`DURATION defence: ${onset.waitedS.toFixed(0)} s to the attack, ${fight.cruiseS.toFixed(0)} s cruise, ${fight.firedS.toFixed(0)} s of fire, ${fight.flownS.toFixed(0)} s from cruise to freed, ${waited.toFixed(0)} s more to arrival`,
		);
		return home;
	} finally {
		await context.close();
	}
}

async function lateRecovery(tools, page, { to, lateAtS }) {
	const { game } = tools;
	await page.evaluate((untilS) => {
		const g = window.__seelite;
		while (g.world.gameTime < untilS) g.step(g.units.MAX_DT);
	}, lateAtS);
	await game.launch(page);
	const listed = await selectBeacon(page);
	let flown = await game.flyToFreighter(page);
	for (let tries = 1; flown.found === false && tries < 3; tries++) {
		console.log(`INTERRUPTED ${flown.exit}; engaging cruise again`);
		flown = await game.flyToFreighter(page);
	}
	game.requireStep(
		"a late pilot flies to the listed beacon and identifies a wreck",
		listed.startsWith("Distress beacon") &&
			flown.found &&
			flown.kind === "wreck",
		JSON.stringify(flown),
	);
	await game.recover(page, ["pod", "cargo", "recorder"]);
	await game.reload(page);
	await game.dock(page, to);
	return flown;
}

async function followTip(tools, page, id) {
	const { game } = tools;
	const arc = (await outcome(page)).arcs[id];
	const target = arc.current.requester.carrierKey;
	await flyToStation(page, target);
	const offer = await page.evaluate(() => {
		const { offers, arcOffers } = window.__seelite.requestsView();
		return offers.find((o) => arcOffers[o.id]) ?? null;
	});
	game.requireStep(
		"the station the tip names posts the job",
		offer?.family === "courier",
		JSON.stringify(offer),
	);
	await openBoard(page);
	await acceptFromBoard(page, offer.id);
	const before = (await outcome(page)).credits;
	await flyToStation(page, offer.reportAt.carrierKey);
	await handOverAndReport(page, offer.id);
	const done = await outcome(page);
	game.requireStep(
		"the follow-up job is flown, reported and paid",
		(await offerStatus(page, offer.id))?.status !== "accepted" &&
			done.credits > before &&
			done.arcs[id]?.status === "answered",
		JSON.stringify({ paid: done.credits - before, arc: done.arcs[id] }),
	);
}

async function unanswered(tools, text) {
	const { game } = tools;
	const { context, page } = await fromCheckpoint(tools, text);
	try {
		const { binding } = (await outcome(page)).row;
		const lost = await waitDocked(page, "lost", 900);
		game.requireStep(
			"the refinery hears the report while docked",
			lost.ready && lost.dock === "docked",
			JSON.stringify({ lost, row: (await outcome(page)).row }),
		);
		await openBoard(page);
		const report = await page
			.locator("[data-live-shipment-report]")
			.innerText();
		const short = await outcome(page);
		await page.screenshot({ path: "/tmp/node-1464-shortage.png" });
		game.requireStep(
			"the refinery reports the lost load without a second market charge",
			lost.phase === "lost" &&
				short.lostTonnes === binding.tonnes &&
				short.shortTonnes === 0 &&
				report.includes(`${binding.tonnes} t of ${binding.good} from`) &&
				report.includes("never arrived") &&
				!report.includes("made up") &&
				!report.includes("short of"),
			JSON.stringify({
				lost,
				lostTonnes: short.lostTonnes,
				short: short.shortTonnes,
				report,
			}),
		);
		const flown = await lateRecovery(tools, page, {
			to: binding.to,
			lateAtS: binding.lossAtS + LATE_S,
		});
		const rescued = await outcome(page);
		game.requireStep(
			"the late recovery rescues the survivor",
			rescued.row.items.pod.state === "handed-over" &&
				rescued.row.rescue !== undefined,
			JSON.stringify(rescued.row.items),
		);
		await game.handover(page, "passage-decline");
		await game.handover(page, "recording-copy");
		await game.handover(page, "recording-merchant");
		await game.handover(page, "recorder");
		await game.handover(page, "cargo");
		await game.launch(page);
		await game.dock(page, binding.to);
		const settled = await outcome(page);
		const tips = Object.keys(settled.arcs);
		await openJournal(page);
		const threads = await page.locator("[data-live-arc]").allInnerTexts();
		await page.screenshot({ path: "/tmp/node-1464-tip.png" });
		game.requireStep(
			"the declined passage blocks nothing and the sold recording earns one sourced tip",
			settled.row.items.cargo.state === "handed-over" &&
				settled.row.resolvedAtS !== undefined &&
				!settled.row.memory.promises.some((p) => p.kind === "passage") &&
				tips.length === 1 &&
				threads.length === 1 &&
				threads[0].includes("A tip from"),
			JSON.stringify({ threads, items: settled.row.items }),
		);
		await game.reload(page);
		await game.launch(page);
		await game.dock(page, binding.to);
		const again = await outcome(page);
		await openJournal(page);
		game.requireStep(
			"reload and a second docking duplicate no tip, payment or sighting",
			durable(again) === durable(settled) &&
				(await page.locator("[data-live-arc]").count()) === 1 &&
				(await page
					.locator('[data-live-request-action^="handoff-"]')
					.filter({ hasText: /merchant|Return|Submit/ })
					.count()) === 0,
			JSON.stringify({ settled, again }),
		);
		await followTip(tools, page, tips[0]);
		console.log(
			`DURATION unanswered: ${lost.waitedS.toFixed(0)} s to the loss, ${flown.cruiseS.toFixed(0)} s cruise to the wreck`,
		);
		return settled;
	} finally {
		await context.close();
	}
}

/** `tools.game` is the flight probe's own page helpers. */
export async function replayIncident(tools) {
	const binding = await armCheckpoint(tools);
	const text = await readFile(CHECKPOINT, "utf8");
	const { world } = JSON.parse(text).live;
	const saved = world.galaxies[0].missingShipments[0];
	tools.game.requireStep(
		"the exported checkpoint predates the incident",
		saved.phase === "scheduled" && world.gameTime < binding.lossAtS,
		JSON.stringify({ at: world.gameTime, lossAtS: binding.lossAtS }),
	);
	console.log(
		`CHECKPOINT ${CHECKPOINT}: ${binding.systemName}, ${binding.tonnes} t ${binding.good}, ${binding.key} voyage ${binding.voyage}, saved at ${world.gameTime.toFixed(0)} s, attack at ${binding.lossAtS.toFixed(0)} s`,
	);
	const defended = await defence(tools, text);
	const left = await unanswered(tools, text);
	tools.game.requireStep(
		"one voyage ends two ways",
		JSON.stringify(defended.row.binding) === JSON.stringify(left.row.binding) &&
			defended.row.phase === "freed" &&
			left.row.phase === "lost",
		`${defended.row.phase} / ${left.row.phase}`,
	);
}
