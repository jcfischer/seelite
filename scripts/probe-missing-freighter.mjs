import { isDeepStrictEqual } from "node:util";
import { installDestinationHooks } from "./lib/destination-hooks.mjs";
import {
	acceptFromBoard,
	bootGuidedNewGame,
	buyGood,
	dockAt,
	findStock,
	flyToStation,
	openBoard,
	openJournal,
	openMarket,
	readOffers,
	settle,
	workForCredits,
} from "./lib/destination-run.mjs";
import {
	bootedGame,
	guardedOrigin,
	launchChromium,
	tally,
} from "./probe-guard.mjs";

const origin = await guardedOrigin(
	process.env.PROBE_ORIGIN ?? process.argv[2] ?? "http://localhost:5173",
);
const browser = await launchChromium();
const t = tally();
const { watch, exit } = t;
const requireStep = (label, ok, detail) => {
	t.check(label, ok, detail);
	if (!ok) throw new Error(`Play path unavailable: ${label}`);
};
const snapshot = (page) =>
	page.evaluate(async () => {
		const g = window.__seelite;
		const row = g.commerceWorld.galaxies[0].missingShipments[0];
		const { readDeficit } = await import("/src/deficits.ts");
		const station = g.world.system.contents.stations.find(
			(s) => s.id === row?.binding.to,
		);
		const key = `${row?.binding.system}:${station?.localCarrierId}`;
		return {
			row: structuredClone(row),
			credits: g.commander.credits,
			cargo: { ...g.commander.cargo },
			jobs: structuredClone(g.requests.byId),
			time: g.world.gameTime,
			deficit:
				row && station
					? readDeficit(
							g.commerceWorld.galaxies[0].deficits,
							key,
							row.binding.good,
							g.world.gameTime / 60,
						)
					: null,
			deficits: structuredClone(g.commerceWorld.galaxies[0].deficits),
		};
	});
const pump = (page, seconds) =>
	page.evaluate((seconds) => {
		const g = window.__seelite;
		const dt = g.units.MAX_DT;
		for (let left = seconds; left > 0; left -= dt) g.step(Math.min(left, dt));
		g.updateCockpit();
	}, seconds);
const prepare = async (page) => {
	await page.evaluate(() =>
		cancelAnimationFrame(window.__seelite.animationFrame),
	);
	await page.evaluate(installDestinationHooks);
};
const launch = (page) =>
	page.evaluate(() => {
		const g = window.__seelite;
		for (let i = 0; i < 60000 && g.dockPhase !== "flying"; i++) {
			if (g.dockPhase === "docked") g.launch();
			g.skipDockTraversal();
			g.step(g.units.MAX_DT);
		}
		if (g.dockPhase !== "flying")
			throw new Error(`Launch ended ${g.dockPhase}`);
		g.setThrottle(0);
		g.updateCockpit();
	});
const save = (page) =>
	page.evaluate(async () => {
		const g = window.__seelite;
		g.saveStore.markDirty();
		g.saveFlush("quit");
		await g.saveStore.settled();
	});
const reload = async (page) => {
	await save(page);
	await page.reload({ waitUntil: "load" });
	await bootedGame(page, 120000);
	await page.waitForFunction(() => !window.__seelite.shipmentSelection);
	if (
		await page.evaluate(() => window.__seelite.commanderBoot?.overlay.isOpen())
	) {
		await page.locator('#seelite-commander [data-kind="continue"]').click();
	}
	await page.waitForFunction(() => !window.__seelite.clockHeld, null, {
		timeout: 60000,
	});
	await prepare(page);
};
const dock = async (page, id) => {
	const result = await dockAt(page, id);
	console.log(`HOOK ${result.hook}`);
	await pump(page, 0);
	await page.evaluate(async () => {
		await window.__seelite.saveStore.settled();
	});
	await pump(page, 0);
};
const leadText = async (page) => {
	await openJournal(page);
	return page.locator("[data-live-shipment-lead]").innerText();
};
const noTarget = (page) =>
	page.evaluate(() => {
		const g = window.__seelite;
		const id = `${g.commerceWorld.galaxies[0].missingShipments[0].binding.system}:missing-freighter`;
		return !g.selectable().some((c) => c.id === id) && g.targetId !== id;
	});

async function buyScanner(page) {
	const stock = await findStock(page, {
		kinds: ["long-range-scanner"],
		slots: ["i1", "i2", "i3", "i4", "flex"],
		systems: 12,
	});
	requireStep(
		"a reachable shipyard stocks a fitting scanner",
		!!stock.found,
		JSON.stringify(stock.found),
	);
	const found = stock.found;
	const work = await workForCredits(page, found.priceCr + 100, { rounds: 20 });
	requireStep(
		"ordinary cargo work funds the scanner without awarding credits",
		work.reached,
		JSON.stringify({
			credits: work.credits,
			jobs: work.rounds.map((r) => ({
				id: r.id,
				paid: r.paid,
				status: r.status,
			})),
		}),
	);
	await flyToStation(page, `${found.systemIndex}:${found.stationId}`);
	await page.locator('[data-live-station-tab="Equipment"]').click();
	await page.locator(`[data-outfit-slot="${found.slot}"]`).click();
	const rows = await page.evaluate(
		(slot) => window.__dest.equipment(slot),
		found.slot,
	);
	const candidate = rows.rows
		.filter((r) => r.kind === "long-range-scanner" && !r.locked)
		.sort((a, b) => a.priceCr - b.priceCr)[0];
	requireStep(
		"the scanner is still sold on the Equipment tab",
		!!candidate,
		JSON.stringify(rows),
	);
	await page.locator(`[data-outfit-candidate="${candidate.id}"]`).click();
	await page.locator('[data-live-station-action="buy-module"]').click();
	await settle(page);
	requireStep(
		"the bought scanner is fitted",
		await page.evaluate(() =>
			Object.values(window.__seelite.commander.loadout).some(
				(m) => m.module === "long-range-scanner",
			),
		),
	);
}

async function approach(page, stationId) {
	await launch(page);
	const start = await page.evaluate((id) => {
		const g = window.__seelite;
		const station = g.world.system.byId.get(id);
		const cue = g.wreckCue();
		return {
			station: station.name,
			cue,
			identified: g.commerceWorld.galaxies[0].missingShipments[0].identifiedAtS,
		};
	}, stationId);
	console.log(`SEARCH ${JSON.stringify(start)}`);
	requireStep(
		"search has not identified the wreck remotely",
		start.identified === undefined,
	);
	const flown = await page.evaluate(async (id) => {
		const g = window.__seelite;
		const { RELAY_IDENTIFY_RANGE_KM } = await import("/src/pirate-relay.ts");
		const { cueReading } = await import("/src/scanner-view.ts");
		const body = g.world.system.byId.get(id);
		const stand =
			RELAY_IDENTIFY_RANGE_KM +
			g.currentShipmentReports()[0].band.hiKm +
			g.assistCapKms;
		const axis = g.dockingSnapshot(id).axis;
		g.world.ship.pos = {
			x: body.pos.x + axis.x * stand,
			y: body.pos.y + axis.y * stand,
			z: body.pos.z + axis.z * stand,
		};
		g.world.ship.vel = { ...g.stationVelocity(id) };
		g.regime = "normal";
		g.setThrottle(0);
		g.step(g.units.MAX_DT);
		g.updateCockpit();
		if (!g.wreckCue()) return { found: false };
		let steps = 0;
		const from = { ...g.world.ship.pos };
		while (steps++ < 60000) {
			const cue = g.wreckCue();
			if (cue?.identified) break;
			if (!cue) return { found: false, steps };
			const reading = cueReading(g.wreckReadings(), g.targetId);
			g.setAttitude(
				{
					x: reading.pose.pos.x - g.world.ship.pos.x,
					y: reading.pose.pos.y - g.world.ship.pos.y,
					z: reading.pose.pos.z - g.world.ship.pos.z,
				},
				g.shipUp(),
			);
			g.setThrottle(0.6);
			g.step(g.units.MAX_DT);
		}
		g.setThrottle(0);
		g.updateCockpit();
		return {
			found: g.wreckCue()?.identified,
			steps,
			travelledKm: Math.hypot(
				g.world.ship.pos.x - from.x,
				g.world.ship.pos.y - from.y,
				g.world.ship.pos.z - from.z,
			),
			cue: g.wreckCue(),
		};
	}, stationId);
	console.log(
		"HOOK placed the ship outside identification range near the reported destination; steered along the received scanner bearing",
	);
	requireStep(
		"flight down the scanner bearing identifies the wreck",
		flown.found && flown.travelledKm > 0,
		JSON.stringify(flown),
	);
}

async function recover(page, wanted) {
	for (const item of wanted) {
		const before = await snapshot(page);
		const result = await page.evaluate(async (item) => {
			const g = window.__seelite;
			const { SHIPMENT_ITEM_KEYS } = await import(
				"/src/missing-shipment-hold.ts"
			);
			const { tetherPose } = await import("/src/derelict.ts");
			const wreck = g.lostWreck();
			if (!wreck.identified)
				throw new Error(
					"Unidentified wreck cannot be approached by the pickup rig",
				);
			const container = tetherPose(
				wreck.pose,
				SHIPMENT_ITEM_KEYS.indexOf(item),
			);
			g.world.ship.pos = { ...container.pos };
			g.world.ship.vel = { ...container.vel };
			g.setThrottle(0);
			g.step(g.units.MAX_DT);
			g.updateCockpit();
			return {
				items: g.commerceWorld.galaxies[0].missingShipments[0].items,
				cue: g.wreckCue(),
			};
		}, item);
		console.log(`HOOK co-moving approach to the identified ${item} tether`);
		requireStep(
			`the scoop recovers ${item} alone`,
			result.items[item].state === "held" &&
				Object.keys(result.items)
					.filter((k) => k !== item)
					.every((k) => result.items[k].state === before.row.items[k].state),
			JSON.stringify(result),
		);
	}
}

async function handover(page, item) {
	await openJournal(page);
	await page.locator(`[data-live-request-action="handoff-${item}"]`).click();
	await page.evaluate(async () => {
		await window.__seelite.saveStore.settled();
	});
	await pump(page, 0);
}

async function ordinarySale(page) {
	await openBoard(page);
	const offer = (await readOffers(page)).find(
		(o) => o.operand.kind === "cargo",
	);
	requireStep(
		"the refinery posts ordinary work alongside the incident",
		!!offer,
	);
	await acceptFromBoard(page, offer.id);
	const before = await snapshot(page);
	requireStep(
		"an ordinary cargo job is active for the sale control",
		before.jobs[offer.id]?.status === "accepted",
	);
	await openMarket(page);
	const bought = await buyGood(page, offer.operand.goodName, 1);
	requireStep(
		"the pilot buys an owned tonne of the active job's good",
		bought.bought === 1,
		JSON.stringify(bought),
	);
	const purchased = await snapshot(page);
	await page
		.locator(
			`[data-live-market-row="${offer.operand.goodName}"] [data-live-station-action="sell-commodity"]`,
		)
		.click();
	const after = await snapshot(page);
	requireStep(
		"the normal sale actually consumes the owned tonne and credits the pilot",
		after.credits > purchased.credits &&
			(after.cargo[offer.operand.goodName] ?? 0) ===
				(purchased.cargo[offer.operand.goodName] ?? 0) - 1,
	);
	requireStep(
		"a normal sale advances no active job or incident custody",
		JSON.stringify(before.jobs) === JSON.stringify(after.jobs) &&
			JSON.stringify(before.row.items) === JSON.stringify(after.row.items),
	);
	await openJournal(page);
	await page
		.locator(
			`[data-live-request-action="cancel"][data-live-request-id="${offer.id}"]`,
		)
		.click();
}

async function careerContracts(page, careers) {
	const results = await page.evaluate(async (careers) => {
		const g = window.__seelite;
		const {
			SHIPMENT_CAREER_RUNG,
			BEACON_INTERPRETATION_RATIO,
			shipmentReports,
			investigateShipment,
		} = await import("/src/missing-shipment-careers.ts");
		const { emptyLadderRecord, threshold } = await import("/src/ladder.ts");
		const current = g.freighterIncident.investigation(g.leadFacts());
		const { memoryIncidentId } = await import("/src/missing-shipment-rows.ts");
		const id = memoryIncidentId(
			g.commerceWorld.galaxies[0].missingShipments[0],
		);
		const original = g.ladders;
		return careers.map((career) => {
			const need = threshold(career, SHIPMENT_CAREER_RUNG);
			const profile = (credit) => {
				const ladders = emptyLadderRecord();
				ladders.banked[career] = credit;
				return { ...current, ladders, selected: new Map([[id, [career]]]) };
			};
			const below =
				shipmentReports(profile(need * (1 - Number.EPSILON)))[0] ?? null;
			const at = shipmentReports(profile(need))[0] ?? null;
			const action = at?.actions.find((a) => a.career === career);
			const text = investigateShipment(
				profile(need),
				career,
				at?.incidentId,
			)?.text;
			let effect = false;
			if (career === "trade")
				effect =
					text?.includes("shipment origin") &&
					text.includes("source:") &&
					text.includes("Current stock unknown.");
			if (career === "exploration")
				effect =
					at?.band &&
					below?.band &&
					at.band.hiKm - at.band.loKm ===
						(below.band.hiKm - below.band.loKm) * BEACON_INTERPRETATION_RATIO;
			if (career === "combat")
				effect =
					text?.includes("Inconclusive") &&
					text.includes("Attacker unidentified");
			return {
				career,
				need,
				rung: SHIPMENT_CAREER_RUNG,
				lockedBelow: !below?.actions.find((a) => a.career === career)?.enabled,
				enabled: action?.enabled,
				text,
				effect,
				refusesBelow:
					investigateShipment(
						profile(need * (1 - Number.EPSILON)),
						career,
						at?.incidentId,
					) === null,
				refusesStale:
					investigateShipment(
						profile(need),
						career,
						`${at?.incidentId}:stale`,
					) === null,
				isolated: at?.actions
					.filter((a) => a.career !== career)
					.every((a) => !a.enabled),
				unchanged: g.ladders === original,
			};
		});
	}, careers);
	for (const r of results)
		requireStep(
			`read-only ${r.career} opportunity requires its own first banked rung`,
			r.lockedBelow &&
				r.enabled &&
				r.isolated &&
				r.unchanged &&
				r.effect &&
				r.refusesBelow &&
				r.refusesStale,
			JSON.stringify(r),
		);
}

async function missArrival(page, binding, initial) {
	await page.evaluate(async () => {
		const g = window.__seelite;
		const { advanceWorldClock } = await import("/src/sim.ts");
		const { shortageDueAtS } = await import("/src/world-state.ts");
		const row = g.commerceWorld.galaxies[0].missingShipments[0];
		advanceWorldClock(
			g.world,
			Math.max(0, shortageDueAtS(row.binding) - g.world.gameTime) +
				g.units.MAX_DT,
		);
		g.advanceShipmentClock();
		g.step(g.units.MAX_DT);
	});
	console.log(
		"HOOK advanced the world clock to the scheduled missed arrival through the live loss guard",
	);
	requireStep(
		"the scheduled loss and its market debit occurred",
		(await snapshot(page)).row?.marketAppliedAtS !== undefined,
	);
	const missed = await snapshot(page);
	const changedMarkets = Object.keys(missed.deficits).filter(
		(key) =>
			JSON.stringify(missed.deficits[key]) !==
			JSON.stringify(initial.deficits[key]),
	);
	const destination = await page.evaluate(
		(to) =>
			window.__seelite.world.system.contents.stations.find((s) => s.id === to)
				.localCarrierId,
		binding.to,
	);
	requireStep(
		"only the missed arrival's local market is charged",
		JSON.stringify(changedMarkets) ===
			JSON.stringify([`${binding.system}:${destination}`]),
		JSON.stringify(changedMarkets),
	);
	await pump(page, 1);
	requireStep(
		"further ticks cannot charge the missed delivery twice",
		JSON.stringify((await snapshot(page)).deficits) ===
			JSON.stringify(missed.deficits),
	);
}

async function hearRelay(page) {
	await launch(page);
	await pump(page, 30);
	const relay = await page.evaluate(() => {
		const g = window.__seelite;
		window.__dest.warmTraffic(600);
		for (const route of g.trafficRoutes) {
			const actor = g.trafficActors.find((a) => a.key === route.key);
			if (
				actor?.vocation !== "local" ||
				actor.key ===
					g.commerceWorld.galaxies[0].missingShipments[0].binding.key ||
				route.present === false
			)
				continue;
			g.world.ship.pos = { ...route.pos, z: route.pos.z + 1 };
			g.world.ship.vel = { ...route.vel };
			g.updateTrafficPresentation(g.world.ship.pos);
			g.step(g.units.MAX_DT);
			if (
				g.commerceWorld.galaxies[0].missingShipments[0].observations.some(
					(o) => o.channel === "relay",
				)
			)
				return true;
		}
		return false;
	});
	console.log(
		"HOOK approached a scheduled local carrier to hear its refinery relay",
	);
	requireStep(
		"a carrier in the flown departure relays the same overdue shipment",
		relay,
		await leadText(page),
	);
	await page.locator('[data-live-left-tab="Communications"]').click();
	await page.locator('[data-live-comms-view="Events"]').click();
	const named = await page
		.waitForFunction(
			() =>
				document
					.querySelector("[data-live-raider-log]")
					?.textContent?.includes("relayed by"),
			null,
			{ timeout: 5000 },
		)
		.then(
			() => true,
			() => false,
		);
	requireStep(
		"the radio lead names its relaying source",
		named,
		await page
			.locator("[data-live-raider-log]")
			.innerText()
			.catch(() => "no raider log"),
	);
}

async function sweepBeacon(page) {
	await launch(page);
	await page.evaluate(() => {
		const g = window.__seelite;
		g.setHeadLook("left");
		g.updateCockpit();
	});
	await page.locator('[data-live-left-tab="Sweep"]').click();
	await page.locator("[data-live-sweep-action]").click();
	await page.evaluate(async () => {
		const g = window.__seelite;
		const { SWEEP_CHARGE_S } = await import("/src/system-sweep.ts");
		for (let s = 0; s < SWEEP_CHARGE_S + g.units.MAX_DT; s += g.units.MAX_DT)
			g.step(g.units.MAX_DT);
		g.updateCockpit();
	});
	const sweep = await page
		.locator('[data-live-sweep-region$=":beacon"]')
		.innerText();
	requireStep(
		"a real scanner sweep converges on a sourced, dated beacon region",
		sweep.includes("Damaged beacon area") &&
			sweep.includes("OWN SENSORS") &&
			sweep.includes("ago"),
		sweep,
	);
	requireStep(
		"all remote leads remain provenance without a target",
		await noTarget(page),
	);
}

async function settleRecoveries(page, rescued, leaveRecorder) {
	const expected = rescued.row.claim?.rewardCr;
	requireStep(
		"the refinery posts the claimed cargo reward",
		expected > 0,
		String(expected),
	);
	if (!leaveRecorder) {
		await handover(page, "recorder");
		const recorder = await snapshot(page);
		requireStep(
			"the incomplete recorder settles without money or a solved attacker",
			recorder.credits === rescued.credits &&
				recorder.row.items.cargo.state === "held" &&
				recorder.row.loss.observation.complete === false &&
				recorder.row.loss.observation.attacker === "unidentified",
		);
	}
	const beforeCargo = await snapshot(page);
	await handover(page, "cargo");
	const returned = await snapshot(page);
	requireStep(
		"returning the tonne relieves the live local shortage",
		beforeCargo.deficit > 0 &&
			returned.deficit < beforeCargo.deficit &&
			(Math.abs(beforeCargo.deficit - returned.deficit - 1) < 0.001 ||
				returned.deficit === 0),
		`${beforeCargo.deficit} → ${returned.deficit} t`,
	);
	requireStep(
		"returning the claimed tonne pays exactly once",
		Math.abs(returned.credits - rescued.credits - expected) < 0.001 &&
			returned.row.items.cargo.state === "handed-over",
		JSON.stringify({
			paid: returned.credits - rescued.credits,
			expected,
			items: returned.row.items,
		}),
	);
	requireStep(
		"resolution reflects only the items actually handed over",
		leaveRecorder
			? returned.row.resolvedAtS === undefined &&
					returned.row.items.recorder.state === "wreck"
			: returned.row.resolvedAtS !== undefined,
	);
	await reload(page);
	const durable = await snapshot(page);
	requireStep(
		"reload after delivery duplicates neither items nor reward",
		durable.credits === returned.credits &&
			JSON.stringify(durable.row) === JSON.stringify(returned.row) &&
			JSON.stringify(durable.deficits) === JSON.stringify(returned.deficits),
	);
	await openJournal(page);
	await page.screenshot({
		path: `/tmp/node-1426-${leaveRecorder ? "partial" : "complete"}-outcome.png`,
	});
	requireStep(
		"delivered cargo cannot be claimed again",
		(await page
			.locator('[data-live-request-action="handoff-cargo"]')
			.count()) === 0,
	);
	console.log(
		`PRINCIPAL ${leaveRecorder ? "Leave the recorder at the wreck; rescue and cargo are complete." : "Follow the report in DIRA's Board, the Journal, Communications and Sweep; identify by approach, scoop each tether, dock for rescue, and explicitly return cargo and submit the recorder."}`,
	);
}

async function run(leaveRecorder) {
	const context = await browser.newContext({
		viewport: { width: 1440, height: 900 },
	});
	const page = await context.newPage();
	watch(page);
	try {
		const boot = await bootGuidedNewGame(page, origin, {
			seed: 1,
			name: leaveRecorder ? "Freighter unfinished" : "Freighter novice",
		});
		await prepare(page);
		await page.waitForFunction(() => !window.__seelite.shipmentSelection);
		requireStep(
			"a guided game starts docked without a docking computer",
			boot.firstDay === "guided" &&
				boot.phase === "docked" &&
				!boot.computerFitted,
			JSON.stringify(boot),
		);
		const initial = await snapshot(page);
		requireStep(
			"the guided start reserved a real freighter voyage",
			!!initial.row?.binding,
			JSON.stringify(initial.row?.binding),
		);
		const binding = initial.row.binding;
		console.log(
			`ROUTE ${binding.systemName}: ${binding.from} → ${binding.to}, ${binding.tonnes} t ${binding.good}; ${binding.key}, instance ${binding.instance}, voyage ${binding.voyage}, arrival ${binding.arrivalAtS}s`,
		);
		await missArrival(page, binding, initial);
		await dock(page, binding.to);
		await openMarket(page);
		const market = await page
			.locator(`[data-live-market-row="${binding.good}"]`)
			.innerText();
		await openBoard(page);
		const report = await page
			.locator("[data-live-shipment-report]")
			.innerText();
		await page.screenshot({
			path: `/tmp/node-1426-${leaveRecorder ? "partial" : "complete"}-report.png`,
		});
		requireStep(
			"the visible market and refinery report identify one local shortage",
			market.includes(binding.good) &&
				report.includes(`short of ${binding.good}`) &&
				report.includes("Last route"),
			`${market}; ${report}`,
		);
		const corridor = await leadText(page);
		requireStep(
			"the request lead supplies a route, source and age",
			corridor.includes("Route corridor") &&
				corridor.includes("refinery report") &&
				corridor.includes("s old"),
			corridor,
		);
		requireStep(
			"a novice is offered readable locked career opportunities",
			(await page
				.locator('[data-live-request-action^="shipment-"]:disabled')
				.count()) ===
				(await page.evaluate(
					async () => (await import("/src/ladder.ts")).LADDERS.length,
				)),
			corridor,
		);
		requireStep(
			"the report grants no wreck contact or target",
			await noTarget(page),
		);
		await ordinarySale(page);
		await hearRelay(page);
		await dock(page, binding.from);
		await buyScanner(page);
		await flyToStation(page, `${binding.system}:${binding.from}`);
		await sweepBeacon(page);
		await careerContracts(page, ["trade", "exploration"]);
		const beforeReload = await snapshot(page);
		await reload(page);
		const afterReload = await snapshot(page);
		const expectedDeficit = await page.evaluate(
			async ({ before, after }) => {
				const { readDeficit } = await import("/src/deficits.ts");
				const binding = before.row.binding;
				const station = window.__seelite.world.system.contents.stations.find(
					(s) => s.id === binding.to,
				);
				return readDeficit(
					before.deficits,
					`${binding.system}:${station.localCarrierId}`,
					binding.good,
					after.time / 60,
				);
			},
			{ before: beforeReload, after: afterReload },
		);
		requireStep(
			"reload preserves the outstanding three items and the single shortage",
			JSON.stringify(afterReload.row) === JSON.stringify(beforeReload.row) &&
				isDeepStrictEqual(afterReload.deficits, beforeReload.deficits) &&
				afterReload.deficit === expectedDeficit,
			JSON.stringify({
				items: afterReload.row.items,
				deficit: afterReload.deficit,
				expectedDeficit,
				sources: afterReload.row.observations,
			}),
		);
		await approach(page, binding.to);
		await careerContracts(page, ["combat"]);
		await recover(page, leaveRecorder ? ["pod", "cargo"] : ["pod"]);
		await reload(page);
		requireStep(
			"mid-recovery reload preserves separate remaining work",
			(await snapshot(page)).row.items.pod.state === "held" &&
				(await snapshot(page)).row.items.recorder.state === "wreck",
		);
		if (!leaveRecorder) await recover(page, ["cargo", "recorder"]);
		const beforeDock = await snapshot(page);
		await dock(page, binding.to);
		const rescued = await snapshot(page);
		requireStep(
			"the lawful dock rescues the survivor independently without cash",
			rescued.row.items.pod.state === "handed-over" &&
				rescued.row.items.cargo.state === "held" &&
				rescued.credits === beforeDock.credits,
			JSON.stringify(rescued.row.items),
		);
		await settleRecoveries(page, rescued, leaveRecorder);
	} finally {
		await context.close();
	}
}

try {
	await run(false);
	await run(true);
} catch (error) {
	t.check("the stage 1 flight reaches its end", false, error.stack);
} finally {
	await browser.close();
}
exit();
